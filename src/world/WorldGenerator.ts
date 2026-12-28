import {
  Biome, MAP_SIZE, SEA_LEVEL, TILES, TreeKind, clamp, smoothstep,
} from '../core/constants';
import { SimplexNoise, fbm, hash2, hashString, mulberry32, ridged } from '../core/noise';
import type { Tree, WorldParams } from '../core/types';
import { classifyCell, recomputeColor } from './BiomeSystem';
import { World } from './World';
import { randWorldName } from '../sim/names';

export function vegPotential(w: World, i: number): number {
  const b = w.biome[i] as Biome;
  const x = i % w.size;
  const y = (i / w.size) | 0;
  const m = w.effMoist(i);
  switch (b) {
    case Biome.Forest: return 0.72 + m * 0.5;
    case Biome.Jungle: return 1.1 + hash2(x, y, 4) * 0.5;
    case Biome.Grass: return (m > 0.55 ? 0.2 : 0.06) + hash2(x, y, 9) * 0.08;
    case Biome.Savanna: return 0.08 + hash2(x, y, 9) * 0.12;
    case Biome.Swamp: return 0.55 + hash2(x, y, 4) * 0.3;
    case Biome.Tundra: return 0.035 + hash2(x, y, 9) * 0.05;
    case Biome.Mountain: return 0.02 + hash2(x, y, 9) * 0.03;
    case Biome.Snow: return hash2(x, y, 9) < 0.2 ? 0.025 : 0;
    case Biome.Beach: return hash2(x, y, 9) < 0.25 ? 0.035 : 0;
    case Biome.Desert: return hash2(x, y, 9) < 0.3 ? 0.028 : 0;
    default: return 0;
  }
}

export function pickTreeKind(w: World, i: number, rng: () => number): TreeKind {
  const b = w.biome[i] as Biome;
  const t = w.effTemp(i);
  const m = w.effMoist(i);
  switch (b) {
    case Biome.Snow: return TreeKind.Pine;
    case Biome.Tundra: return rng() < 0.72 ? TreeKind.Pine : rng() < 0.5 ? TreeKind.Dead : TreeKind.Pine;
    case Biome.Mountain: return TreeKind.Pine;
    case Biome.Forest:
      if (t < 1) return TreeKind.Pine;
      if (t > 19 && m > 0.62) return rng() < 0.4 ? TreeKind.Palm : TreeKind.Broadleaf;
      return rng() < 0.35 ? TreeKind.Pine : TreeKind.Broadleaf;
    case Biome.Jungle: return rng() < 0.42 ? TreeKind.Palm : TreeKind.Broadleaf;
    case Biome.Savanna: return rng() < 0.86 ? TreeKind.Broadleaf : TreeKind.Bush;
    case Biome.Swamp: return rng() < 0.22 ? TreeKind.Dead : TreeKind.Broadleaf;
    case Biome.Grass: return rng() < 0.88 ? TreeKind.Broadleaf : rng() < 0.5 ? TreeKind.Pine : TreeKind.Bush;
    case Biome.Beach: return TreeKind.Palm;
    case Biome.Desert: return TreeKind.Cactus;
    default: return TreeKind.Broadleaf;
  }
}

export function makeTree(kind: TreeKind, rng: () => number): Tree {
  let scale = 0.85 + rng() * 0.4;
  if (kind === TreeKind.Palm) scale = 0.95 + rng() * 0.35;
  if (kind === TreeKind.Cactus) scale = 0.55 + rng() * 0.3;
  if (kind === TreeKind.Dead) scale = 0.8 + rng() * 0.25;
  if (kind === TreeKind.Bush) scale = 0.6 + rng() * 0.45;
  if (kind === TreeKind.Flower) scale = 0.8 + rng() * 0.5;
  if (kind === TreeKind.Rock) scale = 0.7 + rng() * 0.8;
  return {
    kind,
    ox: (rng() - 0.5) * 0.72,
    oz: (rng() - 0.5) * 0.72,
    scale,
    rot: rng() * Math.PI * 2,
    tint: rng(),
  };
}

