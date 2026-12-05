import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Play, Search, Square, Trash2, Volume2, X } from 'lucide-react';
import type { VoiceRecording } from '../types.ts';

interface VoiceSearchModalProps {
  open: boolean;
  onClose: () => void;
  onVoiceSearchQuery: (query: string) => void;
  voiceNotes: VoiceRecording[];
  onAddVoiceNote: (note: VoiceRecording) => void;
  onDeleteVoiceNote: (id: string) => void;
}

export const VoiceSearchModal: React.FC<VoiceSearchModalProps> = ({
  open,
  onClose,
  onVoiceSearchQuery,
  voiceNotes,
  onAddVoiceNote,
  onDeleteVoiceNote,
}) => {
  const [tab, setTab] = useState<'search' | 'notes'>('search');
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const animRef = useRef<number | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const stopAllMic = () => {
    setIsRecording(false);
    setAudioLevel(0);
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (animRef.current) window.cancelAnimationFrame(animRef.current);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open) stopAllMic();
    return () => stopAllMic();
  }, [open]);

  if (!open) return null;

  const startVoiceSearch = async () => {
    setPermissionError(null);
    setTranscript('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setIsRecording(true);

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
        animRef.current = window.requestAnimationFrame(tick);
      };
      tick();

      const SpeechRec =
        (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

      if (SpeechRec) {
        const rec = new SpeechRec() as {
          lang: string;
          interimResults: boolean;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
          stop: () => void;
        };
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.onresult = (ev) => {
          const text = Array.from(ev.results)
            .map((r) => r[0]?.transcript || '')
            .join(' ');
          setTranscript(text);
        };
        rec.onerror = () => {
          stopAllMic();
        };
        rec.onend = () => {
          stopAllMic();
        };
        recognitionRef.current = rec;
        rec.start();
      }
    } catch {
      setPermissionError(
        'Microphone access was denied or unavailable. You can type a search query below or enable microphone permissions in your browser settings.'
      );
      setIsRecording(false);
    }
  };

  const startVoiceNoteRecording = async () => {
    setPermissionError(null);
    setElapsedSec(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      const startTime = Date.now();
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.round((Date.now() - startTime) / 1000));
      }, 500);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const blobUrl = URL.createObjectURL(blob);
        const dur = Math.max(1, Math.round((Date.now() - startTime) / 1000));
        onAddVoiceNote({
          id: `vn_${Date.now()}`,
          title: `Voice Note ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          durationSec: dur,
          blobUrl,
          createdAt: new Date().toISOString(),
        });
      };

      recorder.start();
      setIsRecording(true);
    } catch {
      setPermissionError('Microphone permission is required to record personal voice notes. Recordings stay strictly on your device.');
      setIsRecording(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isRecording ? 'bg-red-500/20 text-red-500' : 'bg-[#D4AF37]/15 text-[#D4AF37]'}`}>
              {isRecording ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                Microphone &amp; Voice Tools
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRecording ? 'Microphone active on your device' : 'Activates only when you tap Record'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close voice panel"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0B0F]">
          <button
            type="button"
            onClick={() => {
              stopAllMic();
              setTab('search');
            }}
            className={`flex-1 min-h-[40px] text-xs font-semibold rounded-lg transition-colors ${
              tab === 'search' ? 'bg-white dark:bg-[#1C1C26] text-slate-900 dark:text-white shadow-sm' : 'text-slate-500'
            }`}
          >
            Voice Search
          </button>
          <button
            type="button"
            onClick={() => {
              stopAllMic();
              setTab('notes');
            }}
            className={`flex-1 min-h-[40px] text-xs font-semibold rounded-lg transition-colors ${
              tab === 'notes' ? 'bg-white dark:bg-[#1C1C26] text-slate-900 dark:text-white shadow-sm' : 'text-slate-500'
            }`}
          >
            Personal Voice Notes ({voiceNotes.length})
          </button>
        </div>

        {permissionError && (
          <div className="mt-4 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-300">
            {permissionError}
          </div>
        )}

        {tab === 'search' ? (
          <div className="mt-5 space-y-4">
            <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-6">
              <button
                type="button"
                onClick={isRecording ? stopAllMic : startVoiceSearch}
                className={`w-16 h-16 rounded-full flex items-center justify-center transition-transform active:scale-95 ${
                  isRecording ? 'bg-red-600 text-white shadow-lg shadow-red-600/30' : 'bg-[#D4AF37] text-[#0B0B0F]'
                }`}
              >
                {isRecording ? <Square className="w-6 h-6" /> : <Mic className="w-7 h-7" />}
              </button>
              <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-300">
                {isRecording ? `Listening… Level ${audioLevel}% (Tap to stop)` : 'Tap microphone to speak song, artist, movie, or book'}
              </p>
              <div className="mt-3 w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] transition-all duration-100"
                  style={{ width: `${audioLevel}%` }}
                />
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Spoken query appears here…"
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="button"
                disabled={!transcript.trim()}
                onClick={() => {
                  onVoiceSearchQuery(transcript.trim());
                  onClose();
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Search className="w-4 h-4" />
                <span>Search</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {isRecording ? `Recording (${elapsedSec}s)` : 'Private Local Voice Recorder'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Saved strictly on your device — never uploaded automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={isRecording ? stopAllMic : startVoiceNoteRecording}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 ${
                  isRecording ? 'bg-red-600 text-white' : 'bg-[#D4AF37] text-[#0B0B0F]'
                }`}
              >
                {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{isRecording ? 'Stop & Save' : 'Record Note'}</span>
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2">
              {voiceNotes.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  No voice notes recorded yet.
                </p>
              ) : (
                voiceNotes.map((note) => (
                  <div
                    key={note.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{note.title}</p>
                      <p className="text-xs text-slate-500 font-mono-tabular">{note.durationSec}s · Local device</p>
                    </div>
                    <audio controls src={note.blobUrl} className="h-8 max-w-[160px]" />
                    <button
                      type="button"
                      aria-label={`Delete ${note.title}`}
                      onClick={() => onDeleteVoiceNote(note.id)}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
