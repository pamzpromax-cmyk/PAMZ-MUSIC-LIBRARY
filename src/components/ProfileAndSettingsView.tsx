import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  Globe,
  HardDrive,
  HelpCircle,
  ImagePlus,
  KeyRound,
  Link2,
  LogOut,
  Palette,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  User as UserIcon,
  Volume2,
  X,
} from 'lucide-react';
import { searchCountries } from '../data/countries.ts';
import {
  formatBytes,
  getCachedNetworkUsageStats,
  resetNetworkUsageStats,
  subscribeNetworkUsage,
} from '../services/networkMonitor.ts';
import type {
  AdSettings,
  AppSettings,
  DownloadItem,
  DownloadNetworkPreference,
  NetworkUsageStats,
  NotificationItem,
  OperatingMode,
  UserAccount,
  UserProfile,
  UserSettings,
} from '../types.ts';
import { PWAInstallButton } from './PWAControls.tsx';
import { SafeImage } from './SafeImage.tsx';

interface ProfileAndSettingsViewProps {
  user: UserAccount | null;
  profile: UserProfile | null;
  userSettings: UserSettings;
  appSettings: AppSettings;
  adSettings?: AdSettings;
  personalizedAdsOptOut?: boolean;
  onTogglePersonalizedAds?: (optOut: boolean) => void;
  notifications: NotificationItem[];
  downloads: DownloadItem[];
  authToken: string | null;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onUpdateAvatar: (avatarUrl: string) => Promise<void>;
  onMarkNotificationRead: (id: string) => void;
  onSubmitReport: (reason: string, details: string) => Promise<void>;
  onSignInRequest: () => void;
  onLogout: () => void;
  onDeleteAccount: () => Promise<void>;
  onOpenAdminCms: () => void;
  onOpenDownloads: () => void;
  onOpenOfflineCenter: () => void;
}

