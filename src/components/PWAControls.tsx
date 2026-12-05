import React, { useState } from 'react';
import { Cloud, CloudOff, Download, RefreshCw, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';
import type { OperatingMode, SyncStatusLabel } from '../types.ts';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold hover:bg-[#E5C158] transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-4 h-4" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold hover:bg-[#D4AF37]/10 transition-colors whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-4 h-4" />
          <span>{compact ? 'Install' : 'Install on iOS'}</span>
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#14141B] border border-black/10 dark:border-white/10 p-6 shadow-2xl">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                Install PAMZ on iPhone or iPad
              </h3>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                1. Tap the <strong>Share</strong> button in your Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold hover:bg-[#E5C158] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface OfflineIndicatorProps {
  operatingMode?: OperatingMode;
  statusLabel?: SyncStatusLabel;
  onOpenOfflineCenter?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  operatingMode = 'automatic',
  statusLabel,
  onOpenOfflineCenter,
}) => {
  const isOnline = useOnlineStatus();
  const effectiveOffline = operatingMode === 'offline' || !isOnline;

  if (!effectiveOffline && statusLabel !== 'SYNCHRONIZING' && statusLabel !== 'SYNC FAILED') {
    return null;
  }

  const labelText =
    statusLabel === 'SYNCHRONIZING'
      ? 'SYNCHRONIZING — Updating PAMZ Hybrid Vault'
      : statusLabel === 'SYNC FAILED'
        ? 'SYNC FAILED — Tap to inspect Sync Queue'
        : operatingMode === 'offline'
          ? 'OFFLINE MODE — Playing downloaded & cached media'
          : 'WAITING FOR INTERNET — Offline Vault Active';

  const colorClass =
    statusLabel === 'SYNCHRONIZING'
      ? 'bg-sky-600'
      : statusLabel === 'SYNC FAILED'
        ? 'bg-red-600'
        : 'bg-amber-600';

  const Icon =
    statusLabel === 'SYNCHRONIZING'
      ? RefreshCw
      : operatingMode === 'offline'
        ? CloudOff
        : isOnline
          ? Cloud
          : WifiOff;

  return (
    <button
      type="button"
      onClick={onOpenOfflineCenter}
      className={`fixed top-16 right-4 z-40 flex items-center gap-2 rounded-xl ${colorClass} text-white px-3.5 py-2 text-xs font-semibold shadow-lg hover:opacity-95`}
    >
      <Icon className={`w-3.5 h-3.5 shrink-0 ${statusLabel === 'SYNCHRONIZING' ? 'animate-spin' : ''}`} />
      <span>{labelText}</span>
    </button>
  );
};
