import {
  Biome, HEIGHT_SCALE, SEA_LEVEL, TreeKind, clamp, lerp,
} from '../core/constants';
import type { Meteor, Volcano } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { classifyCell, recomputeColor } from './BiomeSystem';
import type { World } from './World';

export function burnOneTree(w: World, i: number): boolean {
  const list = w.treesByCell[i];
  if (!list || list.length === 0) return false;
  let idx = -1;
  for (let k = list.length - 1; k >= 0; k--) {
    if (list[k].kind !== TreeKind.Flower) {
      idx = k;
      break;
    }
  }
  if (idx < 0) return false;
  list.splice(idx, 1);
  if (list.length === 0) w.treesByCell[i] = null;
  w.treeCount--;
  w.treeVersion++;
  w.veg[i] = Math.max(0, w.veg[i] - 0.18);
  return true;
}

export class PhysicsSystem {
  fireCells = new Set<number>();
  lavaCells = new Set<number>();
  volcanoes: Volcano[] = [];
  meteors: Meteor[] = [];

  constructor(private game: GameEngine) {}

  get w(): World {
    return this.game.world;
  }

  reset(): void {
    this.fireCells.clear();
    this.lavaCells.clear();
    this.volcanoes = [];
    this.meteors = [];
    const w = this.w;
    for (let i = 0; i < w.fire.length; i++) {
      if (w.fire[i] > 0.02) this.fireCells.add(i);
      if (w.lava[i] > 0.02) this.lavaCells.add(i);
    }
  }

  // ---------------- FIRE ----------------
  addFire(i: number, amt: number): void {
    const w = this.w;
    if (w.isWater(i) || w.lava[i] > 0.25) return;
    if (w.fire[i] <= 0.02) {
      w.fire[i] = clamp(amt, 0.15, 1);
      this.fireCells.add(i);
    } else {
      w.fire[i] = Math.min(1.15, w.fire[i] + amt * 0.4);
    }
    recomputeColor(w, i);
    w.markDirtyCell(i);
  }

  extinguishFire(i: number): void {
    const w = this.w;
    if (w.fire[i] <= 0) return;
    w.fire[i] = 0;
    this.fireCells.delete(i);
    recomputeColor(w, i);
    w.markDirtyCell(i);
  }

  flammable(n: number): boolean {
    const w = this.w;
    if (w.isWater(n) || w.lava[n] > 0.2) return false;
    if (w.countTrees(n) > 0 && w.treesByCell[n]) {
      const l = w.treesByCell[n]!;
      for (let k = 0; k < l.length; k++) if (l[k].kind !== TreeKind.Flower) return true;
    }
    const b = w.biome[n] as Biome;
    if (b === Biome.Forest || b === Biome.Jungle || b === Biome.Swamp) return true;
    return w.veg[n] > 0.3 && !!w.treesByCell[n] && w.treesByCell[n]!.length > 0;
  }

  private updateFire(tick: number): void {
    const w = this.w;
    const S = w.size;
    const snapshot: number[] = [];
    this.fireCells.forEach((i) => snapshot.push(i));
    const fx = this.game.fx;
    for (const i of snapshot) {
      const f = w.fire[i];
      if (f <= 0.02) {
        this.extinguishFire(i);
        continue;
      }
      let nf = f - 0.0026 - w.rain[i] * 0.045 - w.snow[i] * 0.03;
      const x = i % S;
      const y = (i / S) | 0;

      // tree burning
      if (w.countTrees(i) > 0 && Math.random() < 0.035 + f * 0.03) {
        if (burnOneTree(w, i)) {
          fx?.burstAt(x + 0.5, y + 0.5, 'fire', 1.1);
          fx?.burstAt(x + 0.5, y + 0.5, 'smoke', 0.8);
        }
      }

      // spread
      if ((tick + i) % 2 === 0) {
        const dirs = [1, -1, S, -S];
        for (let d = 0; d < 4; d++) {
          if (Math.random() > 0.05 * f + 0.008) continue;
          const n = i + dirs[d];
          if (d < 2 && Math.abs((n % S) - x) > 1) continue;
          if (n < 0 || n >= S * S) continue;
          if (w.fire[n] > 0.1) continue;
          if (this.flammable(n)) this.addFire(n, 0.42 + Math.random() * 0.3);
        }
      }

      if (nf <= 0.02) {
        this.extinguishFire(i);
      } else {
        w.fire[i] = nf;
        if (tick % 16 === 0) {
          recomputeColor(w, i);
          w.markDirtyCell(i);
        }
      }
    }
  }

