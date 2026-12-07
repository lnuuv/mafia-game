#!/usr/bin/env node
/**
 * Converts the original card artwork into optimised WebP files.
 *
 *   node scripts/convert-cards.mjs "<folder with the original images>"
 *
 * Output: public/assets/cards/<card-id>.webp (600×900) and
 *         public/assets/cards/thumb/<card-id>.webp (240×360).
 * Edit FILE_TO_CARD to map new artwork file names to card ids.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const FILE_TO_CARD = {
  'mafia.jpg': 'mafia',
  'زعيم المافيا.jpg': 'mafia_boss',
  'المخادع.jpg': 'deceiver',
  'المنوم.jpg': 'hypnotist',
  'مواطن.jpg': 'citizen',
  'المحقق.jpg': 'detective',
  'الدكتور.jpg': 'doctor',
  'الحارس.jpg': 'guard',
  'الساحر.jpg': 'witch',
  'القناص.jpg': 'sniper',
  'المنتقم.jpg': 'avenger',
  'الجاسوس.jpg': 'spy',
  'العمده.jpg': 'mayor',
  'المهرج.jpg': 'jester',
  'الناجي.jpg': 'survivor',
  'العاشقان.jpg': 'lovers',
  'صوره لضهر الكروت.png': 'card-back',
};

const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
  console.error('Usage: node scripts/convert-cards.mjs <source folder>');
  process.exit(1);
}
const out = path.resolve('public/assets/cards');
fs.mkdirSync(path.join(out, 'thumb'), { recursive: true });

for (const [file, card] of Object.entries(FILE_TO_CARD)) {
  const input = path.join(src, file);
  if (!fs.existsSync(input)) {
    console.warn(`missing: ${file}`);
    continue;
  }
  await sharp(input).resize(600, 900, { fit: 'cover' }).webp({ quality: 80 }).toFile(path.join(out, `${card}.webp`));
  await sharp(input).resize(240, 360, { fit: 'cover' }).webp({ quality: 74 }).toFile(path.join(out, 'thumb', `${card}.webp`));
  console.log(`${file} -> ${card}.webp`);
}

// App icons from the card back.
const back = Object.keys(FILE_TO_CARD).find((f) => FILE_TO_CARD[f] === 'card-back');
if (back && fs.existsSync(path.join(src, back))) {
  const icons = path.resolve('public/icons');
  fs.mkdirSync(icons, { recursive: true });
  for (const size of [192, 512]) {
    await sharp(path.join(src, back))
      .resize(size, size, { fit: 'cover', position: 'centre' })
      .png()
      .toFile(path.join(icons, `icon-${size}.png`));
  }
  await sharp(path.join(src, back)).resize(180, 180, { fit: 'cover' }).png().toFile(path.join(icons, 'apple-touch-icon.png'));
  console.log('icons written');
}
