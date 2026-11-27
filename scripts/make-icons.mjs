// Generates the PNG app icons (home screen, splash, install prompt) from the MI monogram.
// Pure Node, no dependency: polygon rasteriser with 5×5 supersampling + a minimal PNG encoder.
// Usage: node scripts/make-icons.mjs   (writes into web/public/icons/)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT = path.resolve(import.meta.dirname, '../web/public/icons');
fs.mkdirSync(OUT, { recursive: true });

// The monogram from favicon.svg, in a 64-unit box.
const M = [
  [15, 44], [15, 20], [21.2, 20], [28.5, 32.6], [35.8, 20], [42, 20], [42, 44],
  [36, 44], [36, 30.4], [30.4, 40], [26.6, 40], [21, 30.4], [21, 44],
];
const I = { x: 45, y: 20, w: 5.5, h: 24, r: 1.2 };
const GLYPH_CX = (15 + 50.5) / 2;
const GLYPH_CY = 32;

function inPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inRoundRect(x, y, r) {
  if (x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) return false;
  const cx = Math.min(Math.max(x, r.x + r.r), r.x + r.w - r.r);
  const cy = Math.min(Math.max(y, r.y + r.r), r.y + r.h - r.r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r.r * r.r;
}

/**
 * @param size output pixels
 * @param opts.radius background corner radius as a fraction of size (0 = full bleed square)
 * @param opts.glyph glyph scale (1 = same proportions as the favicon)
 */
function render(size, { radius, glyph }) {
  const SS = 5;
  const px = Buffer.alloc(size * size * 4);
  const bg = { x: 0, y: 0, w: size, h: size, r: radius * size };
  const top = [0x7d, 0x62, 0xff];
  const bottom = [0x55, 0x36, 0xec];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let cover = 0;
      let ink = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const fx = x + (sx + 0.5) / SS;
          const fy = y + (sy + 0.5) / SS;
          if (!inRoundRect(fx, fy, bg)) continue;
          cover++;
          // Map to glyph space (64 units), centred and scaled.
          const gx = (fx / size - 0.5) * (64 / glyph) + GLYPH_CX;
          const gy = (fy / size - 0.5) * (64 / glyph) + GLYPH_CY;
          if (inPolygon(gx, gy, M) || inRoundRect(gx, gy, I)) ink++;
        }
      }
      const i = (y * size + x) * 4;
      const n = SS * SS;
      if (!cover) continue;
      const t = y / (size - 1);
      const base = top.map((c, k) => c + (bottom[k] - c) * t);
      const a = ink / cover;
      px[i] = Math.round(base[0] + (255 - base[0]) * a);
      px[i + 1] = Math.round(base[1] + (255 - base[1]) * a);
      px[i + 2] = Math.round(base[2] + (255 - base[2]) * a);
      px[i + 3] = Math.round((cover / n) * 255);
    }
  }
  return png(size, size, px);
}

// PNG encoder
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const jobs = [
  // Rounded icon for browsers, install dialogs and desktop.
  ['icon-192.png', 192, { radius: 0.225, glyph: 1.12 }],
  ['icon-512.png', 512, { radius: 0.225, glyph: 1.12 }],
  // Full-bleed for Android adaptive icons: the glyph stays inside the 80 % safe zone.
  ['maskable-512.png', 512, { radius: 0, glyph: 0.92 }],
  ['maskable-192.png', 192, { radius: 0, glyph: 0.92 }],
  // iOS applies its own rounded mask: square, no transparency.
  ['apple-touch-icon.png', 180, { radius: 0, glyph: 1.05 }],
  ['favicon-32.png', 32, { radius: 0.25, glyph: 1.12 }],
];
for (const [name, size, opts] of jobs) {
  fs.writeFileSync(path.join(OUT, name), render(size, opts));
  console.log(`✓ ${name} (${size}×${size})`);
}
