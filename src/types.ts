export type TaskStatus = 'queued' | 'probing' | 'downloading' | 'paused' | 'completed' | 'error' | 'cancelled';

export interface Segment {
  index: number;
  start: number;
  end: number;
  downloaded: number;
}

export interface DownloadTask {
  id: string;
  url: string;
  requestUrl: string;
  finalUrl: string;
  filename: string;
  path: string;
  tempPath: string;
  status: TaskStatus;
  total: number;
  downloaded: number;
  speed: number;
  averageSpeed: number;
  threads: number;
  connections?: number;
  supportsRange: boolean;
  segments: Segment[];
  mirrorId: string;
  mirrorName: string;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  error: string;
  history: number[];
  source: string;
  hash: string;
}

export interface Mirror {
  id: string;
  name: string;
  prefix: string;
  enabled: boolean;
  builtin?: boolean;
}

export interface MirrorResult {
  id: string;
  name: string;
  ok: boolean;
  latency: number;
  speed: number;
  bytes?: number;
  score: number;
  supportsRange?: boolean;
  testedAt: number;
  error?: string;
}

export type ProxyType = 'direct' | 'system' | 'http' | 'socks';

export interface ProxyStrategy {
  id: string;
  name: string;
  type: ProxyType;
  server: string;
  enabled: boolean;
  builtin?: boolean;
}

export interface Settings {
  downloadPath: string;
  maxThreads: number;
  maxConnections: number;
  concurrentTasks: number;
  minChunkSize: number;
  speedTestBytes: number;
  speedTestTimeout: number;
  mirrorMode: 'auto' | 'fixed';
  selectedMirror: string;
  mirrors: Mirror[];
  mirrorResults: Record<string, MirrorResult>;
  lastMirrorTestAt: number;
  defaultTestUrl: string;
  proxyMode: 'auto' | 'fixed';
  selectedProxy: string;
  proxies: ProxyStrategy[];
  notifications: boolean;
  autoStart: boolean;
  bridgeEnabled: boolean;
  bridgePort: number;
  bridgeToken: string;
  theme: 'dark' | 'light';
  accent: string;
  animations: boolean;
  particles: boolean;
  reduceTransparency: boolean;
  verifyChecksum: boolean;
}

export interface AppState {
  tasks: DownloadTask[];
  settings: Settings;
  version: string;
}

export interface FastDownloadApi {
  getState(): Promise<AppState>;
  addTask(url: string, options?: { filename?: string; source?: string }): Promise<DownloadTask>;
  pauseTask(id: string): Promise<boolean>;
  resumeTask(id: string): Promise<boolean>;
  cancelTask(id: string, deletePartial?: boolean): Promise<boolean>;
  removeTask(id: string, deleteFile?: boolean): Promise<boolean>;
  openTask(id: string): Promise<string>;
  showTask(id: string): Promise<boolean>;
  pauseAll(): Promise<void>;
  resumeAll(): Promise<void>;
  clearFinished(): Promise<void>;
  selectDirectory(): Promise<string>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  regenerateToken(): Promise<string>;
  testMirrors(url?: string): Promise<MirrorResult[]>;
  openExtension(): Promise<string>;
  openExternal(url: string): Promise<void>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
  onDownloadEvent(callback: (event: { type: 'task' | 'tasks'; payload: DownloadTask | DownloadTask[] }) => void): () => void;
  onMirrorTesting(callback: (event: { testing: boolean; results?: MirrorResult[]; error?: string }) => void): () => void;
  onSettings(callback: (settings: Settings) => void): () => void;
  onBridgeError(callback: (error: string) => void): () => void;
}

declare global {
  interface Window { fastdownload: FastDownloadApi }
}
