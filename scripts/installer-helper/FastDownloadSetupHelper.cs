// FastDownload installer helper.
// Compiled with the Windows .NET Framework C# compiler into a native helper
// executable that the NSIS installer calls. It exists because NSIS can only
// load native plugin DLLs with a specific export table; this helper gives the
// installer full Win32-level process termination, old-version uninstall and
// force-delete capabilities without shipping a C/C++ toolchain.
//
// Modes:
//   kill     -- closes/kills FastDownload processes, optionally under dirs
//   prepare  -- kill + silently uninstall old versions + force-delete leftovers
//   register -- writes native-messaging manifest/config for zero-config bridge

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace FastDownloadSetup
{
    internal sealed class Options
    {
        public string Mode = string.Empty;
        public string CurrentDir = string.Empty;
        public string Guid = string.Empty;
        public string UninstallKey = string.Empty;
        public string LogPath = string.Empty;
        public string AppPath = string.Empty;
        public string HostSource = string.Empty;
        public string HostDirectory = string.Empty;
        public int WaitSeconds = 12;
        public bool Elevated = false;
        public readonly List<string> Names = new List<string>();
        public readonly List<string> Directories = new List<string>();

        public static Options Parse(string[] args)
        {
            var options = new Options();
            if (args.Length == 0) throw new ArgumentException("missing mode");
            options.Mode = args[0].TrimStart('-').ToLowerInvariant();
            for (var i = 1; i < args.Length; i++)
            {
                var arg = args[i];
                switch (arg.ToLowerInvariant())
                {
                    case "--elevated": options.Elevated = true; break;
                    case "--current": options.CurrentDir = Next(args, ref i, arg); break;
                    case "--guid": options.Guid = Next(args, ref i, arg); break;
                    case "--uninstall-key": options.UninstallKey = Next(args, ref i, arg); break;
                    case "--log": options.LogPath = Next(args, ref i, arg); break;
                    case "--app": options.AppPath = Next(args, ref i, arg); break;
                    case "--host-source": options.HostSource = Next(args, ref i, arg); break;
                    case "--host-directory": options.HostDirectory = Next(args, ref i, arg); break;
                    case "--name": options.Names.Add(Next(args, ref i, arg)); break;
                    case "--dir": options.Directories.Add(Next(args, ref i, arg)); break;
                    case "--wait": options.WaitSeconds = int.Parse(Next(args, ref i, arg)); break;
                    default:
                        if (arg.StartsWith("--")) throw new ArgumentException("unknown argument " + arg);
                        options.Names.Add(arg);
                        break;
                }
            }
            return options;
        }

        private static string Next(string[] args, ref int index, string name)
        {
            if (index + 1 >= args.Length) throw new ArgumentException("missing value for " + name);
            index++;
            return args[index];
        }
    }

    internal sealed class OldInstall
    {
        public string DisplayName = string.Empty;
        public string Directory = string.Empty;
        public string UninstallCommand = string.Empty;
        public string UninstallerPath = string.Empty;
        public RegistryHive Hive = RegistryHive.CurrentUser;
        public RegistryView View = RegistryView.Default;
        public string KeyPath = string.Empty;
    }

    internal static class Program
    {
        private static string logFile;

        private static int Main(string[] args)
        {
            try
            {
                TrySetUtf8Console();
                var options = Options.Parse(args);
                if (string.IsNullOrEmpty(options.LogPath))
                {
                    options.LogPath = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "FastDownload", "setup-helper.log");
                }
                logFile = options.LogPath;
                // A process whose current directory is the old installation
                // folder keeps a handle on it and blocks deletion. Move away
                // from any inherited working directory before touching files.
                try { Directory.SetCurrentDirectory(Path.GetTempPath()); } catch { }
                Log("=== FastDownloadSetupHelper mode=" + options.Mode + " elevated=" + options.Elevated + " ===");

                switch (options.Mode)
                {
                    case "kill": return KillOnly(options);
                    case "prepare": return Prepare(options);
                    case "register": return Register(options);
                    default: Log("unknown mode: " + options.Mode); return 2;
                }
            }
            catch (Exception error)
            {
                Log("fatal: " + error);
                return 2;
            }
        }

        private static void TrySetUtf8Console()
        {
            try { Console.OutputEncoding = Encoding.UTF8; } catch { }
        }

        private static void Log(string message)
        {
            var line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message;
            try { Console.WriteLine(message); } catch { }
            try
            {
                var parent = Path.GetDirectoryName(logFile);
                if (!string.IsNullOrEmpty(parent)) System.IO.Directory.CreateDirectory(parent);
                File.AppendAllText(logFile, line + Environment.NewLine, Encoding.UTF8);
            }
            catch { }
        }

        private static int KillOnly(Options options)
        {
            var names = options.Names.Count > 0 ? options.Names : DefaultNames();
            var remaining = KillProcesses(names, options.Directories, options.WaitSeconds);
            Log("kill finished, remaining=" + remaining);
            return remaining > 0 ? 1 : 0;
        }

        private static int Prepare(Options options)
        {
            var names = new List<string>(options.Names.Count > 0 ? options.Names : DefaultNames());
            if (!names.Any(n => n.Equals("Uninstall FastDownload.exe", StringComparison.OrdinalIgnoreCase)))
                names.Add("Uninstall FastDownload.exe");

            var installs = FindOldInstalls(options.Guid, options.UninstallKey);
            var dirs = new List<string>();
            foreach (var install in installs)
            {
                if (!string.IsNullOrEmpty(install.Directory)) dirs.Add(install.Directory);
                Log("found old install: " + install.DisplayName + " dir=" + install.Directory + " key=" + install.KeyPath);
            }
            foreach (var dir in options.Directories) dirs.Add(dir);
            if (!string.IsNullOrEmpty(options.CurrentDir) && !Directory.Exists(options.CurrentDir))
                Log("current install dir does not exist yet: " + options.CurrentDir);

            KillProcesses(names, dirs, options.WaitSeconds);

            foreach (var install in installs)
            {
                RunUninstaller(install);
            }

            var remainingDirs = 0;
            foreach (var dir in installs.Select(x => x.Directory).Where(x => !string.IsNullOrEmpty(x)).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                if (!Directory.Exists(dir)) continue;
                if (!DeleteTree(dir))
                {
                    remainingDirs++;
                    Log("could not fully delete old directory: " + dir);
                }
            }

            DeleteRegistry(options, installs);
            DeleteStaleBridgeFiles();
            var remaining = KillProcesses(names, dirs, 6);
            Log("prepare finished, remainingProcesses=" + remaining + " remainingDirs=" + remainingDirs);

            if (remaining > 0 && remainingDirs > 0) return 3;
            if (remaining > 0) return 1;
            if (remainingDirs > 0) return 2;
            return 0;
        }

        private static List<string> DefaultNames()
        {
            return new List<string> { "FastDownload.exe", "FastDownloadNativeHost.exe" };
        }

        private static int KillProcesses(List<string> names, List<string> directories, int waitSeconds)
        {
            var self = Process.GetCurrentProcess().Id;
            var namesNoExt = names.Select(n => Path.GetFileNameWithoutExtension(n)).ToArray();
            var dirs = (directories ?? new List<string>())
                .Where(d => !string.IsNullOrEmpty(d))
                .Select(TrimDir)
                .ToArray();
            var deadline = DateTime.UtcNow.AddSeconds(Math.Max(waitSeconds, 4));
            var firstPass = true;
            var remaining = 0;

            while (true)
            {
                var targets = new List<Process>();
                foreach (var process in Process.GetProcesses())
                {
                    try
                    {
                        if (process.Id == self || process.Id <= 4) continue;
                        var processName = process.ProcessName;
                        var nameHit = namesNoExt.Any(n => string.Equals(processName, n, StringComparison.OrdinalIgnoreCase));

                        string path = null;
                        try { path = process.MainModule == null ? null : process.MainModule.FileName; } catch { }
                        var dirHit = path != null && dirs.Any(d => IsUnder(path, d));

                        if (nameHit || dirHit)
                        {
                            targets.Add(process);
                            if (nameHit) Log("target: " + processName + " pid=" + process.Id + " path=" + (path ?? "?"));
                        }
                    }
                    catch { }
                }

                if (targets.Count == 0)
                {
                    Log("no FastDownload processes are running");
                    return 0;
                }

                if (firstPass)
                {
                    Log("asking " + targets.Count + " process(es) to close");
                    foreach (var process in targets)
                    {
                        try { process.CloseMainWindow(); } catch { }
                    }
                    Thread.Sleep(900);
                    firstPass = false;
                }

                Log("force terminating " + targets.Count + " process(es)");
                foreach (var process in targets)
                {
                    try
                    {
                        process.Refresh();
                        if (!process.HasExited)
                        {
                            process.Kill();
                        }
                    }
                    catch (Exception error) { Log("kill failed pid=" + process.Id + ": " + error.Message); }
                }
                Thread.Sleep(400);

                remaining = CountTargets(namesNoExt, dirs, self);
                if (remaining == 0) return 0;
                if (DateTime.UtcNow >= deadline) return remaining;
            }
        }

        private static int CountTargets(string[] namesNoExt, string[] dirs, int self)
        {
            var count = 0;
            foreach (var process in Process.GetProcesses())
            {
                try
                {
                    if (process.Id == self || process.Id <= 4) continue;
                    var nameHit = namesNoExt.Any(n => string.Equals(process.ProcessName, n, StringComparison.OrdinalIgnoreCase));
                    if (nameHit) { count++; continue; }
                    string path = null;
                    try { path = process.MainModule == null ? null : process.MainModule.FileName; } catch { }
                    if (path != null && dirs.Any(d => IsUnder(path, d))) count++;
                }
                catch { }
            }
            return count;
        }

        private static string TrimDir(string path)
        {
            var full = Path.GetFullPath(path);
            while (full.Length > 3 && (full.EndsWith("\\") || full.EndsWith("/"))) full = full.Substring(0, full.Length - 1);
            return full;
        }

        private static bool IsUnder(string file, string directory)
        {
            try
            {
                var normalizedFile = Path.GetFullPath(file).ToLowerInvariant();
                var normalizedDir = TrimDir(directory).ToLowerInvariant() + Path.DirectorySeparatorChar;
                return normalizedFile.StartsWith(normalizedDir, StringComparison.Ordinal);
            }
            catch { return false; }
        }

        private static List<OldInstall> FindOldInstalls(string guid, string uninstallKey)
        {
            var results = new List<OldInstall>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
            {
                foreach (var view in ViewsFor(hive))
                {
                    AddUninstallEntries(results, seen, hive, view, guid, uninstallKey);
                    AddInstallKeyLocation(results, seen, hive, view, guid);
                }
            }
            return results;
        }

        private static RegistryView[] ViewsFor(RegistryHive hive)
        {
            if (hive == RegistryHive.CurrentUser) return new[] { RegistryView.Default };
            return new[] { RegistryView.Registry64, RegistryView.Registry32 };
        }

        private static void AddUninstallEntries(List<OldInstall> results, HashSet<string> seen, RegistryHive hive, RegistryView view, string guid, string uninstallKey)
        {
            try
            {
                using (var root = RegistryKey.OpenBaseKey(hive, view))
                using (var uninstall = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall"))
                {
                    if (uninstall == null) return;
                    foreach (var name in uninstall.GetSubKeyNames())
                    {
                        try
                        {
                            using (var key = uninstall.OpenSubKey(name))
                            {
                                if (key == null) continue;
                                var display = key.GetValue("DisplayName") as string ?? string.Empty;
                                var match = ContainsKey(name, guid, uninstallKey) ||
                                            display.StartsWith("FastDownload", StringComparison.OrdinalIgnoreCase);
                                if (!match) continue;

                                var command = key.GetValue("UninstallString") as string ?? string.Empty;
                                var location = key.GetValue("InstallLocation") as string ?? string.Empty;
                                var directory = string.IsNullOrEmpty(location) ? ParentOfExecutable(command) : location;

                                var install = new OldInstall
                                {
                                    DisplayName = display,
                                    Directory = directory,
                                    UninstallCommand = command,
                                    UninstallerPath = ExecutableFromCommand(command),
                                    Hive = hive,
                                    View = view,
                                    KeyPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + name,
                                };
                                var identity = (install.KeyPath + "|" + directory).ToLowerInvariant();
                                if (seen.Add(identity)) results.Add(install);
                            }
                        }
                        catch (Exception error) { Log("read uninstall key " + name + " failed: " + error.Message); }
                    }
                }
            }
            catch (Exception error) { Log("enumerate uninstall keys failed: " + error.Message); }
        }

        private static void AddInstallKeyLocation(List<OldInstall> results, HashSet<string> seen, RegistryHive hive, RegistryView view, string guid)
        {
            if (string.IsNullOrEmpty(guid)) return;
            try
            {
                using (var root = RegistryKey.OpenBaseKey(hive, view))
                using (var key = root.OpenSubKey(@"Software\" + guid))
                {
                    if (key == null) return;
                    var location = key.GetValue("InstallLocation") as string ?? string.Empty;
                    if (string.IsNullOrEmpty(location)) return;
                    var identity = ("Software\\" + guid + "|" + location).ToLowerInvariant();
                    if (seen.Add(identity))
                    {
                        results.Add(new OldInstall
                        {
                            DisplayName = "FastDownload (install key)",
                            Directory = location,
                            Hive = hive,
                            View = view,
                            KeyPath = @"Software\" + guid,
                        });
                    }
                }
            }
            catch { }
        }

        private static bool ContainsKey(string subKeyName, string guid, string uninstallKey)
        {
            if (!string.IsNullOrEmpty(guid) && string.Equals(subKeyName, guid, StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(uninstallKey) && string.Equals(subKeyName, uninstallKey, StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(guid) && string.Equals(subKeyName, guid + "_is1", StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        private static string ExecutableFromCommand(string command)
        {
            if (string.IsNullOrEmpty(command)) return string.Empty;
            command = command.Trim();
            if (command.StartsWith("\""))
            {
                var end = command.IndexOf('"', 1);
                if (end > 1) return command.Substring(1, end - 1);
            }
            var space = command.IndexOf(' ');
            return space > 0 ? command.Substring(0, space) : command;
        }

        private static string ParentOfExecutable(string command)
        {
            var exe = ExecutableFromCommand(command);
            if (string.IsNullOrEmpty(exe)) return string.Empty;
            try { return Path.GetDirectoryName(exe) ?? string.Empty; } catch { return string.Empty; }
        }

        private static void RunUninstaller(OldInstall install)
        {
            var dir = install.Directory;
            var uninstaller = install.UninstallerPath;
            if (string.IsNullOrEmpty(uninstaller) || !File.Exists(uninstaller)) return;
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;

            var mode = install.Hive == RegistryHive.LocalMachine ? "/allusers" : "/currentuser";
            var arguments = string.Format("/S /KEEP_APP_DATA {0} --updated _?={1}", mode, dir);
            Log("running old uninstaller: " + uninstaller);
            try
            {
                var start = new ProcessStartInfo(uninstaller, arguments)
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WorkingDirectory = dir,
                };
                var process = Process.Start(start);
                if (process == null) return;
                if (!process.WaitForExit(60000))
                {
                    Log("old uninstaller timed out; terminating it");
                    try { process.Kill(); } catch { }
                }
                else
                {
                    Log("old uninstaller exit code: " + process.ExitCode);
                }
            }
            catch (Exception error) { Log("old uninstaller failed: " + error.Message); }
        }

        private static void DeleteRegistry(Options options, List<OldInstall> installs)
        {
            foreach (var install in installs)
            {
                try
                {
                    using (var root = RegistryKey.OpenBaseKey(install.Hive, install.View))
                    {
                        var parentPath = Path.GetDirectoryName(install.KeyPath).Replace('/', '\\');
                        var leaf = Path.GetFileName(install.KeyPath);
                        using (var parent = root.OpenSubKey(parentPath, true))
                        {
                            if (parent != null)
                            {
                                parent.DeleteSubKeyTree(leaf, false);
                                Log("deleted registry key: " + install.KeyPath);
                            }
                        }
                        if (!string.IsNullOrEmpty(options.Guid))
                        {
                            using (var software = root.OpenSubKey("Software", true))
                            {
                                if (software != null)
                                {
                                    software.DeleteSubKeyTree(options.Guid, false);
                                    Log("deleted install key: Software\\" + options.Guid);
                                }
                            }
                        }
                    }
                }
                catch (Exception error) { Log("delete registry failed: " + install.KeyPath + " " + error.Message); }
            }

            try
            {
                using (var run = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                {
                    if (run != null)
                    {
                        run.DeleteValue("FastDownload", false);
                        Log("removed stale autostart entry");
                    }
                }
            }
            catch { }
        }

        private static void DeleteStaleBridgeFiles()
        {
            try
            {
                var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FastDownload");
                foreach (var name in new[] { "native-host.json", "native-host-manifest.json", "native-host.log" })
                {
                    var file = Path.Combine(directory, name);
                    if (File.Exists(file)) { File.Delete(file); Log("deleted stale bridge file: " + file); }
                }
            }
            catch (Exception error) { Log("delete stale bridge files failed: " + error.Message); }
        }

        private static bool DeleteTree(string directory)
        {
            string full;
            try { full = TrimDir(directory); } catch { return false; }
            if (!IsSafeToDelete(full))
            {
                Log("refusing to delete unsafe path: " + full);
                return false;
            }
            if (!Directory.Exists(full)) return true;

            for (var attempt = 0; attempt < 6; attempt++)
            {
                try
                {
                    ClearAttributes(full);
                    System.IO.Directory.Delete(full, true);
                    Log("deleted old directory: " + full);
                    return true;
                }
                catch (Exception error)
                {
                    Log("delete attempt " + (attempt + 1) + " failed for " + full + ": " + error.Message);
                    Thread.Sleep(500);
                    KillProcesses(DefaultNames(), new List<string> { full }, 4);
                }
            }
            return !Directory.Exists(full);
        }

        private static bool IsSafeToDelete(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            var full = TrimDir(path);
            if (full.Length < 4) return false;
            if (full.Length == 3 && full[1] == ':') return false;

            var forbidden = new List<string>
            {
                Environment.GetFolderPath(Environment.SpecialFolder.Windows),
                Environment.GetFolderPath(Environment.SpecialFolder.System),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            };
            foreach (var item in forbidden)
            {
                if (string.IsNullOrEmpty(item)) continue;
                var normalized = TrimDir(item).ToLowerInvariant();
                var candidate = full.ToLowerInvariant();
                if (candidate == normalized || candidate == normalized + "\\") return false;
            }
            return true;
        }

        private static void ClearAttributes(string directory)
        {
            foreach (var file in System.IO.Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
            {
                try { File.SetAttributes(file, FileAttributes.Normal); } catch { }
            }
            foreach (var dir in System.IO.Directory.EnumerateDirectories(directory, "*", SearchOption.AllDirectories))
            {
                try { File.SetAttributes(dir, FileAttributes.Directory); } catch { }
            }
            try { File.SetAttributes(directory, FileAttributes.Directory); } catch { }
        }

        private static int Register(Options options)
        {
            var appPath = options.AppPath;
            var hostDirectory = string.IsNullOrEmpty(options.HostDirectory)
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FastDownload")
                : options.HostDirectory;
            var hostPath = Path.Combine(hostDirectory, "FastDownloadNativeHost.exe");
            var configPath = Path.Combine(hostDirectory, "native-host.json");
            var manifestPath = Path.Combine(hostDirectory, "native-host-manifest.json");

            System.IO.Directory.CreateDirectory(hostDirectory);
            if (!string.IsNullOrEmpty(options.HostSource) && File.Exists(options.HostSource))
            {
                if (!string.Equals(Path.GetFullPath(options.HostSource), Path.GetFullPath(hostPath), StringComparison.OrdinalIgnoreCase))
                {
                    File.Copy(options.HostSource, hostPath, true);
                }
            }

            var settings = ReadSettings();
            var bridgeToken = ExtractJsonString(settings, "bridgeToken");
            var bridgePort = ExtractJsonInt(settings, "bridgePort", 17683);

            var config = "{\r\n" +
                         "  \"appPath\": " + Json(appPath) + ",\r\n" +
                         "  \"appArguments\": [],\r\n" +
                         "  \"bridgePort\": " + bridgePort + ",\r\n" +
                         "  \"bridgeToken\": " + Json(bridgeToken) + ",\r\n" +
                         "  \"updatedAt\": 0\r\n" +
                         "}\r\n";
            File.WriteAllText(configPath, config, new UTF8Encoding(false));

            var manifest = "{\r\n" +
                           "  \"name\": \"com.fastdownload.native_host\",\r\n" +
                           "  \"description\": \"FastDownload browser download bridge\",\r\n" +
                           "  \"path\": " + Json(hostPath) + ",\r\n" +
                           "  \"type\": \"stdio\",\r\n" +
                           "  \"allowed_origins\": [\r\n" +
                           "    \"chrome-extension://hbagnanoabclckjkodppchoganmalkgf/\",\r\n" +
                           "    \"chrome-extension://cfcmjdalbjjjnpkhcaepnonfenkmdbno/\"\r\n" +
                           "  ]\r\n" +
                           "}\r\n";
            File.WriteAllText(manifestPath, manifest, new UTF8Encoding(false));

            foreach (var browser in new[] { @"Software\Microsoft\Edge\NativeMessagingHosts\", @"Software\Google\Chrome\NativeMessagingHosts\" })
            {
                try
                {
                    using (var key = Registry.CurrentUser.CreateSubKey(browser + "com.fastdownload.native_host"))
                    {
                        if (key != null) key.SetValue(string.Empty, manifestPath, RegistryValueKind.String);
                    }
                }
                catch (Exception error) { Log("register native messaging failed: " + error.Message); }
            }

            Log("registered native bridge: app=" + appPath + " host=" + hostPath);
            return 0;
        }

        private static string ReadSettings()
        {
            try
            {
                var file = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "FastDownload", "fastdownload.json");
                return File.Exists(file) ? File.ReadAllText(file, Encoding.UTF8) : string.Empty;
            }
            catch (Exception error) { Log("read settings failed: " + error.Message); return string.Empty; }
        }

        private static string ExtractJsonString(string json, string name)
        {
            if (string.IsNullOrEmpty(json)) return string.Empty;
            var key = "\"" + name + "\"";
            var index = json.IndexOf(key, StringComparison.Ordinal);
            if (index < 0) return string.Empty;
            index = json.IndexOf(':', index + key.Length);
            if (index < 0) return string.Empty;
            index = json.IndexOf('"', index + 1);
            if (index < 0) return string.Empty;

            var builder = new StringBuilder();
            var cursor = index + 1;
            while (cursor < json.Length)
            {
                var ch = json[cursor];
                if (ch == '\\' && cursor + 1 < json.Length)
                {
                    builder.Append(json[cursor + 1]);
                    cursor += 2;
                    continue;
                }
                if (ch == '"') break;
                builder.Append(ch);
                cursor++;
            }
            return builder.ToString();
        }

        private static int ExtractJsonInt(string json, string name, int fallback)
        {
            if (string.IsNullOrEmpty(json)) return fallback;
            var key = "\"" + name + "\"";
            var index = json.IndexOf(key, StringComparison.Ordinal);
            if (index < 0) return fallback;
            index = json.IndexOf(':', index + key.Length);
            if (index < 0) return fallback;

            var builder = new StringBuilder();
            for (var cursor = index + 1; cursor < json.Length; cursor++)
            {
                var ch = json[cursor];
                if (ch >= '0' && ch <= '9') builder.Append(ch);
                else if (builder.Length > 0) break;
                else if (!char.IsWhiteSpace(ch)) break;
            }
            int value;
            return int.TryParse(builder.ToString(), out value) && value > 0 ? value : fallback;
        }

        private static string Json(string value)
        {
            if (value == null) value = string.Empty;
            var builder = new StringBuilder();
            foreach (var ch in value)
            {
                switch (ch)
                {
                    case '\\': builder.Append("\\\\"); break;
                    case '"': builder.Append("\\\""); break;
                    case '\r': builder.Append("\\r"); break;
                    case '\n': builder.Append("\\n"); break;
                    case '\t': builder.Append("\\t"); break;
                    default:
                        if (ch < 32) builder.Append("\\u").Append(((int)ch).ToString("x4"));
                        else builder.Append(ch);
                        break;
                }
            }
            return "\"" + builder + "\"";
        }
    }
}