export const ProfileAndSettingsView: React.FC<ProfileAndSettingsViewProps> = ({
  user,
  profile,
  userSettings,
  appSettings,
  adSettings,
  personalizedAdsOptOut = false,
  onTogglePersonalizedAds,
  notifications,
  downloads,
  authToken,
  onUpdateSettings,
  onUpdateProfile,
  onUpdateAvatar,
  onMarkNotificationRead,
  onSubmitReport,
  onSignInRequest,
  onLogout,
  onDeleteAccount,
  onOpenAdminCms,
  onOpenDownloads,
  onOpenOfflineCenter,
}) => {
  const [legalDoc, setLegalDoc] = useState<'privacy' | 'terms' | 'copyright' | null>(null);
  const [section, setSection] = useState<'account' | 'playback' | 'appearance' | 'privacy' | 'help'>('account');
  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [country, setCountry] = useState(profile?.country || 'UG');
  const [countrySearch, setCountrySearch] = useState('');
  const [timezone, setTimezone] = useState(profile?.timezone || 'UTC');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [sessions, setSessions] = useState<Array<{ id: string; deviceLabel: string; createdAt: string }>>([]);
  const [reportReason, setReportReason] = useState('Playback or streaming issue');
  const [reportDetails, setReportDetails] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [networkStats, setNetworkStats] = useState<NetworkUsageStats>(() => getCachedNetworkUsageStats());

  // Edit Profile Photo Modal State
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [photoSourceUrl, setPhotoSourceUrl] = useState('');
  const [webUrlInput, setWebUrlInput] = useState('');
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffsetX, setCropOffsetX] = useState(0);
  const [cropOffsetY, setCropOffsetY] = useState(0);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setDisplayName(profile?.displayName || user?.displayName || '');
    setBio(profile?.bio || '');
    setCountry(profile?.country || user?.country || 'UG');
    setTimezone(profile?.timezone || 'UTC');
  }, [profile, user]);

  useEffect(() => {
    return subscribeNetworkUsage(setNetworkStats);
  }, []);

  useEffect(() => {
    if (authToken && user?.authProvider === 'email') {
      fetch('/api/auth/sessions', { headers: { Authorization: `Bearer ${authToken}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.sessions) setSessions(d.sessions);
        })
        .catch(() => {});
    }
  }, [authToken, user]);

  // Draw Canvas Crop preview whenever source / zoom / offset updates
  useEffect(() => {
    if (!photoModalOpen || !photoSourceUrl || !cropCanvasRef.current) return;
    const canvas = cropCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const size = canvas.width;
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = '#0B0B0F';
      ctx.fillRect(0, 0, size, size);
      const baseScale = Math.max(size / img.width, size / img.height);
      const scale = baseScale * cropZoom;
      const w = img.width * scale;
      const h = img.height * scale;
      const x = (size - w) / 2 + cropOffsetX * 2;
      const y = (size - h) / 2 + cropOffsetY * 2;
      ctx.drawImage(img, x, y, w, h);
    };
    img.onerror = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    img.src = photoSourceUrl;
  }, [photoModalOpen, photoSourceUrl, cropZoom, cropOffsetX, cropOffsetY]);

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!photoModalOpen) stopCamera();
  }, [photoModalOpen]);

  const showNotice = (msg: string) => {
    setFeedbackMsg(msg);
    window.setTimeout(() => setFeedbackMsg(null), 3500);
  };

  const filteredCountries = useMemo(() => searchCountries(countrySearch), [countrySearch]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateProfile({ displayName, bio, country, timezone });
    showNotice('Profile & regional preferences saved.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    const resp = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      showNotice(data.error || 'Could not update password.');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    showNotice('Password updated.');
  };

  const handleClearCache = async () => {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    showNotice('Application cache cleared.');
  };

  const startCameraCapture = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera capture is not supported in this browser/device.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      cameraStreamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          videoPreviewRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Camera permission was denied.');
    }
  };

  const snapCameraPhoto = () => {
    const vid = videoPreviewRef.current;
    if (!vid) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth || 480;
    c.height = vid.videoHeight || 480;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.drawImage(vid, 0, 0, c.width, c.height);
      setPhotoSourceUrl(c.toDataURL('image/jpeg', 0.9));
      setCropZoom(1);
      setCropOffsetX(0);
      setCropOffsetY(0);
    }
    stopCamera();
  };

  const saveCroppedAvatar = async () => {
    if (!cropCanvasRef.current || !photoSourceUrl) return;
    setSavingAvatar(true);
    try {
      const dataUrl = cropCanvasRef.current.toDataURL('image/jpeg', 0.88);
      await onUpdateAvatar(dataUrl);
      setPhotoModalOpen(false);
      showNotice('Profile photo updated.');
    } catch {
      showNotice('Could not save cropped photo. Try selecting a local file or camera snapshot.');
    } finally {
      setSavingAvatar(false);
    }
  };

  const totalStorageMb = (
    downloads.reduce((acc, d) => acc + (d.sizeBytes || 0), 0) /
    (1024 * 1024)
  ).toFixed(2);

  const downloadMode: DownloadNetworkPreference =
    userSettings.downloadNetworkMode || (userSettings.wifiOnlyDownloads ? 'wifi_only' : 'any');

  const currentAvatar = profile?.avatarUrl || user?.photoUrl;

  return (
    <div className="space-y-6">
      {/* Profile Header Card */}
      <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative shrink-0">
            {currentAvatar ? (
              <SafeImage
                src={currentAvatar}
                alt={user?.displayName || 'Profile'}
                className="w-16 h-16 rounded-2xl object-cover border border-[#D4AF37]/40"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                <UserIcon className="w-7 h-7" />
              </div>
            )}
            {user && (
              <button
                type="button"
                aria-label="Edit profile photo"
                onClick={() => {
                  setPhotoSourceUrl(currentAvatar || '');
                  setCropZoom(1);
                  setCropOffsetX(0);
                  setCropOffsetY(0);
                  setPhotoModalOpen(true);
                }}
                className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-lg bg-[#D4AF37] text-[#0B0B0F] flex items-center justify-center shadow hover:bg-[#E5C158]"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-[#F5F2EB] truncate">
              {user ? user.displayName : 'Guest Listener'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {user
                ? `${user.email} · Role: ${user.role} · Country: ${profile?.country || user.country || 'UG'}`
                : 'Browsing in guest mode — sign in to sync favorites, playlists, and downloads.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onOpenOfflineCenter}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#D4AF37]/40 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <HardDrive className="w-4 h-4" />
            <span>Offline Vault</span>
          </button>
          {user && user.role !== 'user' && (
            <button
              type="button"
              onClick={onOpenAdminCms}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Shield className="w-4 h-4" />
              <span>
                {user.role === 'admin'
                  ? 'Admin CMS Console'
                  : user.role === 'editor'
                    ? 'Editor CMS Studio'
                    : 'Moderation Console'}
              </span>
            </button>
          )}
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignInRequest}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold whitespace-nowrap"
            >
              Sign In / Register
            </button>
          )}
        </div>
      </div>

      {feedbackMsg && (
        <div className="rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 px-4 py-3 text-xs font-medium text-[#9B7815] dark:text-[#F6E29B] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Settings Category Switcher */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'account', label: 'Account & Notifications', Icon: UserIcon },
          { id: 'playback', label: 'Modes, Network & Downloads', Icon: Sliders },
          { id: 'appearance', label: 'Appearance & Region', Icon: Palette },
          { id: 'privacy', label: 'Privacy & Storage', Icon: Shield },
          { id: 'help', label: 'Help, Report & About', Icon: HelpCircle },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id as typeof section)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              section === id
                ? 'bg-[#D4AF37] text-[#0B0B0F]'
                : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {section === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold">Profile Details</h2>
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoSourceUrl(currentAvatar || '');
                    setPhotoModalOpen(true);
                  }}
                  className="text-xs font-semibold text-[#D4AF37] hover:underline"
                >
                  Change Photo
                </button>
              )}
            </div>
            {!user ? (
              <p className="text-xs text-slate-500">Sign in to edit your profile, manage sessions, and sync preferences.</p>
            ) : (
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Display Name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Bio</label>
                  <textarea
                    rows={2}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 p-3 text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs text-slate-500">Country (Worldwide)</label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      placeholder="Filter countries…"
                      className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 pl-8 pr-3 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                    >
                      {filteredCountries.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      placeholder="Timezone (e.g. Africa/Kampala)"
                      className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                >
                  Save Profile
                </button>
              </form>
            )}

            {user?.authProvider === 'email' && (
              <form onSubmit={handleChangePassword} className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
                <h3 className="text-sm font-semibold inline-flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                  <span>Change Password</span>
                </h3>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="w-full min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (8+ chars)"
                  className="w-full min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-xs"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-xl border border-[#D4AF37]/40 text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
                >
                  Update Password
                </button>
              </form>
            )}
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-display font-bold inline-flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#D4AF37]" />
                  <span>Notifications</span>
                </h2>
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={userSettings.notificationsEnabled}
                    onChange={(e) => onUpdateSettings({ notificationsEnabled: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>Enabled</span>
                </label>
              </div>
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500">No notifications yet.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onMarkNotificationRead(n.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors ${
                        n.read
                          ? 'border-slate-100 dark:border-white/5 opacity-70'
                          : 'border-[#D4AF37]/40 bg-[#D4AF37]/5'
                      }`}
                    >
                      <p className="text-xs font-semibold">{n.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{n.message}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {sessions.length > 0 && (
              <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-5 space-y-2">
                <h3 className="text-sm font-semibold">Active Sessions</h3>
                {sessions.map((s) => (
                  <div key={s.id} className="flex items-center justify-between text-xs py-1.5">
                    <span className="truncate">{s.deviceLabel}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/auth/sessions/${s.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${authToken}` },
                        });
                        setSessions((prev) => prev.filter((x) => x.id !== s.id));
                      }}
                      className="text-red-500 hover:underline ml-2 shrink-0"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'playback' && (
        <div className="space-y-6">
          {/* Operating Mode + Live Network Usage */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4">
              <h2 className="text-base font-display font-bold">Operating Mode &amp; Network Policy</h2>
              <div>
                <label className="block text-xs text-slate-500 mb-1.5">Application Mode</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'automatic', label: 'Automatic' },
                    { id: 'online', label: 'Online' },
                    { id: 'offline', label: 'Offline' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateSettings({ operatingMode: m.id as OperatingMode })}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
                        (userSettings.operatingMode || 'automatic') === m.id
                          ? 'bg-[#D4AF37] text-[#0B0B0F] border-[#D4AF37]'
                          : 'border-slate-200 dark:border-white/15'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 mb-1.5">Download Network Preference</label>
                <select
                  value={downloadMode}
                  onChange={(e) => {
                    const mode = e.target.value as DownloadNetworkPreference;
                    onUpdateSettings({
                      downloadNetworkMode: mode,
                      wifiOnlyDownloads: mode === 'wifi_only',
                    });
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                >
                  <option value="wifi_only">Wi-Fi Only</option>
                  <option value="mobile_only">Mobile Data Only</option>
                  <option value="any">Wi-Fi or Mobile Data (with cellular confirmation)</option>
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-display font-bold inline-flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#D4AF37]" />
                  <span>PAMZ Data Usage Telemetry</span>
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    resetNetworkUsageStats();
                    showNotice('PAMZ data usage counters reset.');
                  }}
                  className="text-xs font-semibold text-[#D4AF37] inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0B0F] p-3">
                  <p className="text-slate-500">Daily Downloaded</p>
                  <p className="text-sm font-mono-tabular font-bold text-[#D4AF37] mt-0.5">
                    {formatBytes(networkStats.dailyDownloadedBytes)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0B0F] p-3">
                  <p className="text-slate-500">Daily Uploaded</p>
                  <p className="text-sm font-mono-tabular font-bold mt-0.5">
                    {formatBytes(networkStats.dailyUploadedBytes)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0B0F] p-3">
                  <p className="text-slate-500">Monthly Downloaded</p>
                  <p className="text-sm font-mono-tabular font-bold text-emerald-500 mt-0.5">
                    {formatBytes(networkStats.monthlyDownloadedBytes)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B0B0F] p-3">
                  <p className="text-slate-500">Total Session + Lifetime</p>
                  <p className="text-sm font-mono-tabular font-bold mt-0.5">
                    {formatBytes(networkStats.totalDownloadedBytes + networkStats.totalUploadedBytes)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h2 className="text-base font-display font-bold inline-flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#D4AF37]" />
                <span>Audio &amp; Video Playback</span>
              </h2>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Streaming Audio Quality</label>
                <select
                  value={userSettings.audioQuality}
                  onChange={(e) => onUpdateSettings({ audioQuality: e.target.value as UserSettings['audioQuality'] })}
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                >
                  <option value="low">Low (Data Saver)</option>
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                  <option value="lossless">Lossless Studio</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Default Video Resolution</label>
                <select
                  value={userSettings.videoQuality}
                  onChange={(e) => onUpdateSettings({ videoQuality: e.target.value as UserSettings['videoQuality'] })}
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                >
                  <option value="480p">480p</option>
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                  <option value="auto">Auto</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Audio Output Preference</label>
                <select
                  value={userSettings.audioOutput}
                  onChange={(e) => onUpdateSettings({ audioOutput: e.target.value as UserSettings['audioOutput'] })}
                  className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
                >
                  <option value="speaker">Phone / Device Speaker</option>
                  <option value="wired">Wired Headphones</option>
                  <option value="bluetooth">Bluetooth Headphones / Speaker</option>
                </select>
              </div>
            </div>

            <div className="space-y-4">
              <h2 className="text-base font-display font-bold">Behavior &amp; Download Queue</h2>
              <label className="flex items-center justify-between py-2 text-sm">
                <span>Autoplay next track / episode</span>
                <input
                  type="checkbox"
                  checked={userSettings.autoplay}
                  onChange={(e) => onUpdateSettings({ autoplay: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
              <label className="flex items-center justify-between py-2 text-sm">
                <span>Background playback &amp; lock-screen controls</span>
                <input
                  type="checkbox"
                  checked={userSettings.backgroundPlayback}
                  onChange={(e) => onUpdateSettings({ backgroundPlayback: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
              <label className="flex items-center justify-between py-2 text-sm">
                <span>Subtitles &amp; closed captions by default</span>
                <input
                  type="checkbox"
                  checked={userSettings.subtitlesEnabled}
                  onChange={(e) => onUpdateSettings({ subtitlesEnabled: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
              <button
                type="button"
                onClick={onOpenDownloads}
                className="min-h-[42px] px-4 rounded-xl border border-[#D4AF37]/40 text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
              >
                Manage Download Center ({downloads.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {section === 'appearance' && (
        <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <h2 className="text-base font-display font-bold">Theme &amp; Accessibility</h2>
            <div>
              <label className="block text-xs text-slate-500 mb-2">Interface Theme</label>
              <div className="flex gap-2">
                {(['dark', 'light', 'system'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: t })}
                    className={`flex-1 min-h-[42px] rounded-xl text-xs font-semibold capitalize border ${
                      userSettings.theme === t
                        ? 'bg-[#D4AF37] text-[#0B0B0F] border-[#D4AF37]'
                        : 'border-slate-200 dark:border-white/15'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-2">Text Scaling</label>
              <div className="flex gap-2">
                {(['sm', 'md', 'lg'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onUpdateSettings({ textScale: sz })}
                    className={`flex-1 min-h-[42px] rounded-xl text-xs font-semibold uppercase border ${
                      userSettings.textScale === sz
                        ? 'bg-[#D4AF37] text-[#0B0B0F] border-[#D4AF37]'
                        : 'border-slate-200 dark:border-white/15'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-display font-bold">Global Language</h2>
            <div>
              <label className="block text-xs text-slate-500 mb-2">App Language</label>
              <select
                value={userSettings.language}
                onChange={(e) => onUpdateSettings({ language: e.target.value })}
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
              >
                {appSettings.supportedLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Regional licensing and localization adapt automatically to your selected country ({profile?.country || 'UG'}).
            </p>
          </div>
        </div>
      )}

      {section === 'privacy' && (
        <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h2 className="text-base font-display font-bold">Privacy &amp; Device Permissions</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                PAMZ MUSIC &amp; LIBRARY never scans private device folders or activates your microphone or camera unless you explicitly tap a picker, camera button, or voice search trigger.
              </p>
              <label className="flex items-center justify-between py-2 text-sm">
                <span>Require two-step account protection</span>
                <input
                  type="checkbox"
                  checked={userSettings.twoFactorEnabled}
                  onChange={(e) => onUpdateSettings({ twoFactorEnabled: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
              {onTogglePersonalizedAds && (
                <label className="flex items-center justify-between py-2 text-sm border-t border-slate-100 dark:border-white/5 pt-3">
                  <div>
                    <span>Opt out of personalized ads (GDPR / CCPA)</span>
                    <p className="text-[11px] text-slate-500">
                      {adSettings?.provider === 'disabled'
                        ? 'Ads are currently disabled by administrator.'
                        : 'Show non-personalized contextual banners only.'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={personalizedAdsOptOut}
                    onChange={(e) => {
                      onTogglePersonalizedAds(e.target.checked);
                      showNotice(
                        e.target.checked
                          ? 'Personalized ads opted out on this device.'
                          : 'Standard ad preferences restored.'
                      );
                    }}
                    className="accent-[#D4AF37]"
                  />
                </label>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLegalDoc('privacy')}
                  className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium hover:border-[#D4AF37]/50"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => setLegalDoc('terms')}
                  className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium hover:border-[#D4AF37]/50"
                >
                  Terms of Service
                </button>
                <button
                  type="button"
                  onClick={() => setLegalDoc('copyright')}
                  className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium hover:border-[#D4AF37]/50"
                >
                  Copyright &amp; Licensing
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-base font-display font-bold">Storage &amp; Cache</h2>
              <p className="text-xs text-slate-500 font-mono-tabular">
                Downloaded media footprint: {totalStorageMb} MB ({downloads.length} items)
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenOfflineCenter}
                  className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                >
                  Open Storage Manager
                </button>
                <button
                  type="button"
                  onClick={handleClearCache}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold"
                >
                  Clear Service Cache
                </button>
              </div>
            </div>
          </div>

          {user && (
            <div className="pt-5 border-t border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-red-500">Delete Account &amp; Data</h3>
                <p className="text-xs text-slate-500">Permanently deletes your profile, playlists, favorites, and sessions.</p>
              </div>
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onDeleteAccount}
                    className="min-h-[40px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold"
                  >
                    Confirm Permanent Deletion
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-white/15 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[40px] px-4 rounded-xl border border-red-500/40 text-red-500 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Request Account Deletion</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {section === 'help' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-5 space-y-3">
            <h2 className="text-base font-display font-bold">Frequently Asked Questions</h2>
            {[
              {
                q: 'How does Hybrid Permanent Storage work across Android & Windows?',
                a: 'Your account, playlists, albums, favourites, and history are permanently stored in the cloud while each device maintains its own offline downloaded media cache and pending sync queue.',
              },
              {
                q: 'Why are some items not downloadable?',
                a: 'Download availability is governed by content licensing rights and administrator policies. Only authorized releases display a Save or Download button.',
              },
              {
                q: 'Are my device files, camera captures, or voice notes uploaded automatically?',
                a: 'Local device files and voice notes stay strictly on your device. Camera snapshots are only uploaded if you save them as your profile avatar.',
              },
            ].map((item, idx) => (
              <div key={idx} className="border-b border-slate-100 dark:border-white/10 pb-2.5">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between py-1.5 text-left text-sm font-semibold"
                >
                  <span>{item.q}</span>
                  {openFaq === idx ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {openFaq === idx && <p className="text-xs text-slate-500 mt-1 leading-relaxed">{item.a}</p>}
              </div>
            ))}

            <div className="pt-3 text-xs text-slate-500 space-y-1">
              <p><strong>PAMZ MUSIC &amp; LIBRARY</strong> · Version 2.4.0 (Android &amp; Windows)</p>
              <p>© 2026 PAMZ Global Media</p>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-5 space-y-4">
            <h2 className="text-base font-display font-bold inline-flex items-center gap-2">
              <Flag className="w-4 h-4 text-[#D4AF37]" />
              <span>Report a Problem / Copyright Takedown</span>
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!user) {
                  onSignInRequest();
                  return;
                }
                await onSubmitReport(reportReason, reportDetails);
                setReportDetails('');
                showNotice('Report submitted to Trust & Safety moderators.');
              }}
              className="space-y-3"
            >
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
              >
                <option value="Playback or streaming issue">Playback or streaming issue</option>
                <option value="Copyright / Licensing inquiry">Copyright / Licensing inquiry</option>
                <option value="Incorrect metadata or subtitles">Incorrect metadata or subtitles</option>
                <option value="General feedback">General feedback</option>
              </select>
              <textarea
                required
                rows={4}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe the issue or provide media reference…"
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 p-3 text-sm"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
              >
                Submit Report
              </button>
            </form>
          </div>
        </div>
      )}

      {legalDoc && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#14141B] border border-[#D4AF37]/30 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold">
                {legalDoc === 'privacy'
                  ? 'PAMZ Privacy Policy'
                  : legalDoc === 'terms'
                    ? 'Terms of Service'
                    : 'Copyright, Content Ownership & Takedowns'}
              </h3>
              <button
                type="button"
                aria-label="Close policy dialog"
                onClick={() => setLegalDoc(null)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {legalDoc === 'privacy' ? (
                <>
                  <p>
                    PAMZ MUSIC &amp; LIBRARY stores your profile preferences, playlists, albums, favorites, and synchronized history in protected cloud storage paired with an encrypted per-device offline vault.
                  </p>
                  <p>
                    Local device audio/video selections, microphone voice queries, and camera snapshots stay under your control and are never uploaded unless explicitly confirmed by you.
                  </p>
                  <p>
                    You can opt out of personalized ads, revoke active sessions, clear local caches, or permanently delete your account and cloud records from Privacy &amp; Security above.
                  </p>
                </>
              ) : legalDoc === 'terms' ? (
                <>
                  <p>
                    Streaming, lyrics display, and offline downloads are subject to content rights configured by authorized administrators. Offline copies are licensed solely for personal playback inside the PAMZ application.
                  </p>
                  <p>
                    Accounts suspected of automated scraping, unauthorized redistribution, or permission abuse may be suspended by Trust &amp; Safety moderators.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    All published catalog items carry tracked licensing records (Authorized Upload, Public Domain, or Creative Commons) managed in the Admin Licensing &amp; Rights Registry.
                  </p>
                  <p>
                    If you are a rights holder requesting removal or territory adjustment, submit a Copyright / Licensing Inquiry from the Help &amp; Reports panel or contact pamzpromax@gmail.com.
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLegalDoc(null)}
              className="w-full min-h-[40px] rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Profile Photo Manager Modal */}
      {photoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#14141B] border border-[#D4AF37]/30 p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold">Profile Photo Manager</h3>
              <button type="button" onClick={() => setPhotoModalOpen(false)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="min-h-[38px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                <span>Upload File</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const reader = new FileReader();
                      reader.onload = () => {
                        stopCamera();
                        setPhotoSourceUrl(String(reader.result || ''));
                        setCropZoom(1);
                        setCropOffsetX(0);
                        setCropOffsetY(0);
                      };
                      reader.readAsDataURL(f);
                    }
                  }}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={startCameraCapture}
                className="min-h-[38px] px-3 rounded-xl border border-[#D4AF37]/40 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>Take Picture</span>
              </button>

              {currentAvatar && (
                <button
                  type="button"
                  onClick={async () => {
                    setSavingAvatar(true);
                    try {
                      await onUpdateAvatar('');
                      setPhotoModalOpen(false);
                      showNotice('Profile photo removed.');
                    } finally {
                      setSavingAvatar(false);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-red-500/40 text-red-500 text-xs font-semibold"
                >
                  Remove Photo
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={webUrlInput}
                  onChange={(e) => setWebUrlInput(e.target.value)}
                  placeholder="Or paste public image URL (https://…)"
                  className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 pl-8 pr-3 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (webUrlInput.trim()) {
                    stopCamera();
                    setPhotoSourceUrl(webUrlInput.trim());
                  }
                }}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold"
              >
                Load URL
              </button>
            </div>

            {cameraError && <p className="text-xs text-red-400">{cameraError}</p>}

            {cameraActive && (
              <div className="space-y-2 text-center">
                <video ref={videoPreviewRef} autoPlay playsInline muted className="w-full max-h-60 rounded-2xl bg-black object-cover" />
                <button
                  type="button"
                  onClick={snapCameraPhoto}
                  className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                >
                  Capture Snapshot
                </button>
              </div>
            )}

            {photoSourceUrl && !cameraActive && (
              <div className="space-y-3">
                <div className="flex justify-center">
                  <canvas
                    ref={cropCanvasRef}
                    width={240}
                    height={240}
                    className="w-48 h-48 rounded-2xl border-2 border-[#D4AF37]/60 bg-[#0B0B0F]"
                  />
                </div>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center justify-between gap-3">
                    <span>Zoom ({cropZoom.toFixed(1)}x)</span>
                    <input
                      type="range"
                      min="1"
                      max="3"
                      step="0.1"
                      value={cropZoom}
                      onChange={(e) => setCropZoom(Number(e.target.value))}
                      className="w-48 accent-[#D4AF37]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Horizontal Position</span>
                    <input
                      type="range"
                      min="-60"
                      max="60"
                      value={cropOffsetX}
                      onChange={(e) => setCropOffsetX(Number(e.target.value))}
                      className="w-48 accent-[#D4AF37]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Vertical Position</span>
                    <input
                      type="range"
                      min="-60"
                      max="60"
                      value={cropOffsetY}
                      onChange={(e) => setCropOffsetY(Number(e.target.value))}
                      className="w-48 accent-[#D4AF37]"
                    />
                  </label>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPhotoModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!photoSourceUrl || savingAvatar || cameraActive}
                onClick={saveCroppedAvatar}
                className="min-h-[40px] px-5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold disabled:opacity-50"
              >
                {savingAvatar ? 'Saving…' : 'Confirm & Save Photo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
