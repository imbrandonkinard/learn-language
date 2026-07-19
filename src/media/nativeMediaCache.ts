import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

const CACHE_FILENAME_PREFIX = 'll-playback-';

function extFromMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('wav')) return 'wav';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('mp4') || m.includes('quicktime')) return 'mp4';
  if (m.includes('webm')) return 'webm';
  if (m.includes('aac')) return 'aac';
  if (m.includes('m4a') || m.includes('mp4a')) return 'm4a';
  if (m.includes('x-msvideo')) return 'avi';
  return 'bin';
}

/** Stable cache key without hashing megabytes of base64. */
function cacheKeyForDataUrl(dataUrl: string, commaIdx: number): string {
  const len = dataUrl.length - commaIdx - 1;
  let h = 2166136261 >>> 0;
  const step = Math.max(1, Math.floor(len / 16000));
  for (let i = commaIdx + 1; i < dataUrl.length; i += step) {
    h ^= dataUrl.charCodeAt(i);
    h = Math.imul(16777619, h) >>> 0;
  }
  return `${len}_${(h >>> 0).toString(16)}`;
}

/**
 * On native, `expo-av` reliably plays `file://` URIs. Persisted cards store clips as `data:` URLs;
 * we decode once into the app cache and reuse by deterministic filename.
 *
 * Web: returns `src` unchanged. Remote `https:` / existing `file:` passthrough.
 */
export async function resolveNativePlaybackUri(src: string): Promise<string> {
  if (Platform.OS === 'web') return src;
  if (!src.startsWith('data:')) return src;

  const dir = FileSystem.cacheDirectory;
  if (!dir) throw new Error('Playback cache directory unavailable');

  const commaIdx = src.indexOf(',');
  if (commaIdx <= 5) return src;

  const meta = src.slice(5, commaIdx);
  const isBase64 = meta.endsWith(';base64');
  const mimeHeader = (isBase64 ? meta.slice(0, -7) : meta.split(';')[0]).trim();
  const mime = mimeHeader || 'application/octet-stream';
  const ext = extFromMime(mime);
  const key = cacheKeyForDataUrl(src, commaIdx);
  const fileUri = `${dir}${CACHE_FILENAME_PREFIX}${key}.${ext}`;

  const info = await FileSystem.getInfoAsync(fileUri);
  if (info.exists) return fileUri;

  const payload = src.slice(commaIdx + 1).replace(/\s/g, '');
  if (isBase64) {
    await FileSystem.writeAsStringAsync(fileUri, payload, { encoding: 'base64' });
  } else {
    await FileSystem.writeAsStringAsync(fileUri, decodeURIComponent(payload), { encoding: 'utf8' });
  }

  return fileUri;
}
