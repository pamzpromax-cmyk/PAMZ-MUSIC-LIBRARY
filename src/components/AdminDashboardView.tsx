import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CloudOff,
  Download,
  LayoutDashboard,
  Lock,
  Megaphone,
  Music,
  Palette,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import {
  saveEncryptedAdminVault,
  saveOfflineAdminUploadBlob,
  unlockEncryptedAdminVault,
} from '../services/offlineStorage.ts';
import type {
  AppSettings,
  OfflineAdminDraft,
  OfflineAdminUploadItem,
  UiConfiguration,
  UserRoleType,
} from '../types.ts';
import { AdminAnalyticsPanel } from './admin/AdminAnalyticsPanel.tsx';
import { AdminContentPanel } from './admin/AdminContentPanel.tsx';
import {
  AdminAdsPanel,
  AdminDownloadsPanel,
  AdminPagesPanel,
  AdminRightsAuditPanel,
  AdminSystemPanel,
  AdminUsersReportsPanel,
} from './admin/AdminOpsPanels.tsx';
import { AdminUiDesignerPanel } from './admin/AdminUiDesignerPanel.tsx';
import type {
  AdminOverviewPayload,
  AdminSection,
  DateRangePreset,
} from './admin/adminTypes.ts';

interface AdminDashboardViewProps {
  authToken: string;
  userRole: UserRoleType;
  userUid?: string;
  isOfflineMode?: boolean;
  offlineAdminDrafts?: OfflineAdminDraft[];
  onClose: () => void;
  onRefreshBootstrap: () => Promise<void>;
  onSyncNow?: () => Promise<void>;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  authToken,
  userRole,
  userUid = '',
  isOfflineMode = false,
  offlineAdminDrafts = [],
  onClose,
  onRefreshBootstrap,
  onSyncNow,
}) => {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [vaultDrafts, setVaultDrafts] = useState<OfflineAdminDraft[]>(offlineAdminDrafts);
  const [vaultUploads, setVaultUploads] = useState<OfflineAdminUploadItem[]>([]);

  // Date filter state for analytics
  const [range, setRange] = useState<DateRangePreset>('30d');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Draft UI Designer & System Settings
  const [draftUi, setDraftUi] = useState<UiConfiguration | null>(null);
  const [sysSettings, setSysSettings] = useState<AppSettings | null>(null);

  const toast = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const loadFromEncryptedVault = useCallback(async () => {
    if (!userUid) {
      setErrorMsg('Offline Admin Vault requires prior authenticated login on this device.');
      setLoading(false);
      return;
    }
    const vault = await unlockEncryptedAdminVault(userUid);
    if (!vault || !vault.overview) {
      setErrorMsg('Encrypted Offline Admin Vault unavailable or expired. Reconnect online once to authorize.');
      setLoading(false);
      return;
    }
    const data = vault.overview as AdminOverviewPayload;
    setOverview(data);
    setVaultDrafts(vault.drafts || []);
    setVaultUploads(vault.uploads || []);
    setLastSyncedAt(vault.savedAt ? new Date(vault.savedAt).toLocaleTimeString() : null);
    const pubUi = data.uiVersions.find((v) => v.status === 'published') || data.uiVersions[0];
    if (pubUi) setDraftUi({ ...pubUi });
    setSysSettings({ ...data.appSettings });
    setLoading(false);
  }, [userUid]);

  const loadOverview = useCallback(
    async (
      rangeArg: DateRangePreset = range,
      startArg: string = startDate,
      endArg: string = endDate,
      silent = false
    ) => {
      if (isOfflineMode) {
        await loadFromEncryptedVault();
        return;
      }
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({ range: rangeArg });
        if (rangeArg === 'custom' && startArg) params.set('startDate', startArg);
        if (rangeArg === 'custom' && endArg) params.set('endDate', endArg);

        const resp = await fetch(`/api/admin/overview?${params.toString()}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!resp.ok) {
          const errPayload = await resp.json().catch(() => ({}));
          throw new Error(errPayload.error || `Database returned status ${resp.status}.`);
        }
        const data = (await resp.json()) as AdminOverviewPayload;
        setOverview(data);
        setLastSyncedAt(new Date().toLocaleTimeString());
        if (!silent || !draftUi) {
          const pubUi = data.uiVersions.find((v) => v.status === 'published') || data.uiVersions[0];
          if (pubUi) setDraftUi((prev) => (prev && silent ? prev : { ...pubUi }));
        }
        if (!silent || !sysSettings) {
          setSysSettings((prev) => (prev && silent ? prev : { ...data.appSettings }));
        }
        if (userUid) {
          const existing = await unlockEncryptedAdminVault(userUid);
          setVaultDrafts(existing?.drafts || []);
          setVaultUploads(existing?.uploads || []);
          await saveEncryptedAdminVault({
            userUid,
            userEmail: existing?.userEmail || '',
            role: userRole,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            overview: data,
            drafts: existing?.drafts || [],
            uploads: existing?.uploads || [],
            savedAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        if (!navigator.onLine) {
          await loadFromEncryptedVault();
          return;
        }
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach CMS database.');
      } finally {
        setLoading(false);
      }
    },
    [authToken, draftUi, endDate, isOfflineMode, loadFromEncryptedVault, range, startDate, sysSettings, userRole, userUid]
  );

  useEffect(() => {
    loadOverview(range, startDate, endDate, false);
  }, [authToken, isOfflineMode, range, startDate, endDate]);

  useEffect(() => {
    if (!autoRefresh || isOfflineMode) return;
    const id = window.setInterval(() => {
      loadOverview(range, startDate, endDate, true);
    }, 15000);
    return () => window.clearInterval(id);
  }, [autoRefresh, isOfflineMode, range, startDate, endDate, loadOverview]);

  const handleSaveOfflineDraft = async (
    draft: OfflineAdminDraft,
    pendingFiles: { id: string; file: File; targetField: 'media' | 'artwork' }[] = []
  ) => {
    if (!userUid) return;
    const vault = await unlockEncryptedAdminVault(userUid);
    if (!vault) return;

    const newUploads: OfflineAdminUploadItem[] = [];
    for (const pf of pendingFiles) {
      await saveOfflineAdminUploadBlob(pf.id, pf.file);
      newUploads.push({
        id: pf.id,
        filename: pf.file.name,
        mimeType: pf.file.type || 'application/octet-stream',
        sizeBytes: pf.file.size,
        targetField: pf.targetField,
        draftId: draft.id,
        status: 'waiting_for_internet',
        createdAt: new Date().toISOString(),
      });
    }

    const nextDrafts = [draft, ...(vault.drafts || [])];
    const nextUploads = [...newUploads, ...(vault.uploads || [])];
    await saveEncryptedAdminVault({
      ...vault,
      drafts: nextDrafts,
      uploads: nextUploads,
      savedAt: new Date().toISOString(),
    });
    setVaultDrafts(nextDrafts);
    setVaultUploads(nextUploads);
    await onRefreshBootstrap();
  };

  const handleSaveUi = async (action: 'draft' | 'publish') => {
    if (!draftUi || isOfflineMode) return;
    const resp = await fetch('/api/admin/ui-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ action, config: draftUi }),
    });
    if (resp.ok) {
      await loadOverview();
      await onRefreshBootstrap();
      toast(action === 'publish' ? 'UI Designer changes published live across clients.' : 'UI Designer draft saved.');
    } else {
      toast('Failed to save UI configuration.');
    }
  };

  const handleRestoreUi = async (restoreId: string) => {
    if (isOfflineMode) return;
    const resp = await fetch('/api/admin/ui-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ action: 'restore', restoreId }),
    });
    if (resp.ok) {
      await loadOverview();
      await onRefreshBootstrap();
      toast('Restored previous UI configuration version.');
    }
  };

  const handleSaveSystemSettings = async () => {
    if (!sysSettings || isOfflineMode) return;
    const resp = await fetch('/api/admin/app-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(sysSettings),
    });
    if (resp.ok) {
      await loadOverview();
      await onRefreshBootstrap();
      toast('Global system & download settings updated.');
    } else {
      toast('Unable to update global settings.');
    }
  };

  const handleDownloadBackup = async () => {
    if (isOfflineMode) return;
    const resp = await fetch('/api/admin/backup', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!resp.ok) return;
    const json = await resp.json();
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pamz-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreBackup = async (file: File) => {
    if (isOfflineMode) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const database = parsed?.database || parsed;
      const resp = await fetch('/api/admin/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ database }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Restore failed.');
      await loadOverview();
      await onRefreshBootstrap();
      toast(data.firestorePersisted
        ? `Restored ${data.restoredCollections} collections and migrated them to permanent Firestore storage.`
        : `Restored ${data.restoredCollections} collections locally. Firestore credentials are not configured yet.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const allNavItems: {
    id: AdminSection;
    label: string;
    Icon: React.ElementType;
    roles: UserRoleType[];
    allowOffline?: boolean;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, roles: ['admin', 'editor', 'moderator'], allowOffline: true },
    { id: 'ui', label: 'UI Designer', Icon: Palette, roles: ['admin'] },
    { id: 'content', label: 'Content Manager', Icon: Music, roles: ['admin', 'editor'], allowOffline: true },
    { id: 'pages', label: 'Page Manager', Icon: BookOpen, roles: ['admin'] },
    { id: 'downloads', label: 'Download Manager', Icon: Download, roles: ['admin'] },
    { id: 'ads', label: 'Advertising Manager', Icon: Megaphone, roles: ['admin'] },
    {
      id: 'users',
      label: userRole === 'moderator' ? 'Reports Queue' : 'Users, Roles & Reports',
      Icon: Users,
      roles: ['admin', 'moderator'],
    },
    { id: 'system', label: 'System Settings', Icon: Settings, roles: ['admin'] },
    { id: 'analytics', label: 'Rights & Audit', Icon: BarChart3, roles: ['admin'] },
  ];

  const navItems = allNavItems.filter(
    (item) => item.roles.includes(userRole) && (!isOfflineMode || item.allowOffline)
  );

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0B0F] text-[#F5F2EB] flex flex-col lg:flex-row overflow-hidden">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 bg-[#14141B] border-b lg:border-b-0 lg:border-r border-white/10 p-4 flex flex-col">
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <div>
            <h1 className="text-sm font-display font-bold text-[#D4AF37]">
              {userRole === 'admin'
                ? 'PAMZ SUPER ADMIN'
                : userRole === 'editor'
                  ? 'PAMZ EDITOR CMS'
                  : 'PAMZ MODERATOR'}
            </h1>
            <p className="text-[11px] text-slate-400">
              {isOfflineMode ? 'Encrypted Offline Vault Mode' : 'Live Database Control Panel'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Admin CMS"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="mt-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto no-scrollbar">
          {navItems.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 whitespace-nowrap shrink-0 transition-colors ${
                section === id ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="hidden lg:block mt-auto pt-4 border-t border-white/10 text-[11px] text-slate-400 space-y-1">
          <div className="flex items-center justify-between">
            <span>Auto-Sync (15s)</span>
            <input
              type="checkbox"
              disabled={isOfflineMode}
              checked={!isOfflineMode && autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-[#D4AF37]"
            />
          </div>
          {lastSyncedAt && <p className="font-mono-tabular text-[10px]">Last synced: {lastSyncedAt}</p>}
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-8 space-y-6">
        {/* Top Live Sync Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                isOfflineMode ? 'bg-amber-400' : errorMsg ? 'bg-red-400' : 'bg-emerald-400'
              }`}
              aria-hidden="true"
            />
            <span className="text-slate-300">
              {isOfflineMode
                ? 'OFFLINE ADMIN WORKSPACE — Working from Encrypted Vault'
                : errorMsg
                  ? 'Database sync interrupted'
                  : 'Connected to live production database'}
            </span>
            {lastSyncedAt && <span className="text-slate-500 font-mono-tabular">· {lastSyncedAt}</span>}
          </div>
          <div className="flex items-center gap-2">
            {!isOfflineMode && onSyncNow && vaultDrafts.some((d) => d.statusLabel !== 'UPLOAD COMPLETE') && (
              <button
                type="button"
                onClick={async () => {
                  await onSyncNow();
                  await loadOverview(range, startDate, endDate, false);
                }}
                className="min-h-[34px] px-3 rounded-lg bg-[#D4AF37] text-[#0B0B0F] font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Offline Drafts</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => loadOverview(range, startDate, endDate, false)}
              className="min-h-[34px] px-3 rounded-lg border border-white/15 hover:border-[#D4AF37] inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loading ? 'animate-spin' : ''}`} />
              <span>{isOfflineMode ? 'Reload Vault' : 'Refresh Data'}</span>
            </button>
          </div>
        </div>

        {/* Offline Admin Security Banner + Queued Drafts */}
        {(isOfflineMode || vaultDrafts.length > 0 || vaultUploads.length > 0) && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-300 font-semibold">
                {isOfflineMode ? <CloudOff className="w-4 h-4" /> : <Lock className="w-4 h-4 text-[#D4AF37]" />}
                <span>
                  {isOfflineMode
                    ? 'Offline Admin Mode Active: Content drafts save locally; role changes, publishing, and backups require live verification.'
                    : `Encrypted Admin Vault Queue (${vaultDrafts.length} drafts · ${vaultUploads.length} attachments)`}
                </span>
              </div>
            </div>
            {vaultDrafts.length > 0 && (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {vaultDrafts.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0B0B0F]/70 border border-white/10"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">
                        {d.title} ({d.collection})
                      </p>
                      {d.error && <p className="text-[11px] text-red-400">{d.error}</p>}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono-tabular text-[10px] font-semibold shrink-0 ${
                        d.statusLabel === 'UPLOAD COMPLETE'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : d.statusLabel === 'SYNC FAILED'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {d.statusLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {notice && (
          <div className="rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 px-4 py-3 text-xs font-semibold text-[#F6E29B]">
            {notice}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 text-red-200">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{errorMsg}</span>
            </span>
            <button
              type="button"
              onClick={() => loadOverview(range, startDate, endDate, false)}
              className="px-3 py-1 rounded-lg bg-red-500 text-white font-semibold"
            >
              Retry Connection
            </button>
          </div>
        )}

        {loading && !overview ? (
          <div className="py-16 text-center text-sm text-slate-400">
            Loading Admin database records…
          </div>
        ) : !overview ? (
          <div className="py-16 text-center text-sm text-red-300">
            Unable to load Admin CMS data. Check server connection and retry.
          </div>
        ) : (
          <>
            {section === 'dashboard' && (
              <AdminAnalyticsPanel
                overview={overview}
                range={range}
                startDate={startDate}
                endDate={endDate}
                onChangeFilter={(nextRange, nextStart = '', nextEnd = '') => {
                  setRange(nextRange);
                  setStartDate(nextStart);
                  setEndDate(nextEnd);
                }}
              />
            )}

            {section === 'ui' && draftUi && !isOfflineMode && (
              <AdminUiDesignerPanel
                authToken={authToken}
                draftUi={draftUi}
                setDraftUi={setDraftUi}
                uiVersions={overview.uiVersions}
                banners={overview.allCatalog.banners}
                onSaveUi={handleSaveUi}
                onRestoreUi={handleRestoreUi}
                onRefresh={() => loadOverview(range, startDate, endDate, false)}
                onToast={toast}
              />
            )}

            {section === 'content' && (
              <AdminContentPanel
                authToken={authToken}
                userRole={userRole}
                userUid={userUid}
                overview={overview}
                isOfflineMode={isOfflineMode}
                onSaveOfflineDraft={handleSaveOfflineDraft}
                onRefresh={async () => {
                  await loadOverview(range, startDate, endDate, false);
                  await onRefreshBootstrap();
                }}
                onToast={toast}
              />
            )}

            {section === 'pages' && !isOfflineMode && (
              <AdminPagesPanel
                authToken={authToken}
                pages={overview.allCatalog.pages}
                onRefresh={async () => {
                  await loadOverview(range, startDate, endDate, false);
                  await onRefreshBootstrap();
                }}
                onToast={toast}
              />
            )}

            {section === 'downloads' && sysSettings && !isOfflineMode && (
              <AdminDownloadsPanel
                authToken={authToken}
                overview={overview}
                sysSettings={sysSettings}
                setSysSettings={setSysSettings}
                onSavePolicy={handleSaveSystemSettings}
                onRefresh={async () => {
                  await loadOverview(range, startDate, endDate, false);
                  await onRefreshBootstrap();
                }}
                onToast={toast}
              />
            )}

            {section === 'ads' && !isOfflineMode && (
              <AdminAdsPanel
                authToken={authToken}
                ads={overview.allCatalog.ads}
                adSettings={overview.adSettings}
                onRefresh={async () => {
                  await loadOverview(range, startDate, endDate, false);
                  await onRefreshBootstrap();
                }}
                onToast={toast}
              />
            )}

            {section === 'users' && !isOfflineMode && (
              <AdminUsersReportsPanel
                authToken={authToken}
                userRole={userRole}
                overview={overview}
                onRefresh={() => loadOverview(range, startDate, endDate, false)}
                onToast={toast}
              />
            )}

            {section === 'system' && sysSettings && !isOfflineMode && (
              <AdminSystemPanel
                sysSettings={sysSettings}
                setSysSettings={setSysSettings}
                onSaveSettings={handleSaveSystemSettings}
                onDownloadBackup={handleDownloadBackup}
                onRestoreBackup={handleRestoreBackup}
              />
            )}

            {section === 'analytics' && !isOfflineMode && (
              <AdminRightsAuditPanel
                authToken={authToken}
                overview={overview}
                onRefresh={async () => {
                  await loadOverview(range, startDate, endDate, false);
                  await onRefreshBootstrap();
                }}
                onToast={toast}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
};
