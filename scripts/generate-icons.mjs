import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { crc32 } from './crc32.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ICONS_DIR = path.join(ROOT, 'icons');
const SIZES = [16, 32, 48, 128];

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Gradient stops: #feda75 -> #fa7e1e -> #d62976 -> #962fbf -> #4f5bd5
const STOPS = [
  { t: 0.0, r: 0xfe, g: 0xda, b: 0x75 },
  { t: 0.24, r: 0xfa, g: 0x7e, b: 0x1e },
  { t: 0.52, r: 0xd6, g: 0x29, b: 0x76 },
  { t: 0.78, r: 0x96, g: 0x2f, b: 0xbf },
  { t: 1.0, r: 0x4f, g: 0x5b, b: 0xd5 }
];

function sampleGradient(t) {
  const x = clamp01(t);
  for (let i = 0; i < STOPS.length - 1; i++) {
    const a = STOPS[i];
    const b = STOPS[i + 1];
    if (x >= a.t && x <= b.t) {
      const local = (x - a.t) / (b.t - a.t);
      return [
        lerp(a.r, b.r, local),
        lerp(a.g, b.g, local),
        lerp(a.b, b.b, local)
      ];
    }
  }
  const last = STOPS[STOPS.length - 1];
  return [last.r, last.g, last.b];
}

// SDF for rounded box centered at (0, 0) with half-extents (bx, by) and radius r
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

// SDF for segment from (ax, ay) to (bx, by)
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Signed distance to triangle (negative inside, positive outside)
function sdTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d0 = sdSegment(px, py, ax, ay, bx, by);
  const d1 = sdSegment(px, py, bx, by, cx, cy);
  const d2 = sdSegment(px, py, cx, cy, ax, ay);
  const d = Math.min(d0, d1, d2);

  const s0 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const s1 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const s2 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);

  const hasNeg = (s0 < 0) || (s1 < 0) || (s2 < 0);
  const hasPos = (s0 > 0) || (s1 > 0) || (s2 > 0);
  const inside = !(hasNeg && hasPos);
  return inside ? -d : d;
}

function compositeOver(dstR, dstG, dstB, dstA, srcR, srcG, srcB, srcA) {
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 1e-6) return [0, 0, 0, 0];
  const outR = (srcR * srcA + dstR * dstA * (1 - srcA)) / outA;
  const outG = (srcG * srcA + dstG * dstA * (1 - srcA)) / outA;
  const outB = (srcB * srcA + dstB * dstA * (1 - srcA)) / outA;
  return [outR, outG, outB, outA];
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // 4x4 supersampling = 16 samples per pixel
  const invSamples = 1 / (samples * samples);
  const aa = 0.008;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size; // 0..1
          const v = (y + (sy + 0.5) / samples) / size; // 0..1
          const nx = u - 0.5;
          const ny = v - 0.5;

          // Rounded square background
          const bgDist = sdRoundedBox(nx, ny, 0.46, 0.46, 0.14);
          const bgAlpha = 1 - smoothstep(-aa, aa, bgDist);
          if (bgAlpha <= 0) continue;

          // Diagonal gradient from bottom-left (yellow/orange) to top-right (purple/blue)
          const gradT = clamp01(0.08 + u * 0.52 + (1 - v) * 0.50 - 0.08);
          let [r, g, b] = sampleGradient(gradT);
          let a = bgAlpha;

          // Subtle top sheen highlight inside rounded square
          const sheen = Math.pow(clamp01(1 - v * 1.45), 2) * 0.14;
          r = lerp(r, 255, sheen);
          g = lerp(g, 255, sheen);
          b = lerp(b, 255, sheen);

          // Crisp rounded white play triangle in upper-center
          const triDist = sdTriangle(
            nx, ny,
            -0.13, -0.25,
            -0.13, 0.11,
            0.20, -0.07
          ) - 0.036;
          const playAlpha = 1 - smoothstep(-aa, aa, triDist);
          if (playAlpha > 0) {
            [r, g, b, a] = compositeOver(r, g, b, a, 255, 255, 255, playAlpha * 0.98 * bgAlpha);
          }

          // Seek bar track along lower third
          const barY = 0.25;
          const barLeft = -0.30;
          const barRight = 0.30;
          const barHalfH = 0.032;
          const progressX = lerp(barLeft, barRight, 0.64);

          const trackDist = sdRoundedBox(nx, ny - barY, (barRight - barLeft) / 2, barHalfH, barHalfH);
          const trackAlpha = 1 - smoothstep(-aa, aa, trackDist);
          if (trackAlpha > 0) {
            [r, g, b, a] = compositeOver(r, g, b, a, 255, 255, 255, trackAlpha * 0.42 * bgAlpha);
          }

          // Played portion of seek bar
          const playedHalfW = (progressX - barLeft) / 2;
          const playedCx = (barLeft + progressX) / 2;
          const playedDist = sdRoundedBox(nx - playedCx, ny - barY, playedHalfW, barHalfH, barHalfH);
          const playedAlpha = 1 - smoothstep(-aa, aa, playedDist);
          if (playedAlpha > 0) {
            [r, g, b, a] = compositeOver(r, g, b, a, 255, 255, 255, playedAlpha * 0.98 * bgAlpha);
          }

          // Scrubber knob shadow & bright circle at ~64%
          const knobDist = Math.hypot(nx - progressX, ny - barY);
          const shadowDist = Math.hypot(nx - progressX, ny - (barY + 0.015));
          const shadowAlpha = (1 - smoothstep(0.055, 0.115, shadowDist)) * 0.28;
          if (shadowAlpha > 0) {
            [r, g, b, a] = compositeOver(r, g, b, a, 20, 10, 35, shadowAlpha * bgAlpha);
          }
          const knobAlpha = 1 - smoothstep(0.070 - aa, 0.070 + aa, knobDist);
          if (knobAlpha > 0) {
            [r, g, b, a] = compositeOver(r, g, b, a, 255, 255, 255, knobAlpha * bgAlpha);
          }

          // Premultiplied accumulation for accurate antialiasing
          accR += r * a;
          accG += g * a;
          accB += b * a;
          accA += a;
        }
      }

      const idx = (y * size + x) * 4;
      const outA = accA * invSamples;
      if (outA > 1e-6) {
        rgba[idx] = Math.min(255, Math.max(0, Math.round(accR / accA)));
        rgba[idx + 1] = Math.min(255, Math.max(0, Math.round(accG / accA)));
        rgba[idx + 2] = Math.min(255, Math.max(0, Math.round(accB / accA)));
        rgba[idx + 3] = Math.min(255, Math.max(0, Math.round(outA * 255)));
      }
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = path.join(ICONS_DIR, `icon${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${path.relative(ROOT, outPath)} (${png.length} bytes)`);
}