/** Adds one tree of an appropriate kind to the cell (respecting land/lava). */
export function growTree(w: World, i: number, rng: () => number, kindOverride?: TreeKind): boolean {
  if (w.isWater(i) || w.lava[i] > 0.1 || w.fire[i] > 0.3) return false;
  if (w.countTrees(i) >= 6) return false;
  const list = w.treesByCell[i];
  if (list) {
    let real = 0;
    for (let k = 0; k < list.length; k++) if (list[k].kind !== TreeKind.Flower) real++;
    if (real >= 4 && kindOverride !== TreeKind.Flower) return false;
    if (real >= 4 && list.length >= 6) return false;
  }
  const kind = kindOverride ?? pickTreeKind(w, i, rng);
  w.addTree(i, makeTree(kind, rng));
  return true;
}

export function generateWorld(params: WorldParams): World {
  const S = MAP_SIZE;
  const w = new World();
  const rng = mulberry32(hashString(params.seed + '|world'));
  const n1 = new SimplexNoise(rng);
  const n2 = new SimplexNoise(rng);
  const n3 = new SimplexNoise(rng);
  const n4 = new SimplexNoise(rng);
  const n5 = new SimplexNoise(rng);

  w.seed = params.seed;
  w.params = { ...params };
  w.name = params.name || randWorldName(mulberry32(hashString(params.seed + '#name')));
  w.params.name = w.name;
  w.globalTemp = params.globalTemp;
  w.rainfall = params.rainfall;
  w.windX = 0.5;
  w.windY = 0.14;
  w.timeOfDay = 0.34;
  w.tick = 0;

  // ---- 1. Raw continent field ----
  const raw = new Float32Array(TILES);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const ny = (y / (S - 1)) * 2 - 1;
      const wx = x + 24 * n2.noise2D(x * 0.012 + 5.2, y * 0.012 + 1.3);
      const wy = y + 24 * n2.noise2D(x * 0.012 - 3.7, y * 0.012 + 8.9);
      const cont = fbm(n1, wx * 0.0062, wy * 0.0062, 3);
      const det = fbm(n2, wx * 0.023 + 9.1, wy * 0.023 - 4.2, 6);
      const d = Math.sqrt(nx * nx + ny * ny);
      const edge = smoothstep(0.6, 1.0, d);
      const box = smoothstep(0.82, 1.18, Math.max(Math.abs(nx), Math.abs(ny)));
      let h = 0.5 + cont * 0.27 + det * 0.25 - edge * 0.34 - box * 0.36;
      const isl = Math.max(0, fbm(n4, x * 0.042 + 13, y * 0.042 + 7, 3));
      h += Math.pow(isl, 1.8) * 0.34;
      raw[y * S + x] = h;
    }
  }

  // quantile shift so that the requested land share lies above SEA_LEVEL
  const landTarget = clamp(0.26 + params.landAmount * 0.36, 0.12, 0.72);
  const sorted = raw.slice().sort();
  const qIndex = clamp(Math.floor((1 - landTarget) * (TILES - 1)), 0, TILES - 1);
  const threshold = sorted[qIndex];
  const dMin = Math.max(threshold - sorted[0], 1e-6);
  const dMax = Math.max(sorted[TILES - 1] - threshold, 1e-6);
  const kHigh = clamp((0.972 - SEA_LEVEL) / dMax, 0.25, 3.2);
  const kLow = Math.min(1, (SEA_LEVEL - 0.028) / dMin);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const diff = raw[i] - threshold;
      let h = diff >= 0 ? SEA_LEVEL + diff * kHigh : SEA_LEVEL + diff * kLow;
      if (h > SEA_LEVEL - 0.004) {
        const ridge = ridged(n3, x * 0.017 + 40, y * 0.017 - 12, 4);
        const mask = smoothstep(SEA_LEVEL + 0.02, SEA_LEVEL + 0.2, h);
        h += Math.pow(clamp(ridge, 0, 1), 2.2) * 0.3 * mask;
        h += (fbm(n4, x * 0.06 + 3, y * 0.06 + 9, 3) * 0.5 + 0.5) * 0.04 * smoothstep(SEA_LEVEL, SEA_LEVEL + 0.06, h);
        if (h > 0.985) h = 0.985;
      }
      w.elev[i] = clamp(h, 0.025, 0.985);
    }
  }

  // ---- 2. Temperature ----
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const lat = Math.abs(((y + 0.5) / S) * 2 - 1);
      let t = 28 - 54 * Math.pow(lat, 1.2) + fbm(n2, x * 0.02 + 70, y * 0.02 - 30, 3) * 8;
      const h = w.elev[i];
      if (h > SEA_LEVEL) t -= (h - SEA_LEVEL) * 44;
      else t += 3;
      w.tempBase[i] = t;
    }
  }

  // ---- 3. Moisture ----
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const base = fbm(n5, x * 0.015 - 31, y * 0.015 + 17, 4) * 0.5 + 0.5;
      w.moist[i] = clamp(base * 0.95, 0, 1);
    }
  }
  // coastal humidity via multi-source BFS
  {
    const dist = new Int16Array(TILES).fill(-1);
    const queue = new Int32Array(TILES);
    let qh = 0;
    let qt = 0;
    for (let i = 0; i < TILES; i++) {
      if (w.elev[i] < SEA_LEVEL) {
        dist[i] = 0;
        queue[qt++] = i;
      }
    }
    while (qh < qt) {
      const cur = queue[qh++];
      const d = dist[cur];
      if (d >= 16) continue;
      const x = cur % S;
      const y = (cur / S) | 0;
      if (x > 0) { const n = cur - 1; if (dist[n] < 0) { dist[n] = d + 1; queue[qt++] = n; } }
      if (x < S - 1) { const n = cur + 1; if (dist[n] < 0) { dist[n] = d + 1; queue[qt++] = n; } }
      if (y > 0) { const n = cur - S; if (dist[n] < 0) { dist[n] = d + 1; queue[qt++] = n; } }
      if (y < S - 1) { const n = cur + S; if (dist[n] < 0) { dist[n] = d + 1; queue[qt++] = n; } }
    }
    for (let i = 0; i < TILES; i++) {
      if (dist[i] >= 0) {
        const coastal = Math.max(0, 1 - dist[i] / 16);
        w.moist[i] = clamp(w.moist[i] + coastal * 0.32 * (1 - w.moist[i]) + 0.03, 0, 1);
      }
    }
  }

  // ---- 4. Lakes ----
  {
    const lakeCenters: { x: number; y: number; r: number }[] = [];
    const candidates: number[] = [];
    for (let y = 3; y < S - 3; y++) {
      for (let x = 3; x < S - 3; x++) {
        const i = y * S + x;
        const h = w.elev[i];
        if (h < SEA_LEVEL + 0.03 || h > 0.58) continue;
        let lowest = true;
        for (let dy = -1; dy <= 1 && lowest; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (w.elev[i + dy * S + dx] < h) { lowest = false; break; }
          }
        }
        if (lowest) candidates.push(i);
      }
    }
    const shuffled = candidates.sort(() => rng() - 0.5);
    for (const c of shuffled) {
      if (lakeCenters.length >= 5) break;
      const cx = c % S;
      const cy = (c / S) | 0;
      let tooClose = false;
      for (const lc of lakeCenters) {
        if (Math.hypot(lc.x - cx, lc.y - cy) < 14) { tooClose = true; break; }
      }
      if (tooClose) continue;
      const r = 1.6 + rng() * 1.9;
      const level = w.elev[c] + 0.016;
      const ir = Math.ceil(r);
      for (let dy = -ir; dy <= ir; dy++) {
        for (let dx = -ir; dx <= ir; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
          const d = Math.hypot(dx, dy);
          if (d > r) continue;
          const n = ny * S + nx;
          const depth = 0.024 + 0.014 * (1 - d / r);
          const newH = Math.max(SEA_LEVEL + 0.004, Math.min(w.elev[n], level - depth));
          w.elev[n] = newH;
          w.inland[n] = level;
          w.river[n] = 1;
        }
      }
      lakeCenters.push({ x: cx, y: cy, r });
    }
  }

  // ---- 5. Rivers ----
  {
    const visited = new Int32Array(TILES).fill(-1);
    let stamp = 0;
    const sourceCands: number[] = [];
    for (let i = 0; i < TILES; i++) if (w.elev[i] > 0.66) sourceCands.push(i);
    const maxRivers = 14;
    let rivers = 0;
    let attempts = 0;
    while (rivers < maxRivers && attempts < 90) {
      attempts++;
      if (sourceCands.length === 0) break;
      const src = sourceCands[Math.floor(rng() * sourceCands.length)];
      if (w.river[src]) continue;
      stamp++;
      const path: number[] = [];
      let cur = src;
      let ok = false;
      for (let step = 0; step < 460; step++) {
        const h = w.elev[cur];
        if (h < SEA_LEVEL + 0.004) { ok = true; break; }
        if (w.inland[cur] > h + 0.003) { ok = true; break; }
        visited[cur] = stamp;
        path.push(cur);
        const cx = cur % S;
        const cy = (cur / S) | 0;
        let best = -1;
        let bestH = h + 0.003;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
            const n = ny * S + nx;
            if (visited[n] === stamp) continue;
            const nh = w.elev[n];
            if (nh < bestH) { bestH = nh; best = n; }
          }
        }
        if (best === -1) break;
        // prefer not to enter another river in odd places
        cur = best;
      }
      if (!ok || path.length < 16) continue;
      rivers++;
      let prevSurf = Infinity;
      for (let k = 0; k < path.length; k++) {
        const c = path[k];
        const ground = w.elev[c];
        let surf = Math.min(ground - 0.015, prevSurf - 0.0004);
        if (surf < SEA_LEVEL + 0.004) surf = SEA_LEVEL + 0.004;
        const depth = 0.02 + 0.011 * hash2(c % S, (c / S) | 0, 77);
        w.elev[c] = Math.min(ground, surf - depth);
        w.inland[c] = surf;
        w.river[c] = 1;
        prevSurf = surf;
        // occasional widening
        if (k > 2 && k < path.length - 2 && rng() < 0.4) {
          const cx = c % S;
          const cy = (c / S) | 0;
          const side = rng() < 0.5 ? 1 : -1;
          const prev = path[k - 1];
          const pdx = (prev % S) - cx;
          const pdy = ((prev / S) | 0) - cy;
          // perpendicular-ish neighbour
          const nx = cx + (pdx === 0 ? side : 0);
          const ny = cy + (pdy === 0 ? side : 0);
          if (nx >= 0 && ny >= 0 && nx < S && ny < S) {
            const n = ny * S + nx;
            if (!w.river[n] && w.elev[n] > surf + 0.004) {
              w.elev[n] = Math.min(w.elev[n], surf - 0.006);
              w.inland[n] = Math.max(w.elev[n] + 0.004, surf - 0.001);
              w.river[n] = 1;
            }
          }
        }
      }
    }
  }

  // ---- 6. Biomes + colors ----
  for (let i = 0; i < TILES; i++) {
    w.biome[i] = classifyCell(w, i);
    recomputeColor(w, i);
  }

  // ---- 7. Vegetation targets ----
  for (let i = 0; i < TILES; i++) {
    const x = i % S;
    const y = (i / S) | 0;
    w.veg[i] = vegPotential(w, i) * (0.75 + hash2(x >> 2, y >> 2, 21) * 0.5);
  }

  // ---- 8. Trees, bushes, flowers, rocks ----
  for (let i = 0; i < TILES; i++) {
    if (w.isWater(i)) continue;
    const b = w.biome[i] as Biome;
    const x = i % S;
    const y = (i / S) | 0;
    const pot = w.veg[i];
    if (pot > 0.02) {
      let count = Math.floor(pot);
      if (rng() < pot - count) count++;
      if (count > 3) count = 3;
      for (let k = 0; k < count; k++) {
        w.addTree(i, makeTree(pickTreeKind(w, i, rng), rng));
      }
    }
    if ((b === Biome.Grass || b === Biome.Forest || b === Biome.Savanna || b === Biome.Jungle) && rng() < 0.17) {
      w.addTree(i, makeTree(TreeKind.Flower, rng));
    }
    if ((b === Biome.Grass || b === Biome.Forest) && rng() < 0.06) {
      w.addTree(i, makeTree(TreeKind.Bush, rng));
    }
    if (b === Biome.Mountain && rng() < 0.32) {
      w.addTree(i, makeTree(TreeKind.Rock, rng));
    } else if ((b === Biome.Grass || b === Biome.Tundra || b === Biome.Snow) && rng() < 0.014) {
      w.addTree(i, makeTree(TreeKind.Rock, rng));
    } else if (b === Biome.Beach && rng() < 0.022) {
      w.addTree(i, makeTree(TreeKind.Rock, rng));
    }
    void x; void y;
  }

  // ---- 9. Ambient cloud patches ----
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const c = fbm(n3, x * 0.017 + 300, y * 0.017 + 500, 3) * 0.5 + 0.5;
      w.cloud[i] = clamp((c - 0.55) * 1.35, 0, 0.42);
    }
  }

  w.treeVersion++;
  w.markAllDirty();
  return w;
}
