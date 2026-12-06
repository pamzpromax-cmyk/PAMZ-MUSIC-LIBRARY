import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  Heart,
  ListMusic,
  Maximize2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ActiveAudioTrack, Book, Playlist } from '../types.ts';
import { resolveApiUrl } from '../utils/api.ts';
import { SafeImage } from './SafeImage.tsx';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface AudioPlayerProps {
  track: ActiveAudioTrack | null;
  queue: ActiveAudioTrack[];
  isPlaying: boolean;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  audioQuality: string;
  audioOutput: 'speaker' | 'wired' | 'bluetooth';
  playbackSpeed: number;
  isFavorite: boolean;
  playlists: Playlist[];
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onChangeQuality: (q: 'low' | 'standard' | 'high' | 'lossless') => void;
  onChangeOutput: (o: 'speaker' | 'wired' | 'bluetooth') => void;
  onChangeSpeed: (s: number) => void;
  onToggleFavorite: () => void;
  onAddToPlaylist: (playlistId: string) => void;
  onDownloadTrack: () => void;
  onSelectFromQueue: (t: ActiveAudioTrack) => void;
  onProgressTick: (posSec: number, durSec: number) => void;
  onTimeUpdateSec?: (posSec: number, durSec: number) => void;
  onVerifiedPlay?: (trackId: string, playbackId: string, posSec: number, durSec: number) => void;
  onEnded: () => void;
}

