import { Biome, SEA_LEVEL, TreeKind, clamp, smoothstep } from '../core/constants';
import { hash2, mulberry32 } from '../core/noise';
import { classifyCell, recomputeColor } from './BiomeSystem';
import type { World } from './World';
import { growTree } from './WorldGenerator';
import type { GameEngine } from '../engine/GameEngine';

export function countRealTrees(w: World, cell: number): number {
  const l = w.treesByCell[cell];
  if (!l) return 0;
  let n = 0;
  for (let k = 0; k < l.length; k++) if (l[k].kind !== TreeKind.Flower) n++;
  return n;
}

export class TerrainEngine {
  private rng: () => number;

  constructor(private game: GameEngine) {
    this.rng = mulberry32(987654321);
  }

  get w(): World {
    return this.game.world;
  }

  /** Reclassify + recolor one cell and mark chunks dirty. */
  reeval(i: number): void {
    const w = this.w;
    if (w.isWater(i)) {
      if (w.fire[i] > 0) {
        w.fire[i] = 0;
        this.game.physics.fireCells.delete(i);
      }
      if (w.lava[i] > 0.05) {
        w.lava[i] = 0;
        this.game.physics.lavaCells.delete(i);
      }
      w.override[i] = 255;
      if (w.countTrees(i) > 0 && w.elev[i] < SEA_LEVEL - 0.002) w.clearCellTrees(i);
    } else if (w.lava[i] > 0.1) {
      if (w.countTrees(i) > 0) w.clearCellTrees(i);
    }
    w.biome[i] = classifyCell(w, i);
    recomputeColor(w, i);
    w.markDirtyCell(i);
  }

  commit(): void {
    this.w.terrainVersion++;
  }

