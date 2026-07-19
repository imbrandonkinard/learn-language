/** Lowercase key for matching tags across cards (display text may differ in casing). */
export function normalizeTagKey(tag: string): string {
  return tag.trim().toLowerCase();
}

/** Dedupe by normalized key; preserves first-seen spelling. */
export function normalizeTagsForStorage(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalizeTagKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}