  // ---------------- LAVA ----------------
  addLava(i: number, amt: number): void {
    const w = this.w;
    if (w.isWater(i)) return;
    w.lava[i] = Math.min(1.3, w.lava[i] + amt);
    if (w.fire[i] > 0) this.extinguishFire(i);
    w.override[i] = 255;
    if (w.countTrees(i) > 0) w.clearCellTrees(i);
    this.lavaCells.add(i);
    this.game.terrain.reeval(i);
  }

  private touchLava(i: number): void {
    const w = this.w;
    w.biome[i] = classifyCell(w, i);
    recomputeColor(w, i);
    w.markDirtyCell(i);
  }

  private extinguishLava(i: number): void {
    const w = this.w;
    w.lava[i] = 0;
    w.override[i] = Biome.Ash;
    this.lavaCells.delete(i);
    this.game.terrain.reeval(i);
    const x = i % w.size;
    const y = (i / w.size) | 0;
    if (Math.random() < 0.3) this.game.fx?.burstAt(x + 0.5, y + 0.5, 'smoke', 0.7);
  }

  private updateLava(tick: number): void {
    const w = this.w;
    const S = w.size;
    const list: number[] = [];
    this.lavaCells.forEach((i) => list.push(i));
    const doFlow = tick % 3 === 0;
    for (const i of list) {
      let amt = w.lava[i];
      if (amt <= 0.02) {
        w.lava[i] = 0;
        this.extinguishLava(i);
        continue;
      }
      amt -= 0.0011 + w.rain[i] * 0.004 + w.snow[i] * 0.003;
      if (amt <= 0.02) {
        w.lava[i] = 0;
        this.extinguishLava(i);
        continue;
      }
      w.lava[i] = amt;
      if (!doFlow) {
        if (tick % 6 === 0) this.touchLava(i);
        continue;
      }
      const x = i % S;
      const y = (i / S) | 0;
      let best = -1;
      let bestH = w.elev[i] + 0.0005;
      const dirs = [1, -1, S, -S];
      let waterNb = -1;
      for (let d = 0; d < 4; d++) {
        const n = i + dirs[d];
        if (n < 0 || n >= S * S) continue;
        if (d < 2 && Math.abs((n % S) - x) > 1) continue;
        if (w.isWater(n)) {
          waterNb = n;
          continue;
        }
        const nh = w.elev[n];
        if (nh < bestH && w.lava[n] < amt - 0.06 && w.lava[n] < 1.02) {
          bestH = nh;
          best = n;
        }
      }
      if (best >= 0) {
        const move = Math.min(amt * 0.3, 0.07, (1.0 - w.lava[best]) * 0.6);
        const before = w.lava[best];
        w.lava[i] = amt - move;
        w.lava[best] = before + move;
        if (before <= 0.02) {
          this.lavaCells.add(best);
          w.override[best] = 255;
          if (w.countTrees(best) > 0) w.clearCellTrees(best);
        }
        this.touchLava(i);
        this.touchLava(best);
        if (before <= 0.02) this.game.terrain.reeval(best);
        if (Math.random() < 0.1) {
          // lava ignites nearby
          const bx = best % S;
          const by = (best / S) | 0;
          const nx = bx + (Math.random() < 0.5 ? 1 : -1);
          const ny = by + (Math.random() < 0.5 ? 1 : -1);
          if (nx >= 0 && ny >= 0 && nx < S && ny < S) {
            const n = ny * S + nx;
            if (this.flammable(n)) this.addFire(n, 0.5);
          }
        }
      } else if (waterNb >= 0) {
        // lava meets water: cools & steams
        w.lava[i] = Math.max(0, amt - 0.05);
        this.game.fx?.burstAt(x + 0.5, y + 0.5, 'steam', 0.9);
        if (w.lava[i] <= 0.02) this.extinguishLava(i);
      } else if (tick % 6 === 0) {
        this.touchLava(i);
      }
    }
  }

