import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LayoutList,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BannerItem, HomepageSectionItem, UiConfiguration } from '../../types.ts';
import { SafeImage } from '../SafeImage.tsx';
import { uploadBinaryWithProgress } from './adminTypes.ts';

interface AdminUiDesignerPanelProps {
  authToken: string;
  draftUi: UiConfiguration;
  setDraftUi: React.Dispatch<React.SetStateAction<UiConfiguration | null>>;
  uiVersions: UiConfiguration[];
  banners: BannerItem[];
  onSaveUi: (action: 'draft' | 'publish') => Promise<void>;
  onRestoreUi: (restoreId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const THEME_PRESETS: Record<
  'obsidian_gold' | 'midnight_sapphire' | 'crimson_cinema',
  { accentColor: string; primaryBgColor: string; surfaceColor: string; label: string }
> = {
  obsidian_gold: {
    label: 'Obsidian Gold (Default)',
    accentColor: '#D4AF37',
    primaryBgColor: '#0B0B0F',
    surfaceColor: '#14141B',
  },
  midnight_sapphire: {
    label: 'Midnight Sapphire',
    accentColor: '#60A5FA',
    primaryBgColor: '#070B14',
    surfaceColor: '#0F172A',
  },
  crimson_cinema: {
    label: 'Crimson Cinema',
    accentColor: '#F59E0B',
    primaryBgColor: '#12080A',
    surfaceColor: '#1F1114',
  },
};

export const AdminUiDesignerPanel: React.FC<AdminUiDesignerPanelProps> = ({
  authToken,
  draftUi,
  setDraftUi,
  uiVersions,
  banners,
  onSaveUi,
  onRestoreUi,
  onRefresh,
  onToast,
}) => {
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerRoute, setBannerRoute] = useState('movies');
  const [bannerImage, setBannerImage] = useState('/src/assets/images/hero_cinema_banner_1796380504646.jpg');
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [confirmDeleteBannerId, setConfirmDeleteBannerId] = useState<string | null>(null);
  const [newSectionKey, setNewSectionKey] = useState('featured_songs');
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionDesc, setNewSectionDesc] = useState('');

