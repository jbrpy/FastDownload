using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

internal static class FastDownloadNativeHost
{
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    private static readonly string DataDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FastDownload");
    private static readonly string ConfigPath = Path.Combine(DataDirectory, "native-host.json");
    private static readonly string LogPath = Path.Combine(DataDirectory, "native-host.log");

    private static int Main()
    {
        try
        {
            string input = ReadMessage();
            var message = Json.Deserialize<Dictionary<string, object>>(input);
            string action = message.ContainsKey("action") ? Convert.ToString(message["action"]) : "add";
            if (action == "health")
            {
                var healthConfig = ReadConfig();
                string healthResponse;
                bool running = healthConfig != null && TryRequest("GET", "/health", null, healthConfig, out healthResponse);
                WriteMessage(new Dictionary<string, object> {
                    { "ok", true }, { "native", true }, { "appRunning", running }, { "version", "1.1.0" }
                });
                return 0;
            }

            string url = message.ContainsKey("url") ? Convert.ToString(message["url"]) : "";
            Uri parsed;
            if (!Uri.TryCreate(url, UriKind.Absolute, out parsed) ||
                (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps))
            {
                throw new ArgumentException("无效的 HTTP(S) 下载地址");
            }

            var config = ReadConfig();
            LaunchApplication(config);
            var payload = new Dictionary<string, object> {
                { "url", url },
                { "filename", message.ContainsKey("filename") ? Convert.ToString(message["filename"]) : "" },
                { "referrer", message.ContainsKey("referrer") ? Convert.ToString(message["referrer"]) : "" },
                { "source", "browser" }
            };
            string body = Json.Serialize(payload);
            Exception lastError = null;
            for (int attempt = 0; attempt < 90; attempt++)
            {
                try
                {
                    config = ReadConfig() ?? config ?? DefaultConfig();
                    string response;
                    if (TryRequest("POST", "/tasks", body, config, out response))
                    {
                        var result = Json.Deserialize<Dictionary<string, object>>(response);
                        result["native"] = true;
                        result["launched"] = true;
                        WriteMessage(result);
                        return 0;
                    }
                }
                catch (Exception error) { lastError = error; }
                Thread.Sleep(500);
            }
            throw new TimeoutException("桌面端启动后仍未响应" + (lastError == null ? "" : "：" + lastError.Message));
        }
        catch (Exception error)
        {
            Log(error.ToString());
            WriteMessage(new Dictionary<string, object> { { "ok", false }, { "error", Friendly(error) } });
            return 0;
        }
    }

    private static string Friendly(Exception error)
    {
        if (error is FileNotFoundException || error is System.ComponentModel.Win32Exception)
            return "找不到 FastDownload，请先运行一次桌面端";
        return error.Message.Length > 220 ? error.Message.Substring(0, 220) : error.Message;
    }

    private static Dictionary<string, object> DefaultConfig()
    {
        return new Dictionary<string, object> {
            { "bridgePort", 17683 }, { "bridgeToken", "" }, { "appPath", GuessAppPath() }, { "appArguments", new object[0] }
        };
    }