export const PersistentAudioEngine: React.FC<AudioPlayerProps> = ({
  track,
  queue,
  isPlaying,
  shuffle,
  repeatMode,
  audioQuality,
  audioOutput,
  playbackSpeed,
  isFavorite,
  playlists,
  onTogglePlay,
  onNext,
  onPrev,
  onToggleShuffle,
  onCycleRepeat,
  onChangeQuality,
  onChangeOutput,
  onChangeSpeed,
  onToggleFavorite,
  onAddToPlaylist,
  onDownloadTrack,
  onSelectFromQueue,
  onProgressTick,
  onTimeUpdateSec,
  onVerifiedPlay,
  onEnded,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playSessionRef = useRef<{ trackId: string; playbackId: string; tracked: boolean }>({
    trackId: '',
    playbackId: '',
    tracked: false,
  });
  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [showPlaylistMenu, setShowPlaylistMenu] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [sinkDevices, setSinkDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioError, setAudioError] = useState<string | null>(null);

  useEffect(() => {
    setAudioError(null);
    if (track?.id) {
      playSessionRef.current = {
        trackId: track.id,
        playbackId: `${track.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tracked: false,
      };
    }
  }, [track?.id]);

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices
        .enumerateDevices()
        .then((devs) => setSinkDevices(devs.filter((d) => d.kind === 'audiooutput')))
        .catch(() => {});
    }
  }, [expanded]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;
    el.playbackRate = playbackSpeed;
  }, [playbackSpeed, track]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;
    el.volume = muted ? 0 : volume;
  }, [volume, muted, track]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;
    if (isPlaying) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [isPlaying, track]);

  // Smooth 500ms timeline updates for progress bar & synced lyrics without flooding cloud history API
  useEffect(() => {
    if (!track || !isPlaying) return;
    const timer = window.setInterval(() => {
      const el = audioRef.current;
      if (!el) return;
      const dur = el.duration || track.durationSec || 0;
      setCurrentTime(el.currentTime);
      setDuration(dur);
      onTimeUpdateSec?.(el.currentTime, dur);
    }, 500);
    return () => window.clearInterval(timer);
  }, [track, isPlaying, onTimeUpdateSec]);

  // Lock-screen / OS MediaSession API integration
  useEffect(() => {
    if (!track || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.subtitle,
        album: 'PAMZ MUSIC & LIBRARY',
        artwork: track.artworkUrl ? [{ src: track.artworkUrl, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => onTogglePlay());
      navigator.mediaSession.setActionHandler('pause', () => onTogglePlay());
      navigator.mediaSession.setActionHandler('nexttrack', () => onNext());
      navigator.mediaSession.setActionHandler('previoustrack', () => onPrev());
    } catch {
      // ignore unsupported mediaSession actions
    }
  }, [track, onTogglePlay, onNext, onPrev]);

  const handleSinkSwitch = async (deviceId: string) => {
    const el = audioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el?.setSinkId) {
      try {
        await el.setSinkId(deviceId);
      } catch {
        // fallback cleanly
      }
    }
  };

  if (!track) return null;

  return (
    <>
      <audio
        ref={audioRef}
        src={resolveApiUrl(track.streamUrl)}
        loop={repeatMode === 'one'}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const effDur = Math.max(4, el.duration || track.durationSec || 20);
          setCurrentTime(el.currentTime);
          setDuration(el.duration || track.durationSec);
          const threshold = Math.min(5, Math.max(2, Math.floor(effDur * 0.2)));
          if (
            track.mediaType === 'song' &&
            !playSessionRef.current.tracked &&
            playSessionRef.current.trackId === track.id &&
            el.currentTime >= threshold
          ) {
            playSessionRef.current.tracked = true;
            onVerifiedPlay?.(track.id, playSessionRef.current.playbackId, el.currentTime, effDur);
          }
          if (Math.floor(el.currentTime) % 5 === 0) {
            onProgressTick(el.currentTime, el.duration || track.durationSec);
          }
        }}
        onLoadedMetadata={(e) => {
          setAudioError(null);
          setDuration(e.currentTarget.duration || track.durationSec);
          e.currentTarget.playbackRate = playbackSpeed;
          if (isPlaying) e.currentTarget.play().catch(() => {});
        }}
        onError={() => {
          setAudioError('Unable to stream this audio file right now. Check connection or try another track.');
        }}
        onEnded={() => {
          if (repeatMode !== 'one') onEnded();
        }}
      />

      {audioError && (
        <div className="fixed bottom-32 lg:bottom-20 left-2 right-2 lg:left-auto lg:right-6 lg:w-[420px] z-40 rounded-xl bg-red-950/95 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2 shadow-xl">
          <span>{audioError}</span>
          <button
            type="button"
            onClick={() => setAudioError(null)}
            className="text-red-300 hover:text-white shrink-0 font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compact Persistent Mini-Player */}
      <div className="fixed bottom-16 lg:bottom-4 left-2 right-2 lg:left-auto lg:right-6 lg:w-[420px] z-30 rounded-2xl bg-white/95 dark:bg-[#14141B]/95 backdrop-blur-md border border-slate-200 dark:border-[#D4AF37]/30 shadow-2xl overflow-hidden">
        <div className="h-0.5 w-full bg-slate-200 dark:bg-white/10">
          <div
            className="h-full bg-[#D4AF37] transition-all duration-150"
            style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex items-center gap-3 min-w-0 flex-1 text-left"
          >
            <SafeImage
              src={track.artworkUrl}
              alt={track.title}
              className="w-10 h-10 rounded-xl object-cover shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-[#F5F2EB] truncate">
                {track.title}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {track.subtitle}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="Previous track"
              onClick={onPrev}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={onTogglePlay}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#D4AF37] text-[#0B0B0F] hover:bg-[#E5C158]"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              aria-label="Next track"
              onClick={onNext}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Full-Screen Audio Player */}
      {expanded && (
        <div className="fixed inset-0 z-50 bg-[#0B0B0F] text-[#F5F2EB] flex flex-col overflow-y-auto">
          <div className="flex items-center justify-between px-4 sm:px-8 py-4 border-b border-white/10">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-white/10"
              aria-label="Minimize player"
            >
              <ChevronDown className="w-6 h-6" />
            </button>
            <div className="text-center">
              <p className="text-xs text-[#D4AF37] font-semibold">Now Playing</p>
              <p className="text-xs text-slate-400 capitalize">{track.mediaType.replace('_', ' ')} · {audioQuality} audio</p>
            </div>
            <button
              type="button"
              onClick={() => setShowQueue((s) => !s)}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl ${showQueue ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'hover:bg-white/10'}`}
              aria-label="Toggle queue"
            >
              <ListMusic className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 max-w-4xl w-full mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
            <div className="flex flex-col items-center">
              <div className="w-64 h-64 sm:w-80 sm:h-80 rounded-3xl overflow-hidden border border-[#D4AF37]/30 shadow-2xl">
                <SafeImage
                  src={track.artworkUrl}
                  alt={track.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="mt-6 w-full flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-2xl font-display font-bold truncate">{track.title}</h2>
                  <p className="text-sm text-slate-400 truncate mt-0.5">{track.subtitle}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={onToggleFavorite}
                    className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl ${
                      isFavorite ? 'text-[#D4AF37]' : 'text-slate-400 hover:text-white'
                    }`}
                    aria-label="Favorite"
                  >
                    <Heart className={`w-5 h-5 ${isFavorite ? 'fill-[#D4AF37]' : ''}`} />
                  </button>
                  {track.downloadAllowed && (
                    <button
                      type="button"
                      onClick={onDownloadTrack}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-[#D4AF37]"
                      aria-label="Download track"
                    >
                      <Download className="w-5 h-5" />
                    </button>
                  )}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowPlaylistMenu((p) => !p)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-[#D4AF37]"
                      aria-label="Add to playlist"
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                    {showPlaylistMenu && (
                      <div className="absolute right-0 bottom-12 w-56 rounded-2xl bg-[#14141B] border border-white/15 p-2 shadow-2xl z-20">
                        <p className="px-2 py-1 text-xs font-semibold text-slate-400">Add to Playlist</p>
                        {playlists.length === 0 ? (
                          <p className="px-2 py-2 text-xs text-slate-500">Create a playlist in Music tab first.</p>
                        ) : (
                          playlists.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => {
                                onAddToPlaylist(pl.id);
                                setShowPlaylistMenu(false);
                              }}
                              className="w-full text-left px-2.5 py-2 text-xs rounded-lg hover:bg-white/10 truncate"
                            >
                              {pl.title}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {showQueue ? (
              <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4 max-h-[420px] overflow-y-auto space-y-2">
                <h3 className="text-sm font-semibold text-[#D4AF37] mb-3">Play Queue ({queue.length})</h3>
                {queue.map((qItem) => (
                  <button
                    key={qItem.id}
                    type="button"
                    onClick={() => onSelectFromQueue(qItem)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                      qItem.id === track.id ? 'bg-[#D4AF37]/15 border border-[#D4AF37]/40' : 'hover:bg-white/5'
                    }`}
                  >
                    <SafeImage src={qItem.artworkUrl} alt={qItem.title} className="w-10 h-10 rounded-lg object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{qItem.title}</p>
                      <p className="text-xs text-slate-400 truncate">{qItem.subtitle}</p>
                    </div>
                    <span className="text-xs font-mono-tabular text-slate-400">{formatTime(qItem.durationSec)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-6">
                {/* Scrubber */}
                <div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, duration)}
                    value={currentTime}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setCurrentTime(val);
                      if (audioRef.current) audioRef.current.currentTime = val;
                    }}
                    className="w-full accent-[#D4AF37]"
                  />
                  <div className="flex justify-between text-xs font-mono-tabular text-slate-400 mt-1">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                </div>

                {/* Primary Controls */}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl ${
                      shuffle ? 'text-[#D4AF37]' : 'text-slate-400 hover:text-white'
                    }`}
                    aria-label="Shuffle"
                  >
                    <Shuffle className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={onPrev}
                    className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl text-white hover:bg-white/10"
                    aria-label="Previous"
                  >
                    <SkipBack className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    className="w-16 h-16 rounded-full bg-[#D4AF37] text-[#0B0B0F] flex items-center justify-center hover:bg-[#E5C158] transition-transform active:scale-95"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 ml-1" />}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl text-white hover:bg-white/10"
                    aria-label="Next"
                  >
                    <SkipForward className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl ${
                      repeatMode !== 'off' ? 'text-[#D4AF37]' : 'text-slate-400 hover:text-white'
                    }`}
                    aria-label="Repeat mode"
                  >
                    {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
                  </button>
                </div>

                {/* Volume & Speed */}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10"
                    aria-label={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      setMuted(false);
                      setVolume(Number(e.target.value));
                    }}
                    className="flex-1 accent-[#D4AF37]"
                  />
                  <select
                    aria-label="Playback speed"
                    value={playbackSpeed}
                    onChange={(e) => onChangeSpeed(Number(e.target.value))}
                    className="min-h-[38px] rounded-xl bg-[#14141B] border border-white/15 px-2.5 text-xs font-mono-tabular text-white"
                  >
                    {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                      <option key={sp} value={sp}>
                        {sp}x
                      </option>
                    ))}
                  </select>
                </div>

                {/* Audio Output & Quality */}
                <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">Output Device</span>
                    <div className="flex items-center gap-1">
                      {[
                        { id: 'speaker', label: 'Speaker', Icon: Speaker },
                        { id: 'wired', label: 'Wired', Icon: Headphones },
                        { id: 'bluetooth', label: 'Bluetooth', Icon: Bluetooth },
                      ].map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeOutput(id as 'speaker' | 'wired' | 'bluetooth')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            audioOutput === id ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {sinkDevices.length > 0 && (
                    <select
                      aria-label="Hardware audio sink"
                      onChange={(e) => handleSinkSwitch(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs text-slate-300"
                    >
                      {sinkDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Audio Output (${d.deviceId.slice(0, 6)})`}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">Stream Quality</span>
                    <div className="flex items-center gap-1">
                      {(['low', 'standard', 'high', 'lossless'] as const).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => onChangeQuality(q)}
                          className={`px-2.5 py-1 rounded-lg text-xs capitalize ${
                            audioQuality === q ? 'bg-[#D4AF37] text-[#0B0B0F] font-semibold' : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

interface VideoPlayerModalProps {
  media: {
    id: string;
    mediaType: 'movie' | 'video' | 'episode' | 'device_video';
    title: string;
    subtitle: string;
    streamUrl: string;
    captionsUrl?: string;
    downloadAllowed?: boolean;
    initialPositionSec?: number;
  } | null;
  hasNextEpisode?: boolean;
  onNextEpisode?: () => void;
  onClose: () => void;
  onSavePosition: (posSec: number, durSec: number) => void;
  onVerifiedView?: (mediaId: string, playbackId: string, posSec: number, durSec: number) => void;
  onDownload?: (quality: string) => void;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  hasNextEpisode,
  onNextEpisode,
  onClose,
  onSavePosition,
  onVerifiedView,
  onDownload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewSessionRef = useRef<{ mediaId: string; playbackId: string; tracked: boolean }>({
    mediaId: '',
    playbackId: '',
    tracked: false,
  });
  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p'>('720p');
  const [speed, setSpeed] = useState(1);
  const [subtitlesOn, setSubtitlesOn] = useState(true);
  const [videoError, setVideoError] = useState<string | null>(null);

  useEffect(() => {
    setVideoError(null);
    if (media?.id) {
      viewSessionRef.current = {
        mediaId: media.id,
        playbackId: `${media.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tracked: false,
      };
    }
  }, [media?.id]);

  useEffect(() => {
    const tracks = videoRef.current?.textTracks;
    if (tracks && tracks[0]) {
      tracks[0].mode = subtitlesOn ? 'showing' : 'hidden';
    }
  }, [media?.id, subtitlesOn]);

  if (!media) return null;

  const isLocalBlobOrDevice = media.mediaType === 'device_video' || media.streamUrl.startsWith('blob:');
  const baseStreamUrl = isLocalBlobOrDevice ? media.streamUrl : resolveApiUrl(media.streamUrl);
  const resolvedUrl = isLocalBlobOrDevice
    ? baseStreamUrl
    : `${baseStreamUrl}${baseStreamUrl.includes('?') ? '&' : '?'}quality=${resolution}`;

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col">
      <div className="flex items-center justify-between px-4 sm:px-6 py-3 bg-black/80 border-b border-white/10">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-display font-bold truncate">{media.title}</h2>
          <p className="text-xs text-slate-400 truncate">{media.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!isLocalBlobOrDevice && (
            <select
              aria-label="Resolution"
              value={resolution}
              onChange={(e) => setResolution(e.target.value as '480p' | '720p' | '1080p')}
              className="min-h-[38px] rounded-xl bg-[#14141B] border border-white/15 px-2.5 text-xs"
            >
              <option value="480p">480p</option>
              <option value="720p">720p HD</option>
              <option value="1080p">1080p Full HD</option>
            </select>
          )}
          <select
            aria-label="Video speed"
            value={speed}
            onChange={(e) => {
              const sp = Number(e.target.value);
              setSpeed(sp);
              if (videoRef.current) videoRef.current.playbackRate = sp;
            }}
            className="min-h-[38px] rounded-xl bg-[#14141B] border border-white/15 px-2 text-xs font-mono-tabular"
          >
            {[0.75, 1, 1.25, 1.5, 2].map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSubtitlesOn((prev) => !prev)}
            className={`min-h-[38px] px-2.5 rounded-xl border text-xs inline-flex items-center gap-1 ${
              subtitlesOn ? 'border-[#D4AF37] text-[#D4AF37]' : 'border-white/15 text-slate-400'
            }`}
          >
            <Subtitles className="w-4 h-4" />
            <span className="hidden sm:inline">CC</span>
          </button>
          {media.downloadAllowed && onDownload && (
            <button
              type="button"
              onClick={() => onDownload(resolution)}
              className="min-h-[38px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Save</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => videoRef.current?.requestFullscreen?.().catch(() => {})}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-white/10"
            aria-label="Fullscreen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (videoRef.current) {
                onSavePosition(videoRef.current.currentTime, videoRef.current.duration || 1);
              }
              onClose();
            }}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-white/10"
            aria-label="Close video player"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center bg-black relative p-2 sm:p-6">
        <video
          ref={videoRef}
          src={resolvedUrl}
          controls
          autoPlay
          playsInline
          crossOrigin="anonymous"
          onLoadedMetadata={(e) => {
            setVideoError(null);
            const v = e.currentTarget;
            v.playbackRate = speed;
            if (media.initialPositionSec && media.initialPositionSec < (v.duration || 999) - 1) {
              v.currentTime = media.initialPositionSec;
            }
            if (v.textTracks && v.textTracks[0]) {
              v.textTracks[0].mode = subtitlesOn ? 'showing' : 'hidden';
            }
          }}
          onError={() => {
            setVideoError('Video playback could not load this stream. Check connection or switch resolution.');
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            const effDur = Math.max(4, v.duration || 16);
            const threshold = Math.min(5, Math.max(2, Math.floor(effDur * 0.2)));
            if (
              (media.mediaType === 'movie' || media.mediaType === 'video') &&
              !viewSessionRef.current.tracked &&
              viewSessionRef.current.mediaId === media.id &&
              v.currentTime >= threshold
            ) {
              viewSessionRef.current.tracked = true;
              onVerifiedView?.(media.id, viewSessionRef.current.playbackId, v.currentTime, effDur);
            }
            if (Math.floor(v.currentTime) % 8 === 0) {
              onSavePosition(v.currentTime, v.duration || 1);
            }
          }}
          className="max-h-full max-w-full w-full rounded-2xl border border-white/10 shadow-2xl"
        >
          {media.captionsUrl && (
            <track kind="subtitles" src={resolveApiUrl(media.captionsUrl)} srcLang="en" label="English" default />
          )}
        </video>

        {videoError && (
          <div className="absolute top-6 left-1/2 -translate-x-1/2 max-w-md w-[90%] rounded-xl bg-red-950/95 border border-red-500/40 px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-3 shadow-2xl">
            <span>{videoError}</span>
            <button
              type="button"
              onClick={() => setVideoError(null)}
              className="text-red-300 hover:text-white font-semibold shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {hasNextEpisode && onNextEpisode && (
          <button
            type="button"
            onClick={onNextEpisode}
            className="absolute bottom-10 right-10 min-h-[44px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold shadow-xl hover:bg-[#E5C158] inline-flex items-center gap-1.5"
          >
            <span>Next Episode</span>
            <SkipForward className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

interface BookReaderModalProps {
  book: Book | null;
  initialPage?: number;
  initialBookmarks?: number[];
  onClose: () => void;
  onSaveProgress: (page: number, total: number, bookmarks: number[]) => void;
  onDownloadBook: (book: Book) => void;
}

export const BookReaderModal: React.FC<BookReaderModalProps> = ({
  book,
  initialPage = 1,
  initialBookmarks = [],
  onClose,
  onSaveProgress,
  onDownloadBook,
}) => {
  const [page, setPage] = useState(initialPage);
  const [bookmarks, setBookmarks] = useState<number[]>(initialBookmarks);
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [readerTheme, setReaderTheme] = useState<'obsidian' | 'sepia' | 'paper'>('obsidian');

  useEffect(() => {
    setPage(initialPage || 1);
    setBookmarks(initialBookmarks || []);
  }, [book?.id, initialPage, initialBookmarks]);

  if (!book) return null;

  const total = Math.max(1, book.chapters.length);
  const currentChapter = book.chapters[Math.min(page - 1, total - 1)] || {
    title: book.title,
    content: book.description,
  };
  const isBookmarked = bookmarks.includes(page);

  const toggleBookmark = () => {
    const next = isBookmarked ? bookmarks.filter((b) => b !== page) : [...bookmarks, page].sort((a, b) => a - b);
    setBookmarks(next);
    onSaveProgress(page, total, next);
  };

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(total, nextPage));
    setPage(clamped);
    onSaveProgress(clamped, total, bookmarks);
  };

  const themeClass =
    readerTheme === 'sepia'
      ? 'bg-[#F4ECD8] text-[#3B2F1E]'
      : readerTheme === 'paper'
        ? 'bg-white text-slate-900'
        : 'bg-[#0B0B0F] text-[#F5F2EB]';

  const textSizeClass = fontSize === 'sm' ? 'text-sm' : fontSize === 'lg' ? 'text-xl' : 'text-base';

  return (
    <div className={`fixed inset-0 z-50 flex flex-col ${themeClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-8 py-3 border-b border-current/10">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-display font-bold truncate">{book.title}</h2>
          <p className="text-xs opacity-70 truncate">
            {book.author} · {book.format.toUpperCase()} · Page {page} of {total}
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(['obsidian', 'sepia', 'paper'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setReaderTheme(t)}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs capitalize border ${
                readerTheme === t ? 'border-[#D4AF37] bg-[#D4AF37]/20 font-semibold' : 'border-current/15 opacity-75'
              }`}
            >
              {t}
            </button>
          ))}
          {(['sm', 'md', 'lg'] as const).map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => setFontSize(sz)}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs uppercase border ${
                fontSize === sz ? 'border-[#D4AF37] bg-[#D4AF37]/20 font-semibold' : 'border-current/15 opacity-75'
              }`}
            >
              {sz}
            </button>
          ))}
          <button
            type="button"
            onClick={toggleBookmark}
            className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border ${
              isBookmarked ? 'border-[#D4AF37] text-[#D4AF37]' : 'border-current/15 opacity-80'
            }`}
            aria-label="Bookmark page"
          >
            <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-[#D4AF37]' : ''}`} />
          </button>
          {book.downloadAllowed && (
            <button
              type="button"
              onClick={() => onDownloadBook(book)}
              className="min-h-[38px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-current/10"
            aria-label="Close reader"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-8 sm:py-12">
        <article className="max-w-2xl mx-auto space-y-6">
          <h3 className="text-2xl font-display font-bold">{currentChapter.title}</h3>
          <p className={`${textSizeClass} leading-relaxed opacity-90 whitespace-pre-line`}>
            {currentChapter.content}
          </p>

          {bookmarks.length > 0 && (
            <div className="pt-8 border-t border-current/10 flex flex-wrap items-center gap-2">
              <span className="text-xs opacity-70">Bookmarks:</span>
              {bookmarks.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => goToPage(b)}
                  className="px-2.5 py-1 rounded-lg text-xs font-mono-tabular border border-[#D4AF37]/40 text-[#D4AF37]"
                >
                  Page {b}
                </button>
              ))}
            </div>
          )}
        </article>
      </div>

      <div className="flex items-center justify-between px-6 py-3 border-t border-current/10">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => goToPage(page - 1)}
          className="min-h-[44px] px-4 rounded-xl border border-current/15 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Previous</span>
        </button>
        <div className="w-40 sm:w-64 h-1.5 rounded-full bg-current/15 overflow-hidden">
          <div className="h-full bg-[#D4AF37]" style={{ width: `${(page / total) * 100}%` }} />
        </div>
        <button
          type="button"
          disabled={page >= total}
          onClick={() => goToPage(page + 1)}
          className="min-h-[44px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <span>Next</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
