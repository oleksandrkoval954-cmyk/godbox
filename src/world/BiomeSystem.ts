import { BIOME_INFO, Biome, SEA_LEVEL, TILES, clamp, lerp, smoothstep } from '../core/constants';
import { hash2 } from '../core/noise';
import type { World } from './World';

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hexToLinear(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

export function hexToRgbBytes(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const PAL_A: [number, number, number][] = [];
const PAL_B: [number, number, number][] = [];
for (let i = 0; i < BIOME_INFO.length; i++) {
  PAL_A.push(hexToLinear(BIOME_INFO[i].hex));
  PAL_B.push(hexToLinear(BIOME_INFO[i].hex2));
}

const SEABED_A = [hexToLinear('#0d1f31'), hexToLinear('#27475e'), hexToLinear('#b7aa7c')];
const SEABED_B = [hexToLinear('#122a40'), hexToLinear('#33566f'), hexToLinear('#c7b98a')];
const SNOW_LIN = hexToLinear('#eef4f8');
const CHAR_LIN = hexToLinear('#221712');
const BASALT_LIN = hexToLinear('#342a26');
const EMBER_LIN = hexToLinear('#ff7a1a');

export function isCoast(w: World, x: number, y: number): boolean {
  const s = w.size;
  if (x > 0 && w.elev[y * s + x - 1] < SEA_LEVEL) return true;
  if (x < s - 1 && w.elev[y * s + x + 1] < SEA_LEVEL) return true;
  if (y > 0 && w.elev[(y - 1) * s + x] < SEA_LEVEL) return true;
  if (y < s - 1 && w.elev[(y + 1) * s + x] < SEA_LEVEL) return true;
  return false;
}

export function classifyCell(w: World, i: number): Biome {
  const h = w.elev[i];
  if (h < SEA_LEVEL) {
    const d = SEA_LEVEL - h;
    return d > 0.11 ? Biome.DeepOcean : d > 0.035 ? Biome.Ocean : Biome.Shallow;
  }
  if (w.inland[i] > h + 0.003) return Biome.Shallow;
  if (w.lava[i] > 0.12) return Biome.Ash;
  const ov = w.override[i];
  if (ov !== 255) return ov as Biome;

  const t = w.tempBase[i] + w.localTemp[i] + w.globalTemp - w.snow[i] * 15;
  const m = clamp(w.moist[i] + w.rainfall, 0, 1);
  const x = i % w.size;
  const y = (i / w.size) | 0;

  if (h > 0.74) {
    if (t < -5 || h > 0.9) return Biome.Snow;
    return Biome.Mountain;
  }
  if (h > 0.64) {
    if (t < -7) return Biome.Snow;
    if (t < 3) return Biome.Tundra;
    return Biome.Mountain;
  }
  if (t < -7) return Biome.Snow;
  if (t < 1) return Biome.Tundra;
  if (h < SEA_LEVEL + 0.028 && isCoast(w, x, y)) return Biome.Beach;
  if (m < 0.22 && t > 15) return Biome.Desert;
  if (m < 0.38 && t > 22) return Biome.Savanna;
  if (m > 0.72 && t > 10 && h < SEA_LEVEL + 0.085) return Biome.Swamp;
  if (m > 0.62 && t > 24) return Biome.Jungle;
  if (m > 0.47 && t > 3) return Biome.Forest;
  return Biome.Grass;
}

export function recomputeColor(w: World, i: number): void {
  const b = w.biome[i] as Biome;
  const x = i % w.size;
  const y = (i / w.size) | 0;
  let r: number;
  let g: number;
  let bl: number;

  if (b <= Biome.Shallow) {
    const a = SEABED_A[b];
    const bb = SEABED_B[b];
    const patch = clamp(hash2(x >> 1, y >> 1, 11) * 0.6 + hash2(x >> 3, y >> 3, 5) * 0.4, 0, 1);
    const k = 0.9 + hash2(x, y, 3) * 0.2;
    r = lerp(a[0], bb[0], patch) * k;
    g = lerp(a[1], bb[1], patch) * k;
    bl = lerp(a[2], bb[2], patch) * k;
  } else {
    const a = PAL_A[b];
    const bb = PAL_B[b];
    const patch = clamp(hash2(x >> 1, y >> 1, 11) * 0.55 + hash2(x >> 3, y >> 3, 5) * 0.45, 0, 1);
    const k = 0.9 + hash2(x, y, 3) * 0.2 + (hash2(x >> 4, y >> 4, 23) - 0.5) * 0.12;
    r = lerp(a[0], bb[0], patch) * k;
    g = lerp(a[1], bb[1], patch) * k;
    bl = lerp(a[2], bb[2], patch) * k;

    if (b === Biome.Mountain) {
      const t = w.tempBase[i] + w.localTemp[i] + w.globalTemp - w.snow[i] * 15;
      const cap = smoothstep(-4, -14, t) * 0.8 + smoothstep(0.86, 0.96, w.elev[i]) * 0.85;
      const c = clamp(cap, 0, 0.9);
      r = lerp(r, SNOW_LIN[0], c);
      g = lerp(g, SNOW_LIN[1], c);
      bl = lerp(bl, SNOW_LIN[2], c);
    }
  }

  const snowCover = clamp(w.snow[i] * 0.8, 0, 0.78) * (b <= Biome.Shallow ? 0 : 1);
  if (snowCover > 0.01) {
    r = lerp(r, SNOW_LIN[0], snowCover);
    g = lerp(g, SNOW_LIN[1], snowCover);
    bl = lerp(bl, SNOW_LIN[2], snowCover);
  }

  const lv = w.lava[i];
  if (lv > 0.01) {
    const k2 = clamp(lv * 2.2, 0, 0.82);
    r = lerp(r, BASALT_LIN[0], k2);
    g = lerp(g, BASALT_LIN[1], k2);
    bl = lerp(bl, BASALT_LIN[2], k2);
    const glow = clamp(lv * 1.3, 0, 1) * 0.35;
    r = lerp(r, EMBER_LIN[0], glow);
    g = lerp(g, EMBER_LIN[1], glow * 0.7);
    bl = lerp(bl, EMBER_LIN[2], glow * 0.4);
  }

  const fv = w.fire[i];
  if (fv > 0.02) {
    const k3 = clamp(fv * 1.6, 0, 0.7);
    r = lerp(r, CHAR_LIN[0], k3);
    g = lerp(g, CHAR_LIN[1], k3);
    bl = lerp(bl, CHAR_LIN[2], k3);
  }

  const own = w.owner[i];
  if (own > 0 && b > Biome.Shallow && fv <= 0.02) {
    const cc = w.civColors[own - 1];
    if (cc) {
      // brighter tint on stronger territory, subtle so terrain stays readable
      const k4 = lv > 0.05 ? 0.1 : 0.2;
      r = lerp(r, Math.min(1, cc[0] * 1.15), k4);
      g = lerp(g, Math.min(1, cc[1] * 1.15), k4);
      bl = lerp(bl, Math.min(1, cc[2] * 1.15), k4);
    }
  }

  const o = i * 3;
  w.cellColor[o] = r;
  w.cellColor[o + 1] = g;
  w.cellColor[o + 2] = bl;
}

export function recomputeAll(w: World): void {
  for (let i = 0; i < TILES; i++) {
    w.biome[i] = classifyCell(w, i);
    recomputeColor(w, i);
  }
  w.markAllDirty();
}

/** approximate land share 0..1 */
export function landFraction(w: World): number {
  let n = 0;
  for (let i = 0; i < TILES; i++) if (w.elev[i] >= SEA_LEVEL) n++;
  return n / TILES;
}
