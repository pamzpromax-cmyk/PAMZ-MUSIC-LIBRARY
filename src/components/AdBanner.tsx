import React, { useEffect, useRef } from 'react';
import { ExternalLink, Megaphone } from 'lucide-react';
import type { AdvertisementItem } from '../types.ts';

interface AdBannerProps {
  ad?: AdvertisementItem;
  onTrack: (type: 'ad_impression' | 'ad_click', adId: string) => void;
  onAction?: (ad: AdvertisementItem) => void;
}

export const AdBanner: React.FC<AdBannerProps> = ({ ad, onTrack, onAction }) => {
  const trackedRef = useRef<string | null>(null);

  useEffect(() => {
    if (ad && trackedRef.current !== ad.id) {
      trackedRef.current = ad.id;
      onTrack('ad_impression', ad.id);
    }
  }, [ad, onTrack]);

  if (!ad || !ad.enabled) return null;

  return (
    <aside
      aria-label="Sponsored advertisement"
      className="rounded-2xl bg-slate-100 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 text-[#B58F1F] dark:text-[#D4AF37] flex items-center justify-center shrink-0">
          <Megaphone className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Sponsored</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular truncate">{ad.adUnitId}</span>
          </div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-[#F5F2EB] mt-0.5 truncate">
            {ad.title}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
            {ad.body}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          onTrack('ad_click', ad.id);
          onAction?.(ad);
        }}
        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl border border-[#D4AF37]/40 text-[#9B7815] dark:text-[#D4AF37] text-xs font-semibold hover:bg-[#D4AF37]/10 transition-colors whitespace-nowrap shrink-0"
      >
        <span>{ad.ctaLabel || 'Explore'}</span>
        <ExternalLink className="w-3.5 h-3.5" />
      </button>
    </aside>
  );
};