  const handleUploadAsset = async (file: File, target: 'logo' | 'icon' | 'banner') => {
    try {
      setUploadPct(5);
      const asset = await uploadBinaryWithProgress(file, authToken, (pct) => setUploadPct(pct));
      if (target === 'logo') {
        setDraftUi((prev) => (prev ? { ...prev, logoUrl: asset.storagePath } : prev));
      } else if (target === 'icon') {
        setDraftUi((prev) => (prev ? { ...prev, iconUrl: asset.storagePath } : prev));
      } else {
        setBannerImage(asset.storagePath);
      }
      onToast(`Uploaded ${file.name} (${asset.storagePath}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      window.setTimeout(() => setUploadPct(null), 600);
    }
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const arr = [...draftUi.sectionsOrder];
    const target = idx + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    setDraftUi({ ...draftUi, sectionsOrder: arr });
  };

  const toggleSectionHidden = (secKey: string) => {
    const hidden = new Set(draftUi.hiddenSections);
    if (hidden.has(secKey)) hidden.delete(secKey);
    else hidden.add(secKey);
    const nextCat = (draftUi.homepageCatalogue || []).map((c) =>
      c.key === secKey ? { ...c, visible: !hidden.has(secKey) } : c
    );
    setDraftUi({ ...draftUi, hiddenSections: Array.from(hidden), homepageCatalogue: nextCat });
  };

  const homepageCatalogue: HomepageSectionItem[] =
    draftUi.homepageCatalogue && draftUi.homepageCatalogue.length > 0
      ? [...draftUi.homepageCatalogue].sort((a, b) => a.sortOrder - b.sortOrder)
      : draftUi.sectionsOrder.map((key, idx) => ({
          id: `hc_${key}`,
          key,
          title: key.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
          description: '',
          visible: !draftUi.hiddenSections.includes(key),
          sortOrder: idx + 1,
          maxItems: 8,
        }));

  const updateCatalogueSection = (key: string, patch: Partial<HomepageSectionItem>) => {
    const next = homepageCatalogue.map((s) => (s.key === key ? { ...s, ...patch } : s));
    const sorted = [...next].sort((a, b) => a.sortOrder - b.sortOrder);
    const hidden = sorted.filter((s) => !s.visible).map((s) => s.key);
    setDraftUi({
      ...draftUi,
      homepageCatalogue: sorted,
      sectionsOrder: sorted.map((s) => s.key),
      hiddenSections: hidden,
    });
  };

  const moveCatalogueSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= homepageCatalogue.length) return;
    const arr = [...homepageCatalogue];
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    const normalized = arr.map((item, i) => ({ ...item, sortOrder: i + 1 }));
    setDraftUi({
      ...draftUi,
      homepageCatalogue: normalized,
      sectionsOrder: normalized.map((s) => s.key),
      hiddenSections: normalized.filter((s) => !s.visible).map((s) => s.key),
    });
  };

  const handleAddCatalogueSection = () => {
    if (!newSectionTitle.trim()) return;
    const key = newSectionKey.trim();
    if (homepageCatalogue.some((s) => s.key === key)) {
      updateCatalogueSection(key, {
        title: newSectionTitle.trim(),
        description: newSectionDesc.trim(),
        visible: true,
      });
    } else {
      const next: HomepageSectionItem[] = [
        ...homepageCatalogue,
        {
          id: `hc_${Date.now()}`,
          key,
          title: newSectionTitle.trim(),
          description: newSectionDesc.trim(),
          visible: true,
          sortOrder: homepageCatalogue.length + 1,
          maxItems: 8,
        },
      ];
      setDraftUi({
        ...draftUi,
        homepageCatalogue: next,
        sectionsOrder: next.map((s) => s.key),
      });
    }
    setNewSectionTitle('');
    setNewSectionDesc('');
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerTitle.trim()) return;
    const payload = {
      id: editingBannerId || undefined,
      title: bannerTitle.trim(),
      subtitle: bannerSubtitle.trim() || 'Featured worldwide stream on PAMZ.',
      imageUrl: bannerImage,
      targetRoute: bannerRoute,
      sortOrder: editingBannerId
        ? banners.find((b) => b.id === editingBannerId)?.sortOrder || 1
        : banners.length + 1,
      status: 'published',
    };
    const resp = await fetch('/api/admin/content/banners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      setBannerTitle('');
      setBannerSubtitle('');
      setEditingBannerId(null);
      await onRefresh();
      onToast(editingBannerId ? 'Banner updated.' : 'New homepage banner published.');
    }
  };

  const handleDeleteBanner = async (id: string) => {
    const resp = await fetch(`/api/admin/content/banners/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (resp.ok) {
      setConfirmDeleteBannerId(null);
      await onRefresh();
      onToast('Banner removed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold">UI Designer &amp; Homepage Catalogue CMS</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Customize colors, logos, icons, typography, banners, homepage catalogue titles/order/visibility, and preview live.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSaveUi('draft')}
            className="min-h-[40px] px-4 rounded-xl border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#D4AF37]"
          >
            <Save className="w-4 h-4" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            onClick={() => onSaveUi('publish')}
            className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold hover:bg-[#E5C158]"
          >
            Publish Live
          </button>
        </div>
      </div>

      {uploadPct !== null && (
        <div className="rounded-xl bg-[#14141B] border border-[#D4AF37]/40 p-3 space-y-1.5">
          <div className="flex justify-between text-xs">
            <span>Uploading design asset…</span>
            <span className="font-mono-tabular text-[#D4AF37]">{uploadPct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-[#D4AF37] transition-all" style={{ width: `${uploadPct}%` }} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Left Controls */}
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#D4AF37]">Brand, Logo &amp; Colors</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">App Name</label>
                <input
                  type="text"
                  value={draftUi.appName}
                  onChange={(e) => setDraftUi({ ...draftUi, appName: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tagline</label>
                <input
                  type="text"
                  value={draftUi.tagline}
                  onChange={(e) => setDraftUi({ ...draftUi, tagline: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs text-slate-400">Brand Logo</label>
                <div className="flex items-center gap-2">
                  <SafeImage src={draftUi.logoUrl} alt="Logo" className="w-10 h-10 rounded-lg object-cover border border-white/15 shrink-0" />
                  <label className="flex-1 min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs flex items-center gap-2 cursor-pointer hover:border-[#D4AF37]/50">
                    <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span className="truncate">Upload Logo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadAsset(f, 'logo');
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs text-slate-400">App Icon / Favicon</label>
                <div className="flex items-center gap-2">
                  <SafeImage src={draftUi.iconUrl || draftUi.logoUrl} alt="Icon" className="w-10 h-10 rounded-lg object-cover border border-white/15 shrink-0" />
                  <label className="flex-1 min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs flex items-center gap-2 cursor-pointer hover:border-[#D4AF37]/50">
                    <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span className="truncate">Upload App Icon</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadAsset(f, 'icon');
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Theme Preset</label>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(THEME_PRESETS) as Array<keyof typeof THEME_PRESETS>).map((key) => {
                  const preset = THEME_PRESETS[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setDraftUi({
                          ...draftUi,
                          themePreset: key,
                          accentColor: preset.accentColor,
                          primaryBgColor: preset.primaryBgColor,
                          surfaceColor: preset.surfaceColor,
                        })
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs border ${
                        draftUi.themePreset === key
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37] font-semibold'
                          : 'border-white/10 text-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Accent Color</label>
                <input
                  type="color"
                  value={draftUi.accentColor || '#D4AF37'}
                  onChange={(e) => setDraftUi({ ...draftUi, themePreset: 'custom', accentColor: e.target.value })}
                  className="h-10 w-full rounded-lg bg-transparent border border-white/15"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Dark Background</label>
                <input
                  type="color"
                  value={draftUi.primaryBgColor || '#0B0B0F'}
                  onChange={(e) => setDraftUi({ ...draftUi, themePreset: 'custom', primaryBgColor: e.target.value })}
                  className="h-10 w-full rounded-lg bg-transparent border border-white/15"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Card Surface</label>
                <input
                  type="color"
                  value={draftUi.surfaceColor || '#14141B'}
                  onChange={(e) => setDraftUi({ ...draftUi, themePreset: 'custom', surfaceColor: e.target.value })}
                  className="h-10 w-full rounded-lg bg-transparent border border-white/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Display Font</label>
                <select
                  value={draftUi.fontDisplay || 'Playfair Display'}
                  onChange={(e) => setDraftUi({ ...draftUi, fontDisplay: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
                >
                  <option value="Playfair Display">Playfair Display</option>
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="Georgia">Georgia Serif</option>
                  <option value="system-ui">System UI</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Body Font</label>
                <select
                  value={draftUi.fontBody || 'Plus Jakarta Sans'}
                  onChange={(e) => setDraftUi({ ...draftUi, fontBody: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
                >
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="system-ui">System UI</option>
                  <option value="JetBrains Mono">JetBrains Mono</option>
                  <option value="Georgia">Georgia</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Navigation Layout</label>
                <select
                  value={draftUi.navLayout || 'bottom_and_sidebar'}
                  onChange={(e) =>
                    setDraftUi({
                      ...draftUi,
                      navLayout: e.target.value as UiConfiguration['navLayout'],
                    })
                  }
                  className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
                >
                  <option value="bottom_and_sidebar">Bottom + Desktop Sidebar</option>
                  <option value="compact_sidebar">Compact Icon Sidebar</option>
                  <option value="minimal">Minimal Top + Bottom</option>
                </select>
              </div>
            </div>
          </div>

          {/* Homepage Catalogue CMS Editor */}
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#D4AF37] inline-flex items-center gap-2">
              <LayoutList className="w-4 h-4" />
              <span>Homepage Catalogue Section Editor</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <select
                value={newSectionKey}
                onChange={(e) => setNewSectionKey(e.target.value)}
                className="min-h-[36px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5"
              >
                <option value="featured_songs">featured_songs</option>
                <option value="music_categories">music_categories</option>
                <option value="new_albums">new_albums</option>
                <option value="artists">artists</option>
                <option value="videos">videos</option>
                <option value="trending_movies">trending_movies</option>
                <option value="latest_series">latest_series</option>
                <option value="books">books</option>
                <option value="podcasts">podcasts</option>
              </select>
              <input
                type="text"
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder="Custom Section Title"
                className="min-h-[36px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3"
              />
              <button
                type="button"
                onClick={handleAddCatalogueSection}
                className="min-h-[36px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] font-semibold"
              >
                Apply / Add Section
              </button>
            </div>
            <input
              type="text"
              value={newSectionDesc}
              onChange={(e) => setNewSectionDesc(e.target.value)}
              placeholder="Optional subtitle / description for this homepage row…"
              className="w-full min-h-[36px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
            />

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {homepageCatalogue.map((sec, idx) => (
                <div
                  key={sec.key}
                  className="rounded-xl bg-[#0B0B0F] border border-white/10 p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-[11px] text-[#D4AF37]">
                      #{sec.sortOrder} · {sec.key}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveCatalogueSection(idx, -1)}
                        className="p-1 hover:bg-white/10 rounded"
                        aria-label="Move catalogue section up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveCatalogueSection(idx, 1)}
                        className="p-1 hover:bg-white/10 rounded"
                        aria-label="Move catalogue section down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCatalogueSection(sec.key, { visible: !sec.visible })}
                        className="p-1 hover:bg-white/10 rounded text-[#D4AF37]"
                        aria-label="Toggle catalogue visibility"
                      >
                        {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={sec.title}
                      onChange={(e) => updateCatalogueSection(sec.key, { title: e.target.value })}
                      placeholder="Section Title"
                      className="sm:col-span-2 min-h-[34px] rounded-lg bg-[#14141B] border border-white/10 px-2.5"
                    />
                    <input
                      type="number"
                      min={2}
                      max={24}
                      value={sec.maxItems || 8}
                      onChange={(e) =>
                        updateCatalogueSection(sec.key, { maxItems: Math.max(2, Number(e.target.value) || 8) })
                      }
                      title="Max items shown on Home"
                      className="min-h-[34px] rounded-lg bg-[#14141B] border border-white/10 px-2.5 font-mono-tabular"
                    />
                  </div>
                  <input
                    type="text"
                    value={sec.description || ''}
                    onChange={(e) => updateCatalogueSection(sec.key, { description: e.target.value })}
                    placeholder="Section description (optional)"
                    className="w-full min-h-[32px] rounded-lg bg-[#14141B] border border-white/10 px-2.5 text-[11px] text-slate-300"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Quick Sections Reordering + Rollback */}
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#D4AF37]">Quick Sections Visibility &amp; Rollback</h3>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {draftUi.sectionsOrder.map((sec, idx) => {
                const isHidden = draftUi.hiddenSections.includes(sec);
                return (
                  <div
                    key={sec}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#0B0B0F] border border-white/10 px-3 py-2 text-xs"
                  >
                    <span className={`capitalize ${isHidden ? 'line-through text-slate-500' : 'text-white'}`}>
                      {sec.replace(/_/g, ' ')}
                    </span>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => moveSection(idx, -1)} className="p-1.5 hover:bg-white/10 rounded-lg" aria-label="Move up">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => moveSection(idx, 1)} className="p-1.5 hover:bg-white/10 rounded-lg" aria-label="Move down">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSectionHidden(sec)}
                        className="p-1.5 hover:bg-white/10 rounded-lg text-[#D4AF37]"
                        aria-label="Toggle visibility"
                      >
                        {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <h4 className="text-xs font-semibold text-slate-400">Version History &amp; Rollback</h4>
              {uiVersions.slice(0, 5).map((v) => (
                <div key={v.id} className="flex items-center justify-between text-xs py-1">
                  <span>
                    v{v.version} · <strong className="capitalize text-[#D4AF37]">{v.status}</strong> · {new Date(v.updatedAt).toLocaleDateString()}
                  </span>
                  {v.status !== 'published' && (
                    <button
                      type="button"
                      onClick={() => onRestoreUi(v.id)}
                      className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Live App Preview + Homepage Banners CRUD */}
        <div className="space-y-6">
          {/* Live Interactive Preview */}
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#D4AF37]">Live App Theme &amp; Layout Preview</h3>
              <span className="text-[11px] text-slate-400">Preview updates before publishing</span>
            </div>
            <div
              className="rounded-2xl border border-white/15 overflow-hidden p-4 space-y-4 transition-colors"
              style={{
                backgroundColor: draftUi.primaryBgColor || '#0B0B0F',
                fontFamily: draftUi.fontBody || 'Plus Jakarta Sans',
              }}
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <SafeImage src={draftUi.logoUrl} alt="Preview Logo" className="w-8 h-8 rounded-lg object-cover" />
                  <div>
                    <p
                      className="text-sm font-bold text-white"
                      style={{ fontFamily: draftUi.fontDisplay || 'Playfair Display' }}
                    >
                      {draftUi.appName}
                    </p>
                    <p className="text-[10px] text-slate-300">{draftUi.tagline}</p>
                  </div>
                </div>
                <span
                  className="px-2.5 py-1 rounded-lg text-[10px] font-bold text-[#0B0B0F]"
                  style={{ backgroundColor: draftUi.accentColor || '#D4AF37' }}
                >
                  {draftUi.navLayout === 'compact_sidebar' ? 'Compact Sidebar' : draftUi.navLayout === 'minimal' ? 'Minimal Nav' : 'Full Nav'}
                </span>
              </div>

              {banners[0] && !draftUi.hiddenSections.includes('banners') && (
                <div className="relative rounded-xl overflow-hidden h-28 flex items-end p-3">
                  <SafeImage src={banners[0].imageUrl} alt={banners[0].title} className="absolute inset-0 w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/60" />
                  <div className="relative z-10">
                    <p className="text-xs font-bold text-white" style={{ fontFamily: draftUi.fontDisplay || 'Playfair Display' }}>
                      {banners[0].title}
                    </p>
                    <p className="text-[10px] text-slate-200 line-clamp-1">{banners[0].subtitle}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {draftUi.sectionsOrder
                  .filter((s) => !draftUi.hiddenSections.includes(s) && s !== 'banners')
                  .slice(0, 4)
                  .map((s) => (
                    <div
                      key={s}
                      className="rounded-xl border border-white/10 p-2.5"
                      style={{ backgroundColor: draftUi.surfaceColor || '#14141B' }}
                    >
                      <p className="text-[10px] font-semibold capitalize" style={{ color: draftUi.accentColor || '#D4AF37' }}>
                        {s.replace(/_/g, ' ')}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">Active section slot</p>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {/* Homepage Banners Manager */}
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#D4AF37] inline-flex items-center gap-2">
              <ImageIcon className="w-4 h-4" />
              <span>Hero &amp; Spotlight Banners ({banners.length})</span>
            </h3>
            <form onSubmit={handleSaveBanner} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={bannerTitle}
                  onChange={(e) => setBannerTitle(e.target.value)}
                  placeholder="Banner headline"
                  className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
                <select
                  value={bannerRoute}
                  onChange={(e) => setBannerRoute(e.target.value)}
                  className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-2.5 text-xs"
                >
                  <option value="movies">Target: Movies</option>
                  <option value="music">Target: Music</option>
                  <option value="library">Target: Library</option>
                  <option value="downloads">Target: Downloads</option>
                </select>
              </div>
              <input
                type="text"
                value={bannerSubtitle}
                onChange={(e) => setBannerSubtitle(e.target.value)}
                placeholder="Subtitle description"
                className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[38px] px-3 rounded-xl bg-[#0B0B0F] border border-white/15 text-xs inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Upload Banner Art</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAsset(f, 'banner');
                    }}
                  />
                </label>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1 ml-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingBannerId ? 'Update Banner' : 'Add Banner'}</span>
                </button>
                {editingBannerId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBannerId(null);
                      setBannerTitle('');
                      setBannerSubtitle('');
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-white/15 text-xs"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="divide-y divide-white/10">
              {banners.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SafeImage src={b.imageUrl} alt={b.title} className="w-14 h-9 rounded-lg object-cover shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{b.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">Route: {b.targetRoute} · {b.status}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBannerId(b.id);
                        setBannerTitle(b.title);
                        setBannerSubtitle(b.subtitle);
                        setBannerRoute(b.targetRoute);
                        setBannerImage(b.imageUrl);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-white/15 hover:border-[#D4AF37]"
                    >
                      Edit
                    </button>
                    {confirmDeleteBannerId === b.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteBanner(b.id)}
                        className="px-2.5 py-1 rounded-lg bg-red-500 text-white font-semibold"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBannerId(b.id)}
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                        aria-label={`Delete banner ${b.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
