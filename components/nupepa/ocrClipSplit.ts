/**
 * Split article OCR into chunks aligned with page-region clips (reading order).
 * Prefers paragraph breaks; falls back to length-balanced newline splits.
 */
export function splitOcrForClips(text: string, clipCount: number): string[] {
  const raw = String(text || '').trim();
  if (!raw) return Array.from({ length: Math.max(1, clipCount) }, () => '');
  const n = Math.max(1, clipCount);
  if (n === 1) return [raw];

  const paras = raw.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (paras.length >= n) {
    const chunks: string[] = Array.from({ length: n }, () => '');
    const per = paras.length / n;
    paras.forEach((p, i) => {
      const idx = Math.min(n - 1, Math.floor(i / per));
      chunks[idx] = chunks[idx] ? `${chunks[idx]}\n\n${p}` : p;
    });
    return chunks;
  }

  if (paras.length > 1 && paras.length < n) {
    // Fewer paragraphs than clips: assign one para each, leftover clips get empty.
    const chunks = paras.slice(0, n);
    while (chunks.length < n) chunks.push('');
    return chunks;
  }

  // Single blob: split on newlines into n roughly equal parts.
  const lines = raw.split('\n');
  if (lines.length >= n) {
    const chunks: string[] = Array.from({ length: n }, () => '');
    const per = lines.length / n;
    lines.forEach((line, i) => {
      const idx = Math.min(n - 1, Math.floor(i / per));
      chunks[idx] = chunks[idx] ? `${chunks[idx]}\n${line}` : line;
    });
    return chunks;
  }

  const size = Math.ceil(raw.length / n);
  const chunks: string[] = [];
  for (let i = 0; i < n; i++) {
    chunks.push(raw.slice(i * size, (i + 1) * size).trim());
  }
  return chunks;
}

export type RegionOcrFocus = {
  blockId: string;
  label: string;
  /** 0-based index among clips for this section on the page. */
  index: number;
  total: number;
};
