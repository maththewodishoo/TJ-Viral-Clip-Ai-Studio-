#!/usr/bin/env node
/**
 * Generate the PWA icons without any image dependency.
 * Writes public/icons/icon-192.png and icon-512.png (RGBA PNG via zlib).
 *
 *   node scripts/gen-icons.mjs
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));

function render(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;
  const center = size / 2;

  // Play triangle geometry (pointing right)
  const tri = [
    { x: size * 0.36, y: size * 0.28 },
    { x: size * 0.36, y: size * 0.72 },
    { x: size * 0.74, y: size * 0.5 },
  ];

  const pointInTriangle = (px, py) => {
    const [a, b, c] = tri;
    const d1 = (px - b.x) * (a.y - b.y) - (a.x - b.x) * (py - b.y);
    const d2 = (px - c.x) * (b.y - c.y) - (b.x - c.x) * (py - c.y);
    const d3 = (px - a.x) * (c.y - a.y) - (c.x - a.x) * (py - a.y);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = Math.max(radius - px, 0, px - (size - radius));
      const dy = Math.max(radius - py, 0, py - (size - radius));
      const dist = Math.hypot(dx, dy);
      const inside = dist <= radius;
      const edge = clamp(radius - dist, 0, 1);

      const i = (y * size + x) * 4;
      if (!inside) {
        pixels[i + 3] = 0;
        continue;
      }

      // Base navy gradient
      const t = clamp((px / size) * 0.5 + (py / size) * 0.5);
      let r = mix(7, 16, t);
      let g = mix(16, 22, t);
      let b = mix(46, 66, t);

      // Neon blue → violet glow from the corners
      const glow = clamp(1 - Math.hypot(px - size * 0.18, py - size * 0.16) / (size * 0.9));
      const glow2 = clamp(1 - Math.hypot(px - size * 0.86, py - size * 0.9) / (size * 0.95));
      r += glow * 8 + glow2 * 46;
      g += glow * 52 + glow2 * 18;
      b += glow * 120 + glow2 * 96;

      // Inner border ring
      if (dist > radius - size * 0.045) {
        const ring = clamp((dist - (radius - size * 0.045)) / (size * 0.045));
        r = mix(r, mix(61, 168, px / size), 0.7 * ring);
        g = mix(g, mix(220, 85, px / size), 0.7 * ring);
        b = mix(b, mix(255, 247, px / size), 0.7 * ring);
      }

      // Play glyph
      if (pointInTriangle(px, py)) {
        const grad = clamp((px - size * 0.36) / (size * 0.38));
        r = mix(190, 255, grad);
        g = mix(235, 255, grad);
        b = 255;
      }

      pixels[i] = Math.round(clamp(r, 0, 255));
      pixels[i + 1] = Math.round(clamp(g, 0, 255));
      pixels[i + 2] = Math.round(clamp(b, 0, 255));
      pixels[i + 3] = Math.round(255 * clamp(edge * 1.4, 0, 1));
    }
  }

  return encodePng(size, size, pixels);
}

const outDir = join(root, "public", "icons");
mkdirSync(outDir, { recursive: true });
for (const size of [192, 512]) {
  const file = join(outDir, `icon-${size}.png`);
  writeFileSync(file, render(size));
  console.log(`wrote ${file}`);
}
