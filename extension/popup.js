const $ = (selector) => document.querySelector(selector);
const send = (message) => chrome.runtime.sendMessage(message);
let config;
let messageTimer;

function notify(text, type = 'success') {
  const element = $('#message');
  element.textContent = text;
  element.className = `message show ${type}`;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { element.className = 'message'; }, 3500);
}

function bytes(value = 0) {
  if (!value) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4);
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function statusText(status) {
  return ({ downloading: '下载中', probing: '选择镜像', queued: '等待中', paused: '已暂停', completed: '已完成', error: '失败', cancelled: '已取消' })[status] || status;
}

async function refresh() {
  $('#statusTitle').textContent = '正在连接桌面端';
  $('#statusText').textContent = '检查本机桥接服务…';
  $('#statusOrb').className = 'status-orb';
  const health = await send({ type: 'health' });
  if (!health?.ok) {
    $('#statusTitle').textContent = health?.protocolReady ? '自动启动待命中' : '桌面端未连接';
    $('#statusText').textContent = health?.protocolReady ? '点击下载后，允许系统打开 FastDownload' : (health?.error || '请运行一次桌面端完成自动注册');
    $('#statusOrb').className = health?.protocolReady ? 'status-orb' : 'status-orb offline';
    $('#taskList').innerHTML = '<div class="empty">无需配对；下载时会自动启动桌面端</div>';
    return;
  }
  $('#statusTitle').textContent = health.appRunning ? 'FastDownload 已连接' : '自动启动已就绪';
  $('#statusText').textContent = health.appRunning ? '免配置接管正常，可以接收下载' : '无需配置，下载时自动打开应用';
  $('#statusOrb').className = 'status-orb online';
  if (!health.appRunning) {
    $('#taskList').innerHTML = '<div class="empty">桌面端将在接收下载时自动启动</div>';
    return;
  }
  const data = await send({ type: 'tasks' });
  if (!data?.ok) return;
  const tasks = data.tasks.slice(0, 4);
  $('#taskList').innerHTML = tasks.length ? tasks.map((task) => {
    const progress = task.total ? Math.min(100, task.downloaded / task.total * 100) : 0;
    return `<div class="task"><div class="task-title"><strong>${escapeHtml(task.filename)}</strong><span>${statusText(task.status)}</span></div><div class="progress"><i style="width:${progress}%"></i></div><small><span>${bytes(task.downloaded)} / ${bytes(task.total)}</span><span>${task.speed ? `${bytes(task.speed)}/s` : `${progress.toFixed(0)}%`}</span></small></div>`;
  }).join('') : '<div class="empty">暂无任务，粘贴链接开始下载</div>';
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value || '';
  return div.innerHTML;
}

async function init() {
  const result = await send({ type: 'getSettings' });
  config = result.settings;
  $('#takeover').classList.toggle('on', config.enabled);
  await refresh();
}

$('#takeover').addEventListener('click', async () => {
  config.enabled = !config.enabled;
  $('#takeover').classList.toggle('on', config.enabled);
  await send({ type: 'save', settings: { enabled: config.enabled } });
  notify(config.enabled ? '已开启浏览器下载接管' : '已关闭浏览器下载接管');
});
$('#quickForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#quickUrl');
  const button = event.target.querySelector('button');
  button.disabled = true;
  const result = await send({ type: 'send', url: input.value.trim() });
  button.disabled = false;
  if (result?.ok) {
    input.value = '';
    notify(result.requiresConfirmation ? '请在系统对话框中允许打开应用' : (result.launched ? '桌面端已启动并接收任务' : '任务已发送到桌面端'));
    refresh();
  } else notify(result?.error || '发送失败', 'error');
});
$('#retry').addEventListener('click', refresh);
$('#refreshTasks').addEventListener('click', refresh);
$('#options').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('#pair').addEventListener('click', () => chrome.runtime.openOptionsPage());
init();
