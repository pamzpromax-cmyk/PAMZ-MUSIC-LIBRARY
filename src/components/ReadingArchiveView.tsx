import React, { useMemo, useState } from 'react';
import { BookOpen, Download, Headphones, Mic, Mic2, Play, Search } from 'lucide-react';
import type {
  ActiveAudioTrack,
  AdvertisementItem,
  Audiobook,
  Book,
  Podcast,
  PodcastEpisode,
  ReadingProgressItem,
} from '../types.ts';
import { AdBanner } from './AdBanner.tsx';
import { SafeImage } from './SafeImage.tsx';

interface ReadingArchiveViewProps {
  books: Book[];
  audiobooks: Audiobook[];
  podcasts: Podcast[];
  podcastEpisodes: PodcastEpisode[];
  readingProgress: ReadingProgressItem[];
  ads: AdvertisementItem[];
  onOpenBook: (book: Book) => void;
  onPlayAudio: (track: ActiveAudioTrack, queue?: ActiveAudioTrack[]) => void;
  onDownloadItem: (item: {
    mediaId: string;
    mediaType: 'book' | 'audiobook' | 'podcast_episode';
    title: string;
    subtitle: string;
    artworkUrl: string;
  }) => void;
  onOpenVoiceTools: () => void;
  onTrackAd: (type: 'ad_impression' | 'ad_click', adId: string) => void;
}

