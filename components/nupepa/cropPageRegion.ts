/**
 * Crop a page scan data-URL to a Veridian LogicalSectionBlock location (X,Y,Width,Height).
 * Web-only (canvas). Returns null if crop cannot be performed.
 */
export type PageRegionLocation = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function parseVeridianLocation(raw: string | null | undefined): PageRegionLocation | null {
  if (!raw) return null;
  const parts = String(raw)
    .split(',')
    .map((p) => Number(String(p).trim()));
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x, y, width, height] = parts;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

/** Scale Veridian coords when the loaded page image is smaller than the coordinate space. */
export function scaleLocationToImage(
  location: PageRegionLocation,
  imgW: number,
  imgH: number,
  pageBlocks?: { location?: PageRegionLocation | null }[],
): PageRegionLocation {
  let maxW = location.x + location.width;
  let maxH = location.y + location.height;
  for (const b of pageBlocks || []) {
    if (!b.location) continue;
    maxW = Math.max(maxW, b.location.x + b.location.width);
    maxH = Math.max(maxH, b.location.y + b.location.height);
  }
  const sx = maxW > imgW && maxW > 0 ? imgW / maxW : 1;
  const sy = maxH > imgH && maxH > 0 ? imgH / maxH : 1;
  const s = Math.min(sx, sy);
  if (s >= 0.999) return location;
  return {
    x: location.x * s,
    y: location.y * s,
    width: location.width * s,
    height: location.height * s,
  };
}

export async function cropPageRegionDataUrl(
  pageImageDataUrl: string,
  location: PageRegionLocation,
  pageBlocks?: { location?: PageRegionLocation | null }[],
): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  try {
    const img = new window.Image();
    // data: URLs don't need CORS; leave crossOrigin unset to avoid tainting.
    const loaded = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to decode page image for crop'));
    });
    img.src = pageImageDataUrl;
    await loaded;

    const scaled = scaleLocationToImage(
      location,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      pageBlocks,
    );

    const x = Math.max(0, Math.floor(scaled.x));
    const y = Math.max(0, Math.floor(scaled.y));
    const maxW = img.naturalWidth || img.width;
    const maxH = img.naturalHeight || img.height;
    const width = Math.min(Math.floor(scaled.width), Math.max(1, maxW - x));
    const height = Math.min(Math.floor(scaled.height), Math.max(1, maxH - y));
    if (width <= 0 || height <= 0) return null;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, x, y, width, height, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return null;
  }
}
