export const api = window.fastdownload;

export function formatBytes(bytes = 0, digits = 1) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 ? 0 : digits)} ${units[index]}`;
}

export function formatSpeed(bytes = 0) {
  return `${formatBytes(bytes)}/s`;
}

export function formatEta(task: { downloaded: number; total: number; speed: number }) {
  if (!task.total || !task.speed) return '—';
  const seconds = Math.max(0, Math.round((task.total - task.downloaded) / task.speed));
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
}

export function formatTime(timestamp?: number | null) {
  if (!timestamp) return '—';
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(timestamp);
}

export function percent(downloaded: number, total: number) {
  return total > 0 ? Math.min(100, Math.max(0, downloaded / total * 100)) : 0;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