export const ReadingArchiveView: React.FC<ReadingArchiveViewProps> = ({
  books,
  audiobooks,
  podcasts,
  podcastEpisodes,
  readingProgress,
  ads,
  onOpenBook,
  onPlayAudio,
  onDownloadItem,
  onOpenVoiceTools,
  onTrackAd,
}) => {
  const [subTab, setSubTab] = useState<'books' | 'audiobooks' | 'podcasts'>('books');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [selectedPodcast, setSelectedPodcast] = useState<Podcast | null>(null);

  const categories = useMemo(() => ['All', ...Array.from(new Set(books.map((b) => b.category)))], [books]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books.filter((b) => {
      const matchCat = selectedCategory === 'All' || b.category === selectedCategory;
      const matchQ = !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [books, selectedCategory, query]);

  const libraryAd = ads.find((a) => a.placement === 'library_feed') || ads[1] || ads[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
            eBooks, Audiobooks &amp; Podcasts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Read digital books with saved bookmarks or stream audiobooks and podcasts
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search books, authors, shows…"
              className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 pl-10 pr-3.5 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={onOpenVoiceTools}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#D4AF37]/40 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Mic className="w-4 h-4" />
            <span>Voice Notes</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'books', label: 'eBooks / PDF / EPUB' },
          { id: 'audiobooks', label: 'Audiobooks' },
          { id: 'podcasts', label: 'Podcasts' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setSubTab(t.id as typeof subTab);
              setSelectedPodcast(null);
            }}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              subTab === t.id
                ? 'bg-[#D4AF37] text-[#0B0B0F]'
                : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'books' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSelectedCategory(c)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                  selectedCategory === c
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredBooks.map((book) => {
              const prog = readingProgress.find((r) => r.bookId === book.id);
              const pct = prog ? Math.round((prog.currentPage / Math.max(1, prog.totalPages)) * 100) : 0;
              return (
                <div
                  key={book.id}
                  className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 flex flex-col justify-between gap-4"
                >
                  <div className="flex gap-4">
                    <SafeImage src={book.coverUrl} alt={book.title} className="w-20 h-28 rounded-xl object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-medium text-[#B58F1F] dark:text-[#D4AF37] uppercase">
                        {book.format} · {book.category}
                      </p>
                      <h3 className="text-base font-display font-bold text-slate-900 dark:text-white line-clamp-2 mt-0.5">
                        {book.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">{book.author}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-2">
                        {book.description}
                      </p>
                    </div>
                  </div>

                  {prog && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-500 font-mono-tabular">
                        <span>Progress: Page {prog.currentPage}/{prog.totalPages}</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                        <div className="h-full bg-[#D4AF37]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenBook(book)}
                      className="flex-1 min-h-[40px] rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>{prog ? 'Continue Reading' : 'Read Book'}</span>
                    </button>
                    {book.downloadAllowed && (
                      <button
                        type="button"
                        aria-label={`Download ${book.title}`}
                        onClick={() =>
                          onDownloadItem({
                            mediaId: book.id,
                            mediaType: 'book',
                            title: book.title,
                            subtitle: `${book.author} · ${book.format.toUpperCase()}`,
                            artworkUrl: book.coverUrl,
                          })
                        }
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:border-[#D4AF37]"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'audiobooks' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {audiobooks.map((ab) => {
            const track: ActiveAudioTrack = {
              id: ab.id,
              mediaType: 'audiobook',
              title: ab.title,
              subtitle: `${ab.author} · Narrated by ${ab.narrator}`,
              artworkUrl: ab.coverUrl,
              streamUrl: ab.streamUrl,
              durationSec: ab.durationSec,
              downloadAllowed: ab.downloadAllowed,
            };
            return (
              <div
                key={ab.id}
                className="flex items-center gap-4 rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4"
              >
                <SafeImage src={ab.coverUrl} alt={ab.title} className="w-20 h-20 rounded-xl object-cover shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-[#D4AF37]">{ab.category}</p>
                  <h3 className="text-base font-display font-bold truncate">{ab.title}</h3>
                  <p className="text-xs text-slate-500 truncate mt-0.5">
                    {ab.author} · Narrated by {ab.narrator}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlayAudio(track, [track])}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span>Listen</span>
                    </button>
                    {ab.downloadAllowed && (
                      <button
                        type="button"
                        onClick={() =>
                          onDownloadItem({
                            mediaId: ab.id,
                            mediaType: 'audiobook',
                            title: ab.title,
                            subtitle: ab.author,
                            artworkUrl: ab.coverUrl,
                          })
                        }
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'podcasts' && (
        selectedPodcast ? (
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4">
            <button
              type="button"
              onClick={() => setSelectedPodcast(null)}
              className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
            >
              ← All Podcasts
            </button>
            <div className="flex items-center gap-4">
              <SafeImage src={selectedPodcast.coverUrl} alt={selectedPodcast.title} className="w-20 h-20 rounded-2xl object-cover" />
              <div>
                <h2 className="text-xl font-display font-bold">{selectedPodcast.title}</h2>
                <p className="text-xs text-slate-500">{selectedPodcast.host} · {selectedPodcast.category}</p>
              </div>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {podcastEpisodes
                .filter((pe) => pe.podcastId === selectedPodcast.id)
                .map((pe) => {
                  const track: ActiveAudioTrack = {
                    id: pe.id,
                    mediaType: 'podcast_episode',
                    title: pe.title,
                    subtitle: selectedPodcast.title,
                    artworkUrl: selectedPodcast.coverUrl,
                    streamUrl: pe.streamUrl,
                    durationSec: pe.durationSec,
                    downloadAllowed: pe.downloadAllowed,
                  };
                  return (
                    <div key={pe.id} className="flex items-center justify-between gap-3 py-3">
                      <button
                        type="button"
                        onClick={() => onPlayAudio(track, [track])}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="text-sm font-semibold truncate">{pe.title}</p>
                        <p className="text-xs text-slate-500 line-clamp-1">{pe.description}</p>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayAudio(track, [track])}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-[#D4AF37] text-[#0B0B0F]"
                          aria-label={`Play ${pe.title}`}
                        >
                          <Play className="w-4 h-4 fill-current" />
                        </button>
                        {pe.downloadAllowed && (
                          <button
                            type="button"
                            onClick={() =>
                              onDownloadItem({
                                mediaId: pe.id,
                                mediaType: 'podcast_episode',
                                title: pe.title,
                                subtitle: selectedPodcast.title,
                                artworkUrl: selectedPodcast.coverUrl,
                              })
                            }
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-white/15"
                            aria-label={`Download ${pe.title}`}
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {podcasts.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPodcast(p)}
                className="flex items-center gap-4 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50"
              >
                <SafeImage src={p.coverUrl} alt={p.title} className="w-20 h-20 rounded-xl object-cover shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs text-[#D4AF37] font-medium">{p.category}</p>
                  <h3 className="text-base font-display font-bold truncate">{p.title}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{p.host}</p>
                  <p className="text-xs text-slate-500 line-clamp-2 mt-1">{p.description}</p>
                </div>
                <Mic2 className="w-5 h-5 text-[#D4AF37] shrink-0" />
              </button>
            ))}
          </div>
        )
      )}

      <AdBanner
        ad={libraryAd}
        onTrack={onTrackAd}
        onAction={() => {
          if (subTab === 'books' && audiobooks[0]) {
            setSubTab('audiobooks');
          } else if (subTab === 'audiobooks' && podcasts[0]) {
            setSubTab('podcasts');
          } else {
            setSubTab('books');
            if (books[0]) onOpenBook(books[0]);
          }
        }}
      />
    </div>
  );
};
