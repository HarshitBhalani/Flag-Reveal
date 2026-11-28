import fs from 'node:fs/promises';
import sharp from 'sharp';
import { CANVAS_H, CANVAS_W } from '@flag/shared';
import { COUNTRIES, type Country } from './countries.js';

/**
 * All flag pixels live ONLY on the server.
 * The client receives small circular patches around the points it clicks,
 * and the full flag only after the round is over.
 */

const pngCache = new Map<string, Buffer>();

/** Full flag rendered to CANVAS_W x CANVAS_H PNG (cached). */
export async function flagPng(country: Country): Promise<Buffer> {
  const hit = pngCache.get(country.code);
  if (hit) return hit;
  const svg = await fs.readFile(country.svgPath);
  const png = await sharp(svg, { density: 300 })
    .resize(CANVAS_W, CANVAS_H, { fit: 'fill' })
    .flatten({ background: '#ffffff' })
    .png({ compressionLevel: 9 })
    .toBuffer();
  pngCache.set(country.code, png);
  return png;
}

export interface RoundImage {
  rgba: Buffer; // CANVAS_W * CANVAS_H * 4
}

/**
 * Per-round image with a small random zoom + offset, so patches can't be
 * trivially matched pixel-for-pixel against a public flag set.
 */
export async function makeRoundImage(country: Country, rand: () => number = Math.random): Promise<RoundImage> {
  const base = await flagPng(country);
  const zoom = 1 + rand() * 0.15;
  const zw = Math.round(CANVAS_W * zoom);
  const zh = Math.round(CANVAS_H * zoom);
  const left = Math.floor(rand() * (zw - CANVAS_W + 1));
  const top = Math.floor(rand() * (zh - CANVAS_H + 1));
  const rgba = await sharp(base)
    .resize(zw, zh, { fit: 'fill' })
    .extract({ left, top, width: CANVAS_W, height: CANVAS_H })
    .ensureAlpha()
    .raw()
    .toBuffer();
  return { rgba };
}

export interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
  png: Buffer;
}

/** Cut a soft-edged circle of radius r centred at (cx, cy). */
export async function cutPatch(img: RoundImage, cx: number, cy: number, r: number): Promise<Patch> {
  const x0 = Math.max(0, Math.floor(cx - r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const x1 = Math.min(CANVAS_W, Math.ceil(cx + r));
  const y1 = Math.min(CANVAS_H, Math.ceil(cy + r));
  const w = x1 - x0;
  const h = y1 - y0;
  const out = Buffer.alloc(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x0 + x + 0.5;
      const py = y0 + y + 0.5;
      const d = Math.hypot(px - cx, py - cy);
      if (d > r) continue;
      const src = ((y0 + y) * CANVAS_W + (x0 + x)) * 4;
      const dst = (y * w + x) * 4;
      out[dst] = img.rgba[src];
      out[dst + 1] = img.rgba[src + 1];
      out[dst + 2] = img.rgba[src + 2];
      // 1.5px anti-aliased edge
      out[dst + 3] = d > r - 1.5 ? Math.round(255 * ((r - d) / 1.5)) : 255;
    }
  }

  const png = await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  return { x: x0, y: y0, w, h, png };
}

export const toDataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

/** Render every flag once at boot so the first rounds are instant and broken SVGs show up early. */
export async function warmFlags(): Promise<{ ok: number; failed: string[] }> {
  const failed: string[] = [];
  let ok = 0;
  for (const c of COUNTRIES) {
    try {
      await flagPng(c);
      ok++;
    } catch (e) {
      failed.push(`${c.code} ${c.name}: ${(e as Error).message}`);
    }
  }
  return { ok, failed };
}