    private static Dictionary<string, object> ReadConfig()
    {
        try
        {
            if (!File.Exists(ConfigPath)) return null;
            return Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(ConfigPath, Encoding.UTF8));
        }
        catch { return null; }
    }

    private static string GuessAppPath()
    {
        string hostDirectory = AppDomain.CurrentDomain.BaseDirectory;
        string packaged = Path.GetFullPath(Path.Combine(hostDirectory, @"..\..", "FastDownload.exe"));
        if (File.Exists(packaged)) return packaged;
        string development = Path.GetFullPath(Path.Combine(hostDirectory, "..", "release", "win-unpacked", "FastDownload.exe"));
        return development;
    }

    private static void LaunchApplication(Dictionary<string, object> config)
    {
        string healthResponse;
        if (config != null && TryRequest("GET", "/health", null, config, out healthResponse))
        {
            // Wake and focus the existing window through Electron's single-instance channel.
        }
        config = config ?? DefaultConfig();
        string appPath = config.ContainsKey("appPath") ? Convert.ToString(config["appPath"]) : GuessAppPath();
        if (String.IsNullOrWhiteSpace(appPath)) appPath = GuessAppPath();
        if (!File.Exists(appPath)) appPath = GuessAppPath();
        if (!File.Exists(appPath)) throw new FileNotFoundException("FastDownload.exe", appPath);

        var arguments = new List<string>();
        if (config.ContainsKey("appArguments") && config["appArguments"] is System.Collections.IEnumerable && !(config["appArguments"] is string))
        {
            foreach (object argument in (System.Collections.IEnumerable)config["appArguments"]) arguments.Add(Quote(Convert.ToString(argument)));
        }
        arguments.Add("--native-wake");
        var start = new ProcessStartInfo {
            FileName = appPath,
            Arguments = String.Join(" ", arguments.ToArray()),
            WorkingDirectory = Path.GetDirectoryName(appPath),
            UseShellExecute = false,
            CreateNoWindow = true
        };
        Process.Start(start);
        Log("Launch requested: " + appPath + " " + start.Arguments);
    }

    private static string Quote(string value) { return "\"" + value.Replace("\"", "\\\"") + "\""; }

    private static bool TryRequest(string method, string path, string body, Dictionary<string, object> config, out string responseText)
    {
        responseText = null;
        try
        {
            int port = config.ContainsKey("bridgePort") ? Convert.ToInt32(config["bridgePort"]) : 17683;
            string token = config.ContainsKey("bridgeToken") ? Convert.ToString(config["bridgeToken"]) : "";
            var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + path);
            request.Method = method;
            request.Timeout = 1500;
            request.ReadWriteTimeout = 1500;
            request.ContentType = "application/json; charset=utf-8";
            if (!String.IsNullOrEmpty(token)) request.Headers.Add("Authorization", "Bearer " + token);
            if (method == "POST")
            {
                byte[] bytes = Encoding.UTF8.GetBytes(body ?? "{}");
                request.ContentLength = bytes.Length;
                using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
            }
            using (var response = (HttpWebResponse)responseGet(request))
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                responseText = reader.ReadToEnd();
            return responseText != null && responseText.Contains("\"ok\":true");
        }
        catch (WebException error)
        {
            try
            {
                if (error.Response != null)
                {
                    using (var reader = new StreamReader(error.Response.GetResponseStream(), Encoding.UTF8))
                        responseText = reader.ReadToEnd();
                    if (!String.IsNullOrEmpty(responseText) && responseText.Contains("\"ok\":true")) return true;
                }
            }
            catch { }
            return false;
        }
        catch { return false; }
    }

    private static WebResponse responseGet(HttpWebRequest request) { return request.GetResponse(); }

    private static string ReadMessage()
    {
        Stream input = Console.OpenStandardInput();
        byte[] lengthBytes = ReadExactly(input, 4);
        int length = BitConverter.ToInt32(lengthBytes, 0);
        if (length <= 0 || length > 1048576) throw new InvalidDataException("原生消息长度无效");
        return Encoding.UTF8.GetString(ReadExactly(input, length));
    }

    private static byte[] ReadExactly(Stream stream, int length)
    {
        byte[] buffer = new byte[length];
        int offset = 0;
        while (offset < length)
        {
            int read = stream.Read(buffer, offset, length - offset);
            if (read <= 0) throw new EndOfStreamException("原生消息输入已关闭");
            offset += read;
        }
        return buffer;
    }

    private static void WriteMessage(Dictionary<string, object> value)
    {
        byte[] body = Encoding.UTF8.GetBytes(Json.Serialize(value));
        byte[] length = BitConverter.GetBytes(body.Length);
        Stream output = Console.OpenStandardOutput();
        output.Write(length, 0, length.Length);
        output.Write(body, 0, body.Length);
        output.Flush();
    }

    private static void Log(string message)
    {
        try
        {
            Directory.CreateDirectory(DataDirectory);
            File.AppendAllText(LogPath, DateTime.Now.ToString("s") + " " + message + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }
}
