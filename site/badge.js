// Turns a chosen picture into a small square team badge (a data URL that fits
// comfortably inside the team's database record).
import { validBadge } from './logic.js';

async function loadImage(file) {
  if (globalThis.createImageBitmap) {
    try { return await createImageBitmap(file); } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function makeBadge(file, size = 160) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose a picture (JPG, PNG or WebP).');
  if (file.size > 15 * 1024 * 1024) throw new Error('That picture is too big. Choose one under 15 MB.');
  let img;
  try { img = await loadImage(file); } catch { throw new Error('Couldn’t open that picture. Try a JPG or PNG.'); }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const side = Math.min(img.width, img.height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  for (const [type, quality] of [['image/webp', 0.82], ['image/jpeg', 0.8], ['image/jpeg', 0.6], ['image/jpeg', 0.4]]) {
    const url = canvas.toDataURL(type, quality);
    if (url.startsWith(`data:${type}`) && validBadge(url)) return url;
  }
  throw new Error('Couldn’t shrink that picture. Try another one.');
}
