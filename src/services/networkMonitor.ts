import type { DownloadNetworkPreference, NetworkUsageStats } from '../types.ts';
import { loadNetworkUsageStats, saveNetworkUsageStats } from './offlineStorage.ts';

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

function emptyStats(): NetworkUsageStats {
  return {
    dailyDate: getTodayKey(),
    monthlyKey: getMonthKey(),
    dailyDownloadedBytes: 0,
    dailyUploadedBytes: 0,
    monthlyDownloadedBytes: 0,
    monthlyUploadedBytes: 0,
    totalDownloadedBytes: 0,
    totalUploadedBytes: 0,
    updatedAt: new Date().toISOString(),
  };
}

let inMemoryStats: NetworkUsageStats | null = null;
let initPromise: Promise<NetworkUsageStats> | null = null;

function rollPeriodCounters(stats: NetworkUsageStats): NetworkUsageStats {
  const today = getTodayKey();
  const month = getMonthKey();
  const next = { ...stats };
  if (next.dailyDate !== today) {
    next.dailyDate = today;
    next.dailyDownloadedBytes = 0;
    next.dailyUploadedBytes = 0;
  }
  if (next.monthlyKey !== month) {
    next.monthlyKey = month;
    next.monthlyDownloadedBytes = 0;
    next.monthlyUploadedBytes = 0;
  }
  return next;
}

export function getCachedNetworkUsageStats(): NetworkUsageStats {
  if (!inMemoryStats) {
    inMemoryStats = emptyStats();
  }
  return rollPeriodCounters(inMemoryStats);
}

export async function getNetworkUsageStats(): Promise<NetworkUsageStats> {
  if (inMemoryStats) return rollPeriodCounters(inMemoryStats);
  if (!initPromise) {
    initPromise = loadNetworkUsageStats().then((stored) => {
      inMemoryStats = rollPeriodCounters(stored || emptyStats());
      return inMemoryStats;
    });
  }
  return initPromise;
}

export async function recordNetworkBytes(direction: 'download' | 'upload', bytes: number): Promise<NetworkUsageStats> {
  const cleanBytes = Math.max(0, Math.round(bytes));
  const current = rollPeriodCounters(await getNetworkUsageStats());
  if (cleanBytes > 0) {
    if (direction === 'download') {
      current.dailyDownloadedBytes += cleanBytes;
      current.monthlyDownloadedBytes += cleanBytes;
      current.totalDownloadedBytes += cleanBytes;
    } else {
      current.dailyUploadedBytes += cleanBytes;
      current.monthlyUploadedBytes += cleanBytes;
      current.totalUploadedBytes += cleanBytes;
    }
    current.updatedAt = new Date().toISOString();
    inMemoryStats = current;
    await saveNetworkUsageStats(current);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pamz:network-usage', { detail: current }));
    }
  }
  return current;
}

export async function resetNetworkUsageCounters(): Promise<NetworkUsageStats> {
  const reset = emptyStats();
  inMemoryStats = reset;
  await saveNetworkUsageStats(reset);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pamz:network-usage', { detail: reset }));
  }
  return reset;
}

export const resetNetworkUsageStats = resetNetworkUsageCounters;

export function subscribeNetworkUsage(cb: (stats: NetworkUsageStats) => void): () => void {
  let active = true;
  void getNetworkUsageStats().then((stats) => {
    if (active) cb(stats);
  });
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<NetworkUsageStats>;
    if (active && custom.detail) cb(custom.detail);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pamz:network-usage', handler);
  }
  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pamz:network-usage', handler);
    }
  };
}

export type ConnectionTransport = 'wifi' | 'cellular' | 'offline' | 'unknown';

export function detectConnectionTransport(): ConnectionTransport {
  if (typeof navigator === 'undefined') return 'unknown';
  if (!navigator.onLine) return 'offline';
  const conn = (navigator as unknown as { connection?: { type?: string; effectiveType?: string; saveData?: boolean } }).connection;
  if (!conn) return 'unknown';
  const t = (conn.type || '').toLowerCase();
  if (t === 'wifi' || t === 'ethernet') return 'wifi';
  if (t === 'cellular' || t === 'wimax') return 'cellular';
  return 'unknown';
}

export interface DownloadNetworkEvaluation {
  allowed: boolean;
  requiresCellularWarning: boolean;
  transport: ConnectionTransport;
  reason?: string;
}

const MOBILE_WARNING_THRESHOLD_BYTES = 5 * 1024 * 1024; // 5 MB

export function evaluateDownloadNetwork(
  preference: DownloadNetworkPreference,
  estimatedBytes = 0
): DownloadNetworkEvaluation {
  const transport = detectConnectionTransport();
  if (transport === 'offline') {
    return {
      allowed: false,
      requiresCellularWarning: false,
      transport,
      reason: 'No internet connection. Download queued as WAITING FOR INTERNET.',
    };
  }
  if (preference === 'wifi_only' && transport === 'cellular') {
    return {
      allowed: false,
      requiresCellularWarning: false,
      transport,
      reason: 'Paused because Download Network is set to Wi-Fi only.',
    };
  }
  if (preference === 'mobile_only' && transport === 'wifi') {
    return {
      allowed: false,
      requiresCellularWarning: false,
      transport,
      reason: 'Paused because Download Network is set to Mobile data only.',
    };
  }
  const requiresCellularWarning =
    transport === 'cellular' && estimatedBytes >= MOBILE_WARNING_THRESHOLD_BYTES;
  return {
    allowed: true,
    requiresCellularWarning,
    transport,
  };
}

export function formatDataBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const formatBytes = formatDataBytes;