  // ---------------- VOLCANO ----------------
  eruptVolcano(tx: number, ty: number): void {
    const w = this.w;
    const S = w.size;
    const cx = clamp(Math.floor(tx), 0, S - 1);
    const cy = clamp(Math.floor(ty), 0, S - 1);
    const R = 2.8;
    this.game.terrain.forEachCell(cx + 0.5, cy + 0.5, R, 'circle', (i, f, d) => {
      if (d > R) return;
      const k = Math.pow(Math.max(0, 1 - d / R), 1.35);
      const h = w.elev[i];
      w.elev[i] = clamp(h + 0.3 * k, 0.03, 0.96);
      w.inland[i] = 0;
      w.river[i] = 0;
      w.override[i] = k > 0.42 ? Biome.Ash : 255;
      if (w.countTrees(i) > 0) w.clearCellTrees(i);
      w.fire[i] = 0;
      this.game.terrain.reeval(i);
    }, 0.5);
    const ci = cy * S + cx;
    this.addLava(ci, 1.2);
    for (const n of [ci + 1, ci - 1, ci + S, ci - S]) {
      if (n < 0 || n >= S * S) continue;
      if (Math.abs((n % S) - cx) > 1) continue;
      this.addLava(n, 0.55);
    }
    this.volcanoes.push({ x: cx, y: cy, ticksLeft: 520, nextEmit: w.tick + 8, power: 1 });
    this.game.terrain.commit();
    this.game.fx?.ringAt(cx + 0.5, cy + 0.5, 5, 0xff7a2a, 0.9);
    this.game.fx?.shake(0.8);
    w.addEvent('volcano', 'Вулкан пробудился и извергает лаву', { x: cx + 0.5, y: cy + 0.5, color: '#ff7a2a' });
  }

  private updateVolcanoes(tick: number): void {
    const w = this.w;
    const S = w.size;
    for (let k = this.volcanoes.length - 1; k >= 0; k--) {
      const v = this.volcanoes[k];
      v.ticksLeft--;
      if (v.ticksLeft <= 0) {
        this.volcanoes.splice(k, 1);
        continue;
      }
      if (tick >= v.nextEmit) {
        v.nextEmit = tick + 6 + ((Math.random() * 4) | 0);
        const ci = v.y * S + v.x;
        if (w.lava[ci] < 1.2) this.addLava(ci, 0.32);
        const ang = Math.random() * Math.PI * 2;
        const dist = 1.1 + Math.random() * 2.4;
        const lx = Math.round(v.x + Math.cos(ang) * dist);
        const ly = Math.round(v.y + Math.sin(ang) * dist);
        if (lx >= 0 && ly >= 0 && lx < S && ly < S) {
          const li = ly * S + lx;
          if (!w.isWater(li)) this.addLava(li, 0.4 * v.power);
        }
        this.game.fx?.burstAt(v.x + 0.5, v.y + 0.5, 'fire', 2.2);
        this.game.fx?.burstAt(v.x + 0.5, v.y + 0.5, 'smoke', 2.2);
        this.game.fx?.shakeAt(v.x + 0.5, v.y + 0.5, 0.14, 30);
      }
    }
  }

  // ---------------- LIGHTNING ----------------
  lightningStrike(tx: number, ty: number, byGod = true): void {
    const w = this.w;
    const S = w.size;
    const x = clamp(Math.floor(tx), 0, S - 1);
    const y = clamp(Math.floor(ty), 0, S - 1);
    const i = y * S + x;
    const fx = this.game.fx;
    fx?.lightningBolt(x + 0.5, y + 0.5);
    fx?.flashAt(x + 0.5, y + 0.5, 0xcfe8ff, 1.15);
    fx?.shakeAt(x + 0.5, y + 0.5, 0.26, 15);

    let notable = false;
    if (w.isWater(i)) {
      fx?.burstAt(x + 0.5, y + 0.5, 'splash', 1.5);
      fx?.burstAt(x + 0.5, y + 0.5, 'steam', 0.9);
    } else {
      if (w.fire[i] < 0.3) {
        this.addFire(i, 0.85);
        notable = true;
      }
      if (w.countTrees(i) > 0) {
        if (burnOneTree(w, i)) {
          fx?.burstAt(x + 0.5, y + 0.5, 'fire', 1.2);
          notable = true;
        }
      }
      const dirs = [1, -1, S, -S];
      for (let d = 0; d < 4; d++) {
        const n = i + dirs[d];
        if (n < 0 || n >= S * S) continue;
        if (d < 2 && Math.abs((n % S) - x) > 1) continue;
        if (Math.random() < 0.24 && this.flammable(n)) this.addFire(n, 0.5);
      }
      if (Math.random() < 0.22 && w.lava[i] < 0.1) {
        w.override[i] = Biome.Ash;
        this.game.terrain.reeval(i);
      }
    }
    let killed = 0;
    this.game.entities.forEachInRadius(x + 0.5, y + 0.5, 1.6, (e, d) => {
      const dmg = Math.max(12, 95 * (1 - d / 1.8));
      e.hp -= dmg;
      if (e.hp <= 0) {
        this.game.entities.killEntity(e, 'lightning');
        killed++;
      }
    });
    let cityHit = false;
    for (const c of this.game.civs.cities) {
      const d = Math.hypot(c.cx + 0.5 - (x + 0.5), c.cy + 0.5 - (y + 0.5));
      if (d < 2.6) {
        this.damageCitySafe(c, 5);
        cityHit = true;
      }
    }
    if ((byGod && (killed > 0 || cityHit)) || (!byGod && (killed > 0 || cityHit))) {
      w.addEvent('lightning', killed > 0 ? 'Молния испепелила существ на своём пути' : 'Молния ударила в поселение', {
        x: x + 0.5, y: y + 0.5, color: '#9bd7ff',
      });
    }
  }

