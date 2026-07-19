import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';
import { useRouter } from 'expo-router';

import { Text, View } from '@/components/Themed';
import { CompactAudioPlayer, CompactVideoPlayer } from '@/components/CompactMedia';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { makeId } from '@/src/domain/id';
import type { SourceVideo, SourceVideoTranscriptSegment } from '@/src/domain/types';
import { countClipCardsForSource } from '@/src/media/resolveCardMedia';
import { useAppState } from '@/src/state/AppState';

type FfmpegLike = {
  load: (config: { coreURL: string; wasmURL: string }) => Promise<void>;
  writeFile: (path: string, data: Uint8Array) => Promise<void>;
  exec: (args: string[]) => Promise<number>;
  readFile: (path: string) => Promise<Uint8Array>;
  deleteFile: (path: string) => Promise<void>;
};

type PickedFile = {
  file: File;
  url: string;
  kind: 'audio' | 'video' | 'other';
};

type TranscriptSegment = SourceVideoTranscriptSegment;

const MIN_CUE_GAP_SEC = 0.02;

function assignCueIds(segs: TranscriptSegment[]): TranscriptSegment[] {
  return segs.map((s) => ({ ...s, cueId: s.cueId ?? makeId('cue') }));
}

/** Strict time order + clamp explicit end so it does not cross the next cue’s start. */
function normalizeCueTimeline(segs: TranscriptSegment[]): TranscriptSegment[] {
  if (segs.length === 0) return segs;
  const sorted = [...segs].sort((a, b) => {
    if (a.startSec !== b.startSec) return a.startSec - b.startSec;
    return (a.cueId ?? '').localeCompare(b.cueId ?? '');
  });
  let prevStart = -Infinity;
  const startFixed = sorted.map((s) => {
    let startSec = Math.max(0, s.startSec);
    if (startSec <= prevStart) startSec = prevStart + MIN_CUE_GAP_SEC;
    prevStart = startSec;
    return { ...s, startSec };
  });

  return startFixed.map((s, i) => {
    const next = startFixed[i + 1];
    const maxEnd = next ? next.startSec : Infinity;
    const out: TranscriptSegment = {
      startSec: s.startSec,
      text: s.text,
    };
    if (s.cueId) out.cueId = s.cueId;
    if (s.endSec != null && Number.isFinite(s.endSec)) {
      let endSec = Math.min(s.endSec, maxEnd);
      if (endSec <= s.startSec) endSec = Math.min(maxEnd, s.startSec + MIN_CUE_GAP_SEC);
      out.endSec = endSec;
    }
    return out;
  });
}

function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  const bg = Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}>
      <Text style={styles.btnText} lightColor="#fff" darkColor="#fff">
        {label}
      </Text>
    </Pressable>
  );
}

