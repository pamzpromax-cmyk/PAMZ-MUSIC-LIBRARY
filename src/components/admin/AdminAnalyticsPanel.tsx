import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Calendar,
  Download,
  FileText,
  Film,
  HardDrive,
  ListMusic,
  Megaphone,
  MousePointerClick,
  Music,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import {
  type AdminOverviewPayload,
  type DateRangePreset,
  downloadCsvFile,
  formatBytes,
} from './adminTypes.ts';

interface AdminAnalyticsPanelProps {
  overview: AdminOverviewPayload;
  range: DateRangePreset;
  startDate: string;
  endDate: string;
  onChangeFilter: (nextRange: DateRangePreset, nextStart?: string, nextEnd?: string) => void;
}

export const AdminAnalyticsPanel: React.FC<AdminAnalyticsPanelProps> = ({
  overview,
  range,
  startDate,
  endDate,
  onChangeFilter,
}) => {
  const { stats, timeSeries, recentEvents } = overview;

  const presets: { id: DateRangePreset; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: '7d', label: 'Last 7 Days' },
    { id: '30d', label: 'Last 30 Days' },
    { id: '90d', label: 'Last 90 Days' },
    { id: 'all', label: 'All Time' },
    { id: 'custom', label: 'Custom Range' },
  ];

  const kpiCards = [
    { label: 'Total Registered Users', val: stats.totalUsers.toLocaleString(), sub: `${stats.activeAccountsCount} active accounts`, Icon: Users },
    { label: 'Active Users (Range)', val: stats.activeUsers.toLocaleString(), sub: 'Verified activity sessions', Icon: Activity },
    { label: 'New Users (Range)', val: stats.newUsers.toLocaleString(), sub: 'Registrations in window', Icon: UserPlus },
    { label: 'Total Music Plays', val: stats.musicPlays.toLocaleString(), sub: 'Threshold-verified plays', Icon: Music },
    { label: 'Total Movie Views', val: stats.movieViews.toLocaleString(), sub: 'Threshold-verified views', Icon: Film },
    { label: 'Total Video Views', val: (stats.videoViews ?? 0).toLocaleString(), sub: 'Library video streams', Icon: Video },
    {
      label: 'Total Downloads',
      val: stats.totalDownloads.toLocaleString(),
      sub: `${stats.completedDownloads} completed · ${stats.failedDownloads} failed`,
      Icon: Download,
    },
    {
      label: 'Storage Used',
      val: formatBytes(stats.storageBytes),
      sub: `DB ${formatBytes(stats.storageBreakdown.dbBytes)} · Uploads ${formatBytes(stats.storageBreakdown.uploadsBytes)}`,
      Icon: HardDrive,
    },
    { label: 'Ad Impressions', val: stats.adImpressions.toLocaleString(), sub: 'Verified public renders', Icon: Megaphone },
    {
      label: 'Ad Clicks',
      val: stats.adClicks.toLocaleString(),
      sub:
        stats.adImpressions > 0
          ? `${((stats.adClicks / stats.adImpressions) * 100).toFixed(2)}% CTR`
          : '0.00% CTR',
      Icon: MousePointerClick,
    },
    { label: 'Content Published', val: stats.contentPublished.toLocaleString(), sub: `${stats.draftContent ?? 0} draft / unpublished`, Icon: Sparkles },
    { label: 'Total Songs', val: stats.totalSongs.toLocaleString(), sub: 'Catalog audio tracks', Icon: Music },
    { label: 'Total Lyrics', val: (stats.totalLyrics ?? overview.allCatalog.lyrics?.length ?? 0).toLocaleString(), sub: 'Published lyric sheets', Icon: FileText },
    { label: 'Total Videos', val: (stats.totalVideos ?? overview.allCatalog.videos?.length ?? 0).toLocaleString(), sub: 'Short & music videos', Icon: Video },
    { label: 'Total Movies', val: stats.totalMovies.toLocaleString(), sub: 'Cinema catalog', Icon: Film },
    { label: 'Total Books', val: stats.totalBooks.toLocaleString(), sub: 'Library editions', Icon: BookOpen },
    { label: 'Total Playlists', val: stats.totalPlaylists.toLocaleString(), sub: 'User playlists', Icon: ListMusic },
    { label: 'Upload Jobs', val: (stats.totalUploadJobs ?? overview.uploadJobs?.length ?? 0).toLocaleString(), sub: `${stats.completedUploadJobs ?? 0} completed`, Icon: Upload },
    { label: 'Sync Activity', val: (stats.syncActivityCount ?? 0).toLocaleString(), sub: 'Hybrid cloud sync ops', Icon: RefreshCw },
  ];

  const maxDailyMetric = Math.max(
    1,
    ...timeSeries.map((b) => Math.max(b.plays, b.views, b.downloads, b.adImpressions, b.newUsers, b.searches))
  );

  const handleExportCsv = () => {
    downloadCsvFile(
      `pamz-analytics-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Date', 'Music Plays', 'Movie Views', 'Downloads', 'Ad Impressions', 'Ad Clicks', 'New Users', 'Searches'],
      timeSeries.map((b) => [
        b.date,
        b.plays,
        b.views,
        b.downloads,
        b.adImpressions,
        b.adClicks,
        b.newUsers,
        b.searches,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold">Database-Driven Platform Analytics</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Zero simulated metrics · Every figure reflects verified production records, uploads, and threshold-gated events.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="min-h-[38px] px-3.5 rounded-xl border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] hover:bg-[#D4AF37]/10 inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Report CSV</span>
        </button>
      </div>

      {/* Date Filter Bar */}
      <div className="rounded-2xl bg-[#14141B] border border-white/10 p-3 flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-400 inline-flex items-center gap-1.5 px-2">
          <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>Date Filter:</span>
        </span>
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onChangeFilter(p.id, startDate, endDate)}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
              range === p.id
                ? 'bg-[#D4AF37] text-[#0B0B0F]'
                : 'bg-[#0B0B0F] text-slate-300 border border-white/10 hover:border-[#D4AF37]/40'
            }`}
          >
            {p.label}
          </button>
        ))}

        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => onChangeFilter('custom', e.target.value, endDate)}
              className="min-h-[34px] rounded-lg bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
            />
            <span className="text-xs text-slate-500">to</span>
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => onChangeFilter('custom', startDate, e.target.value)}
              className="min-h-[34px] rounded-lg bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
            />
          </div>
        )}
      </div>

      {/* 19 Real DB-Driven KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
        {kpiCards.map(({ label, val, sub, Icon }) => (
          <div key={label} className="rounded-2xl bg-[#14141B] border border-white/10 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-400">{label}</p>
              <Icon className="w-4 h-4 text-[#D4AF37] shrink-0" />
            </div>
            <p className="mt-2 text-2xl font-mono-tabular font-bold text-[#D4AF37]">{val}</p>
            <p className="mt-1 text-[11px] text-slate-500 truncate">{sub}</p>
          </div>
        ))}
      </div>

      {/* Search & Reading secondary KPIs + Storage Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#D4AF37] inline-flex items-center gap-2">
            <Search className="w-4 h-4" />
            <span>Discovery &amp; Library Engagement</span>
          </h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#0B0B0F] border border-white/10 p-3">
              <p className="text-slate-400">Verified Searches</p>
              <p className="text-xl font-mono-tabular font-bold mt-1">{stats.searches}</p>
            </div>
            <div className="rounded-xl bg-[#0B0B0F] border border-white/10 p-3">
              <p className="text-slate-400">Reading Sessions</p>
              <p className="text-xl font-mono-tabular font-bold mt-1">{stats.readingSessions}</p>
            </div>
          </div>
          <div className="rounded-xl bg-[#0B0B0F] border border-white/10 p-3 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-400">Database File</span>
              <span className="font-mono-tabular">{formatBytes(stats.storageBreakdown.dbBytes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Uploaded Assets</span>
              <span className="font-mono-tabular">{formatBytes(stats.storageBreakdown.uploadsBytes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Transcoded Stream Cache</span>
              <span className="font-mono-tabular">{formatBytes(stats.storageBreakdown.cacheBytes)}</span>
            </div>
          </div>
        </div>

        {/* Real Daily Time-Series Chart */}
        <div className="lg:col-span-2 rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#D4AF37] inline-flex items-center gap-2">
              <BarChart3 className="w-4 h-4" />
              <span>Daily Verified Activity Chart</span>
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#D4AF37]" />Plays</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />Views</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-400" />Downloads</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-purple-400" />Ad Imp</span>
            </div>
          </div>

          {timeSeries.length === 0 ? (
            <div className="py-12 text-center rounded-xl bg-[#0B0B0F] border border-white/5 text-xs text-slate-400">
              No verified public events recorded in this date window yet. Plays, views, searches, and downloads will appear here automatically.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[460px] h-48 flex items-end gap-3 px-2 pt-4 pb-1 rounded-xl bg-[#0B0B0F] border border-white/5">
                {timeSeries.slice(-14).map((b) => (
                  <div key={b.date} className="flex-1 min-w-[32px] flex flex-col items-center gap-1.5 h-full justify-end">
                    <div className="w-full flex items-end justify-center gap-1 h-32">
                      <div
                        title={`Plays: ${b.plays}`}
                        className="w-2 rounded-t bg-[#D4AF37] transition-all"
                        style={{ height: `${Math.max(4, Math.round((b.plays / maxDailyMetric) * 100))}%` }}
                      />
                      <div
                        title={`Views: ${b.views}`}
                        className="w-2 rounded-t bg-emerald-400 transition-all"
                        style={{ height: `${Math.max(4, Math.round((b.views / maxDailyMetric) * 100))}%` }}
                      />
                      <div
                        title={`Downloads: ${b.downloads}`}
                        className="w-2 rounded-t bg-sky-400 transition-all"
                        style={{ height: `${Math.max(4, Math.round((b.downloads / maxDailyMetric) * 100))}%` }}
                      />
                      <div
                        title={`Ad Impressions: ${b.adImpressions}`}
                        className="w-2 rounded-t bg-purple-400 transition-all"
                        style={{ height: `${Math.max(4, Math.round((b.adImpressions / maxDailyMetric) * 100))}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono-tabular text-slate-400">{b.date.slice(5)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Verified Events Stream */}
      <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[#D4AF37]">
          Recent Verified Activity Events ({recentEvents.length})
        </h3>
        {recentEvents.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No verified events in the selected range.</p>
        ) : (
          <div className="divide-y divide-white/5 max-h-72 overflow-y-auto text-xs">
            {recentEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#D4AF37] font-mono-tabular font-semibold">
                    {ev.type}
                  </span>
                  <span className="text-slate-300 truncate">
                    {ev.mediaId || ev.adId || ev.query || ev.actorUid || 'Session event'}
                  </span>
                </div>
                <span className="font-mono-tabular text-slate-400">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