  private damageCitySafe(c: import('../core/types').City, dmg: number): void {
    c.hp = Math.max(1, c.hp - dmg);
  }

  // ---------------- METEOR ----------------
  launchMeteor(tx: number, ty: number): void {
    const ang = Math.random() * Math.PI * 2;
    const sx = tx - this.w.size / 2 + Math.cos(ang) * 36;
    const sz = ty - this.w.size / 2 + Math.sin(ang) * 36;
    const sy = 64;
    this.meteors.push({ sx, sy, sz, tx, ty, t: 0, dur: 1.05, radius: 2.8 });
  }

  meteorPosition(m: Meteor): { x: number; y: number; z: number } {
    const p = clamp(m.t / m.dur, 0, 1);
    const half = this.w.size / 2;
    const gx = m.tx - half;
    const gz = m.ty - half;
    const gy = this.w.heightAt(gx, gz);
    const e = p * p * 0.35 + p * 0.65;
    return {
      x: lerp(m.sx, gx, e),
      y: lerp(m.sy, gy + 0.5, e * e),
      z: lerp(m.sz, gz, e),
    };
  }

  /** real-time projectile flight; impacts resolve even while simulation is paused */
  updateProjectiles(dtSec: number): void {
    const fx = this.game.fx;
    for (let k = this.meteors.length - 1; k >= 0; k--) {
      const m = this.meteors[k];
      m.t += dtSec;
      const p = this.meteorPosition(m);
      fx?.burstWorld('fire', p.x, p.y, p.z, 2, 1.4);
      fx?.burstWorld('smoke', p.x, p.y + 0.3, p.z, 1, 1.6);
      if (m.t >= m.dur) {
        this.meteors.splice(k, 1);
        this.impactMeteor(m);
      }
    }
  }

