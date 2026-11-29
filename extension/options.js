const $ = (selector) => document.querySelector(selector);
const send = (message) => chrome.runtime.sendMessage(message);
let config;
function message(text, error = false) { $('#message').textContent = text; $('#message').className = error ? 'error' : ''; }
function values() {
  return {
    endpoint: $('#endpoint').value.trim().replace(/\/$/, ''),
    token: config?.token || '',
    minSize: Math.max(0, Number($('#minSize').value) || 0),
    skipExtensions: $('#skipExtensions').value.split(',').map((value) => value.trim().replace(/^\./, '')).filter(Boolean),
    enabled: $('#enabled').classList.contains('on'),
    showNotifications: $('#notifications').classList.contains('on'),
  };
}
async function test() {
  await send({ type: 'save', settings: values() });
  $('#health').className = 'health';
  $('#health').innerHTML = '<i></i> 检测中';
  const result = await send({ type: 'health' });
  if (result?.ok) {
    $('#health').className = 'health online';
    $('#health').innerHTML = result.appRunning ? '<i></i> 已连接' : '<i></i> 自动启动就绪';
    message(result.appRunning ? '连接成功，桌面端已就绪' : '原生主机已就绪，下载时会自动启动应用');
  } else if (result?.protocolReady) {
    $('#health').className = 'health';
    $('#health').innerHTML = '<i></i> 协议待命';
    message('桌面端未运行；首次下载时请允许系统打开 FastDownload');
  } else { $('#health').className = 'health offline'; $('#health').innerHTML = '<i></i> 连接失败'; message(result?.error || '连接失败', true); }
}
$('#enabled').addEventListener('click', () => $('#enabled').classList.toggle('on'));
$('#notifications').addEventListener('click', () => $('#notifications').classList.toggle('on'));
$('#test').addEventListener('click', test);
$('#save').addEventListener('click', async () => {
  const next = values();
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(next.endpoint)) { message('服务地址仅允许本机 HTTP 地址', true); return; }
  await send({ type: 'save', settings: next });
  config = next;
  message('设置已保存');
});
(async () => {
  const result = await send({ type: 'getSettings' });
  config = result.settings;
  $('#endpoint').value = config.endpoint;
  $('#minSize').value = config.minSize;
  $('#skipExtensions').value = config.skipExtensions.join(', ');
  $('#enabled').classList.toggle('on', config.enabled);
  $('#notifications').classList.toggle('on', config.showNotifications);
})();