  forEachCell(
    tx: number,
    ty: number,
    radius: number,
    shape: 'circle' | 'square',
    fn: (i: number, f: number, d: number, x: number, y: number) => void,
    pad = 0,
  ): void {
    const w = this.w;
    const s = w.size;
    const x0 = Math.max(0, Math.floor(tx - radius - pad));
    const x1 = Math.min(s - 1, Math.ceil(tx + radius + pad));
    const y0 = Math.max(0, Math.floor(ty - radius - pad));
    const y1 = Math.min(s - 1, Math.ceil(ty + radius + pad));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - ty;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - tx;
        const d = shape === 'square' ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy);
        if (d > radius + pad) continue;
        let f = 0;
        if (d <= radius) f = 1 - smoothstep(radius * 0.45, radius, d);
        fn(y * s + x, f, d, x, y);
      }
    }
  }

  reevalArea(tx: number, ty: number, radius: number, shape: 'circle' | 'square'): void {
    this.forEachCell(tx, ty, radius, shape, (i) => this.reeval(i));
  }

  setPassableCheck(i: number): boolean {
    const w = this.w;
    const h = w.elev[i];
    if (h < SEA_LEVEL || w.inland[i] > h + 0.003) return false;
    if (h > 0.84) return false;
    if (w.lava[i] > 0.35) return false;
    return true;
  }

  applyRaise(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number, sign: 1 | -1): void {
    const w = this.w;
    const rate = 0.5 * strength * dt;
    this.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0) return;
      const h = w.elev[i];
      let nh = h + sign * rate * f;
      nh = sign > 0 ? Math.min(0.972, nh) : Math.max(0.03, nh);
      if (nh === h) return;
      w.override[i] = 255;
      if (nh >= SEA_LEVEL) {
        if (w.inland[i] > 0 && nh > w.inland[i] - 0.004) {
          w.inland[i] = 0;
          w.river[i] = 0;
        }
      } else {
        w.inland[i] = 0;
        w.river[i] = 0;
      }
      w.elev[i] = nh;
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applyHills(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    const k = Math.min(1, dt * strength * 2.6);
    const target = 0.585;
    this.forEachCell(tx, ty, radius, shape, (i, f, _d, x, y) => {
      if (f <= 0) return;
      const h = w.elev[i];
      const tgt = target + 0.025 * Math.sin(x * 0.55 + y * 0.3) + 0.012 * Math.cos(y * 0.5);
      if (h >= tgt) return;
      const nh = h + (tgt - h) * k * f;
      w.override[i] = 255;
      if (nh >= SEA_LEVEL && w.inland[i] > 0 && nh > w.inland[i] - 0.004) {
        w.inland[i] = 0;
        w.river[i] = 0;
      }
      w.elev[i] = nh;
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applyMountains(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    const k = Math.min(1, dt * strength * 1.9);
    this.forEachCell(tx, ty, radius, shape, (i, f, _d, x, y) => {
      if (f <= 0) return;
      const h = w.elev[i];
      const tgt = 0.875 + 0.05 * hash2(x, y, 55);
      if (h >= tgt) return;
      const nh = h + (tgt - h) * k * f;
      w.override[i] = 255;
      if (nh >= SEA_LEVEL && w.inland[i] > 0 && nh > w.inland[i] - 0.004) {
        w.inland[i] = 0;
        w.river[i] = 0;
      }
      w.elev[i] = nh;
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applyWater(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    const target = SEA_LEVEL - 0.075;
    this.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0) return;
      const h = w.elev[i];
      if (h <= target) return;
      const k = Math.min(1, dt * strength * 3.4 * f);
      const nh = Math.max(0.03, h + (target - h) * k);
      w.elev[i] = nh;
      w.inland[i] = 0;
      w.river[i] = 0;
      w.override[i] = 255;
      w.fire[i] = 0;
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applySoil(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    this.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0 || w.isWater(i) || w.lava[i] > 0.08) return;
      w.override[i] = Biome.Grass;
      if (w.moist[i] < 0.56) w.moist[i] = Math.min(1, w.moist[i] + (0.56 - w.moist[i]) * Math.min(1, dt * 4 * f));
      const t = w.effTemp(i);
      if (t < 4) w.localTemp[i] += (17 - t) * 0.5 * dt * strength * f;
      else if (t > 31) w.localTemp[i] -= (t - 27) * 0.5 * dt * strength * f;
      if (w.snow[i] > 0) w.snow[i] = Math.max(0, w.snow[i] - dt * 3 * f);
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applySand(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    this.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0 || w.isWater(i) || w.lava[i] > 0.08) return;
      w.override[i] = Biome.Beach;
      if (w.countTrees(i) > 0 && this.rng() < dt * 10 * f) w.clearCellTrees(i);
      w.moist[i] = Math.max(0, w.moist[i] - dt * 0.3 * f);
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
    void strength;
  }

  applyLava(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    const add = (dt * strength * 3.4 + 0.02);
    this.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0 || w.isWater(i)) return;
      w.lava[i] = Math.min(1.3, w.lava[i] + add * f);
      w.fire[i] = 0;
      if (w.lava[i] > 0.1) {
        w.override[i] = 255;
        if (w.countTrees(i) > 0) w.clearCellTrees(i);
        this.game.physics.lavaCells.add(i);
        this.reeval(i);
      }
    });
    this.commit();
  }

  applyForest(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    const prob = clamp(dt * strength * 8, 0, 1);
    this.forEachCell(tx, ty, radius, shape, (i, f, _d, x, y) => {
      if (f <= 0 || w.isWater(i) || w.lava[i] > 0.06) return;
      const t = w.effTemp(i);
      if (t < -6) return;
      if (t > 2) {
        w.override[i] = Biome.Forest;
        if (w.moist[i] < 0.56) w.moist[i] = Math.min(1, w.moist[i] + dt * 0.8 * f);
      }
      const target = Math.max(w.veg[i], 1.15 + hash2(x, y, 31) * 0.45);
      w.veg[i] = target;
      const have = countRealTrees(w, i);
      if (have < Math.min(3, Math.floor(target)) && this.rng() < prob * f * 1.7) {
        growTree(w, i, this.rng);
      }
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applyPlants(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    const prob = clamp(dt * strength * 10, 0, 1);
    this.forEachCell(tx, ty, radius, shape, (i, f, _d, x, y) => {
      if (f <= 0 || w.isWater(i) || w.lava[i] > 0.06) return;
      const t = w.effTemp(i);
      if (t < -4) return;
      if (w.biome[i] === Biome.Desert || w.biome[i] === Biome.Tundra || w.biome[i] === Biome.Ash) w.override[i] = Biome.Grass;
      if (w.moist[i] < 0.5) w.moist[i] = Math.min(1, w.moist[i] + dt * 0.6 * f);
      w.veg[i] = Math.max(w.veg[i], 0.32 + hash2(x, y, 41) * 0.2);
      const have = w.countTrees(i);
      if (have < 2 && this.rng() < prob * f) {
        growTree(w, i, this.rng, this.rng() < 0.72 ? TreeKind.Flower : TreeKind.Bush);
      }
    });
    this.reevalArea(tx, ty, radius, shape);
    this.commit();
  }

  applyTemperature(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number, sign: 1 | -1): void {
    const w = this.w;
    this.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0) return;
      w.localTemp[i] = clamp(w.localTemp[i] + sign * 22 * strength * dt * f, -30, 30);
      if (sign > 0 && w.snow[i] > 0) w.snow[i] = Math.max(0, w.snow[i] - dt * 3 * f);
      this.reeval(i);
    });
    this.commit();
  }

  applyBless(tx: number, ty: number, radius: number, shape: 'circle' | 'square', strength: number, dt: number): void {
    const w = this.w;
    this.forEachCell(tx, ty, radius, shape, (i, f, _d, x, y) => {
      if (f <= 0) return;
      if (w.lava[i] > 0.02) {
        w.lava[i] = Math.max(0, w.lava[i] - dt * 1.4 * f);
        if (w.lava[i] <= 0.02) {
          w.lava[i] = 0;
          w.override[i] = Biome.Grass;
          this.game.physics.lavaCells.delete(i);
        }
      }
      if (w.isWater(i)) return;
      w.moist[i] = Math.min(1, w.moist[i] + dt * 0.7 * strength * f);
      const t = w.effTemp(i);
      if (t < 15) w.localTemp[i] += (18 - t) * 0.3 * dt * strength * f;
      else if (t > 32) w.localTemp[i] -= (t - 27) * 0.3 * dt * strength * f;
      if (w.snow[i] > 0) w.snow[i] = Math.max(0, w.snow[i] - dt * 4 * f);
      if (w.override[i] === Biome.Ash && w.lava[i] <= 0.05) w.override[i] = Biome.Grass;
      w.veg[i] = Math.max(w.veg[i], 0.36 + hash2(x, y, 61) * 0.22);
      if (w.countTrees(i) < 2 && this.rng() < dt * 5 * f) growTree(w, i, this.rng, TreeKind.Flower);
      this.reeval(i);
    });
    this.commit();
  }
}