  private impactMeteor(m: Meteor): void {
    const w = this.w;
    const S = w.size;
    const cx = clamp(Math.floor(m.tx), 0, S - 1);
    const cy = clamp(Math.floor(m.ty), 0, S - 1);
    const R = m.radius;
    const fx = this.game.fx;
    fx?.burstAt(cx + 0.5, cy + 0.5, 'explosion', 3);
    fx?.ringAt(cx + 0.5, cy + 0.5, R * 3.2, 0xffb066, 0.8);
    fx?.flashAt(cx + 0.5, cy + 0.5, 0xffc27a, 1.6);
    fx?.shake(1.1);

    // terrain crater
    this.game.terrain.forEachCell(cx + 0.5, cy + 0.5, R + 1.4, 'circle', (i, _f, d) => {
      if (d > R + 1.4) return;
      const k = Math.max(0, 1 - d / (R + 1.4));
      if (w.countTrees(i) > 0 && d < R + 0.6) w.clearCellTrees(i);
      if (w.fire[i] > 0) this.extinguishFire(i);
      let h = w.elev[i] - 0.17 * Math.pow(k, 1.25);
      h = Math.max(0.028, h);
      w.elev[i] = h;
      w.inland[i] = 0;
      w.river[i] = 0;
      w.override[i] = k > 0.28 && k < 0.62 ? Biome.Ash : 255;
      if (w.fire[i] > 0) w.fire[i] = 0;
      if (d < 1.05) {
        w.lava[i] = Math.min(1.3, w.lava[i] + 1.0 * (1 - d / 1.2));
        w.override[i] = 255;
        if (w.lava[i] > 0.1) this.lavaCells.add(i);
      }
      this.game.terrain.reeval(i);
    }, 0.3);
    // fires on the rim
    this.game.terrain.forEachCell(cx + 0.5, cy + 0.5, R + 2.2, 'circle', (i, _f, d) => {
      if (d > 1.1 && d < R + 1.9 && Math.random() < 0.36 && this.flammable(i)) this.addFire(i, 0.55);
    });
    this.game.terrain.commit();

    // entities
    let killed = 0;
    this.game.entities.forEachInRadius(cx + 0.5, cy + 0.5, R + 1.4, (e, d) => {
      const dmg = Math.max(20, 190 * (1 - d / (R + 1.5)));
      e.hp -= dmg;
      if (e.hp <= 0) {
        this.game.entities.killEntity(e, 'meteor');
        killed++;
      } else {
        e.state = 'flee';
        e.timer = 80;
        e.tx = e.x + (e.x - (cx + 0.5)) * 2;
        e.ty = e.y + (e.y - (cy + 0.5)) * 2;
      }
    });

    // cities
    const hitCivIds: number[] = [];
    let hitColor: string | undefined;
    for (const c of this.game.civs.cities) {
      const d = Math.hypot(c.cx - cx, c.cy - cy);
      if (d < R + 2.4) {
        const civ = this.game.civs.getCiv(c.civId);
        if (civ) { hitCivIds.push(civ.id); hitColor = civ.color; }
        this.game.civs.damageCityStructure(c, 32 * (1 - d / (R + 3)), 2);
      }
    }
    const biomeName = 'выжженную землю';
    w.addEvent('meteor', `Метеорит упал с небес, оставив кратер и ${biomeName}` + (killed > 0 ? ` (погибло существ: ${killed})` : ''), {
      civIds: hitCivIds, x: cx + 0.5, y: cy + 0.5, color: '#ffb066',
    });
    void hitColor;
  }

  // ---------------- EARTHQUAKE ----------------
  earthquake(tx: number, ty: number, radius = 13): void {
    const w = this.w;
    const S = w.size;
    const fx = this.game.fx;
    fx?.shake(1.0);
    fx?.ringAt(tx, ty, radius, 0xffe0b0, 1.0);
    this.game.entities.forEachInRadius(tx, ty, radius, (e, d) => {
      const f = 1 - d / radius;
      e.hp -= 16 * f + 3;
      if (e.hp <= 0) this.game.entities.killEntity(e, 'earthquake');
      else {
        e.state = 'flee';
        e.timer = 60 + Math.random() * 60;
        e.tx = e.x + (Math.random() - 0.5) * 6;
        e.ty = e.y + (Math.random() - 0.5) * 6;
      }
    });
    const hitIds: number[] = [];
    for (const c of this.game.civs.cities) {
      const d = Math.hypot(c.cx + 0.5 - tx, c.cy + 0.5 - ty);
      if (d < radius + 3) {
        const civ = this.game.civs.getCiv(c.civId);
        if (civ) hitIds.push(civ.id);
        this.game.civs.damageCityStructure(c, 24 * (1 - d / (radius + 3)), 3);
      }
    }
    // ground cracks
    const cracks = Math.floor(radius * radius * 0.09);
    for (let k = 0; k < cracks; k++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      const x = Math.floor(tx + Math.cos(ang) * r);
      const y = Math.floor(ty + Math.sin(ang) * r);
      if (x < 1 || y < 1 || x >= S - 1 || y >= S - 1) continue;
      const i = y * S + x;
      if (w.isWater(i)) continue;
      w.override[i] = 255;
      w.elev[i] = Math.max(0.03, w.elev[i] - 0.018 - Math.random() * 0.03);
      if (w.inland[i] > 0) { w.inland[i] = 0; w.river[i] = 0; }
      if (w.countTrees(i) > 0 && Math.random() < 0.5) w.clearCellTrees(i);
      this.game.terrain.reeval(i);
    }
    this.game.terrain.commit();
    w.addEvent('earthquake', 'Мощное землетрясение сотрясло земли', { civIds: hitIds, x: tx, y: ty, color: '#d9b38c' });
  }

  // ---------------- TICK ----------------
  update(tick: number): void {
    this.updateFire(tick);
    this.updateLava(tick);
    this.updateVolcanoes(tick);
  }
}