/** Valid clip bounds for persisting on library video (Import editor). */
function editorClipRangeFromFields(startStr: string, endStr: string): { startSec: number; endSec: number } | undefined {
  const start = Math.max(0, Number(startStr) || 0);
  const end = Math.max(0, Number(endStr) || 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return undefined;
  return { startSec: start, endSec: end };
}

export default function ImportScreen() {
  const router = useRouter();
  const { state, getDecks, addCard, addDeck, addSourceVideo, updateSourceVideo, deleteSourceVideo } = useAppState();
  const scheme = useColorScheme() ?? 'light';

  const decks = getDecks();
  const defaultDeckId = decks[0]?.id;
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(defaultDeckId ?? null);
  const [newDeckName, setNewDeckName] = useState('');
  /** When set, new video clip cards reference this persisted library entry (parent). */
  const [linkedLibraryVideoId, setLinkedLibraryVideoId] = useState<string | null>(null);

  const libraryVideos = useMemo(
    () => state.data.sourceVideos.slice().sort((a, b) => b.createdAt - a.createdAt),
    [state.data.sourceVideos],
  );

  const [picked, setPicked] = useState<PickedFile | null>(null);
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [status, setStatus] = useState<string>('');
  const [durationSec, setDurationSec] = useState<number | null>(null);
  const [clipStart, setClipStart] = useState<string>('0');
  const [clipEnd, setClipEnd] = useState<string>('');
  const [clipDataUrl, setClipDataUrl] = useState<string | null>(null);
  const [clipMime, setClipMime] = useState<string>('audio/wav');
  const [clipVideoDataUrl, setClipVideoDataUrl] = useState<string | null>(null);
  const [clipVideoMime, setClipVideoMime] = useState<string>('video/mp4');
  const [transcript, setTranscript] = useState<string>('');
  const [transcribing, setTranscribing] = useState(false);
  const [previewingRange, setPreviewingRange] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rawTranscriptInput, setRawTranscriptInput] = useState('');
  const [transcriptSegments, setTranscriptSegments] = useState<TranscriptSegment[]>([]);
  const [playbackTimeSec, setPlaybackTimeSec] = useState(0);
  const [autosaveFlash, setAutosaveFlash] = useState(false);
  const activeSegmentRowRef = useRef<HTMLDivElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const transcriptFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const ffmpegRef = useRef<FfmpegLike | null>(null);
  const ffmpegLoadedRef = useRef(false);

  useEffect(() => {
    // Keep a valid selection when decks change.
    if (!selectedDeckId) {
      if (defaultDeckId) setSelectedDeckId(defaultDeckId);
      return;
    }
    const stillExists = decks.some((d) => d.id === selectedDeckId);
    if (!stillExists) setSelectedDeckId(defaultDeckId ?? null);
  }, [decks, defaultDeckId, selectedDeckId]);

  useEffect(() => {
    return () => {
      if (picked?.url) URL.revokeObjectURL(picked.url);
    };
  }, [picked?.url]);

  const parseTimestampToSeconds = (ts: string): number | null => {
    // Accept "mm:ss", "hh:mm:ss", optionally with ",ms" or ".ms"
    const cleaned = ts.trim().replace(',', '.');
    const parts = cleaned.split(':').map((p) => p.trim());
    if (parts.some((p) => p.length === 0)) return null;
    if (parts.length < 2 || parts.length > 3) return null;
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    let h = 0;
    let m = 0;
    let s = 0;
    if (nums.length === 2) {
      [m, s] = nums;
    } else {
      [h, m, s] = nums;
    }
    return h * 3600 + m * 60 + s;
  };

  const parseSrtVtt = (text: string): TranscriptSegment[] => {
    const lines = text.replace(/\r/g, '').split('\n');
    const segments: TranscriptSegment[] = [];

    // Very small parser: look for "00:00:02.000 --> 00:00:08.000"
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const arrowIdx = line.indexOf('-->');
      if (arrowIdx === -1) continue;
      const left = line.slice(0, arrowIdx).trim().replace(/\s+/g, '');
      const right = line.slice(arrowIdx + 3).trim().split(/\s+/)[0]?.trim().replace(/\s+/g, '');
      const start = parseTimestampToSeconds(left);
      const end = right ? parseTimestampToSeconds(right) : null;
      if (start == null) continue;

      const buf: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const t = lines[j].trim();
        if (!t) break;
        // Skip cue identifiers
        if (/^\d+$/.test(t)) continue;
        buf.push(t);
      }
      const segText = buf.join(' ').trim();
      if (segText) segments.push({ startSec: start, endSec: end ?? undefined, text: segText });
    }
    return segments.sort((a, b) => a.startSec - b.startSec);
  };

  const parseYouTubeTranscriptHtml = (html: string): TranscriptSegment[] => {
    // Parse the snippet the user pasted (timestamp div + span text).
    // We use DOMParser on web, otherwise no-op.
    if (Platform.OS !== 'web') return [];
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const nodes = Array.from(doc.querySelectorAll('transcript-segment-view-model'));
    const out: TranscriptSegment[] = [];
    for (const n of nodes) {
      const tsEl = n.querySelector('.ytwTranscriptSegmentViewModelTimestamp');
      const textEl = n.querySelector('span');
      const ts = tsEl?.textContent?.trim() ?? '';
      const start = parseTimestampToSeconds(ts);
      const text = textEl?.textContent?.trim() ?? '';
      if (start == null || !text) continue;
      out.push({ startSec: start, text });
    }
    // Infer end times from next start
    out.sort((a, b) => a.startSec - b.startSec);
    for (let i = 0; i < out.length - 1; i++) {
      out[i].endSec = out[i + 1].startSec;
    }
    return out;
  };

  const segmentsToTextInRange = (segs: TranscriptSegment[], start: number, end: number) => {
    const selected = segs.filter((s) => s.startSec >= start && s.startSec <= end);
    return selected.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  };

  /** Which cue is playing at time `t` (seconds). */
  const activeSegmentIndexAt = (segs: TranscriptSegment[], t: number): number | null => {
    if (!segs.length || !Number.isFinite(t)) return null;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const next = segs[i + 1];
      const end = seg.endSec ?? next?.startSec ?? Infinity;
      if (t >= seg.startSec && t < end) return i;
    }
    if (t < segs[0].startSec) return null;
    return segs.length - 1;
  };

  const segmentStartsInClipRange = (s: TranscriptSegment, rangeStart: number, rangeEnd: number) =>
    s.startSec >= rangeStart && s.startSec <= rangeEnd;

  const patchCueTimes = useCallback((cueId: string, field: 'start' | 'end', raw: string) => {
    setTranscriptSegments((prev) => {
      const idx = prev.findIndex((s) => s.cueId === cueId);
      if (idx === -1) return prev;
      const cur = prev[idx];
      let nextRow: TranscriptSegment;

      if (field === 'start') {
        const t = raw.trim().replace(',', '.');
        if (t === '') return prev;
        const n = Number(t);
        if (!Number.isFinite(n)) return prev;
        nextRow = { ...cur, startSec: Math.max(0, n) };
      } else {
        const t = raw.trim();
        if (t === '') {
          nextRow = { cueId: cur.cueId, startSec: cur.startSec, text: cur.text };
        } else {
          const n = Number(t.replace(',', '.'));
          if (!Number.isFinite(n)) return prev;
          nextRow = { ...cur, endSec: n };
        }
      }

      const copy = [...prev];
      copy[idx] = nextRow;
      return normalizeCueTimeline(assignCueIds(copy));
    });
  }, []);

  const input = useMemo(() => {
    if (Platform.OS !== 'web') return null;
    return (
      <input
        ref={(el) => {
          fileInputRef.current = el;
        }}
        type="file"
        accept="audio/*,video/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const url = URL.createObjectURL(f);
          const kind = f.type.startsWith('audio/')
            ? 'audio'
            : f.type.startsWith('video/')
              ? 'video'
              : 'other';
          setPicked({ file: f, url, kind });
          setLinkedLibraryVideoId(null);
          setRange(null);
          setStatus('');
          setDurationSec(null);
          setClipStart('0');
          setClipEnd('');
          setClipDataUrl(null);
          setClipVideoDataUrl(null);
          setTranscript('');
          setTranscriptSegments([]);
          setRawTranscriptInput('');
        }}
      />
    );
  }, []);

  const selectFile = () => fileInputRef.current?.click();

  const openLibraryVideo = async (v: SourceVideo) => {
    if (Platform.OS !== 'web') return;
    setBusy(true);
    try {
      const res = await fetch(v.dataUrl);
      const blob = await res.blob();
      const file = new File([blob], v.name, { type: v.mime || 'video/mp4' });
      const url = URL.createObjectURL(blob);
      setPicked((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { file, url, kind: 'video' as const };
      });
      setLinkedLibraryVideoId(v.id);
      setRange(null);
      setClipDataUrl(null);
      setClipVideoDataUrl(null);
      setDurationSec(v.durationSec ?? null);
      const persistedClip = v.editorClipRange;
      if (
        persistedClip &&
        Number.isFinite(persistedClip.startSec) &&
        Number.isFinite(persistedClip.endSec) &&
        persistedClip.endSec > persistedClip.startSec
      ) {
        setClipStart(String(persistedClip.startSec));
        setClipEnd(String(persistedClip.endSec));
      } else {
        setClipStart('0');
        setClipEnd(v.durationSec != null ? String(v.durationSec.toFixed(2)) : '');
      }
      setTranscriptSegments(
        assignCueIds(v.transcriptSegments?.length ? v.transcriptSegments.map((s) => ({ ...s })) : []),
      );
      setTranscript(v.transcriptPlain ?? '');
      setRawTranscriptInput(v.transcriptRawInput ?? '');
      setStatus(`Opened “${v.name}” from your library${v.transcriptSegments?.length ? ` (${v.transcriptSegments.length} cues)` : ''}.`);
    } catch (e: any) {
      setStatus(`Could not open library video: ${e?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const deleteLibraryVideoEntry = (id: string) => {
    if (Platform.OS !== 'web') return;
    const n = countClipCardsForSource(state.data.cards, id);
    const ok =
      typeof window !== 'undefined' &&
      window.confirm(
        n > 0
          ? `Remove this saved video? ${n} clip card(s) still reference it (those cards may lose playback until you fix them).`
          : 'Remove this saved video from your library?',
      );
    if (!ok) return;
    if (linkedLibraryVideoId === id) setLinkedLibraryVideoId(null);
    deleteSourceVideo(id);
    setStatus('Removed video from library.');
  };

  const saveVideoToLibrary = async () => {
    if (Platform.OS !== 'web') return;
    if (!picked || picked.kind !== 'video') {
      setStatus('Pick a video file first.');
      return;
    }
    setBusy(true);
    setStatus('Saving full video to library…');
    try {
      const dataUrl = await blobToDataUrl(picked.file);
      const now = Date.now();
      const clipPatch = editorClipRangeFromFields(clipStart, clipEnd);
      const id = addSourceVideo({
        name: picked.file.name,
        mime: picked.file.type || 'video/mp4',
        dataUrl,
        durationSec: durationSec ?? undefined,
        transcriptSegments: transcriptSegments.length ? transcriptSegments.map((s) => ({ ...s })) : undefined,
        transcriptPlain: transcript.trim() ? transcript : undefined,
        transcriptRawInput: rawTranscriptInput.trim() ? rawTranscriptInput : undefined,
        transcriptUpdatedAt:
          transcriptSegments.length || transcript.trim() || rawTranscriptInput.trim() ? now : undefined,
        editorClipRange: clipPatch,
      });
      setLinkedLibraryVideoId(id);
      setStatus(
        transcriptSegments.length || transcript.trim() || rawTranscriptInput.trim()
          ? 'Video + transcript saved to library. Edits continue to autosave while this source is linked.'
          : 'Video saved to library. Add a transcript anytime—when linked, it saves with this video.',
      );
    } catch (e: any) {
      setStatus(`Library save failed: ${e?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const saveFullVideoStudyCard = () => {
    if (Platform.OS !== 'web') return;
    if (!selectedDeckId || !linkedLibraryVideoId) {
      setStatus('Select a deck and open or save a library video first.');
      return;
    }
    const lib = state.data.sourceVideos.find((x) => x.id === linkedLibraryVideoId);
    if (!lib) {
      setStatus('Library entry not found.');
      return;
    }
    addCard(
      selectedDeckId,
      `${lib.name} (full video)`,
      'Study the full imported recording. Clip cards can share this same library parent.',
      `library:${lib.id}`,
      undefined,
      { sourceVideoId: lib.id },
    );
    const deckName = decks.find((d) => d.id === selectedDeckId)?.name ?? 'deck';
    setStatus(`Added full-video study card to “${deckName}”.`);
  };

  const transcriptFileInput = useMemo(() => {
    if (Platform.OS !== 'web') return null;
    return (
      <input
        ref={(el) => {
          transcriptFileInputRef.current = el;
        }}
        type="file"
        accept=".vtt,.srt,.txt,.html,.json,text/vtt,text/plain,text/html,application/json"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const raw = await f.text();
          setRawTranscriptInput(raw);
          const segs =
            f.name.toLowerCase().endsWith('.vtt') || f.name.toLowerCase().endsWith('.srt')
              ? parseSrtVtt(raw)
              : f.name.toLowerCase().endsWith('.html')
                ? parseYouTubeTranscriptHtml(raw)
                : [];
          setTranscriptSegments(assignCueIds(segs));
          setStatus(segs.length ? `Loaded ${segs.length} transcript segments.` : 'Loaded transcript file (no segments parsed).');
        }}
      />
    );
  }, []);

  const chooseTranscriptFile = () => transcriptFileInputRef.current?.click();

  const savePlaceholderCard = () => {
    if (!selectedDeckId || !picked) return;
    const title = `${picked.file.name}${range ? ` [${range.start.toFixed(2)}s–${range.end.toFixed(2)}s]` : ''}`;
    const back = `Media imported.\n\nNext: enable chopping + transcription pipeline to store clip + line/word timestamps.`;
    addCard(selectedDeckId, title, back, `type=${picked.file.type}`);
    const deckName = decks.find((d) => d.id === selectedDeckId)?.name ?? 'deck';
    setStatus(`Saved to “${deckName}”.`);
  };

  const fetchAsBlobURL = async (url: string, mime: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url}`);
    const buf = await res.arrayBuffer();
    const blob = new Blob([buf], { type: mime });
    return URL.createObjectURL(blob);
  };

  const loadScriptOnce = async (src: string) => {
    if (typeof document === 'undefined') return;
    const existing = document.querySelector(`script[data-ll-src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === 'true') return;
      await new Promise<void>((resolve, reject) => {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      });
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.llSrc = src;
      s.addEventListener('load', () => {
        s.dataset.loaded = 'true';
        resolve();
      });
      s.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)));
      document.head.appendChild(s);
    });
  };

  // NOTE: In-browser Whisper transcription via transformers.js is currently disabled in this Expo web setup
  // due to backend initialization issues in the ESM build under Metro dev.
  // We support “bring your own transcript” instead (YouTube HTML, VTT, SRT, etc.).

  const ensureFfmpegLoaded = async () => {
    if (Platform.OS !== 'web') throw new Error('FFmpeg clipping is web-only for now.');
    if (ffmpegLoadedRef.current && ffmpegRef.current) return ffmpegRef.current;

    // IMPORTANT: importing @ffmpeg/ffmpeg directly can break Metro web bundling
    // with "import.meta outside a module". So we load the UMD build via script.
    // Must be same-origin, otherwise browser blocks Worker construction (CORS).
    await loadScriptOnce('/ffmpeg/ffmpeg.js');

    const g: any = globalThis as any;
    const FFmpegCtor = g?.FFmpegWASM?.FFmpeg;
    if (!FFmpegCtor) throw new Error('FFmpegWASM global not found after loading script.');

    const ffmpeg: FfmpegLike = new FFmpegCtor();

    // Load single-thread core (works without COOP/COEP headers).
    const coreBase = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
    const coreURL = await fetchAsBlobURL(`${coreBase}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await fetchAsBlobURL(`${coreBase}/ffmpeg-core.wasm`, 'application/wasm');

    await ffmpeg.load({ coreURL, wasmURL });

    ffmpegRef.current = ffmpeg as any;
    ffmpegLoadedRef.current = true;
    return ffmpeg;
  };

  const blobToDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read blob'));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });

  /** FFmpeg export; used by manual Export buttons and by “save card” so clips always persist on the card. */
  const exportAudioClipToDataUrl = async (file: File, start: number, end: number) => {
    const ffmpeg = await ensureFfmpegLoaded();
    const inputName = `input_${Date.now()}`;
    const outName = `clip_${Date.now()}.wav`;
    const inBuf = new Uint8Array(await file.arrayBuffer());
    await ffmpeg.writeFile(inputName, inBuf);
    await ffmpeg.exec([
      '-ss',
      String(start),
      '-to',
      String(end),
      '-i',
      inputName,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '44100',
      '-c:a',
      'pcm_s16le',
      outName,
    ]);
    const data = (await ffmpeg.readFile(outName)) as Uint8Array;
    const copy = Uint8Array.from(data);
    const blob = new Blob([copy], { type: 'audio/wav' });
    const dataUrl = await blobToDataUrl(blob);
    try {
      await ffmpeg.deleteFile(inputName);
      await ffmpeg.deleteFile(outName);
    } catch {}
    return { mime: 'audio/wav' as const, dataUrl };
  };

  const exportVideoClipToDataUrl = async (file: File, start: number, end: number) => {
    const ffmpeg = await ensureFfmpegLoaded();
    const inputName = `input_${Date.now()}.mp4`;
    const outName = `clip_${Date.now()}.mp4`;
    const inBuf = new Uint8Array(await file.arrayBuffer());
    await ffmpeg.writeFile(inputName, inBuf);
    await ffmpeg.exec([
      '-ss',
      String(start),
      '-to',
      String(end),
      '-i',
      inputName,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      outName,
    ]);
    const data = (await ffmpeg.readFile(outName)) as Uint8Array;
    const copy = Uint8Array.from(data);
    const blob = new Blob([copy], { type: 'video/mp4' });
    const dataUrl = await blobToDataUrl(blob);
    try {
      await ffmpeg.deleteFile(inputName);
      await ffmpeg.deleteFile(outName);
    } catch {}
    return { mime: 'video/mp4' as const, dataUrl };
  };

  const sec = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : '0.00');

  const normalizeRange = (startRaw: number, endRaw: number) => {
    const start = Math.max(0, startRaw);
    const end = Math.max(0, endRaw);
    const minGap = 0.05;
    if (end - start < minGap) return { start, end: start + minGap };
    return { start, end };
  };

  /** Sliders: empty string means “unset”, not 0 seconds. */
  const clipStartSliderValue = (s: string, dur: number) => {
    const t = s.trim();
    if (!t) return 0;
    const n = Number(t);
    return Number.isFinite(n) ? Math.min(dur, Math.max(0, n)) : 0;
  };
  const clipEndSliderValue = (s: string, dur: number) => {
    const t = s.trim();
    if (!t) return dur;
    const n = Number(t);
    return Number.isFinite(n) ? Math.min(dur, Math.max(0, n)) : dur;
  };

  /**
   * Parse clip start/end for exports and “Fill transcript”. Empty end = full duration (once known).
   * `Number(clipEnd)||0` breaks this because '' becomes 0.
   */
  const resolveClipBounds = (
    startStr: string,
    endStr: string,
    dur: number | null | undefined,
  ): { start: number; end: number } | null => {
    const startRaw = startStr.trim();
    const startParsed = startRaw === '' ? 0 : Number(startRaw);
    if (!Number.isFinite(startParsed) || startParsed < 0) return null;

    let endParsed: number;
    if (endStr.trim() === '') {
      if (dur == null || !Number.isFinite(dur) || dur <= 0) return null;
      endParsed = dur;
    } else {
      endParsed = Number(endStr.trim());
    }
    if (!Number.isFinite(endParsed)) return null;

    let s = Math.max(0, startParsed);
    let e = Math.max(0, endParsed);
    if (dur != null && Number.isFinite(dur) && dur > 0) {
      s = Math.min(s, dur);
      e = Math.min(e, dur);
    }
    if (e <= s) return null;
    const n = normalizeRange(s, e);
    const endCap = dur != null && Number.isFinite(dur) && dur > 0 ? Math.min(n.end, dur) : n.end;
    return { start: n.start, end: endCap };
  };

  const clipBoundsResolved = useMemo(
    () => resolveClipBounds(clipStart, clipEnd, durationSec),
    [clipStart, clipEnd, durationSec],
  );

  const getActiveMediaEl = () => (picked?.kind === 'video' ? videoElRef.current : audioElRef.current);

  /** Seek video/audio to a cue time; ends clip preview loop so it doesn’t fight the jump. */
  const jumpMediaToCueSec = (secVal: number) => {
    if (Platform.OS !== 'web') return;
    const el = getActiveMediaEl();
    if (!el || !Number.isFinite(secVal)) return;
    setPreviewingRange(false);
    const t = Math.max(0, secVal);
    el.currentTime = t;
    setPlaybackTimeSec(t);
    setStatus(`Jumped to ${t.toFixed(2)}s`);
  };

  const setStartToCurrent = () => {
    if (Platform.OS !== 'web') return;
    const t = getActiveMediaEl()?.currentTime;
    if (typeof t === 'number' && Number.isFinite(t)) setClipStart(sec(t));
  };

  const setEndToCurrent = () => {
    if (Platform.OS !== 'web') return;
    const t = getActiveMediaEl()?.currentTime;
    if (typeof t === 'number' && Number.isFinite(t)) setClipEnd(sec(t));
  };

  const previewRange = () => {
    if (Platform.OS !== 'web') return;
    const el = getActiveMediaEl();
    if (!el) return;
    const b = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!b) {
      setStatus(
        durationSec == null || !Number.isFinite(durationSec)
          ? 'Wait for media duration to load, or enter an end time.'
          : 'Set a valid clip range (leave end blank to use full duration).',
      );
      return;
    }
    setClipStart(sec(b.start));
    setClipEnd(sec(b.end));
    el.currentTime = b.start;
    void el.play();
    setPreviewingRange(true);
  };

  const stopPreview = () => {
    const el = getActiveMediaEl();
    try {
      el?.pause();
    } catch {}
    setPreviewingRange(false);
  };

  // Loop playback within [start, end] while previewing.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!previewingRange) return;

    const el = getActiveMediaEl();
    if (!el) return;

    const b = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!b) return;

    const onTime = () => {
      if (!previewingRange) return;
      if (el.currentTime >= b.end) {
        el.currentTime = b.start;
        void el.play();
      }
    };
    const onPause = () => {
      // If user pauses manually, end preview mode.
      setPreviewingRange(false);
    };

    el.addEventListener('timeupdate', onTime);
    el.addEventListener('pause', onPause);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('pause', onPause);
    };
  }, [previewingRange, clipStart, clipEnd, durationSec, picked?.kind]);

  const exportAudioClip = async () => {
    if (Platform.OS !== 'web') return;
    if (!picked || picked.kind !== 'audio') return;

    const bounds = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!bounds) {
      setStatus(
        durationSec == null || !Number.isFinite(durationSec)
          ? 'Wait for duration to load or enter start/end times.'
          : 'Set a valid start/end (leave end blank for full duration).',
      );
      return;
    }
    const { start, end } = bounds;

    setBusy(true);
    setStatus('Loading FFmpeg… (first run can take a bit)');
    try {
      const { mime, dataUrl } = await exportAudioClipToDataUrl(picked.file, start, end);
      setClipMime(mime);
      setClipDataUrl(dataUrl);
      setRange({ start, end });
      setStatus('Clip exported. You can preview it and save to a deck.');
    } catch (e: any) {
      setStatus(`Export failed: ${e?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const exportVideoClip = async () => {
    if (Platform.OS !== 'web') return;
    if (!picked || picked.kind !== 'video') return;

    const bounds = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!bounds) {
      setStatus(
        durationSec == null || !Number.isFinite(durationSec)
          ? 'Wait for duration to load or enter start/end times.'
          : 'Set a valid start/end (leave end blank for full duration).',
      );
      return;
    }
    const { start, end } = bounds;

    setBusy(true);
    setStatus('Exporting clipped MP4…');
    try {
      const { mime, dataUrl } = await exportVideoClipToDataUrl(picked.file, start, end);
      setClipVideoMime(mime);
      setClipVideoDataUrl(dataUrl);
      setRange({ start, end });
      setStatus('Video clip exported. You can transcribe and save it as a card.');
    } catch (e: any) {
      setStatus(`Export failed: ${e?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const transcribeCurrentClip = async () => {
    if (Platform.OS !== 'web') return;
    const bounds = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!bounds) {
      setStatus(
        durationSec == null || !Number.isFinite(durationSec)
          ? 'Wait for duration to load or enter start/end times.'
          : 'Set a valid start/end (leave end blank for full duration).',
      );
      return;
    }
    const { start, end } = bounds;
    if (!transcriptSegments.length) {
      setStatus('No transcript segments loaded. Paste YouTube transcript HTML or upload .vtt/.srt first.');
      return;
    }
    const t = segmentsToTextInRange(transcriptSegments, start, end);
    setTranscript(t);
    setStatus(t ? 'Transcript filled from uploaded segments.' : 'No transcript segments matched that range.');
  };

  const saveClipCard = async () => {
    if (Platform.OS !== 'web') return;
    if (!selectedDeckId || !picked || picked.kind !== 'audio') {
      setStatus('Select a deck and an audio file first.');
      return;
    }
    const bounds = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!bounds) {
      setStatus(
        durationSec == null || !Number.isFinite(durationSec)
          ? 'Wait for duration to load or enter start/end times.'
          : 'Set a valid start/end (leave end blank for full duration).',
      );
      return;
    }
    const r = bounds;

    let dataUrl = clipDataUrl;
    let mime = clipMime;
    if (!dataUrl) {
      setBusy(true);
      setStatus('Exporting clip for card…');
      try {
        const out = await exportAudioClipToDataUrl(picked.file, r.start, r.end);
        mime = out.mime;
        dataUrl = out.dataUrl;
        setClipMime(out.mime);
        setClipDataUrl(out.dataUrl);
        setRange(r);
      } catch (e: any) {
        setStatus(`Could not export clip: ${e?.message ?? String(e)}`);
        setBusy(false);
        return;
      }
      setBusy(false);
    }

    const front = `${picked.file.name} [${r.start.toFixed(2)}s–${r.end.toFixed(2)}s]`;
    const back = 'Listen and recall. Add transcript later (line + word timestamps).';
    addCard(selectedDeckId, front, back, undefined, {
      audio: { mime, dataUrl: dataUrl!, startSec: r.start, endSec: r.end, sourceName: picked.file.name },
    });
    const deckName = decks.find((d) => d.id === selectedDeckId)?.name ?? 'deck';
    setStatus(`Saved to “${deckName}” with clip attached.`);
  };

  const saveTranscriptClipCard = async () => {
    if (Platform.OS !== 'web') return;
    if (!selectedDeckId || !picked) {
      setStatus('Select a deck and pick a file first.');
      return;
    }
    if (picked.kind !== 'audio' && picked.kind !== 'video') {
      setStatus('Pick an audio or video file so a clip can be attached.');
      return;
    }
    if (!transcript.trim()) {
      setStatus('Transcribe first (or paste a transcript) before saving this kind of card.');
      return;
    }

    const bounds = resolveClipBounds(clipStart, clipEnd, durationSec);
    if (!bounds) {
      setStatus(
        durationSec == null || !Number.isFinite(durationSec)
          ? 'Wait for duration to load or enter start/end times.'
          : 'Set a valid start/end (leave end blank for full duration).',
      );
      return;
    }
    const r = bounds;

    let audioMedia:
      | { mime: string; dataUrl: string; startSec: number; endSec: number; sourceName: string }
      | undefined;
    let videoMedia:
      | { mime: string; dataUrl: string; startSec: number; endSec: number; sourceName: string }
      | undefined;

    if (picked.kind === 'audio') {
      if (clipDataUrl) {
        audioMedia = {
          mime: clipMime,
          dataUrl: clipDataUrl,
          startSec: r.start,
          endSec: r.end,
          sourceName: picked.file.name,
        };
      } else {
        setBusy(true);
        setStatus('Exporting audio clip for this card… (first FFmpeg load can take a moment)');
        try {
          const out = await exportAudioClipToDataUrl(picked.file, r.start, r.end);
          setClipMime(out.mime);
          setClipDataUrl(out.dataUrl);
          setRange(r);
          audioMedia = {
            mime: out.mime,
            dataUrl: out.dataUrl,
            startSec: r.start,
            endSec: r.end,
            sourceName: picked.file.name,
          };
        } catch (e: any) {
          setStatus(`Could not attach clip: ${e?.message ?? String(e)}`);
          setBusy(false);
          return;
        }
        setBusy(false);
      }
    } else {
      if (clipVideoDataUrl) {
        videoMedia = {
          mime: clipVideoMime,
          dataUrl: clipVideoDataUrl,
          startSec: r.start,
          endSec: r.end,
          sourceName: picked.file.name,
        };
      } else {
        setBusy(true);
        setStatus('Exporting video clip for this card… (first FFmpeg load can take a moment)');
        try {
          const out = await exportVideoClipToDataUrl(picked.file, r.start, r.end);
          setClipVideoMime(out.mime);
          setClipVideoDataUrl(out.dataUrl);
          setRange(r);
          videoMedia = {
            mime: out.mime,
            dataUrl: out.dataUrl,
            startSec: r.start,
            endSec: r.end,
            sourceName: picked.file.name,
          };
        } catch (e: any) {
          setStatus(`Could not attach clip: ${e?.message ?? String(e)}`);
          setBusy(false);
          return;
        }
        setBusy(false);
      }
    }

    const front = transcript.trim();
    const back = ''; // translation placeholder (we can add a translation model next)
    const notes = `${picked.file.name} [${r.start.toFixed(2)}s–${r.end.toFixed(2)}s]`;

    const lineage =
      picked.kind === 'video' && linkedLibraryVideoId ? { sourceVideoId: linkedLibraryVideoId } : undefined;

    addCard(
      selectedDeckId,
      front,
      back,
      notes,
      {
        audio: audioMedia,
        video: videoMedia,
      },
      lineage,
    );
    const deckName = decks.find((d) => d.id === selectedDeckId)?.name ?? 'deck';
    setStatus(`Saved to “${deckName}” with clip attached${lineage ? ' (linked to library video).' : '.'}`);
  };

  const activeSegPlaybackIdx = useMemo(
    () => activeSegmentIndexAt(transcriptSegments, playbackTimeSec),
    [transcriptSegments, playbackTimeSec],
  );

  const cardFrontPreview = useMemo(() => {
    if (!clipBoundsResolved || !transcriptSegments.length) return '';
    return segmentsToTextInRange(
      transcriptSegments,
      clipBoundsResolved.start,
      clipBoundsResolved.end,
    );
  }, [transcriptSegments, clipBoundsResolved]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (activeSegPlaybackIdx == null) return;
    activeSegmentRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeSegPlaybackIdx]);

  useEffect(() => {
    setPlaybackTimeSec(0);
  }, [picked?.url]);

  // Persist transcript + clip range for the linked library video (no re-upload on future visits).
  useEffect(() => {
    if (Platform.OS !== 'web' || !linkedLibraryVideoId) return;
    const id = linkedLibraryVideoId;
    let flashClear: ReturnType<typeof setTimeout> | undefined;
    const handle = window.setTimeout(() => {
      const clipPatch = editorClipRangeFromFields(clipStart, clipEnd);
      updateSourceVideo(id, {
        transcriptSegments: transcriptSegments.length ? transcriptSegments.map((s) => ({ ...s })) : [],
        transcriptPlain: transcript.trim() ? transcript : undefined,
        transcriptRawInput: rawTranscriptInput.trim() ? rawTranscriptInput : undefined,
        transcriptUpdatedAt: Date.now(),
        ...(clipPatch ? { editorClipRange: clipPatch } : {}),
      });
      setAutosaveFlash(true);
      flashClear = window.setTimeout(() => setAutosaveFlash(false), 1400);
    }, 550);
    return () => {
      window.clearTimeout(handle);
      if (flashClear != null) window.clearTimeout(flashClear);
    };
  }, [
    linkedLibraryVideoId,
    transcriptSegments,
    transcript,
    rawTranscriptInput,
    clipStart,
    clipEnd,
    updateSourceVideo,
  ]);

  const hint =
    Platform.OS !== 'web'
      ? 'Import + chopping runs in the browser build. Use the web target for this tab.'
      : 'Upload audio/video (e.g., MP4), then we’ll add chopping + export.';

  const surfaceStyle = useMemo(
    () => [
      styles.surface,
      scheme === 'dark' ? { backgroundColor: 'rgba(255,255,255,0.06)' } : { backgroundColor: 'rgba(0,0,0,0.04)' },
    ],
    [scheme]
  );

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.container}>
      <Text style={styles.title}>Import</Text>
      <Text style={styles.muted}>{hint}</Text>

      {input}

      <RNView style={surfaceStyle as any}>
        <Text style={styles.sectionTitle}>Save target</Text>
        {decks.length === 0 ? (
          <>
            <Text style={styles.muted}>No decks yet. Create one here to save clips.</Text>
            <TextInput
              value={newDeckName}
              onChangeText={setNewDeckName}
              placeholder="New deck name"
              autoCapitalize="sentences"
              style={styles.input}
            />
            <PrimaryButton
              label="Create deck"
              onPress={() => {
                const name = newDeckName.trim();
                if (!name) return;
                addDeck(name);
                setNewDeckName('');
                // Selection will update via the effect (new deck becomes most recent).
                setStatus(`Created deck “${name}”.`);
              }}
              disabled={!newDeckName.trim()}
            />
          </>
        ) : (
          <>
            <Text style={styles.muted}>Saving to:</Text>
            {Platform.OS === 'web' ? (
              // @ts-ignore web-only element
              <select
                value={selectedDeckId ?? ''}
                onChange={(e) => setSelectedDeckId(e.target.value)}
                style={{
                  width: '100%',
                  borderRadius: 12,
                  padding: 10,
                  border: '1px solid rgba(127,127,127,0.35)',
                  background: scheme === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.9)',
                  color: scheme === 'dark' ? '#fff' : '#111',
                }}>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            ) : (
              <Text style={styles.muted}>{decks.find((d) => d.id === selectedDeckId)?.name ?? decks[0]?.name}</Text>
            )}

            <RNView style={{ height: 10 }} />
            <TextInput
              value={newDeckName}
              onChangeText={setNewDeckName}
              placeholder="Or create a new deck…"
              autoCapitalize="sentences"
              style={styles.input}
            />
            <PrimaryButton
              label="Create and select deck"
              onPress={() => {
                const name = newDeckName.trim();
                if (!name) return;
                addDeck(name);
                setNewDeckName('');
                setStatus(`Created deck “${name}”.`);
              }}
              disabled={!newDeckName.trim()}
            />
          </>
        )}
      </RNView>

      {Platform.OS === 'web' ? (
        <RNView style={surfaceStyle as any}>
          <Text style={styles.sectionTitle}>Video library (persisted)</Text>
          <Text style={styles.muted}>
            Save imported videos here so you can reopen them later for more clips or add a full-length study card. Library data is
            stored with your decks (backup / devices—same as other app data).
          </Text>
          {libraryVideos.length === 0 ? (
            <Text style={[styles.muted, { marginTop: 8 }]}>No saved videos yet. Pick a video below, then “Save video to library”.</Text>
          ) : (
            <RNView style={{ marginTop: 10, gap: 10 }}>
              {libraryVideos.map((v) => {
                const clips = countClipCardsForSource(state.data.cards, v.id);
                return (
                  <RNView
                    key={v.id}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: scheme === 'dark' ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',
                    }}>
                    <Text style={{ fontWeight: '700' }}>{v.name}</Text>
                    <Text style={styles.muted}>
                      {clips} clip card{clips === 1 ? '' : 's'} •{' '}
                      {v.durationSec != null ? `${v.durationSec.toFixed(1)}s` : 'duration unknown'} •{' '}
                      {v.transcriptSegments?.length
                        ? `${v.transcriptSegments.length} transcript cue${v.transcriptSegments.length === 1 ? '' : 's'}`
                        : 'no transcript yet'}
                    </Text>
                    <RNView style={{ flexDirection: 'row', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
                      <PrimaryButton label="Open for more clips" onPress={() => void openLibraryVideo(v)} disabled={busy} />
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => deleteLibraryVideoEntry(v.id)}
                        style={({ pressed }) => ({
                          paddingVertical: 12,
                          paddingHorizontal: 14,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: '#c92a2a',
                          opacity: pressed ? 0.85 : 1,
                        })}>
                        <Text style={{ fontWeight: '700', color: '#c92a2a' }}>Remove</Text>
                      </Pressable>
                    </RNView>
                  </RNView>
                );
              })}
            </RNView>
          )}
        </RNView>
      ) : null}

      <RNView style={surfaceStyle as any}>
        <Text style={styles.sectionTitle}>1) Choose a file</Text>
        <PrimaryButton label="Choose audio/video file" onPress={selectFile} disabled={Platform.OS !== 'web'} />

        {picked ? (
          <>
            <Text style={styles.muted}>
              Selected: {picked.file.name} ({Math.round(picked.file.size / 1024)} KB)
            </Text>

            {Platform.OS === 'web' && picked.kind === 'video' ? (
              <RNView style={{ marginTop: 10, gap: 10 }}>
                <RNView style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  <RNView style={{ flex: 1, minWidth: 160 }}>
                    <PrimaryButton label={busy ? 'Working…' : 'Save video to library'} onPress={() => void saveVideoToLibrary()} disabled={busy} />
                  </RNView>
                  <RNView style={{ flex: 1, minWidth: 160 }}>
                    <PrimaryButton
                      label="Add full-video study card"
                      onPress={saveFullVideoStudyCard}
                      disabled={!selectedDeckId || !linkedLibraryVideoId || busy}
                    />
                  </RNView>
                </RNView>
                <Text style={styles.muted}>
                  {linkedLibraryVideoId
                    ? 'Clip cards you save will link to this library entry as children of the parent video.'
                    : 'Save once to the library so clips remember their parent source for future sessions.'}
                </Text>
              </RNView>
            ) : null}

            {Platform.OS === 'web' && (picked.kind === 'audio' || picked.kind === 'video') ? (
              <>
                <Text style={styles.sectionTitle}>2) Editor: media + transcript</Text>
                <Text style={styles.muted}>
                  Media on the left, transcript on the right. The bright cue follows playback; tinted cues start inside your clip
                  range (same rule as the card front preview).
                </Text>

                {/* layout wrapper (web) */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: 16,
                    width: '100%',
                    minWidth: 0,
                    boxSizing: 'border-box',
                    alignItems: 'flex-start',
                  }}>
                  {/* Media + clip */}
                  <div
                    style={{
                      flex: '1 1 360px',
                      minWidth: 0,
                      maxWidth: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12,
                    }}>
                    <Text style={styles.sectionTitle}>Media & clip</Text>
                    {picked.kind === 'video' ? (
                      <>
                        {/* @ts-ignore native video on web */}
                        <video
                          ref={(el) => {
                            videoElRef.current = el;
                          }}
                          src={picked.url}
                          controls
                          style={{ width: '100%', borderRadius: 12, backgroundColor: '#111' }}
                          onLoadedMetadata={() => {
                            const d = videoElRef.current?.duration;
                            if (typeof d === 'number' && Number.isFinite(d)) {
                              setDurationSec(d);
                              if (!clipEnd) setClipEnd(String(d.toFixed(2)));
                            }
                          }}
                          onTimeUpdate={() => {
                            const el = videoElRef.current;
                            if (el && Number.isFinite(el.currentTime)) setPlaybackTimeSec(el.currentTime);
                          }}
                        />
                      </>
                    ) : (
                      <>
                        {/* @ts-ignore native audio on web */}
                        <audio
                          ref={(el) => {
                            audioElRef.current = el;
                          }}
                          src={picked.url}
                          controls
                          style={{ width: '100%' }}
                          onLoadedMetadata={() => {
                            const d = audioElRef.current?.duration;
                            if (typeof d === 'number' && Number.isFinite(d)) {
                              setDurationSec(d);
                              if (!clipEnd) setClipEnd(String(d.toFixed(2)));
                            }
                          }}
                          onTimeUpdate={() => {
                            const el = audioElRef.current;
                            if (el && Number.isFinite(el.currentTime)) setPlaybackTimeSec(el.currentTime);
                          }}
                        />
                      </>
                    )}

                    <Text style={styles.muted}>
                      Set clip bounds from playback or sliders.
                      {durationSec ? ` Duration: ${durationSec.toFixed(2)}s.` : ''}
                    </Text>
                    <Text style={styles.muted}>Now playing ≈ {playbackTimeSec.toFixed(2)}s</Text>

                    <RNView style={styles.row}>
                  <RNView style={{ flex: 1 }}>
                    <Text style={styles.muted}>Start</Text>
                    <TextInput value={clipStart} onChangeText={setClipStart} inputMode="decimal" style={styles.input} />
                  </RNView>
                  <RNView style={{ flex: 1 }}>
                    <Text style={styles.muted}>End</Text>
                    <TextInput value={clipEnd} onChangeText={setClipEnd} inputMode="decimal" style={styles.input} />
                  </RNView>
                </RNView>
                {Platform.OS === 'web' && durationSec ? (
                  <RNView style={{ gap: 8 }}>
                    {/* Dual sliders overlap; thumb-only pointer-events lets both handles receive drags (otherwise end sits on top). */}
                    {/* @ts-ignore - web-only */}
                    <style>{`
                      .learn-lang-dual-range input[type="range"] {
                        pointer-events: none;
                        position: absolute;
                        width: 100%;
                        height: 36px;
                        margin: 0;
                        left: 0;
                        top: 0;
                        background: transparent;
                      }
                      .learn-lang-dual-range input[type="range"]::-webkit-slider-thumb {
                        pointer-events: auto;
                        cursor: grab;
                      }
                      .learn-lang-dual-range input[type="range"]::-moz-range-thumb {
                        pointer-events: auto;
                        cursor: grab;
                      }
                      .learn-lang-dual-range input[type="range"]::-moz-range-track {
                        pointer-events: none;
                      }
                    `}</style>
                    {/* @ts-ignore - web-only elements */}
                    <div className="learn-lang-dual-range" style={{ display: 'grid', gap: 6 }}>
                      <div style={{ fontSize: 12, opacity: 0.75 }}>
                        Drag handles (start/end): {clipStart}s → {clipEnd}s
                      </div>
                      <div style={{ position: 'relative', height: 36 }}>
                        {/* End handle underneath */}
                        <input
                          type="range"
                          aria-label="Clip end time"
                          min={0}
                          max={durationSec}
                          step={0.01}
                          value={clipEndSliderValue(clipEnd, durationSec)}
                          onChange={(e) => {
                            const dur = durationSec;
                            const e2 = Number(e.target.value);
                            let s = Number(clipStart);
                            if (!Number.isFinite(s)) s = 0;
                            if (s > e2 - 0.05) s = Math.max(0, e2 - 0.05);
                            const n = normalizeRange(s, Math.min(e2, dur));
                            setClipStart(sec(n.start));
                            setClipEnd(sec(Math.min(n.end, dur)));
                          }}
                          style={{ zIndex: 0 }}
                        />
                        {/* Start handle above — thumbs use pointer-events so both stay draggable */}
                        <input
                          type="range"
                          aria-label="Clip start time"
                          min={0}
                          max={durationSec}
                          step={0.01}
                          value={clipStartSliderValue(clipStart, durationSec)}
                          onChange={(e) => {
                            const dur = durationSec;
                            const s = Number(e.target.value);
                            let e2 = Number(clipEnd);
                            if (!Number.isFinite(e2)) e2 = dur;
                            e2 = Math.min(dur, Math.max(e2, s + 0.05));
                            const n = normalizeRange(s, e2);
                            setClipStart(sec(Math.min(n.start, dur)));
                            setClipEnd(sec(Math.min(n.end, dur)));
                          }}
                          style={{ zIndex: 1 }}
                        />
                      </div>
                    </div>
                  </RNView>
                ) : null}
                <RNView style={styles.row}>
                  <RNView style={{ flex: 1 }}>
                    <PrimaryButton label="Set start = current" onPress={setStartToCurrent} disabled={busy} />
                  </RNView>
                  <RNView style={{ flex: 1 }}>
                    <PrimaryButton label="Set end = current" onPress={setEndToCurrent} disabled={busy} />
                  </RNView>
                </RNView>
                <RNView style={styles.row}>
                  <RNView style={{ flex: 1 }}>
                    <PrimaryButton
                      label={previewingRange ? 'Stop preview' : 'Preview range (loop)'}
                      onPress={previewingRange ? stopPreview : previewRange}
                      disabled={busy}
                    />
                  </RNView>
                  <RNView style={{ flex: 1 }}>
                    <PrimaryButton
                      label="Jump to start"
                      onPress={() => {
                        if (Platform.OS !== 'web') return;
                        const el = getActiveMediaEl();
                        if (!el) return;
                        el.currentTime = Math.max(0, Number(clipStart) || 0);
                      }}
                      disabled={busy}
                    />
                  </RNView>
                </RNView>

                {picked.kind === 'audio' ? (
                  <PrimaryButton label={busy ? 'Exporting…' : 'Export audio clip'} onPress={exportAudioClip} disabled={busy} />
                ) : (
                  <PrimaryButton label={busy ? 'Exporting…' : 'Export video clip'} onPress={exportVideoClip} disabled={busy} />
                )}

                {picked.kind === 'audio' && clipDataUrl ? (
                  <>
                    <CompactAudioPlayer src={clipDataUrl} />
                    <RNView style={{ height: 12 }} />
                  </>
                ) : null}
                {picked.kind === 'audio' ? (
                  <PrimaryButton
                    label={busy ? 'Working…' : 'Save clipped audio as card'}
                    onPress={() => void saveClipCard()}
                    disabled={!selectedDeckId || busy}
                  />
                ) : null}

                {clipVideoDataUrl ? <CompactVideoPlayer src={clipVideoDataUrl} /> : null}
                  </div>

                  {/* Transcript + card preview + save */}
                  <div
                    style={{
                      flex: '1 1 360px',
                      minWidth: 0,
                      maxWidth: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      gap: 12,
                    }}>
                    <Text style={styles.sectionTitle}>Transcript import</Text>
                    <Text style={styles.muted}>
                      Upload or paste (YouTube HTML, VTT, SRT). Cues highlight during playback; cues whose start time falls between
                      clip start/end are tinted—that matches what becomes the card front when you fill or save.
                    </Text>
                    {linkedLibraryVideoId ? (
                      <RNView style={{ marginTop: 6, gap: 4 }}>
                        <Text style={styles.muted}>
                          While linked, cues, paste box, filled transcript, and clip start/end autosave to this library video (~½s
                          after you pause typing).
                        </Text>
                        {autosaveFlash ? (
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#2f9e44' }}>Saved to library</Text>
                        ) : null}
                      </RNView>
                    ) : null}
                    {transcriptFileInput}
                <RNView style={[styles.row, { width: '100%', alignSelf: 'stretch', minWidth: 0 }]}>
                  <RNView style={{ flex: 1 }}>
                    <PrimaryButton label="Upload transcript file (.vtt/.srt/.html)" onPress={chooseTranscriptFile} />
                  </RNView>
                  <RNView style={{ flex: 1 }}>
                    <PrimaryButton
                      label="Parse pasted transcript"
                      onPress={() => {
                        if (Platform.OS !== 'web') return;
                        const raw = rawTranscriptInput.trim();
                        if (!raw) {
                          setStatus('Paste transcript text/HTML first.');
                          return;
                        }
                        const segs =
                          raw.includes('transcript-segment-view-model')
                            ? parseYouTubeTranscriptHtml(raw)
                            : raw.includes('-->')
                              ? parseSrtVtt(raw)
                              : [];
                        setTranscriptSegments(assignCueIds(segs));
                        setStatus(segs.length ? `Parsed ${segs.length} transcript segments.` : 'Could not parse transcript.');
                      }}
                    />
                  </RNView>
                </RNView>
                {Platform.OS === 'web' ? (
                  // @ts-ignore web-only element
                  <textarea
                    value={rawTranscriptInput}
                    onChange={(e) => setRawTranscriptInput(e.target.value)}
                    placeholder="Paste YouTube transcript HTML, VTT, or SRT here…"
                    style={{
                      width: '100%',
                      minWidth: 0,
                      boxSizing: 'border-box',
                      minHeight: 120,
                      borderRadius: 12,
                      padding: 12,
                      border: '1px solid rgba(127,127,127,0.35)',
                      background: scheme === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.9)',
                      color: scheme === 'dark' ? '#fff' : '#111',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    }}
                  />
                ) : null}

                    <Text style={styles.sectionTitle}>Cues</Text>
                    <Text style={[styles.muted, { marginBottom: 8 }]}>
                      Click a cue row (outside inputs/text) to jump. Edit start/end (seconds) to move boundaries—Fill transcript uses
                      cues whose start time lies between clip start and end.
                    </Text>
                    {transcriptSegments.length === 0 ? (
                      <Text style={styles.muted}>Parse a transcript to see timed lines here.</Text>
                    ) : (
                      <div
                        style={{
                          maxHeight: 'min(560px, 52vh)',
                          minHeight: 0,
                          overflowY: 'auto',
                          overflowX: 'hidden',
                          WebkitOverflowScrolling: 'touch',
                          width: '100%',
                          minWidth: 0,
                          alignSelf: 'stretch',
                          boxSizing: 'border-box',
                          borderRadius: 12,
                          border: '1px solid rgba(127,127,127,0.35)',
                          background: scheme === 'dark' ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.9)',
                          padding: 10,
                        }}>
                        {transcriptSegments.map((seg, i) => {
                          const clipS = clipBoundsResolved?.start ?? 0;
                          const clipE = clipBoundsResolved?.end ?? 0;
                          const inClip =
                            !!clipBoundsResolved &&
                            clipE > clipS &&
                            segmentStartsInClipRange(seg, clipS, clipE);
                          const active = i === activeSegPlaybackIdx;
                          const nextStart = transcriptSegments[i + 1]?.startSec;
                          const endHint = seg.endSec ?? nextStart;
                          const cueChrome = {
                            width: 92 as const,
                            padding: '5px 8px',
                            borderRadius: 8,
                            border:
                              scheme === 'dark' ? '1px solid rgba(255,255,255,0.28)' : '1px solid rgba(0,0,0,0.22)',
                            backgroundColor: scheme === 'dark' ? 'rgba(0,0,0,0.45)' : '#fff',
                            color: scheme === 'dark' ? '#fff' : '#111',
                            fontSize: 13,
                          };
                          return (
                            <div
                              key={seg.cueId ?? `cue-${i}-${seg.startSec}`}
                              ref={active ? activeSegmentRowRef : undefined}
                              title="Click to jump to start time; edit times above the text"
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                const el = e.target as HTMLElement;
                                // Let cues’ textareas receive Space / Enter (row handler used preventDefault and blocked typing).
                                if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable) return;
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  jumpMediaToCueSec(seg.startSec);
                                }
                              }}
                              onClick={(e) => {
                                if (Platform.OS !== 'web') return;
                                const t = e.target as HTMLElement;
                                if (t.closest?.('textarea') || t.closest?.('input')) return;
                                jumpMediaToCueSec(seg.startSec);
                              }}
                              style={{
                                padding: '10px 12px',
                                marginBottom: 8,
                                borderRadius: 10,
                                width: '100%',
                                minWidth: 0,
                                flexShrink: 0,
                                boxSizing: 'border-box',
                                overflow: 'visible',
                                cursor: 'pointer',
                                borderLeft: active ? '4px solid #2e78b7' : inClip ? '4px solid rgba(46,120,183,0.45)' : '4px solid transparent',
                                backgroundColor: active
                                  ? scheme === 'dark'
                                    ? 'rgba(46,120,183,0.30)'
                                    : 'rgba(46,120,183,0.16)'
                                  : inClip
                                    ? scheme === 'dark'
                                      ? 'rgba(127,127,127,0.14)'
                                      : 'rgba(127,127,127,0.08)'
                                    : 'transparent',
                              }}>
                              <div
                                role="group"
                                aria-label="Cue timing"
                                onClick={(ev) => ev.stopPropagation()}
                                onPointerDown={(ev) => ev.stopPropagation()}
                                style={{ marginBottom: 8 }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    gap: 8,
                                    alignItems: 'center',
                                    marginBottom: 4,
                                  }}>
                                  {/* @ts-ignore web */}
                                  <span style={{ fontSize: 11, opacity: 0.82 }}>Start (s)</span>
                                  {/* @ts-ignore web */}
                                  <input
                                    key={`${seg.cueId}-start-${seg.startSec}`}
                                    type="text"
                                    inputMode="decimal"
                                    defaultValue={String(seg.startSec)}
                                    disabled={!seg.cueId}
                                    onBlur={(ev) => {
                                      if (seg.cueId) patchCueTimes(seg.cueId, 'start', ev.currentTarget.value);
                                    }}
                                    onKeyDown={(ev) => {
                                      if (ev.key === 'Enter') (ev.currentTarget as HTMLInputElement).blur();
                                    }}
                                    style={cueChrome}
                                  />
                                  {/* @ts-ignore web */}
                                  <span style={{ fontSize: 11, opacity: 0.82 }}>End (s)</span>
                                  {/* @ts-ignore web */}
                                  <input
                                    key={`${seg.cueId}-end-${seg.endSec ?? 'none'}`}
                                    type="text"
                                    inputMode="decimal"
                                    defaultValue={
                                      seg.endSec != null && Number.isFinite(seg.endSec)
                                        ? String(seg.endSec)
                                        : ''
                                    }
                                    placeholder={
                                      endHint != null && Number.isFinite(endHint)
                                        ? endHint.toFixed(2)
                                        : 'auto'
                                    }
                                    disabled={!seg.cueId}
                                    onBlur={(ev) => {
                                      if (seg.cueId) patchCueTimes(seg.cueId, 'end', ev.currentTarget.value);
                                    }}
                                    onKeyDown={(ev) => {
                                      if (ev.key === 'Enter') (ev.currentTarget as HTMLInputElement).blur();
                                    }}
                                    style={{ ...cueChrome, width: 96 }}
                                  />
                                </div>
                                <div style={{ fontSize: 10, opacity: 0.62, fontFamily: 'system-ui, sans-serif' }}>
                                  {seg.endSec == null &&
                                  endHint != null &&
                                  Number.isFinite(endHint)
                                    ? `No explicit end — playback uses next cue at ${endHint.toFixed(2)}s`
                                    : 'Leave end blank to use the next cue’s start as the boundary.'}
                                </div>
                              </div>
                              {/* @ts-ignore web */}
                              <textarea
                                value={seg.text}
                                onChange={(e) => {
                                  const t = e.target.value;
                                  setTranscriptSegments((prev) => {
                                    const next = [...prev];
                                    next[i] = { ...next[i], text: t };
                                    return next;
                                  });
                                }}
                                rows={Math.min(10, Math.max(2, seg.text.split('\n').length + 1))}
                                style={{
                                  margin: 0,
                                  padding: 8,
                                  fontSize: 14,
                                  lineHeight: 1.55,
                                  color: scheme === 'dark' ? '#f5f5f5' : '#111',
                                  width: '100%',
                                  maxWidth: '100%',
                                  boxSizing: 'border-box',
                                  overflow: 'auto',
                                  overflowWrap: 'anywhere',
                                  wordBreak: 'break-word',
                                  whiteSpace: 'pre-wrap',
                                  borderRadius: 8,
                                  border: `1px solid ${scheme === 'dark' ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.12)'}`,
                                  backgroundColor: scheme === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.95)',
                                  resize: 'vertical',
                                  fontFamily: 'inherit',
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <RNView style={styles.transcriptBox}>
                      <Text style={styles.sectionTitle}>Card front preview (clip range)</Text>
                      <Text style={styles.muted}>
                        This text is what “Fill transcript” and save use for cues whose start lies between clip start and end (
                        {clipStart}s–{clipEnd}s).
                      </Text>
                      {cardFrontPreview ? (
                        <Text style={{ marginTop: 8 }}>{cardFrontPreview}</Text>
                      ) : (
                        <Text style={[styles.muted, { marginTop: 8 }]}>
                          {transcriptSegments.length === 0
                            ? 'Parse a transcript first.'
                            : !clipBoundsResolved
                              ? 'Set a valid clip range (leave end blank once duration is loaded).'
                              : 'No cues start inside this range—adjust start/end or check timestamps.'}
                        </Text>
                      )}
                    </RNView>

                <PrimaryButton
                  label={transcribing ? 'Filling…' : 'Fill transcript for selected range'}
                  onPress={transcribeCurrentClip}
                  disabled={transcribing || busy}
                />
                {Platform.OS === 'web' && (transcript || (picked.kind === 'video' && linkedLibraryVideoId)) ? (
                  <RNView style={styles.transcriptBox}>
                    <Text style={styles.sectionTitle}>Filled transcript (editable)</Text>
                    <Text style={styles.muted}>
                      From “Fill transcript for selected range”; edit before saving a card. Updates sync to the library when this
                      video is linked.
                    </Text>
                    {/* @ts-ignore web */}
                    <textarea
                      value={transcript}
                      onChange={(e) => setTranscript(e.target.value)}
                      placeholder="Filled transcript for current clip range…"
                      style={{
                        width: '100%',
                        minWidth: 0,
                        boxSizing: 'border-box',
                        minHeight: 100,
                        marginTop: 10,
                        borderRadius: 12,
                        padding: 12,
                        border: '1px solid rgba(127,127,127,0.35)',
                        background: scheme === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.9)',
                        color: scheme === 'dark' ? '#fff' : '#111',
                        fontSize: 15,
                        lineHeight: 1.5,
                        fontFamily: 'inherit',
                      }}
                    />
                  </RNView>
                ) : null}

                <RNView style={{ height: 12 }} />
                <Text style={styles.sectionTitle}>4) Save card</Text>
                <Text style={styles.muted}>
                  Front = transcript, back = translation (blank for now). The time-range clip is exported and saved on the card
                  automatically if you have not used Export yet—replay it from the deck or practice screen.
                </Text>
                <PrimaryButton
                  label={busy ? 'Working…' : 'Save transcript + clip as card'}
                  onPress={() => void saveTranscriptClipCard()}
                  disabled={!selectedDeckId || busy}
                />
                {selectedDeckId ? (
                  <Pressable
                    onPress={() => router.push({ pathname: '/deck/[deckId]', params: { deckId: selectedDeckId } })}
                    style={{ marginTop: 10 }}>
                    <Text style={styles.link}>Open target deck</Text>
                  </Pressable>
                ) : null}

                {!selectedDeckId ? <Text style={styles.muted}>Create or select a deck above.</Text> : null}
                  </div>
                </div>
              </>
            ) : (
              <>
                <Text style={styles.sectionTitle}>2) Save to a deck (placeholder)</Text>
                <Text style={styles.muted}>
                  This currently saves a “media imported” card. Next we’ll generate actual chopped clips using FFmpeg WASM and
                  attach transcript metadata.
                </Text>
                <RNView style={{ height: 12 }} />
                <PrimaryButton label="Save placeholder card" onPress={savePlaceholderCard} disabled={!selectedDeckId} />
                {!selectedDeckId ? <Text style={styles.muted}>Create or select a deck above.</Text> : null}
              </>
            )}
          </>
        ) : null}

        {status ? <Text style={styles.status}>{status}</Text> : null}
      </RNView>

      <RNView style={surfaceStyle as any}>
        <Text style={styles.sectionTitle}>What’s possible (and what we installed)</Text>
        <Text style={styles.muted}>
          - Chopping/export in-browser: <Text style={styles.code}>@ffmpeg/ffmpeg</Text> +{' '}
          <Text style={styles.code}>@ffmpeg/util</Text>
        </Text>
        <Text style={styles.muted}>
          - Waveform + draggable in/out regions (audio): <Text style={styles.code}>wavesurfer.js</Text> (Regions plugin)
        </Text>
        <Text style={styles.muted}>
          - Line/word timestamps: feasible via Whisper in-browser (e.g. transformers.js) or via a backend pipeline
        </Text>
      </RNView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  muted: { opacity: 0.75 },
  link: { marginTop: 6, fontWeight: '800', color: '#2e78b7' },
  code: { fontFamily: Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }) },
  surface: { borderRadius: 16, padding: 14, gap: 10 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-end' },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  transcriptBox: {
    borderRadius: 14,
    padding: 12,
    backgroundColor: 'rgba(127,127,127,0.10)',
    gap: 8,
  },
  btn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnText: { fontWeight: '800' },
  status: { marginTop: 6, fontWeight: '700' },
});

