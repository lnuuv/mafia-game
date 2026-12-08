#!/usr/bin/env node
/**
 * Generates the Android launcher icon from the web app icon.
 *
 *   node scripts/generate-android-icons.mjs
 *
 * Source: public/icons/icon-512.png (the same artwork as the PWA icon).
 * Output: android/app/src/main/res/mipmap-<density>/ic_launcher_foreground.webp,
 * the foreground layer of the adaptive icon declared in mipmap-anydpi/ic_launcher.xml
 * (the app's minSdk is 26, so every device uses the adaptive icon).
 *
 * The artwork is scaled so that its round emblem stays inside the 72dp safe
 * zone that every launcher mask shows.
 *
 * Also writes ic_launcher_monochrome.webp, the layer Android 13+ tints when the
 * user turns on themed icons: the emblem's bright gold strokes as alpha, with
 * the dark card-suit backdrop and outer frame cut away.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'public/icons/icon-512.png');
const resDir = path.join(root, 'android/app/src/main/res');
const BACKGROUND = { r: 6, g: 5, b: 8, alpha: 1 }; // #060508, the web theme colour

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// Share of the 108dp canvas covered by the artwork (its emblem is ~70% of its width).
const FOREGROUND_SCALE = 0.95;
// The round emblem in the 512px source: centre and radius (including its flourishes).
const EMBLEM = { cx: 256, cy: 246, r: 196 };
// Luminance below LOW becomes transparent, above HIGH opaque.
const LOW = 70;
const HIGH = 150;

async function monochrome(canvas, art, pad) {
  const { data, info } = await sharp(source).resize(art, art).greyscale().raw().toBuffer({ resolveWithObject: true });
  const scale = art / 512;
  const cx = EMBLEM.cx * scale;
  const cy = EMBLEM.cy * scale;
  const r = EMBLEM.r * scale;
  const out = Buffer.alloc(canvas * canvas * 4);
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const inside = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r;
      const l = data[y * info.width + x];
      const a = inside ? Math.max(0, Math.min(255, Math.round(((l - LOW) * 255) / (HIGH - LOW)))) : 0;
      const o = ((y + pad) * canvas + (x + pad)) * 4;
      out[o] = 255;
      out[o + 1] = 255;
      out[o + 2] = 255;
      out[o + 3] = a;
    }
  }
  return sharp(out, { raw: { width: canvas, height: canvas, channels: 4 } });
}

async function main() {
  for (const [name, factor] of Object.entries(DENSITIES)) {
    const dir = path.join(resDir, `mipmap-${name}`);
    fs.mkdirSync(dir, { recursive: true });
    const canvas = Math.round(108 * factor);
    const art = Math.round(canvas * FOREGROUND_SCALE);
    const pad = Math.floor((canvas - art) / 2);
    await sharp(source)
      .resize(art, art)
      .extend({ top: pad, left: pad, bottom: canvas - art - pad, right: canvas - art - pad, background: BACKGROUND })
      .webp({ quality: 90 })
      .toFile(path.join(dir, 'ic_launcher_foreground.webp'));
    await (await monochrome(canvas, art, pad)).webp({ quality: 90 }).toFile(path.join(dir, 'ic_launcher_monochrome.webp'));
    console.log(`mipmap-${name}/ic_launcher_{foreground,monochrome}.webp ${canvas}px`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
