import React, { useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Download,
  Edit3,
  Eye,
  Megaphone,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AdSettings,
  AdvertisementItem,
  AppPage,
  AppSettings,
  ContentRight,
  UserAccount,
  UserRoleType,
} from '../../types.ts';
import {
  type AdminDownloadRecord,
  type AdminOverviewPayload,
  downloadCsvFile,
  formatBytes,
} from './adminTypes.ts';

/* 1. PAGE MANAGER */
export const AdminPagesPanel: React.FC<{
  authToken: string;
  pages: AppPage[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}> = ({ authToken, pages, onRefresh, onToast }) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [icon, setIcon] = useState('FileText');
  const [customBody, setCustomBody] = useState('');
  const [sectionsText, setSectionsText] = useState('featured_music, latest_movies');
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [previewPage, setPreviewPage] = useState<AppPage | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sorted = [...pages].sort((a, b) => a.sortOrder - b.sortOrder);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setSlug('');
    setIcon('FileText');
    setCustomBody('');
    setSectionsText('featured_music, latest_movies');
    setStatus('published');
  };

  const handleSavePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !slug.trim()) return;
    const sections = sectionsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const existing = sorted.find((p) => p.id === editingId);
    const resp = await fetch('/api/admin/content/app_pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        id: editingId || undefined,
        title: title.trim(),
        slug: slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
        icon,
        customBody: customBody.trim(),
        sections,
        visible: existing ? existing.visible : true,
        sortOrder: existing ? existing.sortOrder : sorted.length + 1,
        status,
      }),
    });
    if (resp.ok) {
      resetForm();
      await onRefresh();
      onToast(editingId ? 'Page updated.' : 'New page created.');
    }
  };

  const handleMoveOrder = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sorted.length) return;
    const a = sorted[idx];
    const b = sorted[target];
    await Promise.all([
      fetch('/api/admin/content/app_pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ ...a, sortOrder: b.sortOrder }),
      }),
      fetch('/api/admin/content/app_pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ ...b, sortOrder: a.sortOrder }),
      }),
    ]);
    await onRefresh();
    onToast('Reordered navigation pages.');
  };

  const coreSlugs = new Set(['home', 'music', 'movies', 'library', 'downloads', 'profile']);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold">Page &amp; Navigation Manager</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Create pages, edit titles/icons/content/sections, reorder navigation links, toggle draft/published, or preview before publishing.
        </p>
      </div>

      <form onSubmit={handleSavePage} className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Page Title"
            className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          />
          <input
            type="text"
            required
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="slug (e.g. events)"
            disabled={Boolean(editingId && coreSlugs.has(slug))}
            className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs disabled:opacity-60"
          />
          <select
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
            className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          >
            {['Home', 'Music', 'Film', 'BookOpen', 'Download', 'User', 'Sparkles', 'Radio', 'FileText'].map((ic) => (
              <option key={ic} value={ic}>
                Icon: {ic}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
            className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          >
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>
        </div>

        <input
          type="text"
          value={sectionsText}
          onChange={(e) => setSectionsText(e.target.value)}
          placeholder="Sections comma-separated (e.g. spotlight, featured_music, editorial_notes)"
          className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
        />
        <textarea
          rows={2}
          value={customBody}
          onChange={(e) => setCustomBody(e.target.value)}
          placeholder="Custom page body copy…"
          className="w-full rounded-xl bg-[#0B0B0F] border border-white/15 p-3 text-xs"
        />

        <div className="flex justify-end gap-2">
          {editingId && (
            <button type="button" onClick={resetForm} className="min-h-[38px] px-4 rounded-xl border border-white/15 text-xs">
              Cancel
            </button>
          )}
          <button type="submit" className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1">
            <Plus className="w-4 h-4" />
            <span>{editingId ? 'Save Page' : 'Create Page'}</span>
          </button>
        </div>
      </form>

      <div className="rounded-2xl bg-[#14141B] border border-white/10 divide-y divide-white/10">
        {sorted.map((p, idx) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {p.title}{' '}
                <span className="text-[11px] font-mono-tabular text-[#D4AF37]">({p.status})</span>
              </p>
              <p className="text-slate-400">
                /{p.slug} · Icon: {p.icon} · Order #{p.sortOrder} · {p.visible ? 'Visible in Nav' : 'Hidden'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => handleMoveOrder(idx, -1)} className="p-1.5 rounded-lg border border-white/10 hover:border-[#D4AF37]" aria-label="Move up">
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => handleMoveOrder(idx, 1)} className="p-1.5 rounded-lg border border-white/10 hover:border-[#D4AF37]" aria-label="Move down">
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewPage(p)}
                className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-[#D4AF37] inline-flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(p.id);
                  setTitle(p.title);
                  setSlug(p.slug);
                  setIcon(p.icon);
                  setCustomBody(p.customBody || '');
                  setSectionsText((p.sections || []).join(', '));
                  setStatus(p.status);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-[#D4AF37]"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={async () => {
                  await fetch('/api/admin/content/app_pages', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                    body: JSON.stringify({ ...p, visible: !p.visible }),
                  });
                  await onRefresh();
                }}
                className="px-2.5 py-1.5 rounded-lg border border-white/15"
              >
                {p.visible ? 'Hide' : 'Show'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await fetch('/api/admin/content/app_pages', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                    body: JSON.stringify({ ...p, status: p.status === 'published' ? 'draft' : 'published' }),
                  });
                  await onRefresh();
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/40 text-[#D4AF37]"
              >
                {p.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              {!coreSlugs.has(p.slug) && (
                confirmDeleteId === p.id ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/admin/content/app_pages/${p.id}`, {
                        method: 'DELETE',
                        headers: { Authorization: `Bearer ${authToken}` },
                      });
                      setConfirmDeleteId(null);
                      await onRefresh();
                      onToast(`Deleted page ${p.title}.`);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-red-500 text-white font-semibold"
                  >
                    Confirm Delete
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(p.id)}
                    className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                    aria-label={`Delete ${p.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )
              )}
            </div>
          </div>
        ))}
      </div>

      {previewPage && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#14141B] border border-[#D4AF37]/40 p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#D4AF37]">Page Preview · /{previewPage.slug}</span>
              <button type="button" onClick={() => setPreviewPage(null)} className="p-1.5 hover:bg-white/10 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <h3 className="text-xl font-display font-bold">{previewPage.title}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {previewPage.customBody || `Curated "${previewPage.title}" channel managed in PAMZ Page Manager.`}
            </p>
            {previewPage.sections && previewPage.sections.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-2">
                {previewPage.sections.map((s) => (
                  <span key={s} className="px-2 py-1 rounded-md bg-[#0B0B0F] border border-white/10 text-[11px] text-[#D4AF37]">
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* 2. DOWNLOAD MANAGER */
export const AdminDownloadsPanel: React.FC<{
  authToken: string;
  overview: AdminOverviewPayload;
  sysSettings: AppSettings;
  setSysSettings: React.Dispatch<React.SetStateAction<AppSettings | null>>;
  onSavePolicy: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}> = ({ authToken, overview, sysSettings, setSysSettings, onSavePolicy, onRefresh, onToast }) => {
  const [dlFilter, setDlFilter] = useState<'all' | 'completed' | 'failed' | 'downloading' | 'paused' | 'cancelled'>('all');
  const [dlSearch, setDlSearch] = useState('');

  const filteredDownloads = overview.downloadsList.filter((d) => {
    if (dlFilter !== 'all' && d.status !== dlFilter) return false;
    const q = dlSearch.trim().toLowerCase();
    if (!q) return true;
    return `${d.title} ${d.userEmail} ${d.userDisplayName} ${d.mediaType}`.toLowerCase().includes(q);
  });

  const handleToggleItemDownloadPermission = async (rec: AdminDownloadRecord) => {
    const colMap: Record<AdminDownloadRecord['mediaType'], string> = {
      song: 'songs',
      movie: 'movies',
      video: 'videos',
      episode: 'episodes',
      book: 'books',
      audiobook: 'audiobooks',
      podcast_episode: 'podcast_episodes',
    };
    const col = colMap[rec.mediaType];
    const resp = await fetch(`/api/admin/content/${col}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ id: rec.mediaId, downloadAllowed: !rec.downloadAllowed }),
    });
    if (resp.ok) {
      await onRefresh();
      onToast(`${!rec.downloadAllowed ? 'Enabled' : 'Disabled'} downloads for ${rec.title}.`);
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-display font-bold">Download Activity &amp; Policy Manager</h2>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Total Downloads (Range)</p>
          <p className="text-2xl font-mono-tabular font-bold text-[#D4AF37] mt-1">{overview.stats.totalDownloads}</p>
        </div>
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Completed Verified</p>
          <p className="text-2xl font-mono-tabular font-bold text-emerald-400 mt-1">{overview.stats.completedDownloads}</p>
        </div>
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Failed / Interrupted</p>
          <p className="text-2xl font-mono-tabular font-bold text-red-400 mt-1">{overview.stats.failedDownloads}</p>
        </div>
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Delivered Offline Volume</p>
          <p className="text-2xl font-mono-tabular font-bold text-[#D4AF37] mt-1">{formatBytes(overview.stats.totalDownloadedBytes)}</p>
        </div>
      </div>

      {/* Global Download Policy */}
      <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
        <h3 className="text-sm font-semibold text-[#D4AF37]">Global Download Permissions &amp; Limits</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <label className="flex items-center justify-between min-h-[42px] px-3 rounded-xl bg-[#0B0B0F] border border-white/15 text-xs">
            <span>Enable Worldwide Downloads</span>
            <input
              type="checkbox"
              checked={sysSettings.downloadsEnabled}
              onChange={(e) => setSysSettings({ ...sysSettings, downloadsEnabled: e.target.checked })}
              className="accent-[#D4AF37]"
            />
          </label>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Max Downloads Per User</label>
            <input
              type="number"
              min={1}
              value={sysSettings.maxDownloadLimitPerUser}
              onChange={(e) => setSysSettings({ ...sysSettings, maxDownloadLimitPerUser: Number(e.target.value) })}
              className="w-full min-h-[42px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Offline Expiration (Days)</label>
            <input
              type="number"
              min={1}
              value={sysSettings.downloadExpirationDays}
              onChange={(e) => setSysSettings({ ...sysSettings, downloadExpirationDays: Number(e.target.value) })}
              className="w-full min-h-[42px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs font-mono-tabular"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onSavePolicy}
          className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
        >
          Save Download Policies
        </button>
      </div>

      {/* Real Database Download Records */}
      <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#D4AF37]">
            Verified Download Records ({filteredDownloads.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={dlSearch}
              onChange={(e) => setDlSearch(e.target.value)}
              placeholder="Search user or title…"
              className="min-h-[36px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
            />
            <select
              value={dlFilter}
              onChange={(e) => setDlFilter(e.target.value as typeof dlFilter)}
              className="min-h-[36px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="downloading">Downloading</option>
              <option value="paused">Paused</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {filteredDownloads.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            No download records found in the database yet.
          </p>
        ) : (
          <div className="divide-y divide-white/10 text-xs">
            {filteredDownloads.map((rec) => (
              <div key={rec.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate">
                    {rec.title}{' '}
                    <span className="text-[11px] font-mono-tabular text-slate-400">({rec.mediaType} · {rec.quality})</span>
                  </p>
                  <p className="text-slate-400 mt-0.5">
                    {rec.userDisplayName} ({rec.userEmail}) · {formatBytes(rec.sizeBytes)} · {new Date(rec.createdAt).toLocaleString()}
                  </p>
                  {rec.failureReason && (
                    <p className="text-red-400 text-[11px] mt-0.5">Failure: {rec.failureReason}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-lg font-semibold capitalize ${
                      rec.status === 'completed'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : rec.status === 'failed'
                          ? 'bg-red-500/15 text-red-400'
                          : 'bg-[#D4AF37]/15 text-[#D4AF37]'
                    }`}
                  >
                    {rec.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleItemDownloadPermission(rec)}
                    className="px-2.5 py-1 rounded-lg border border-white/15 hover:border-[#D4AF37]"
                  >
                    {rec.downloadAllowed ? 'Disable Item DL' : 'Enable Item DL'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* 3. ADVERTISING MANAGER */
export const AdminAdsPanel: React.FC<{
  authToken: string;
  ads: AdvertisementItem[];
  adSettings?: AdSettings;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}> = ({ authToken, ads, adSettings, onRefresh, onToast }) => {
  const [settingsDraft, setSettingsDraft] = useState<AdSettings>(
    adSettings || {
      id: 'ad_global',
      provider: 'google_admob',
      mode: 'test',
      androidAppId: 'ca-app-pub-3940256099942544~3347511713',
      windowsAdTag: 'pamz-win-test-placement',
      personalizedAdsConsentRequired: true,
      gdprApplies: true,
      ccpaOptOutEnabled: true,
      childDirectedTreatment: false,
      consentBannerText: '',
      updatedAt: '',
    }
  );
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adTitle, setAdTitle] = useState('');
  const [adBody, setAdBody] = useState('');
  const [adCta, setAdCta] = useState('Learn More');
  const [adUnitId, setAdUnitId] = useState('');
  const [adPlacement, setAdPlacement] = useState('home_mid_feed');
  const [adFormat, setAdFormat] = useState<AdvertisementItem['format']>('banner');
  const [adFreqCap, setAdFreqCap] = useState(4);
  const [confirmDeleteAdId, setConfirmDeleteAdId] = useState<string | null>(null);

  const totalImps = ads.reduce((s, a) => s + (a.impressions || 0), 0);
  const totalClicks = ads.reduce((s, a) => s + (a.clicks || 0), 0);

  const handleSaveAdSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await fetch('/api/admin/ad-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(settingsDraft),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      onToast(data.error || 'Unable to save ad provider settings.');
      return;
    }
    await onRefresh();
    onToast('Advertising provider & privacy consent settings saved.');
  };

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adTitle.trim() || !adUnitId.trim()) return;
    const resp = await fetch('/api/admin/content/advertisements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        id: editingAdId || undefined,
        title: adTitle.trim(),
        body: adBody.trim() || 'Non-intrusive sponsored placement keeping PAMZ free worldwide.',
        ctaLabel: adCta.trim() || 'Explore',
        adUnitId: adUnitId.trim(),
        placement: adPlacement,
        format: adFormat,
        frequencyCap: Math.max(1, Number(adFreqCap) || 3),
        enabled: true,
        status: 'published',
      }),
    });
    if (resp.ok) {
      setEditingAdId(null);
      setAdTitle('');
      setAdBody('');
      setAdUnitId('');
      await onRefresh();
      onToast(editingAdId ? 'Ad campaign updated.' : 'Ad campaign published.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold">Advertising, Placements &amp; Consent Manager</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Real impression &amp; click metrics only. Revenue displays only verified provider-reported amounts (never fabricated estimates).
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadCsvFile(
              `pamz-ad-performance-${new Date().toISOString().slice(0, 10)}.csv`,
              ['ID', 'Title', 'Format', 'Placement', 'Ad Unit ID', 'Enabled', 'Impressions', 'Clicks', 'CTR %', 'Verified Revenue USD'],
              ads.map((a) => [
                a.id,
                a.title,
                a.format,
                a.placement,
                a.adUnitId,
                a.enabled,
                a.impressions,
                a.clicks,
                a.impressions > 0 ? ((a.clicks / a.impressions) * 100).toFixed(2) : '0.00',
                a.providerRevenueUsd ?? 'Not supplied',
              ])
            )
          }
          className="min-h-[38px] px-3.5 rounded-xl border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Ad Report</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Active Campaigns</p>
          <p className="text-2xl font-mono-tabular font-bold text-[#D4AF37] mt-1">
            {ads.filter((a) => a.enabled).length} / {ads.length}
          </p>
        </div>
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Verified Impressions</p>
          <p className="text-2xl font-mono-tabular font-bold text-[#D4AF37] mt-1">{totalImps.toLocaleString()}</p>
        </div>
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Verified Clicks</p>
          <p className="text-2xl font-mono-tabular font-bold text-[#D4AF37] mt-1">{totalClicks.toLocaleString()}</p>
        </div>
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4">
          <p className="text-xs text-slate-400">Overall CTR</p>
          <p className="text-2xl font-mono-tabular font-bold text-[#D4AF37] mt-1">
            {totalImps > 0 ? `${((totalClicks / totalImps) * 100).toFixed(2)}%` : '0.00%'}
          </p>
        </div>
      </div>

      {/* Provider & Privacy Consent Config */}
      <form onSubmit={handleSaveAdSettings} className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
        <h3 className="text-sm font-semibold text-[#D4AF37] inline-flex items-center gap-2">
          <Megaphone className="w-4 h-4" />
          <span>Provider Mode, App IDs &amp; Consent Settings</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Ad Provider</label>
            <select
              value={settingsDraft.provider}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, provider: e.target.value as AdSettings['provider'] })}
              className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5"
            >
              <option value="google_admob">Google AdMob</option>
              <option value="custom_direct">Direct Sponsor Slots</option>
              <option value="disabled">Disabled Globally</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Environment Mode</label>
            <select
              value={settingsDraft.mode}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, mode: e.target.value as AdSettings['mode'] })}
              className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5"
            >
              <option value="test">Test Mode (Sample Units)</option>
              <option value="production">Production Live Ads</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Android AdMob App ID</label>
            <input
              type="text"
              value={settingsDraft.androidAppId}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, androidAppId: e.target.value })}
              className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Windows Ad Placement Tag</label>
            <input
              type="text"
              value={settingsDraft.windowsAdTag}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, windowsAdTag: e.target.value })}
              className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 font-mono-tabular"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-xs">
          {[
            { key: 'personalizedAdsConsentRequired', label: 'Require Ad Personalization Consent' },
            { key: 'gdprApplies', label: 'GDPR Compliance Active' },
            { key: 'ccpaOptOutEnabled', label: 'CCPA Opt-Out Enabled' },
            { key: 'childDirectedTreatment', label: 'COPPA Child-Directed Tagging' },
          ].map((item) => (
            <label key={item.key} className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean((settingsDraft as any)[item.key])}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, [item.key]: e.target.checked })}
                className="accent-[#D4AF37]"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <input
            type="text"
            value={settingsDraft.consentBannerText}
            onChange={(e) => setSettingsDraft({ ...settingsDraft, consentBannerText: e.target.value })}
            placeholder="Consent notice copy"
            className="flex-1 min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          />
          <button type="submit" className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold">
            Save Ad Settings
          </button>
        </div>
      </form>

      {/* Create / Edit Campaign */}
      <form onSubmit={handleSaveCampaign} className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[#D4AF37]">
          {editingAdId ? 'Edit Ad Placement' : 'Create Ad Placement / Campaign'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input
            type="text"
            required
            value={adTitle}
            onChange={(e) => setAdTitle(e.target.value)}
            placeholder="Campaign / Ad Title"
            className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3"
          />
          <input
            type="text"
            required
            value={adUnitId}
            onChange={(e) => setAdUnitId(e.target.value)}
            placeholder="Ad Unit ID (e.g. ca-app-pub-...)"
            className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 font-mono-tabular"
          />
          <input
            type="text"
            value={adCta}
            onChange={(e) => setAdCta(e.target.value)}
            placeholder="CTA Button Label"
            className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3"
          />
          <select
            value={adFormat}
            onChange={(e) => setAdFormat(e.target.value as AdvertisementItem['format'])}
            className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5"
          >
            <option value="banner">Banner</option>
            <option value="native">Native Feed</option>
            <option value="interstitial">Interstitial</option>
            <option value="rewarded">Rewarded</option>
          </select>
          <select
            value={adPlacement}
            onChange={(e) => setAdPlacement(e.target.value)}
            className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5"
          >
            <option value="home_mid_feed">Home Mid-Feed</option>
            <option value="library_feed">Library Feed</option>
            <option value="download_boost">Download Boost</option>
            <option value="movies_pre_roll">Movies Pre-Roll</option>
          </select>
          <input
            type="number"
            min={1}
            value={adFreqCap}
            onChange={(e) => setAdFreqCap(Number(e.target.value))}
            placeholder="Frequency Cap"
            className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 font-mono-tabular"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={adBody}
            onChange={(e) => setAdBody(e.target.value)}
            placeholder="Sponsored copy text"
            className="flex-1 min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          />
          {editingAdId && (
            <button
              type="button"
              onClick={() => {
                setEditingAdId(null);
                setAdTitle('');
                setAdBody('');
                setAdUnitId('');
              }}
              className="min-h-[38px] px-3 rounded-xl border border-white/15 text-xs"
            >
              Cancel
            </button>
          )}
          <button type="submit" className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold">
            {editingAdId ? 'Update Placement' : 'Publish Placement'}
          </button>
        </div>
      </form>

      {/* Campaigns List */}
      <div className="rounded-2xl bg-[#14141B] border border-white/10 divide-y divide-white/10">
        {ads.map((ad) => {
          const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : '0.00';
          return (
            <div key={ad.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{ad.title}</p>
                <p className="text-slate-400 font-mono-tabular mt-0.5">
                  {ad.format.toUpperCase()} · {ad.placement} · {ad.adUnitId} · {ad.impressions} imp / {ad.clicks} clicks ({ctr}% CTR)
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Revenue: {ad.providerRevenueUsd != null ? `$${ad.providerRevenueUsd.toFixed(2)} USD` : ad.revenueSource || 'Not reported in test mode'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingAdId(ad.id);
                    setAdTitle(ad.title);
                    setAdBody(ad.body);
                    setAdCta(ad.ctaLabel);
                    setAdUnitId(ad.adUnitId);
                    setAdPlacement(ad.placement);
                    setAdFormat(ad.format);
                    setAdFreqCap(ad.frequencyCap);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-[#D4AF37]"
                >
                  <Edit3 className="w-3.5 h-3.5 inline mr-1" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch('/api/admin/content/advertisements', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                      body: JSON.stringify({ ...ad, enabled: !ad.enabled }),
                    });
                    await onRefresh();
                  }}
                  className={`min-h-[34px] px-3 rounded-lg font-semibold ${
                    ad.enabled ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'border border-white/15 text-slate-400'
                  }`}
                >
                  {ad.enabled ? 'Enabled' : 'Disabled'}
                </button>
                {confirmDeleteAdId === ad.id ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/admin/content/advertisements/${ad.id}`, {
                        method: 'DELETE',
                        headers: { Authorization: `Bearer ${authToken}` },
                      });
                      setConfirmDeleteAdId(null);
                      await onRefresh();
                      onToast('Deleted ad placement.');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-red-500 text-white font-semibold"
                  >
                    Confirm
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAdId(ad.id)}
                    className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                    aria-label={`Delete ad ${ad.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* 4. USERS, RBAC & REPORTS PANEL */
export const AdminUsersReportsPanel: React.FC<{
  authToken: string;
  userRole: UserRoleType;
  overview: AdminOverviewPayload;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}> = ({ authToken, userRole, overview, onRefresh, onToast }) => {
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reportFilter, setReportFilter] = useState('all');
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});
  const [activityModal, setActivityModal] = useState<{
    user: UserAccount;
    summary: Record<string, any>;
    recentActivity: Array<{ id: string; type: string; mediaId?: string; query?: string; createdAt: string }>;
  } | null>(null);

  const filteredUsers = overview.users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (statusFilter !== 'all' && u.status !== statusFilter) return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return `${u.displayName} ${u.email} ${u.uid}`.toLowerCase().includes(q);
  });

  const filteredReports = overview.reports.filter((r) =>
    reportFilter === 'all' ? true : r.status === reportFilter
  );

  const openUserActivity = async (u: UserAccount) => {
    const resp = await fetch(`/api/admin/users/${u.uid}/activity`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (resp.ok) {
      setActivityModal(await resp.json());
    } else {
      onToast('Unable to load user activity summary.');
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-display font-bold">
        {userRole === 'admin' ? 'User Accounts, Privacy-Safe Activity & RBAC' : 'Trust & Safety Moderation Queue'}
      </h2>

      {userRole === 'admin' && (
        <>
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by email, name, or UID…"
                className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 pl-9 pr-3 text-xs"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
            >
              <option value="all">All Roles</option>
              <option value="user">user</option>
              <option value="moderator">moderator</option>
              <option value="editor">editor</option>
              <option value="admin">admin</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="active">active</option>
              <option value="suspended">suspended</option>
            </select>
          </div>

          <div className="rounded-2xl bg-[#14141B] border border-white/10 divide-y divide-white/10">
            {filteredUsers.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No users match the active search filter.</p>
            ) : (
              filteredUsers.map((u) => (
                <div key={u.uid} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="text-sm font-semibold">{u.displayName}</p>
                    <p className="text-slate-400">
                      {u.email} · {u.authProvider} · Status:{' '}
                      <strong className={u.status === 'active' ? 'text-emerald-400' : 'text-red-400'}>{u.status}</strong> · Joined{' '}
                      {new Date(u.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openUserActivity(u)}
                      className="min-h-[36px] px-3 rounded-lg border border-white/15 hover:border-[#D4AF37] inline-flex items-center gap-1"
                    >
                      <Activity className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Activity</span>
                    </button>
                    <select
                      value={u.role}
                      onChange={async (e) => {
                        const resp = await fetch(`/api/admin/users/${u.uid}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                          body: JSON.stringify({ role: e.target.value }),
                        });
                        const data = await resp.json().catch(() => ({}));
                        if (!resp.ok) onToast(data.error || 'Cannot update user role.');
                        else onToast(`Updated ${u.email} role to ${e.target.value}.`);
                        await onRefresh();
                      }}
                      className="min-h-[36px] rounded-lg bg-[#0B0B0F] border border-white/15 px-2.5"
                    >
                      <option value="user">user</option>
                      <option value="moderator">moderator</option>
                      <option value="editor">editor</option>
                      <option value="admin">admin</option>
                    </select>
                    <button
                      type="button"
                      onClick={async () => {
                        const resp = await fetch(`/api/admin/users/${u.uid}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                          body: JSON.stringify({ status: u.status === 'active' ? 'suspended' : 'active' }),
                        });
                        const data = await resp.json().catch(() => ({}));
                        if (!resp.ok) onToast(data.error || 'Cannot change status.');
                        else onToast(`Account status updated.`);
                        await onRefresh();
                      }}
                      className="min-h-[36px] px-3 rounded-lg border border-white/15"
                    >
                      {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {overview.roles && overview.permissions && (
            <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
              <h3 className="text-base font-display font-bold text-[#D4AF37]">RBAC Role &amp; Permission Matrix</h3>
              <div className="space-y-4">
                {overview.roles.map((r) => (
                  <div key={r.roleId} className="rounded-xl bg-[#0B0B0F] border border-white/10 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{r.name}</p>
                        <p className="text-xs text-slate-400">{r.description}</p>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-[#D4AF37]">
                        {r.permissionKeys.length} permissions
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2">
                      {overview.permissions!.map((perm) => {
                        const checked = r.permissionKeys.includes(perm.key);
                        return (
                          <label
                            key={perm.key}
                            className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg border border-white/10 cursor-pointer hover:border-[#D4AF37]/40"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={async () => {
                                const nextKeys = checked
                                  ? r.permissionKeys.filter((k) => k !== perm.key)
                                  : [...r.permissionKeys, perm.key];
                                const resp = await fetch(`/api/admin/roles/${r.roleId}`, {
                                  method: 'PUT',
                                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                                  body: JSON.stringify({ permissionKeys: nextKeys }),
                                });
                                if (resp.ok) {
                                  onToast(`Updated permissions for ${r.name}.`);
                                  await onRefresh();
                                }
                              }}
                              className="accent-[#D4AF37]"
                            />
                            <span>{perm.key}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Reports Queue */}
      <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-display font-bold inline-flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
            <span>Content &amp; Takedown Reports ({filteredReports.length})</span>
          </h3>
          <select
            value={reportFilter}
            onChange={(e) => setReportFilter(e.target.value)}
            className="min-h-[34px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="open">open</option>
            <option value="reviewing">reviewing</option>
            <option value="resolved">resolved</option>
            <option value="dismissed">dismissed</option>
          </select>
        </div>

        {filteredReports.length === 0 ? (
          <p className="text-xs text-slate-500">No reports in this queue.</p>
        ) : (
          filteredReports.map((rep) => (
            <div key={rep.id} className="p-3 rounded-xl bg-[#0B0B0F] border border-white/10 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm">{rep.reason}</p>
                  <p className="text-slate-400">{rep.details}</p>
                </div>
                <select
                  value={rep.status}
                  onChange={async (e) => {
                    await fetch(`/api/admin/reports/${rep.id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                      body: JSON.stringify({
                        status: e.target.value,
                        resolutionNote: resolutionDrafts[rep.id] ?? rep.resolutionNote ?? '',
                      }),
                    });
                    onToast(`Updated report status to ${e.target.value}.`);
                    await onRefresh();
                  }}
                  className="min-h-[36px] rounded-lg bg-[#14141B] border border-white/15 px-2.5"
                >
                  <option value="open">open</option>
                  <option value="reviewing">reviewing</option>
                  <option value="resolved">resolved</option>
                  <option value="dismissed">dismissed</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={resolutionDrafts[rep.id] ?? rep.resolutionNote ?? ''}
                  onChange={(e) => setResolutionDrafts({ ...resolutionDrafts, [rep.id]: e.target.value })}
                  placeholder="Moderator resolution note…"
                  className="flex-1 min-h-[34px] rounded-lg bg-[#14141B] border border-white/10 px-2.5"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/admin/reports/${rep.id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                      body: JSON.stringify({
                        status: rep.status,
                        resolutionNote: resolutionDrafts[rep.id] ?? rep.resolutionNote ?? '',
                      }),
                    });
                    onToast('Saved resolution note.');
                    await onRefresh();
                  }}
                  className="px-3 rounded-lg border border-white/15 hover:border-[#D4AF37]"
                >
                  Save Note
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Privacy-Safe User Activity Modal */}
      {activityModal && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-[#14141B] border border-[#D4AF37]/40 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-display font-bold inline-flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#D4AF37]" />
                  <span>{activityModal.user.displayName} — Activity Summary</span>
                </h3>
                <p className="text-xs text-slate-400">
                  {activityModal.user.email} · Private passwords, local files, and voice notes are excluded.
                </p>
              </div>
              <button type="button" onClick={() => setActivityModal(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              {[
                { k: 'Music Plays', v: activityModal.summary.musicPlays },
                { k: 'Movie Views', v: activityModal.summary.movieViews },
                { k: 'Completed DL', v: activityModal.summary.downloadsCompleted },
                { k: 'Failed DL', v: activityModal.summary.downloadsFailed },
                { k: 'Searches', v: activityModal.summary.searches },
                { k: 'Playlists', v: activityModal.summary.playlistsCount },
                { k: 'Favorites', v: activityModal.summary.favoritesCount },
                { k: 'Reports', v: activityModal.summary.reportsCount },
              ].map((s) => (
                <div key={s.k} className="rounded-xl bg-[#0B0B0F] border border-white/10 p-2.5">
                  <p className="text-slate-400 text-[11px]">{s.k}</p>
                  <p className="text-base font-mono-tabular font-bold text-[#D4AF37] mt-0.5">{s.v}</p>
                </div>
              ))}
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs bg-[#0B0B0F] rounded-xl p-3 border border-white/10">
              {activityModal.recentActivity.length === 0 ? (
                <p className="text-slate-500 text-center py-3">No recent verified events for this user.</p>
              ) : (
                activityModal.recentActivity.map((ev) => (
                  <div key={ev.id} className="py-1.5 flex justify-between gap-2">
                    <span className="text-[#D4AF37] font-mono-tabular">{ev.type}</span>
                    <span className="text-slate-400 truncate">{ev.mediaId || ev.query || 'Account activity'}</span>
                    <span className="text-slate-500 font-mono-tabular shrink-0">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* 5. SYSTEM SETTINGS, RIGHTS & AUDIT LOGS */
export const AdminSystemPanel: React.FC<{
  sysSettings: AppSettings;
  setSysSettings: React.Dispatch<React.SetStateAction<AppSettings | null>>;
  onSaveSettings: () => Promise<void>;
  onDownloadBackup: () => Promise<void>;
  onRestoreBackup: (file: File) => Promise<void>;
}> = ({ sysSettings, setSysSettings, onSaveSettings, onDownloadBackup, onRestoreBackup }) => (
  <div className="space-y-5 max-w-2xl">
    <h2 className="text-2xl font-display font-bold">System Settings, Access &amp; Backups</h2>
    <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
      <label className="flex items-center justify-between text-sm">
        <span>Allow Guest Browsing</span>
        <input
          type="checkbox"
          checked={sysSettings.guestBrowsingEnabled}
          onChange={(e) => setSysSettings({ ...sysSettings, guestBrowsingEnabled: e.target.checked })}
          className="accent-[#D4AF37]"
        />
      </label>
      <label className="flex items-center justify-between text-sm">
        <span>Enable Google Sign-In</span>
        <input
          type="checkbox"
          checked={sysSettings.googleSignInEnabled}
          onChange={(e) => setSysSettings({ ...sysSettings, googleSignInEnabled: e.target.checked })}
          className="accent-[#D4AF37]"
        />
      </label>
      <label className="flex items-center justify-between text-sm">
        <span>Enable Email &amp; Password Authentication</span>
        <input
          type="checkbox"
          checked={sysSettings.emailAuthEnabled}
          onChange={(e) => setSysSettings({ ...sysSettings, emailAuthEnabled: e.target.checked })}
          className="accent-[#D4AF37]"
        />
      </label>
      <label className="flex items-center justify-between text-sm text-amber-400">
        <span>Maintenance Mode (Public Lock)</span>
        <input
          type="checkbox"
          checked={sysSettings.maintenanceMode}
          onChange={(e) => setSysSettings({ ...sysSettings, maintenanceMode: e.target.checked })}
          className="accent-[#D4AF37]"
        />
      </label>
      <div className="flex flex-wrap gap-3 pt-2">
        <button
          type="button"
          onClick={onSaveSettings}
          className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
        >
          Save System Settings
        </button>
        <button
          type="button"
          onClick={onDownloadBackup}
          className="min-h-[42px] px-4 rounded-xl border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Download className="w-4 h-4" />
          <span>Export JSON Backup</span>
        </button>
        <label className="min-h-[42px] px-4 rounded-xl border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#D4AF37]/10">
          <Upload className="w-4 h-4" />
          <span>Restore JSON Backup</span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onRestoreBackup(f);
            }}
            className="hidden"
          />
        </label>
      </div>
    </div>
  </div>
);

export const AdminRightsAuditPanel: React.FC<{
  authToken: string;
  overview: AdminOverviewPayload;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}> = ({ authToken, overview, onRefresh, onToast }) => {
  const [rightsHolder, setRightsHolder] = useState('');
  const [licenseType, setLicenseType] = useState<ContentRight['licenseType']>('licensed');
  const [territories, setTerritories] = useState('GLOBAL');
  const [allowStream, setAllowStream] = useState(true);
  const [allowDl, setAllowDl] = useState(true);
  const [auditSearch, setAuditSearch] = useState('');

  const handleCreateRight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rightsHolder.trim()) return;
    const resp = await fetch('/api/admin/content/content_rights', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        rightsHolder: rightsHolder.trim(),
        licenseType,
        territories: territories
          .split(',')
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean),
        streamingAllowed: allowStream,
        downloadAllowed: allowDl,
        expiresAt: '2030-12-31T23:59:59.000Z',
        status: 'published',
      }),
    });
    if (resp.ok) {
      setRightsHolder('');
      await onRefresh();
      onToast('Content licensing right added.');
    }
  };

  const filteredLogs = overview.auditLogs.filter((l) => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return true;
    return `${l.action} ${l.actorEmail || l.actorUid} ${l.targetCollection || ''} ${l.details || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-display font-bold">Content Licensing Rights &amp; Audit Logs</h2>

      <form onSubmit={handleCreateRight} className="rounded-2xl bg-[#14141B] border border-white/10 p-4 flex flex-wrap items-center gap-3 text-xs">
        <input
          type="text"
          required
          value={rightsHolder}
          onChange={(e) => setRightsHolder(e.target.value)}
          placeholder="Rights Holder Name"
          className="flex-1 min-w-[180px] min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3"
        />
        <select
          value={licenseType}
          onChange={(e) => setLicenseType(e.target.value as ContentRight['licenseType'])}
          className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5"
        >
          <option value="licensed">Licensed</option>
          <option value="public_domain">Public Domain</option>
          <option value="authorized_upload">Authorized Upload</option>
        </select>
        <input
          type="text"
          value={territories}
          onChange={(e) => setTerritories(e.target.value)}
          placeholder="Territories (e.g. GLOBAL or UG,KE,US)"
          className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 font-mono-tabular"
        />
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={allowStream} onChange={(e) => setAllowStream(e.target.checked)} className="accent-[#D4AF37]" />
          <span>Stream</span>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={allowDl} onChange={(e) => setAllowDl(e.target.checked)} className="accent-[#D4AF37]" />
          <span>Download</span>
        </label>
        <button type="submit" className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] font-semibold">
          Add License
        </button>
      </form>

      <div className="rounded-2xl bg-[#14141B] border border-white/10 divide-y divide-white/10">
        {overview.allCatalog.contentRights.map((r) => (
          <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="text-sm font-semibold">
                {r.rightsHolder} · <span className={r.status === 'revoked' ? 'text-red-400' : 'text-[#D4AF37]'}>{r.status}</span>
              </p>
              <p className="text-slate-400">
                {r.licenseType} · Territories: {r.territories.join(', ')} · Expires: {r.expiresAt.slice(0, 10)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-[#D4AF37]">
                Stream: {r.streamingAllowed ? 'Yes' : 'No'} · Download: {r.downloadAllowed ? 'Yes' : 'No'}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await fetch('/api/admin/content/content_rights', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                    body: JSON.stringify({ ...r, status: r.status === 'revoked' ? 'published' : 'revoked' }),
                  });
                  await onRefresh();
                }}
                className="px-2.5 py-1 rounded-lg border border-white/15 hover:border-[#D4AF37]"
              >
                {r.status === 'revoked' ? 'Restore' : 'Revoke'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#D4AF37]">Immutable Security &amp; Publishing Audit Log</h3>
          <input
            type="text"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter audit logs…"
            className="min-h-[34px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
          />
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-white/5 text-xs">
          {filteredLogs.map((log) => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="font-medium truncate">
                  {log.action}{' '}
                  <span className="text-slate-400">({log.actorEmail || log.actorUid})</span>
                </p>
                {log.details && <p className="text-[11px] text-slate-500 truncate">{log.details}</p>}
              </div>
              <span className="font-mono-tabular text-slate-400 shrink-0">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
