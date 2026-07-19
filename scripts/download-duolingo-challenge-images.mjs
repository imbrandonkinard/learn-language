#!/usr/bin/env node
/**
 * Download Duolingo challenge images listed in assets/duolingo-challenge-images/manifest.json.
 * Replace files in that folder to customize art shown during review.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const assetsDir = path.join(root, 'assets/duolingo-challenge-images');
const manifestPath = path.join(assetsDir, 'manifest.json');
const publicDir = path.join(root, 'public/duolingo-challenge-images');

async function main() {
  const raw = await readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);
  const images = manifest.images || {};
  await mkdir(assetsDir, { recursive: true });
  await mkdir(publicDir, { recursive: true });

  for (const [key, entry] of Object.entries(images)) {
    const url = entry.sourceUrl;
    const filename = entry.file || `${key}.webp`;
    const destAssets = path.join(assetsDir, filename);
    const destPublic = path.join(publicDir, filename);
    console.log(`Fetching ${key}…`);
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`  Failed ${url}: ${res.status}`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(destAssets, buf);
    await writeFile(destPublic, buf);
    console.log(`  Wrote ${filename}`);
  }
  console.log('Done. Edit files in assets/duolingo-challenge-images/ then re-run this script to refresh public copies.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
