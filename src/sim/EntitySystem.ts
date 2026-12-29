import {
  ANIMAL_ORDER, Biome, QUALITY, RACES, SEASON_FARM, SEASON_FISH, SPECIES, TICKS_PER_SECOND, TreeKind, clamp, seasonOf,
  type AnimalId, type RaceId, type SpeciesId,
} from '../core/constants';
import { mulberry32 } from '../core/noise';
import type { Building, BuildingType, City, Civ, Entity, EntityKind, ResourceStock, Role, TaskKind } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import type { World } from '../world/World';
import { growTree } from '../world/WorldGenerator';
import {
  CARRY, CARRY_AMOUNT, CARRY_KIND, CARRY_OF, CHILD_AGE, ORE_NAMES, RACE_TRAITS, RES_KEYS, ROLE_SKILL_NAMES, TEEN_AGE, logCity,
} from './Civic';
import { addSkillXp, carryMult, cautionMult, ensureCitizen, lifeEvent, speedMult, workMult } from './Citizen';
import { randPersonName } from './names';

const HASH_SIZE = 48;
const HASH_CELL = 4;
const DT = 1 / TICKS_PER_SECOND;

const CARRY_NONE = 0;
const CARRY_WOOD = 1;
const CARRY_STONE = 2;
const CARRY_FOOD = 3;
const CARRY_WATER = 4;

const BEAR_AGGRO_R = 5.5;
const BEAR_LOSE_R = 11;
const BEAR_SPEED = 1.22;
const BEAR_DMG = 24;
const BEAR_BITE_CD = 0.85;
const VILLAGER_BEAST_SENSE = 5.2;
const VILLAGER_SOLDIER_SENSE = 4.0;
const FELL_COOLDOWN_TICKS = 10;

export const HABITAT: Record<AnimalId, Partial<Record<Biome, number>>> = {
  wolf: { [Biome.Forest]: 1, [Biome.Tundra]: 0.7, [Biome.Snow]: 0.4, [Biome.Savanna]: 0.5, [Biome.Mountain]: 0.3 },
  bear: { [Biome.Forest]: 1, [Biome.Mountain]: 0.4, [Biome.Tundra]: 0.5 },
  deer: { [Biome.Forest]: 1, [Biome.Grass]: 0.7, [Biome.Tundra]: 0.4, [Biome.Savanna]: 0.4 },
  rabbit: { [Biome.Grass]: 1, [Biome.Forest]: 0.6, [Biome.Savanna]: 0.5 },
  horse: { [Biome.Grass]: 1, [Biome.Savanna]: 0.9, [Biome.Tundra]: 0.3 },
  sheep: { [Biome.Grass]: 1, [Biome.Mountain]: 0.5, [Biome.Tundra]: 0.5 },
};

export const ANIMAL_WEIGHTS: Record<AnimalId, number> = {
  deer: 0.24, rabbit: 0.27, sheep: 0.19, horse: 0.12, wolf: 0.105, bear: 0.075,
};

export class EntitySystem {
  entities: Entity[] = [];
  byId = new Map<number, Entity>();
  nextId = 1;
  /** temporary allowance above the quality entity cap for people disembarking from ships (they were already counted before boarding) */
  capBonus = 0;
  counts: Record<string, number> = {};
  hashDirty = true;
  private hashTick = 0;

  private head = new Int32Array(HASH_SIZE * HASH_SIZE);
  private next = new Int32Array(2048);

  // A* buffers
  private pfStamp = new Int32Array(1).fill(-1);
  private pfStampVal = 0;
  private pfG: Float32Array = new Float32Array(0);
  private pfCame: Int32Array = new Int32Array(0);
  private heapNode = new Int32Array(0);
  private heapF = new Float32Array(0);

  constructor(private game: GameEngine) {
    this.head.fill(-1);
    const n = this.w.size * this.w.size;
    this.pfStamp = new Int32Array(n).fill(-1);
    this.pfG = new Float32Array(n);
    this.pfCame = new Int32Array(n);
    this.heapNode = new Int32Array(n * 4);
    this.heapF = new Float32Array(n * 4);
  }

  get w(): World {
    return this.game.world;
  }

  reset(): void {
    this.entities = [];
    this.byId.clear();
    this.nextId = 1;
    this.counts = {};
    this.hashDirty = true;
  }

  // ---------------- spawn / kill ----------------
  spawnEntity(species: SpeciesId, x: number, y: number, kind: EntityKind, opts?: Partial<Entity>): Entity | null {
    if (this.entities.length >= QUALITY[this.game.quality].entityCap + this.capBonus) return null;
    const def = SPECIES[species];
    const e: Entity = {
      id: this.nextId++,
      slot: this.entities.length,
      species,
      kind,
      x: clamp(x, 0.5, this.w.size - 0.5),
      y: clamp(y, 0.5, this.w.size - 0.5),
      dir: Math.random() * Math.PI * 2,
      moving: false,
      speed: def.speed,
      hp: def.hp,
      maxHp: def.hp,
      civId: -1,
      cityId: -1,
      role: 'villager',
      state: kind === 'animal' ? 'wander' : 'idle',
      tx: x,
      ty: y,
      timer: 0,
      think: (Math.random() * 16) | 0,
      phase: Math.random() * 12,
      scale: def.scale,
      age: 30,
      targetId: 0,
      path: null,
      pathI: 0,
      orderTick: 0,
      attackCd: Math.random() * 0.5,
      hunger: Math.random() * 50,
      shade: 0.86 + Math.random() * 0.24,
      alive: true,
      workplaceX: 0,
      workplaceY: 0,
      hasWork: false,
      task: '',
      targetCell: -1,
      carry: CARRY_NONE,
      stuckT: 0,
      bestDist: 999,
      fxT: 0,
      name: '',
      jobIdx: -1,
      haulKind: 0,
      haulAmt: 0,
      invWood: 0,
      invStone: 0,
      invFood: 0,
    };
    if (opts) {
      Object.assign(e, opts);
      e.slot = this.entities.length;
      e.alive = true;
    }
    if (kind !== 'animal' && !e.name) e.name = randPersonName(Math.random, species as RaceId);
    if (kind === 'soldier') {
      e.role = 'soldier';
      e.hp = Math.round(def.hp * 1.15);
      e.maxHp = e.hp;
      e.scale = def.scale * 1.08;
    } else if (kind === 'settler') {
      e.role = 'settler';
    }
    if (kind !== 'animal') ensureCitizen(e);
    this.entities.push(e);
    this.byId.set(e.id, e);
    this.counts[species] = (this.counts[species] || 0) + 1;
    this.hashDirty = true;
    return e;
  }

  killEntity(e: Entity, reason = ''): void {
    if (!e.alive) return;
    e.alive = false;
    const list = this.entities;
    const last = list.pop()!;
    if (last !== e) {
      list[e.slot] = last;
      last.slot = e.slot;
    }
    this.byId.delete(e.id);
    this.counts[e.species] = Math.max(0, (this.counts[e.species] || 1) - 1);
    this.hashDirty = true;
    const fx = this.game.fx;
    if (e.kind === 'animal') {
      if (reason !== 'oldage') fx?.burstAt(e.x, e.y, 'smoke', 0.35);
    } else {
      const city = this.game.civs.getCity(e.cityId);
      if (city) city.pop = Math.max(0, city.pop - 1);
      const civ = this.game.civs.getCiv(e.civId);
      if (civ) civ.pop = Math.max(0, civ.pop - 1);
      if (reason === 'battle' || reason === 'lightning' || reason === 'meteor' || reason === 'earthquake' || reason === 'mauled') {
        fx?.burstAt(e.x, e.y, 'smoke', 0.45);
      }
    }
  }

  countCivSoldiers(civId: number): number {
    let n = 0;
    const list = this.entities;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.kind === 'soldier' && e.civId === civId) n++;
    }
    return n;
  }

  countAnimals(): number {
    let n = 0;
    for (const s of ANIMAL_ORDER) n += this.counts[s] || 0;
    return n;
  }

  // ---------------- spatial hash ----------------
  rebuildHash(): void {
    const head = this.head;
    head.fill(-1);
    const list = this.entities;
    const n = list.length;
    if (this.next.length < n) this.next = new Int32Array(n + 256);
    const next = this.next;
    for (let s = 0; s < n; s++) {
      const e = list[s];
      let bx = (e.x / HASH_CELL) | 0;
      let by = (e.y / HASH_CELL) | 0;
      if (bx < 0) bx = 0;
      else if (bx >= HASH_SIZE) bx = HASH_SIZE - 1;
      if (by < 0) by = 0;
      else if (by >= HASH_SIZE) by = HASH_SIZE - 1;
      const b = by * HASH_SIZE + bx;
      next[s] = head[b];
      head[b] = s;
    }
    this.hashDirty = false;
    this.hashTick = this.w.tick;
  }

  forEachInRadius(tx: number, ty: number, r: number, fn: (e: Entity, d: number) => void): void {
    if (this.hashDirty) this.rebuildHash();
    const list = this.entities;
    const head = this.head;
    const next = this.next;
    let bx0 = ((tx - r) / HASH_CELL) | 0;
    let bx1 = ((tx + r) / HASH_CELL) | 0;
    let by0 = ((ty - r) / HASH_CELL) | 0;
    let by1 = ((ty + r) / HASH_CELL) | 0;
    if (bx0 < 0) bx0 = 0;
    if (by0 < 0) by0 = 0;
    if (bx1 >= HASH_SIZE) bx1 = HASH_SIZE - 1;
    if (by1 >= HASH_SIZE) by1 = HASH_SIZE - 1;
    for (let by = by0; by <= by1; by++) {
      for (let bx = bx0; bx <= bx1; bx++) {
        let s = head[by * HASH_SIZE + bx];
        while (s >= 0) {
          const e = list[s];
          if (e && e.alive) {
            const d = Math.hypot(e.x - tx, e.y - ty);
            if (d <= r) fn(e, d);
          }
          s = next[s];
        }
      }
    }
  }

  // ---------------- movement ----------------
  passCell(i: number): boolean {
    return this.game.terrain.setPassableCheck(i);
  }

  passableAt(x: number, y: number): boolean {
    const w = this.w;
    if (x < 0.5 || y < 0.5 || x > w.size - 0.5 || y > w.size - 0.5) return false;
    return this.passCell(((y | 0) * w.size + (x | 0)));
  }

  private moveTowards(e: Entity, tx: number, ty: number, dt: number, spdMult: number): boolean {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.12) {
      e.moving = false;
      return true;
    }
    e.dir = Math.atan2(dx, dy);
    const personal = e.kind === 'animal' ? 1 : speedMult(e);
    let step = e.speed * spdMult * dt * personal;
    if (step > dist) step = dist;
    const mx = dx / dist;
    const my = dy / dist;
    const nx = e.x + mx * step;
    const ny = e.y + my * step;
    if (this.passableAt(nx, ny)) {
      e.x = nx;
      e.y = ny;
      e.moving = true;
      return false;
    }
    for (let k = 1; k <= 3; k++) {
      for (const sgn of [1, -1]) {
        const ang = 0.55 * k * sgn;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const rx = mx * c - my * s;
        const ry = mx * s + my * c;
        const px = e.x + rx * step;
        const py = e.y + ry * step;
        if (this.passableAt(px, py)) {
          e.x = px;
          e.y = py;
          e.dir = Math.atan2(rx, ry);
          e.moving = true;
          return false;
        }
      }
    }
    e.moving = false;
    return false;
  }

  // ---------------- pathfinding ----------------
  private heapPush(node: number, f: number, size: number): number {
    let i = size;
    const hn = this.heapNode;
    const hf = this.heapF;
    hn[i] = node;
    hf[i] = f;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      const tn = hn[p];
      const tf = hf[p];
      hn[p] = hn[i];
      hf[p] = hf[i];
      hn[i] = tn;
      hf[i] = tf;
      i = p;
    }
    return size + 1;
  }

  private heapPop(size: number): { node: number; f: number; size: number } {
    const hn = this.heapNode;
    const hf = this.heapF;
    const node = hn[0];
    const f = hf[0];
    size--;
    if (size > 0) {
      hn[0] = hn[size];
      hf[0] = hf[size];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < size && hf[l] < hf[m]) m = l;
        if (r < size && hf[r] < hf[m]) m = r;
        if (m === i) break;
        const tn = hn[m];
        const tf = hf[m];
        hn[m] = hn[i];
        hf[m] = hf[i];
        hn[i] = tn;
        hf[i] = tf;
        i = m;
      }
    }
    return { node, f, size };
  }

  findNearestPassable(x: number, y: number, maxR: number): number {
    const w = this.w;
    const cx = clamp(Math.floor(x), 0, w.size - 1);
    const cy = clamp(Math.floor(y), 0, w.size - 1);
    let best = -1;
    let bestD = Infinity;
    for (let r = 0; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w.size || ny >= w.size) continue;
          const i = ny * w.size + nx;
          if (!this.passCell(i)) continue;
          const d = Math.hypot(nx + 0.5 - x, ny + 0.5 - y);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
      if (best >= 0 && r >= 1) return best;
    }
    return best;
  }

  /** A* over passable land. Returns tile indices from the step after start to goal (inclusive). */
  findPath(sx: number, sy: number, gx: number, gy: number): number[] | null {
    const w = this.w;
    const S = w.size;
    let s = clamp(Math.floor(sy), 0, S - 1) * S + clamp(Math.floor(sx), 0, S - 1);
    let g = clamp(Math.floor(gy), 0, S - 1) * S + clamp(Math.floor(gx), 0, S - 1);
    if (s === g) return [g];
    if (!this.passCell(g)) {
      g = this.findNearestPassable(gx, gy, 3);
      if (g < 0) return null;
    }
    if (!this.passCell(s)) {
      s = this.findNearestPassable(sx, sy, 4);
      if (s < 0) return null;
    }
    if (s === g) return [g];

    this.pfStampVal++;
    const stamp = this.pfStampVal;
    const pfStamp = this.pfStamp;
    const pfG = this.pfG;
    const pfCame = this.pfCame;
    const gxT = g % S;
    const gyT = (g / S) | 0;
    const h = (n: number): number => {
      const dx = Math.abs((n % S) - gxT);
      const dy = Math.abs(((n / S) | 0) - gyT);
      const mn = dx < dy ? dx : dy;
      return (dx + dy) + (1.4142 - 2) * mn;
    };
    pfStamp[s] = stamp;
    pfG[s] = 0;
    pfCame[s] = -1;
    let hsize = this.heapPush(s, h(s), 0);
    let expansions = 0;
    let found = false;
    while (hsize > 0 && expansions < 9000) {
      const pop = this.heapPop(hsize);
      hsize = pop.size;
      const cur = pop.node;
      if (cur === g) {
        found = true;
        break;
      }
      expansions++;
      const cx = cur % S;
      const cy = (cur / S) | 0;
      const cg = pfG[cur];
      for (let d = 0; d < 8; d++) {
        const dx = d < 4 ? [1, -1, 0, 0][d] : [1, 1, -1, -1][d - 4];
        const dy = d < 4 ? [0, 0, 1, -1][d] : [1, -1, 1, -1][d - 4];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        const n = ny * S + nx;
        if (n !== g && !this.passCell(n)) continue;
        if (n === g && !this.passCell(g)) continue;
        let cost = d < 4 ? 1 : 1.4142;
        // discourage diagonal corner cutting
        if (d >= 4) {
          if (!this.passCell(cy * S + nx) || !this.passCell(ny * S + cx)) continue;
        }
        // penalty for mountains/hills
        const eh = w.elev[n];
        if (eh > 0.62) cost += (eh - 0.62) * 8;
        if (w.fire[n] > 0.3) cost += 6;
        const ng = cg + cost;
        if (pfStamp[n] !== stamp || ng < pfG[n]) {
          pfStamp[n] = stamp;
          pfG[n] = ng;
          pfCame[n] = cur;
          if (hsize >= this.heapNode.length - 2) break;
          hsize = this.heapPush(n, ng + h(n) * 1.15, hsize);
        }
      }
    }
    if (!found) return null;
    const path: number[] = [];
    let cur = g;
    let guard = 0;
    while (cur !== s && cur !== -1 && guard++ < 20000) {
      path.push(cur);
      cur = pfCame[cur];
    }
    path.reverse();
    return path;
  }

  // ---------------- habitat helpers ----------------
  habitatScore(species: AnimalId, biome: Biome): number {
    return HABITAT[species][biome] ?? 0;
  }

  findHabitatCell(species: AnimalId): number {
    const w = this.w;
    const rng = mulberry32((Math.random() * 1e9) | 0);
    for (let k = 0; k < 400; k++) {
      const x = 4 + Math.floor(rng() * (w.size - 8));
      const y = 4 + Math.floor(rng() * (w.size - 8));
      const i = y * w.size + x;
      if (!this.passCell(i)) continue;
      if (rng() < this.habitatScore(species, w.biome[i] as Biome)) return i;
    }
    return -1;
  }

  spawnCluster(species: AnimalId, tx: number, ty: number, count: number): void {
    const w = this.w;
    let spawned = 0;
    for (let k = 0; k < count * 4 && spawned < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 2.6;
      const px = tx + Math.cos(a) * r;
      const py = ty + Math.sin(a) * r;
      const ix = Math.floor(clamp(px, 1, w.size - 2));
      const iy = Math.floor(clamp(py, 1, w.size - 2));
      const ci = iy * w.size + ix;
      if (!this.passCell(ci)) continue;
      const e = this.spawnEntity(species, px, py, 'animal');
      if (e) spawned++;
    }
  }

  // ---------------- animals ----------------
  private updateAnimal(e: Entity, tick: number, dt: number): void {
    const w = this.w;
    const def = SPECIES[e.species];
    if (e.age < 25) {
      e.scale = def.scale * (0.5 + 0.5 * Math.min(1, e.age / 25));
    }
    e.hunger = Math.min(140, e.hunger + dt * (def.diet === 'predator' ? 2.4 : 1.4));
    if (e.timer > 0) e.timer -= dt;

    if (e.state === 'flee') {
      this.moveTowards(e, e.tx, e.ty, dt, 1.8);
      if (e.timer <= 0) {
        e.state = 'wander';
        e.timer = 0.5;
        e.targetId = 0;
      }
      return;
    }

    if (e.think-- <= 0) {
      e.think = 8 + ((e.id * 7) % 10);
      const ex = clamp(Math.floor(e.x), 0, w.size - 1);
      const ey = clamp(Math.floor(e.y), 0, w.size - 1);
      let danger = -1;
      const ei = ey * w.size + ex;
      if (w.fire[ei] > 0.2 || w.lava[ei] > 0.2) danger = ei;
      else {
        for (let k = 0; k < 4; k++) {
          const nx = ex + [1, -1, 0, 0][k];
          const ny = ey + [0, 0, 1, -1][k];
          if (nx < 0 || ny < 0 || nx >= w.size || ny >= w.size) continue;
          const ni = ny * w.size + nx;
          if (w.fire[ni] > 0.35 || w.lava[ni] > 0.25) {
            danger = ni;
            break;
          }
        }
      }
      if (danger >= 0) {
        const dx = e.x - ((danger % w.size) + 0.5);
        const dy = e.y - (((danger / w.size) | 0) + 0.5);
        const a = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.6;
        e.tx = e.x + Math.cos(a) * 9;
        e.ty = e.y + Math.sin(a) * 9;
        e.state = 'flee';
        e.timer = 2.5 + Math.random() * 2;
        e.targetId = 0;
        e.think = 10;
        return;
      }
      if (def.diet === 'herbivore') {
        let found = false;
        let px = 0;
        let py = 0;
        let bestD = 4.6;
        this.forEachInRadius(e.x, e.y, 4.6, (o, d) => {
          if (o.alive && o.kind === 'animal' && SPECIES[o.species].diet === 'predator' && d < bestD) {
            bestD = d;
            px = o.x;
            py = o.y;
            found = true;
          }
        });
        if (found) {
          const a = Math.atan2(e.y - py, e.x - px) + (Math.random() - 0.5) * 0.5;
          e.tx = e.x + Math.cos(a) * 9;
          e.ty = e.y + Math.sin(a) * 9;
          e.state = 'flee';
          e.timer = 2.2 + Math.random() * 1.6;
          e.targetId = 0;
          return;
        }
      } else if (def.diet === 'predator') {
        if (e.species === 'bear' && e.state !== 'attack' && e.timer <= 0.25) {
          let best: Entity | null = null;
          let bestD = BEAR_AGGRO_R;
          this.forEachInRadius(e.x, e.y, BEAR_AGGRO_R, (o, d) => {
            if (o.id !== e.id && o.alive && o.kind !== 'animal' && d < bestD) {
              bestD = d;
              best = o;
            }
          });
          if (best) {
            e.targetId = (best as Entity).id;
            e.state = 'attack';
            e.timer = 14;
            e.moving = false;
            e.think = 10;
            return;
          }
        }
        if (e.state !== 'hunt' && e.state !== 'attack' && e.hunger > 45) {
          let best: Entity | null = null;
          let bestD = e.species === 'bear' ? 6 : 9;
          const list = this.entities;
          for (let k = 0; k < list.length; k++) {
            const o = list[k];
            if (!o.alive || o.kind !== 'animal' || o.id === e.id) continue;
            if (!def.prey || def.prey.indexOf(o.species as AnimalId) < 0) continue;
            const d = Math.hypot(o.x - e.x, o.y - e.y);
            if (d < bestD) {
              bestD = d;
              best = o;
            }
          }
          if (best) {
            e.targetId = best.id;
            e.state = 'hunt';
            e.timer = 10;
          }
        }
      }
    }

    if (e.state === 'attack') {
      const target = this.byId.get(e.targetId);
      if (e.timer <= 0 || !target || !target.alive || target.kind === 'animal') {
        e.state = 'wander';
        e.targetId = 0;
        e.timer = 6 + Math.random() * 6;
        e.moving = false;
        return;
      }
      const d = Math.hypot(target.x - e.x, target.y - e.y);
      if (d > BEAR_LOSE_R) {
        e.state = 'wander';
        e.targetId = 0;
        e.timer = 6 + Math.random() * 6;
        e.moving = false;
        return;
      }
      e.tx = target.x;
      e.ty = target.y;
      if (d > 1.0) this.moveTowards(e, target.x, target.y, dt, BEAR_SPEED);
      else e.moving = false;
      if (d < 1.15) {
        e.dir = Math.atan2(target.x - e.x, target.y - e.y);
        e.attackCd -= dt;
        if (e.attackCd <= 0) {
          e.attackCd = BEAR_BITE_CD;
          target.hp -= BEAR_DMG + Math.random() * 6;
          this.game.fx?.burstAt(target.x, target.y, 'spark', 0.55);
          this.game.fx?.burstAt(target.x, target.y, 'debris', 0.3);
          if (target.hp <= 0) {
            this.killEntity(target, 'mauled');
            e.hunger = Math.max(0, e.hunger - 50);
            e.state = 'wander';
            e.targetId = 0;
            e.timer = 10 + Math.random() * 8;
            e.moving = false;
            e.think = 10;
          } else if (target.kind === 'villager' || target.kind === 'settler') {
            const fp = this.fleePoint(target, e.x, e.y, 8);
            target.tx = fp.x;
            target.ty = fp.y;
            target.state = 'flee';
            target.timer = Math.max(target.timer || 0, 2.8 + Math.random() * 0.8);
            target.think = 0;
            target.task = '';
            target.targetCell = -1;
            target.stuckT = 0;
            target.hasWork = false;
          }
        }
      }
      return;
    }

    if (e.state === 'hunt') {
      const target = this.byId.get(e.targetId);
      if (!target || !target.alive || e.hunger <= 5 || Math.hypot(target.x - e.x, target.y - e.y) > 14) {
        e.state = 'wander';
        e.timer = 0.2;
        e.targetId = 0;
      } else {
        e.tx = target.x;
        e.ty = target.y;
        this.moveTowards(e, target.x, target.y, dt, 1.2);
        const d = Math.hypot(target.x - e.x, target.y - e.y);
        if (d < 0.9) {
          e.attackCd -= dt;
          if (e.attackCd <= 0) {
            e.attackCd = 0.65;
            const dmg = e.species === 'bear' ? 26 : 16;
            target.hp -= dmg;
            this.game.fx?.burstAt(target.x, target.y, 'spark', 0.45);
            if (target.hp <= 0) {
              e.hunger = 0;
              e.timer = 2;
              e.state = 'wander';
              e.targetId = 0;
              this.killEntity(target, 'hunted');
            } else {
              target.state = 'flee';
              target.timer = 2;
              target.tx = target.x + (target.x - e.x) * 3;
              target.ty = target.y + (target.y - e.y) * 3;
              target.think = 6;
            }
          }
        }
        return;
      }
    }

    if (e.timer > 0) {
      e.moving = false;
      return;
    }

    if (!e.moving) {
      for (let k = 0; k < 6; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = 2 + Math.random() * 6;
        const px = e.x + Math.cos(a) * r;
        const py = e.y + Math.sin(a) * r;
        if (k < 5 && !this.passableAt(px, py)) continue;
        const bi = w.idx(clamp(Math.floor(px), 0, w.size - 1), clamp(Math.floor(py), 0, w.size - 1));
        const habit = this.habitatScore(e.species as AnimalId, w.biome[bi] as Biome);
        if (k === 5 || (habit > 0 && Math.random() < habit + 0.05)) {
          e.tx = px;
          e.ty = py;
          e.moving = true;
          break;
        }
      }
      if (!e.moving) {
        e.timer = 0.6 + Math.random();
        return;
      }
    }
    const arrived = this.moveTowards(e, e.tx, e.ty, dt, def.diet === 'predator' ? 0.68 : 0.72);
    if (arrived) {
      e.moving = false;
      e.timer = 1.4 + Math.random() * 4;
    }
  }

  // ---------------- civ units ----------------
  private updateUnit(e: Entity, tick: number, dt: number): void {
    const game = this.game;
    if (e.civId < 0) {
      this.updateNomad(e, tick, dt);
      return;
    }
    const civ = game.civs.getCiv(e.civId);
    if (!civ || !civ.alive) {
      this.killEntity(e, 'civ_gone');
      return;
    }
    if (e.kind === 'settler') {
      this.updateSettler(e, tick, dt);
      return;
    }
    if (e.kind === 'soldier') {
      this.updateSoldier(e, tick, dt, civ);
      return;
    }
    this.updateVillager(e, tick, dt, civ);
  }

  private updateSettler(e: Entity, tick: number, dt: number): void {
    const game = this.game;
    const city = game.civs.getCity(e.cityId);
    if (!city) {
      this.killEntity(e, 'civ_gone');
      return;
    }
    const gx = city.cx + 0.5;
    const gy = city.cy + 0.5;
    const d = Math.hypot(gx - e.x, gy - e.y);
    if (d < 2.4) {
      e.kind = 'villager';
      e.role = 'villager';
      e.state = 'idle';
      e.timer = 0;
      e.path = null;
      e.moving = false;
      e.hasWork = false;
      e.task = '';
      e.targetCell = -1;
      e.carry = CARRY_NONE;
      e.jobIdx = -1;
      e.haulKind = 0;
      e.haulAmt = 0;
      e.stuckT = 0;
      e.bestDist = 999;
      return;
    }
    if ((e.stuckT || 0) > 0) e.stuckT = Math.max(0, e.stuckT - dt);
    const S = this.w.size;
    if (!e.path) {
      // route is missing or was lost: retry A* on a cooldown so stranded walkers do not burn CPU every tick
      if ((e.stuckT || 0) <= 0) {
        const np = this.findPath(e.x, e.y, gx, gy);
        if (np) {
          e.path = np;
          e.pathI = 0;
        } else {
          e.stuckT = 1.6 + (e.id % 5) * 0.25;
        }
      }
      if (!e.path) {
        e.tx = gx;
        e.ty = gy;
        this.moveTowards(e, gx, gy, dt, 0.95);
        return;
      }
    }
    const path = e.path!;
    while (e.pathI < path.length) {
      const wx = (path[e.pathI] % S) + 0.5;
      const wy = ((path[e.pathI] / S) | 0) + 0.5;
      if (Math.hypot(e.x - wx, e.y - wy) < 0.55) e.pathI++;
      else break;
    }
    if (e.pathI >= path.length) {
      e.tx = gx;
      e.ty = gy;
      this.moveTowards(e, gx, gy, dt, 1.0);
      return;
    }
    const wx = (path[e.pathI] % S) + 0.5;
    const wy = ((path[e.pathI] / S) | 0) + 0.5;
    e.tx = wx;
    e.ty = wy;
    const arrived = this.moveTowards(e, wx, wy, dt, 1.02);
    if (!e.moving && !arrived && (e.stuckT || 0) <= 0) {
      const np = this.findPath(e.x, e.y, gx, gy);
      e.path = np;
      e.pathI = 0;
      if (!np) e.stuckT = 1.6 + (e.id % 5) * 0.25;
    }
  }

  // ---------------- villager AI ----------------
  private static isWoodTree(kind: number): boolean {
    return kind === TreeKind.Broadleaf || kind === TreeKind.Pine || kind === TreeKind.Palm || kind === TreeKind.Dead;
  }

  private buildingCell(city: City, b: Building): number {
    const S = this.w.size;
    const x = clamp(Math.floor(city.cx + 0.5 + b.ox), 0, S - 1);
    const y = clamp(Math.floor(city.cy + 0.5 + b.oz), 0, S - 1);
    return y * S + x;
  }

  private isHuntable(species: SpeciesId): boolean {
    return species === 'deer' || species === 'rabbit' || species === 'sheep' || species === 'horse';
  }

  private restInPlace(e: Entity, task: TaskKind, minT: number, maxT: number): void {
    e.state = 'idle';
    e.task = task;
    e.targetCell = -1;
    e.targetId = 0;
    e.timer = minT + Math.random() * (maxT - minT);
    e.moving = false;
    e.stuckT = 0;
    e.bestDist = 999;
    e.hasWork = false;
    e.path = null;
    e.pathI = 0;
  }

  /** true when the straight line between two points stays on passable land */
  private straightClear(x0: number, y0: number, x1: number, y1: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(d / 0.3));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      if (!this.passableAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  private beginTravel(e: Entity, x: number, y: number, state: 'walk' | 'run' | 'deliver', task: TaskKind, cell: number): void {
    e.tx = x;
    e.ty = y;
    e.state = state;
    e.task = task;
    e.targetCell = cell;
    e.targetId = 0;
    e.stuckT = 0;
    e.bestDist = 999;
    e.timer = 0;
    e.moving = true;
    e.hasWork = task === 'chop' || task === 'mine' || task === 'farm' || task === 'build' || task === 'hunt' || task === 'fish' ||
      task === 'mill' || task === 'bake' || task === 'saw' || task === 'smelt' || task === 'smith' || task === 'repair' ||
      task === 'sail' || task === 'teach' || task === 'heal';
    // route around water and other obstacles when the straight line is blocked
    e.path = this.straightClear(e.x, e.y, x, y) ? null : this.findPath(e.x, e.y, x, y);
    e.pathI = 0;
  }

  /** progress metric toward the current destination: shrinks along the route waypoints */
  private travelMetric(e: Entity): number {
    const path = e.path;
    if (path && e.pathI < path.length) {
      const S = this.w.size;
      const wx = (path[e.pathI] % S) + 0.5;
      const wy = ((path[e.pathI] / S) | 0) + 0.5;
      return Math.hypot(e.x - wx, e.y - wy) - e.pathI * 1.2;
    }
    return Math.hypot(e.x - e.tx, e.y - e.ty);
  }

  /** move along the precomputed route (if any), then straight to the destination */
  private followTravel(e: Entity, dt: number, mult: number): boolean {
    const path = e.path;
    if (path && path.length > 0) {
      const S = this.w.size;
      while (e.pathI < path.length) {
        const wx = (path[e.pathI] % S) + 0.5;
        const wy = ((path[e.pathI] / S) | 0) + 0.5;
        if (Math.hypot(e.x - wx, e.y - wy) < 0.5) e.pathI++;
        else break;
      }
      if (e.pathI < path.length) {
        const wx = (path[e.pathI] % S) + 0.5;
        const wy = ((path[e.pathI] / S) | 0) + 0.5;
        this.moveTowards(e, wx, wy, dt, mult);
        return false;
      }
      e.path = null;
    }
    return this.moveTowards(e, e.tx, e.ty, dt, mult);
  }

  /** where a worker brings gathered goods: nearest warehouse, townhall, market or the camp centre */
  private stockPoint(e: Entity, city: City): { x: number; y: number } {
    const w = this.w;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    let best: Building | null = null;
    let bestD = Infinity;
    for (const b of city.buildings) {
      if (!b.built) continue;
      if (b.type !== 'warehouse' && b.type !== 'townhall' && b.type !== 'market') continue;
      const bx = ccx + b.ox;
      const by = ccy + b.oz;
      const d = Math.hypot(bx - e.x, by - e.y) + (b.type === 'warehouse' ? 0 : b.type === 'townhall' ? 2.5 : 5);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) {
      const p = this.standPoint(ccx + best.ox, ccy + best.oz, e.x, e.y, 1.0);
      if (p) return p;
    }
    if (this.passableAt(ccx, ccy)) return { x: ccx, y: ccy };
    const cell = this.findNearestPassable(ccx, ccy, 4);
    if (cell >= 0) return { x: (cell % w.size) + 0.5, y: ((cell / w.size) | 0) + 0.5 };
    return { x: ccx, y: ccy };
  }

  private startDeliver(e: Entity, city: City): void {
    const p = this.stockPoint(e, city);
    this.beginTravel(e, p.x, p.y, 'deliver', 'deliver', -1);
  }

  private standPoint(fxX: number, fxY: number, refX: number, refY: number, offset: number): { x: number; y: number } | null {
    const w = this.w;
    const dx = refX - fxX;
    const dy = refY - fxY;
    const dd = Math.hypot(dx, dy);
    const px = dd > 0.01 ? fxX + (dx / dd) * offset : fxX + offset;
    const py = dd > 0.01 ? fxY + (dy / dd) * offset : fxY;
    if (this.passableAt(px, py)) return { x: px, y: py };
    const cell = this.findNearestPassable(px, py, 3);
    if (cell < 0) return null;
    return { x: (cell % w.size) + 0.5, y: ((cell / w.size) | 0) + 0.5 };
  }

  /** Nearest ring around (cx, cy) containing a cell that satisfies accept(); random among ties. */
  private findCellNear(cx: number, cy: number, maxR: number, accept: (cell: number) => boolean): number {
    const S = this.w.size;
    const ix = clamp(Math.floor(cx), 0, S - 1);
    const iy = clamp(Math.floor(cy), 0, S - 1);
    for (let r = 1; r <= maxR; r++) {
      const x0 = Math.max(0, ix - r);
      const x1 = Math.min(S - 1, ix + r);
      const y0 = Math.max(0, iy - r);
      const y1 = Math.min(S - 1, iy + r);
      let best = -1;
      let count = 0;
      for (let y = y0; y <= y1; y++) {
        const edgeY = y === y0 || y === y1;
        for (let x = x0; x <= x1; x++) {
          if (!edgeY && x !== x0 && x !== x1) continue;
          const cell = y * S + x;
          if (!accept(cell)) continue;
          count++;
          if (Math.random() * count < 1) best = cell;
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  private randomPointNear(cx: number, cy: number, minR: number, maxR: number, avoidX: number, avoidY: number): { x: number; y: number } | null {
    const w = this.w;
    for (let k = 0; k < 9; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = minR + Math.sqrt(Math.random()) * (maxR - minR);
      const px = clamp(cx + Math.cos(a) * r, 1, w.size - 1);
      const py = clamp(cy + Math.sin(a) * r, 1, w.size - 1);
      if (!this.passableAt(px, py)) continue;
      if (k < 8 && Math.hypot(px - avoidX, py - avoidY) < 1.0) continue;
      return { x: px, y: py };
    }
    return null;
  }

  private fleePoint(e: Entity, tx: number, ty: number, dist: number): { x: number; y: number } {
    const w = this.w;
    const base = Math.atan2(e.y - ty, e.x - tx);
    for (let k = 0; k < 7; k++) {
      const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.45;
      const a = base + off;
      const px = clamp(e.x + Math.cos(a) * dist, 1, w.size - 1);
      const py = clamp(e.y + Math.sin(a) * dist, 1, w.size - 1);
      if (this.passableAt(px, py)) return { x: px, y: py };
    }
    return {
      x: clamp(e.x + Math.cos(base) * dist, 1, w.size - 1),
      y: clamp(e.y + Math.sin(base) * dist, 1, w.size - 1),
    };
  }

  private findVillagerThreat(e: Entity, civ: Civ): Entity | null {
    let threat: Entity | null = null;
    let bestScore = Infinity;
    const cm = cautionMult(e);
    const beastSense = VILLAGER_BEAST_SENSE * cm;
    const soldierSense = VILLAGER_SOLDIER_SENSE * cm;
    this.forEachInRadius(e.x, e.y, beastSense, (o, d) => {
      if (!o.alive || o.id === e.id) return;
      let score = Infinity;
      if (o.kind === 'animal') {
        if (o.species === 'bear' && d <= beastSense) score = d;
      } else if (o.kind === 'soldier' && d <= soldierSense && this.game.civs.atWar(civ.id, o.civId)) {
        score = d - 2;
      }
      if (score < bestScore) {
        bestScore = score;
        threat = o;
      }
    });
    return threat;
  }

  private goRest(e: Entity, city: City, ccx: number, ccy: number): void {
    const houses = city.buildings.filter((b) => b.type === 'house' && b.built);
    if (houses.length > 0 && Math.random() < 0.85) {
      const b = houses[e.id % houses.length];
      const fxX = ccx + b.ox;
      const fxY = ccy + b.oz;
      const p = this.standPoint(fxX, fxY, ccx, ccy, 1.05) || this.standPoint(fxX, fxY, e.x, e.y, 1.1);
      if (p) {
        if (Math.hypot(p.x - e.x, p.y - e.y) < 0.7) {
          this.restInPlace(e, 'home', 4, 8);
        } else {
          this.beginTravel(e, p.x, p.y, 'walk', 'home', -1);
        }
        return;
      }
    }
    this.restInPlace(e, '', 3.5, 7.5);
  }

  // ----- profession planners: return true when a task was assigned -----
  private planRepair(e: Entity, city: City): boolean {
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    let best = -1;
    let low = 58;
    for (let i = 0; i < city.buildings.length; i++) {
      const b = city.buildings[i];
      if (!b.built || b.type === 'road') continue;
      const c = b.condition ?? 100;
      if (c < low) {
        low = c;
        best = i;
      }
    }
    if (best < 0) return false;
    const b = city.buildings[best];
    const fxX = ccx + b.ox;
    const fxY = ccy + b.oz;
    const p = this.standPoint(fxX, fxY, ccx, ccy, 0.95) || this.standPoint(fxX, fxY, e.x, e.y, 1.05);
    if (!p) return false;
    const S = this.w.size;
    const cell = clamp(Math.floor(p.y), 0, S - 1) * S + clamp(Math.floor(p.x), 0, S - 1);
    this.beginTravel(e, p.x, p.y, 'walk', 'repair', cell);
    e.jobIdx = best;
    e.haulKind = 0;
    e.haulAmt = 0;
    return true;
  }

  private grantXp(e: Entity, role: string, base: number): void {
    if (e.kind !== 'villager') return;
    const res = addSkillXp(e, role, base);
    if (res.levelUp) {
      const lvl = Math.floor(res.skill / 10);
      lifeEvent(e, this.w.day, `Навык «${ROLE_SKILL_NAMES[role as Role] || role}» повышен до уровня ${lvl}`);
    }
  }

  private planAt(e: Entity, city: City, type: BuildingType, task: TaskKind): boolean {
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const list: number[] = [];
    for (let i = 0; i < city.buildings.length; i++) {
      const b = city.buildings[i];
      if (b.type === type && b.built) list.push(i);
    }
    if (list.length === 0) return false;
    const idx = list[e.id % list.length];
    const b = city.buildings[idx];
    const fxX = ccx + b.ox;
    const fxY = ccy + b.oz;
    const p = this.standPoint(fxX, fxY, ccx, ccy, 1.0) || this.standPoint(fxX, fxY, e.x, e.y, 1.1);
    if (!p) return false;
    const S = this.w.size;
    const cell = clamp(Math.floor(p.y), 0, S - 1) * S + clamp(Math.floor(p.x), 0, S - 1);
    this.beginTravel(e, p.x, p.y, 'walk', task, cell);
    e.jobIdx = idx;
    return true;
  }

  private planBuilder(e: Entity, city: City, civ: Civ): boolean {
    const w = this.w;
    const S = w.size;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    // pick a site: one whose materials are all on hand first, otherwise one whose next material is in stock
    let buildIdx = -1;
    let fetchIdx = -1;
    let fetchKind: keyof ResourceStock | null = null;
    let waitIdx = -1;
    for (let i = 0; i < city.buildings.length; i++) {
      const b = city.buildings[i];
      if (b.built) continue;
      if (waitIdx < 0) waitIdx = i;
      const needs = b.needs || {};
      const got = b.got || {};
      let kind: keyof ResourceStock | null = null;
      let need = 0;
      for (const k of RES_KEYS) {
        const n = (needs[k] || 0) - (got[k] || 0);
        if (n > 0.01) {
          kind = k;
          need = n;
          break;
        }
      }
      if (!kind) { buildIdx = i; break; }
      // even a partial amount from the stockpile is worth carrying to the site
      if (fetchIdx < 0 && city.res[kind] >= Math.min(need, 0.05)) {
        fetchIdx = i;
        fetchKind = kind;
      }
    }
    if (buildIdx >= 0) {
      // every material has been delivered: build
      const b = city.buildings[buildIdx];
      const fxX = ccx + b.ox;
      const fxY = ccy + b.oz;
      const p = this.standPoint(fxX, fxY, ccx, ccy, 0.85) || this.standPoint(fxX, fxY, e.x, e.y, 1.0);
      if (!p) return false;
      const cell = clamp(Math.floor(p.y), 0, S - 1) * S + clamp(Math.floor(p.x), 0, S - 1);
      this.beginTravel(e, p.x, p.y, 'walk', 'build', cell);
      e.jobIdx = -1;
      return true;
    }
    // nothing can be finished or supplied right now: worn buildings come first
    if (this.planRepair(e, city)) return true;
    if (fetchIdx >= 0 && fetchKind) {
      // fetch the material from the stockpile and carry it to the construction site
      const sp = this.stockPoint(e, city);
      e.jobIdx = fetchIdx;
      e.haulKind = CARRY_OF[fetchKind];
      e.haulAmt = 0;
      e.carry = CARRY_NONE;
      e.targetCell = -1;
      this.beginTravel(e, sp.x, sp.y, 'walk', 'pickup', -1);
      return true;
    }
    if (waitIdx >= 0) {
      // nothing in the stockpile yet: wait by the site until woodcutters / miners bring some
      const b = city.buildings[waitIdx];
      const fxX = ccx + b.ox;
      const fxY = ccy + b.oz;
      const p = this.standPoint(fxX, fxY, ccx, ccy, 1.3) || this.standPoint(fxX, fxY, e.x, e.y, 1.4);
      if (p) {
        e.jobIdx = -1;
        e.haulKind = 0;
        e.haulAmt = 0;
        if (Math.hypot(p.x - e.x, p.y - e.y) < 0.8) {
          this.restInPlace(e, '', 0.7, 1.8);
        } else {
          this.beginTravel(e, p.x, p.y, 'walk', '', -1);
        }
        return true;
      }
    }
    void civ;
    return false;
  }

  private planWoodcutter(e: Entity, city: City, civ: Civ): boolean {
    const w = this.w;
    const S = w.size;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const workR = Math.min(15, 5 + city.radius);
    const cell = this.findCellNear(city.cx, city.cy, workR, (i) => {
      if (!this.passCell(i)) return false;
      const list = w.treesByCell[i];
      if (!list) return false;
      for (let k = 0; k < list.length; k++) if (EntitySystem.isWoodTree(list[k].kind)) return true;
      return false;
    });
    if (cell < 0) return false;
    const fxX = (cell % S) + 0.5;
    const fxY = ((cell / S) | 0) + 0.5;
    const p = this.standPoint(fxX, fxY, ccx, ccy, 0.72) || this.standPoint(fxX, fxY, e.x, e.y, 0.9);
    if (!p) return false;
    this.beginTravel(e, p.x, p.y, 'walk', 'chop', cell);
    e.jobIdx = -1;
    void civ;
    return true;
  }

  private planMiner(e: Entity, city: City, civ: Civ): boolean {
    const w = this.w;
    const S = w.size;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    // 1. built mines with reserves left
    const mines: number[] = [];
    for (let i = 0; i < city.buildings.length; i++) {
      const b = city.buildings[i];
      if (b.type === 'mine' && b.built && !b.depleted && (b.reserve === undefined || b.reserve > 0)) mines.push(i);
    }
    if (mines.length > 0) {
      let list = mines;
      if (city.res.stone < 24) {
        // construction starves for stone: work a stone mine, or quarry rocks with part of the crew
        const stoneMines = mines.filter((i) => (city.buildings[i].ore || 'stone') === 'stone');
        if (stoneMines.length > 0) list = stoneMines;
        else if (e.id % 3 === 0) list = [];
      }
      if (list.length > 0) {
        const mi = list[e.id % list.length];
        const b = city.buildings[mi];
        const mx = ccx + b.ox;
        const my = ccy + b.oz;
        const p = this.standPoint(mx, my, ccx, ccy, 1.15) || this.standPoint(mx, my, e.x, e.y, 1.2);
        if (p) {
          const cell = clamp(Math.floor(my), 0, S - 1) * S + clamp(Math.floor(mx), 0, S - 1);
          this.beginTravel(e, p.x, p.y, 'walk', 'mine', cell);
          e.jobIdx = mi;
          return true;
        }
      }
    }
    // 2. no mine yet: gather stone from rocks and ore outcrops near the settlement
    if (!w.oreReady) this.game.civs.ensureOre();
    const workR = Math.min(15, 5 + city.radius);
    const cell = this.findCellNear(city.cx, city.cy, workR, (i) => {
      if (!this.passCell(i) || w.isWater(i)) return false;
      if (w.lava[i] > 0.15 || w.fire[i] > 0.2) return false;
      return w.biome[i] === Biome.Mountain || w.elev[i] > 0.66 || w.biome[i] === Biome.Ash || w.ore[i] > 0.24;
    });
    if (cell < 0) return false;
    const fxX = (cell % S) + 0.5;
    const fxY = ((cell / S) | 0) + 0.5;
    const p = this.standPoint(fxX, fxY, ccx, ccy, 0.6) || this.standPoint(fxX, fxY, e.x, e.y, 0.8);
    if (!p) return false;
    this.beginTravel(e, p.x, p.y, 'walk', 'mine', cell);
    e.jobIdx = -1;
    void civ;
    return true;
  }

  private planFarmer(e: Entity, city: City, civ: Civ): boolean {
    const S = this.w.size;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const farms = city.buildings.filter((b) => b.type === 'farm' && b.built);
    if (farms.length > 0) {
      const b = farms[e.id % farms.length];
      const fxX = ccx + b.ox;
      const fxY = ccy + b.oz;
      const p = this.standPoint(fxX, fxY, ccx, ccy, 1.0) || this.standPoint(fxX, fxY, e.x, e.y, 1.1);
      if (p) {
        const cell = clamp(Math.floor(fxY), 0, S - 1) * S + clamp(Math.floor(fxX), 0, S - 1);
        this.beginTravel(e, p.x, p.y, 'walk', 'farm', cell);
        return true;
      }
    }
    // no farm built yet: work a patch of wild land near the settlement
    const p = this.randomPointNear(ccx, ccy, 2.2, 6.5, e.x, e.y);
    if (!p) return false;
    const cell = clamp(Math.floor(p.y), 0, S - 1) * S + clamp(Math.floor(p.x), 0, S - 1);
    this.beginTravel(e, p.x, p.y, 'walk', 'farm', cell);
    void civ;
    return true;
  }

  private planFisher(e: Entity, city: City, civ: Civ): boolean {
    const S = this.w.size;
    const cell = this.findCellNear(city.cx, city.cy, Math.min(15, 6 + city.radius), (i) => {
      if (!this.passCell(i)) return false;
      const x = i % S;
      const y = (i / S) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + [1, -1, 0, 0][k];
        const ny = y + [0, 0, 1, -1][k];
        if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        if (this.w.isWater(ny * S + nx)) return true;
      }
      return false;
    });
    if (cell < 0) return false;
    this.beginTravel(e, (cell % S) + 0.5, ((cell / S) | 0) + 0.5, 'walk', 'fish', cell);
    e.jobIdx = -1;
    void civ;
    return true;
  }

  private planHunter(e: Entity, city: City, civ: Civ): boolean {
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    let best: Entity | null = null;
    let bestD = 17;
    this.forEachInRadius(e.x, e.y, 17, (o, d) => {
      if (!o.alive || o.kind !== 'animal') return;
      if (!this.isHuntable(o.species as SpeciesId)) return;
      if (d >= bestD) return;
      if (Math.hypot(o.x - ccx, o.y - ccy) > 19) return;
      bestD = d;
      best = o;
    });
    const t = best as Entity | null;
    if (!t) return false;
    e.targetId = t.id;
    e.state = 'run';
    e.task = 'hunt';
    e.targetCell = -1;
    e.timer = 24;
    e.moving = true;
    e.stuckT = 0;
    e.bestDist = 999;
    e.hasWork = true;
    e.tx = t.x;
    e.ty = t.y;
    void civ;
    return true;
  }

  private planTrader(e: Entity, city: City, civ: Civ): boolean {
    const S = this.w.size;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const markets = city.buildings.filter((b) => b.type === 'market' && b.built);
    if (markets.length === 0) return false;
    const b = markets[e.id % markets.length];
    const fxX = ccx + b.ox;
    const fxY = ccy + b.oz;
    const p = this.standPoint(fxX, fxY, ccx, ccy, 1.05) || this.standPoint(fxX, fxY, e.x, e.y, 1.1);
    if (!p) return false;
    const cell = clamp(Math.floor(fxY), 0, S - 1) * S + clamp(Math.floor(fxX), 0, S - 1);
    this.beginTravel(e, p.x, p.y, 'walk', 'trade', cell);
    e.jobIdx = -1;
    void civ;
    return true;
  }

  private planExplorer(e: Entity, city: City, civ: Civ): boolean {
    const w = this.w;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const dHome = Math.hypot(e.x - ccx, e.y - ccy);
    for (let k = 0; k < 12; k++) {
      let a: number;
      let r: number;
      if (dHome > 24) {
        // far away: turn back toward the settlement
        a = Math.atan2(ccy - e.y, ccx - e.x) + (Math.random() - 0.5) * 1.2;
        r = Math.max(2, dHome - (8 + Math.random() * 10));
      } else {
        a = Math.random() * Math.PI * 2;
        r = 9 + Math.random() * 13;
      }
      const px = clamp(ccx + Math.cos(a) * r, 2, w.size - 2);
      const py = clamp(ccy + Math.sin(a) * r, 2, w.size - 2);
      if (!this.passableAt(px, py)) continue;
      this.beginTravel(e, px, py, 'run', 'explore', -1);
      e.jobIdx = -1;
      void civ;
      return true;
    }
    return false;
  }

  private planIdle(e: Entity, city: City): void {
    const w = this.w;
    const S = w.size;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const roll = Math.random();
    let planned = false;

    if (roll < 0.14) {
      const cell = this.findCellNear(city.cx, city.cy, 10, (i) => {
        if (!this.passCell(i)) return false;
        const x = i % S;
        const y = (i / S) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = x + [1, -1, 0, 0][k];
          const ny = y + [0, 0, 1, -1][k];
          if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
          if (w.isWater(ny * S + nx)) return true;
        }
        return false;
      });
      if (cell >= 0) {
        this.beginTravel(e, (cell % S) + 0.5, ((cell / S) | 0) + 0.5, 'walk', 'water', cell);
        planned = true;
      }
    }

    if (!planned && roll < 0.3) {
      const cell = this.findCellNear(city.cx, city.cy, 10, (i) => {
        if (!this.passCell(i)) return false;
        const list = w.treesByCell[i];
        if (!list) return false;
        for (let k = 0; k < list.length; k++) if (list[k].kind === TreeKind.Bush) return true;
        return false;
      });
      if (cell >= 0) {
        const fxX = (cell % S) + 0.5;
        const fxY = ((cell / S) | 0) + 0.5;
        const p = this.standPoint(fxX, fxY, ccx, ccy, 0.72);
        if (p) {
          this.beginTravel(e, p.x, p.y, 'walk', 'berries', cell);
          planned = true;
        }
      }
    }

    if (!planned && roll < 0.48) {
      const mates: Entity[] = [];
      this.forEachInRadius(e.x, e.y, 8, (o) => {
        if (o.id !== e.id && o.alive && o.kind === 'villager' && o.civId === e.civId && o.state !== 'flee') mates.push(o);
      });
      if (mates.length > 0) {
        const m = mates[(Math.random() * mates.length) | 0];
        const ang = Math.random() * Math.PI * 2;
        let px = m.x + Math.cos(ang) * 0.8;
        let py = m.y + Math.sin(ang) * 0.8;
        if (!this.passableAt(px, py)) {
          px = m.x;
          py = m.y;
        }
        if (this.passableAt(px, py)) {
          this.beginTravel(e, px, py, 'walk', 'social', -1);
          e.targetId = m.id;
          planned = true;
        }
      }
    }

    if (!planned && roll < 0.6) {
      const p = this.randomPointNear(ccx, ccy, 3, 8, e.x, e.y);
      if (p) {
        this.beginTravel(e, p.x, p.y, 'run', 'play', -1);
        planned = true;
      }
    }

    if (!planned) {
      const rad = Math.min(8, 2.4 + city.level * 0.9 + (city.official ? 0 : 1.5));
      const p = this.randomPointNear(ccx, ccy, 1.2, rad, e.x, e.y) || this.randomPointNear(e.x, e.y, 1.5, 4, e.x, e.y);
      if (p) this.beginTravel(e, p.x, p.y, 'walk', 'stroll', -1);
      else this.restInPlace(e, '', 1, 2.5);
    }
  }

  private planChild(e: Entity, city: City): void {
    const w = this.w;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const night = w.timeOfDay < 0.23 || w.timeOfDay > 0.8;
    if (night) {
      this.goRest(e, city, ccx, ccy);
      return;
    }
    const roll = Math.random();
    if (roll < 0.55) {
      const rad = Math.min(6, 2.6 + city.level * 0.7);
      const p = this.randomPointNear(ccx, ccy, 1.0, rad, e.x, e.y);
      if (p) {
        this.beginTravel(e, p.x, p.y, 'run', 'play', -1);
        return;
      }
    }
    if (roll < 0.75) {
      const mates: Entity[] = [];
      this.forEachInRadius(e.x, e.y, 7, (o) => {
        if (o.id !== e.id && o.alive && o.kind === 'villager' && o.civId === e.civId && o.state !== 'flee') mates.push(o);
      });
      if (mates.length > 0) {
        const m = mates[(Math.random() * mates.length) | 0];
        const ang = Math.random() * Math.PI * 2;
        const px = m.x + Math.cos(ang) * 0.8;
        const py = m.y + Math.sin(ang) * 0.8;
        if (this.passableAt(px, py)) {
          this.beginTravel(e, px, py, 'walk', 'social', -1);
          e.targetId = m.id;
          return;
        }
      }
    }
    this.restInPlace(e, 'play', 0.8, 2.2);
  }

  private planVillager(e: Entity, city: City, civ: Civ): void {
    const w = this.w;
    if ((e.carry || CARRY_NONE) !== CARRY_NONE) {
      this.startDeliver(e, city);
      return;
    }
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const role = e.role;
    const night = w.timeOfDay < 0.23 || w.timeOfDay > 0.8;
    if (night && Math.random() < (role === 'builder' ? 0.35 : 0.8)) {
      this.goRest(e, city, ccx, ccy);
      return;
    }
    let planned = false;
    switch (role) {
      case 'builder': planned = this.planBuilder(e, city, civ); break;
      case 'woodcutter': planned = this.planWoodcutter(e, city, civ); break;
      case 'miner': planned = this.planMiner(e, city, civ); break;
      case 'farmer': planned = this.planFarmer(e, city, civ); break;
      case 'hunter': planned = this.planHunter(e, city, civ); break;
      case 'fisher': planned = this.planFisher(e, city, civ); break;
      case 'trader': planned = this.planTrader(e, city, civ); break;
      case 'explorer': planned = this.planExplorer(e, city, civ); break;
      case 'miller': planned = this.planAt(e, city, 'mill', 'mill'); break;
      case 'baker': planned = this.planAt(e, city, 'bakery', 'bake'); break;
      case 'carpenter': planned = this.planAt(e, city, 'sawmill', 'saw'); break;
      case 'smith': planned = this.planAt(e, city, 'forge', 'smith'); break;
      case 'smelter': planned = this.planAt(e, city, 'smelter', 'smelt'); break;
      case 'sailor': planned = this.planAt(e, city, 'dock', 'sail'); break;
      case 'healer': planned = this.planAt(e, city, 'temple', 'heal'); break;
      case 'teacher': planned = this.planAt(e, city, 'townhall', 'teach'); break;
      default: break;
    }
    if (planned) return;
    if (night) {
      this.goRest(e, city, ccx, ccy);
      return;
    }
    this.planIdle(e, city);
  }

  private workFx(e: Entity, task: TaskKind, dt: number): void {
    e.fxT = (e.fxT || 0) - dt;
    if (e.fxT > 0) return;
    e.fxT = 0.45 + Math.random() * 0.25;
    const fx = this.game.fx;
    if (!fx) return;
    const w = this.w;
    const S = w.size;
    let fxX = e.x;
    let fxY = e.y;
    if (e.targetCell >= 0) {
      fxX = (e.targetCell % S) + 0.5;
      fxY = ((e.targetCell / S) | 0) + 0.5;
    }
    switch (task) {
      case 'chop':
        fx.burstAt(fxX, fxY, 'leaf', 0.42);
        break;
      case 'berries':
        fx.burstAt(fxX, fxY, 'leaf', 0.34);
        break;
      case 'mine':
        fx.burstAt(fxX, fxY, Math.random() < 0.5 ? 'debris' : 'spark', 0.42);
        break;
      case 'build':
        fx.burstAt(fxX, fxY, Math.random() < 0.5 ? 'smoke' : 'spark', 0.4);
        break;
      case 'farm':
        fx.burstAt(fxX + (Math.random() - 0.5) * 0.7, fxY + (Math.random() - 0.5) * 0.7, 'leaf', 0.3);
        break;
      case 'fish':
      case 'water':
        fx.burstAt(fxX, fxY, 'splash', 0.42);
        break;
      case 'trade':
        fx.burstAt(fxX, fxY, 'spark', 0.34);
        break;
      case 'hunt':
        fx.burstAt(e.tx, e.ty, 'debris', 0.34);
        break;
      case 'mill':
      case 'bake':
        fx.burstAt(fxX, fxY, 'smoke', 0.34);
        break;
      case 'saw':
        fx.burstAt(fxX, fxY, 'debris', 0.36);
        break;
      case 'smelt':
      case 'smith':
        fx.burstAt(fxX, fxY, Math.random() < 0.5 ? 'spark' : 'smoke', 0.38);
        break;
      case 'repair':
        fx.burstAt(fxX, fxY, 'spark', 0.34);
        break;
      case 'sail':
        fx.burstAt(fxX, fxY, 'splash', 0.36);
        break;
      case 'teach':
      case 'heal':
        fx.burstAt(fxX, fxY, 'spark', 0.3);
        break;
      default:
        break;
    }
  }

  private fellWoodTree(cell: number, tick: number, e: Entity): boolean {
    if (tick - (e.fellTick ?? -1000) < FELL_COOLDOWN_TICKS) return false;
    const w = this.w;
    const list = w.treesByCell[cell];
    if (!list || list.length === 0) return false;
    let idx = -1;
    for (let k = 0; k < list.length; k++) {
      if (EntitySystem.isWoodTree(list[k].kind)) {
        idx = k;
        break;
      }
    }
    if (idx < 0) return false;
    list.splice(idx, 1);
    if (list.length === 0) w.treesByCell[cell] = null;
    w.treeCount = Math.max(0, w.treeCount - 1);
    w.treeVersion++;
    e.fellTick = tick;
    return true;
  }

  private depositCarry(e: Entity, city: City, civ: Civ): void {
    const carry = e.carry || CARRY_NONE;
    const kind = carry === CARRY_WATER ? undefined : CARRY_KIND[carry];
    if (kind) {
      const amt = e.haulAmt > 0 ? e.haulAmt : 1;
      const added = this.game.civs.addCityRes(city, kind, amt);
      if (added > 0) this.game.fx?.burstAt(e.x, e.y, 'spark', 0.3);
    }
    e.carry = CARRY_NONE;
    e.haulAmt = 0;
    void civ;
  }

  private arrivePickup(e: Entity, city: City, civ: Civ): void {
    const S = this.w.size;
    const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
    const kind = CARRY_KIND[e.haulKind];
    if (!b || b.built || !kind) {
      e.jobIdx = -1;
      e.haulKind = 0;
      e.haulAmt = 0;
      this.restInPlace(e, '', 0.3, 0.8);
      return;
    }
    const needs = b.needs || {};
    const got = b.got || {};
    const need = (needs[kind] || 0) - (got[kind] || 0);
    const take = Math.min(need, (CARRY_AMOUNT[kind] || 3) * carryMult(e), city.res[kind]);
    if (take < 0.02) {
      e.jobIdx = -1;
      e.haulKind = 0;
      e.haulAmt = 0;
      this.restInPlace(e, '', 0.6, 1.4);
      return;
    }
    city.res[kind] -= take;
    if (kind === 'food') city.food = city.res.food;
    if (kind === 'gold') civ.gold = Math.max(0, civ.gold - take);
    e.haulAmt = take;
    e.carry = e.haulKind;
    const ccx = city.cx + 0.5;
    const ccy = city.cy + 0.5;
    const fxX = ccx + b.ox;
    const fxY = ccy + b.oz;
    const p = this.standPoint(fxX, fxY, ccx, ccy, 0.92) || this.standPoint(fxX, fxY, e.x, e.y, 1.0);
    if (!p) {
      this.returnHaul(e, city);
      this.restInPlace(e, '', 0.3, 0.8);
      return;
    }
    const cell = clamp(Math.floor(p.y), 0, S - 1) * S + clamp(Math.floor(p.x), 0, S - 1);
    this.beginTravel(e, p.x, p.y, 'deliver', 'haul', cell);
  }

  private deliverHaul(e: Entity, city: City): void {
    const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
    const kind = CARRY_KIND[e.haulKind];
    if (kind && e.haulAmt > 0) {
      if (b && !b.built) {
        b.got = b.got || {};
        b.got[kind] = (b.got[kind] || 0) + e.haulAmt;
        this.game.fx?.burstAt(e.x, e.y, 'spark', 0.4);
      } else {
        this.game.civs.addCityRes(city, kind, e.haulAmt);
      }
    }
    e.haulAmt = 0;
    e.haulKind = 0;
    e.carry = CARRY_NONE;
    e.jobIdx = -1;
  }

  private returnHaul(e: Entity, city: City): void {
    const kind = CARRY_KIND[e.haulKind];
    if (kind && e.haulAmt > 0) this.game.civs.addCityRes(city, kind, e.haulAmt);
    e.haulAmt = 0;
    e.haulKind = 0;
    e.carry = CARRY_NONE;
  }

  private finishWork(e: Entity, city: City, civ: Civ, tick: number): void {
    const w = this.w;
    const S = w.size;
    const tr = RACE_TRAITS[civ.race];
    const task = (e.task || '') as TaskKind;
    e.fxT = 0;
    switch (task) {
      case 'chop': {
        if (e.targetCell >= 0 && this.fellWoodTree(e.targetCell, tick, e)) {
          const cell = e.targetCell;
          this.game.fx?.burstAt((cell % S) + 0.5, ((cell / S) | 0) + 0.5, 'debris', 0.65);
          const wm = workMult(e, 'woodcutter');
          e.carry = CARRY.WOOD;
          e.haulAmt = (CARRY_AMOUNT.wood || 5) * tr.woodYield * wm;
          this.grantXp(e, 'woodcutter', 1.0);
          this.startDeliver(e, city);
        } else {
          this.restInPlace(e, '', 0.3, 0.8);
        }
        break;
      }
      case 'mine': {
        let kind: keyof ResourceStock = 'stone';
        const wm = workMult(e, 'miner');
        let amt = (CARRY_AMOUNT.stone || 4) * tr.stoneYield * wm;
        if (e.jobIdx >= 0) {
          const b = city.buildings[e.jobIdx];
          if (b && b.type === 'mine' && b.built && !b.depleted) {
            const ore = b.ore || 'stone';
            kind = ore;
            amt = (CARRY_AMOUNT[ore] || 3) * (ore === 'stone' ? tr.stoneYield : tr.minYield) * wm;
            b.reserve = Math.max(0, (b.reserve ?? 0) - 1);
            if (b.reserve <= 0) {
              b.depleted = true;
              logCity(city, w, `Рудник (${ORE_NAMES[ore].toLowerCase()}) выработан.`);
              const bx = city.cx + 0.5 + b.ox;
              const by = city.cy + 0.5 + b.oz;
              this.game.fx?.burstAt(bx, by, 'smoke', 0.5);
            }
          } else {
            e.jobIdx = -1;
          }
        }
        e.carry = CARRY_OF[kind];
        e.haulAmt = Math.max(1, amt);
        this.grantXp(e, 'miner', 1.0);
        this.startDeliver(e, city);
        break;
      }
      case 'farm': {
        let onFarm = false;
        for (const b of city.buildings) {
          if (b.type === 'farm' && b.built && this.buildingCell(city, b) === e.targetCell) {
            onFarm = true;
            break;
          }
        }
        const sf = SEASON_FARM[seasonOf(w.day)];
        const wm = workMult(e, 'farmer');
        if ((city.stats?.mills || 0) > 0) {
          e.carry = CARRY.GRAIN;
          e.haulAmt = (onFarm ? 1.8 : 0.7) * tr.foodYield * sf * wm;
        } else {
          e.carry = CARRY.FOOD;
          e.haulAmt = (onFarm ? 1.8 : 0.9) * tr.foodYield * (0.55 + 0.45 * sf) * wm;
        }
        this.grantXp(e, 'farmer', 1.0);
        this.startDeliver(e, city);
        break;
      }
      case 'berries': {
        const wm = workMult(e, 'farmer');
        e.carry = CARRY.FOOD;
        e.haulAmt = 1.4 * tr.foodYield * wm;
        this.grantXp(e, 'farmer', 0.6);
        this.startDeliver(e, city);
        break;
      }
      case 'fish': {
        const hasDock = city.buildings.some((b) => b.type === 'dock' && b.built);
        const wm = workMult(e, 'fisher');
        const sf = SEASON_FISH[seasonOf(w.day)];
        e.carry = CARRY.FOOD;
        e.haulAmt = (2.2 + (hasDock ? 0.8 : 0)) * tr.foodYield * sf * wm;
        this.grantXp(e, 'fisher', 1.0);
        this.startDeliver(e, city);
        break;
      }
      case 'hunt': {
        const t = this.byId.get(e.targetId);
        e.targetId = 0;
        if (t && t.alive && t.kind === 'animal' && Math.hypot(t.x - e.x, t.y - e.y) < 2.4) {
          const base = t.species === 'deer' ? 9 : t.species === 'sheep' ? 6 : t.species === 'horse' ? 7 : 3.5;
          this.game.fx?.burstAt(t.x, t.y, 'smoke', 0.5);
          this.killEntity(t, 'hunted');
          e.carry = CARRY.FOOD;
          e.haulAmt = base * tr.huntYield * workMult(e, 'hunter');
          this.grantXp(e, 'hunter', 1.0);
          this.startDeliver(e, city);
        } else {
          this.restInPlace(e, '', 0.3, 0.8);
        }
        break;
      }
      case 'trade': {
        const techs = civ.techs || [];
        const wm = workMult(e, 'trader');
        const gold = (1.1 + (city.official ? city.level : 0) * 0.25) * wm * (techs.includes('trade') ? 1.25 : 1) + ((city.stats?.markets || 0) > 1 ? 0.3 : 0);
        this.game.civs.addCityRes(city, 'gold', gold);
        this.game.fx?.burstAt(e.x, e.y, 'spark', 0.4);
        this.grantXp(e, 'trader', 1.0);
        this.restInPlace(e, '', 0.5, 1.2);
        break;
      }
      case 'build': {
        this.grantXp(e, 'builder', 0.9);
        this.restInPlace(e, '', 0.25, 0.7);
        break;
      }
      case 'repair': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        if (b && b.built && b.type !== 'road') {
          const wm = workMult(e, 'builder');
          const cond = b.condition ?? 100;
          if (cond < 100) {
            let used = false;
            for (const k of ['planks', 'wood', 'stone'] as (keyof ResourceStock)[]) {
              if (city.res[k] >= 0.5) {
                city.res[k] -= 0.5;
                used = true;
                break;
              }
            }
            if (used || cond < 60) {
              b.condition = Math.min(100, cond + (8 + 6 * wm) * (used ? 1 : 0.4));
              this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'spark', 0.35);
              if (b.condition >= 100 || cond < 40) {
                b.log = b.log || [];
                b.log.push({ day: this.w.day, text: `Ремонт (состояние ${Math.round(b.condition)}%)` });
                if (b.log.length > 12) b.log.splice(0, b.log.length - 12);
              }
              this.grantXp(e, 'builder', 0.5);
            }
          }
        }
        e.jobIdx = -1;
        this.restInPlace(e, '', 0.3, 0.8);
        break;
      }
      case 'mill': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        const wm = workMult(e, 'miller');
        if (b && b.built && b.type === 'mill') {
          const take = Math.min(city.res.grain, 2.4 * wm);
          if (take >= 0.2) {
            city.res.grain -= take;
            this.game.civs.addCityRes(city, 'flour', take * (0.9 + 0.1 * wm));
            this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'smoke', 0.3);
            this.grantXp(e, 'miller', 1.0);
          }
        }
        e.jobIdx = -1;
        this.restInPlace(e, '', 0.5, 1.2);
        break;
      }
      case 'bake': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        const wm = workMult(e, 'baker');
        e.jobIdx = -1;
        if (b && b.built && b.type === 'bakery') {
          const take = Math.min(city.res.flour, 2.4 * wm);
          if (take >= 0.15) {
            city.res.flour -= take;
            this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'smoke', 0.32);
            e.carry = CARRY.FOOD;
            e.haulAmt = take * 1.7;
            this.grantXp(e, 'baker', 1.0);
            this.startDeliver(e, city);
            break;
          }
        }
        this.restInPlace(e, '', 0.8, 1.6);
        break;
      }
      case 'saw': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        const wm = workMult(e, 'carpenter');
        if (b && b.built && b.type === 'sawmill') {
          const take = Math.min(city.res.wood, 2 * wm);
          if (take >= 0.2) {
            city.res.wood -= take;
            this.game.civs.addCityRes(city, 'planks', take * 0.55);
            this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'debris', 0.35);
            this.grantXp(e, 'carpenter', 1.0);
          }
        }
        e.jobIdx = -1;
        this.restInPlace(e, '', 0.5, 1.2);
        break;
      }
      case 'smelt': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        const wm = workMult(e, 'smelter');
        if (b && b.built && b.type === 'smelter') {
          const take = Math.min(city.res.iron, 1.2 * wm);
          if (take >= 0.1) {
            // coal makes the furnace hotter: with coal the yield is higher
            const coalUse = Math.min(city.res.coal, take * 0.5);
            const fueled = coalUse >= take * 0.5 - 0.001;
            city.res.iron -= take;
            city.res.coal -= coalUse;
            this.game.civs.addCityRes(city, 'metal', take * (fueled ? 0.95 : 0.7));
            this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'spark', 0.4);
            this.grantXp(e, 'smelter', 1.0);
          }
        }
        e.jobIdx = -1;
        this.restInPlace(e, '', 0.5, 1.2);
        break;
      }
      case 'smith': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        const wm = workMult(e, 'smith');
        if (b && b.built && b.type === 'forge') {
          const take = Math.min(city.res.metal, 1.0 * wm);
          if (take >= 0.1) {
            city.res.metal -= take;
            this.game.civs.addCityRes(city, 'tools', take * 0.8);
            this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'spark', 0.4);
            this.grantXp(e, 'smith', 1.0);
          }
        }
        e.jobIdx = -1;
        this.restInPlace(e, '', 0.5, 1.2);
        break;
      }
      case 'sail': {
        const b = e.jobIdx >= 0 ? city.buildings[e.jobIdx] : undefined;
        e.jobIdx = -1;
        if (b && b.built && b.type === 'dock' && city.res.wood >= 6) {
          city.shipProg = Math.min(1, (city.shipProg || 0) + 0.07 * workMult(e, 'sailor'));
          this.game.fx?.burstAt(city.cx + 0.5 + b.ox, city.cy + 0.5 + b.oz, 'splash', 0.36);
          this.grantXp(e, 'sailor', 1.0);
        }
        this.restInPlace(e, '', 0.6, 1.4);
        break;
      }
      case 'teach': {
        e.jobIdx = -1;
        let pupil: Entity | null = null;
        let bestD = 14;
        this.forEachInRadius(e.x, e.y, 14, (o, d) => {
          if (o.kind !== 'villager' || o.id === e.id || !o.alive) return;
          if (o.civId !== e.civId || o.cityId !== e.cityId) return;
          if (o.age >= CHILD_AGE || d >= bestD) return;
          bestD = d;
          pupil = o;
        });
        if (pupil) {
          const profs: Role[] = ['farmer', 'builder', 'miner', 'woodcutter', 'fisher', 'hunter'];
          const p = pupil as Entity;
          addSkillXp(p, profs[p.id % profs.length], 0.6);
          this.game.fx?.burstAt(e.x, e.y, 'spark', 0.3);
        }
        this.grantXp(e, 'teacher', 0.8);
        this.restInPlace(e, '', 0.8, 1.6);
        break;
      }
      case 'heal': {
        e.jobIdx = -1;
        let patient: Entity | null = null;
        let worst = 0.85;
        this.forEachInRadius(e.x, e.y, 12, (o, d) => {
          if (o.kind !== 'villager' || !o.alive || o.civId !== e.civId || o.cityId !== e.cityId) return;
          void d;
          const frac = o.hp / Math.max(1, o.maxHp);
          if (frac < worst) {
            worst = frac;
            patient = o;
          }
        });
        if (patient) {
          const p = patient as Entity;
          p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.25);
          this.game.fx?.burstAt(p.x, p.y, 'spark', 0.34);
        }
        this.grantXp(e, 'healer', 0.8);
        this.restInPlace(e, '', 0.8, 1.6);
        break;
      }
      case 'water':
        this.restInPlace(e, '', 0.4, 1.0);
        break;
      default:
        this.restInPlace(e, '', 0.25, 0.7);
        break;
    }
  }

  private onArrive(e: Entity, city: City, civ: Civ): void {
    const task = (e.task || '') as TaskKind;
    e.moving = false;
    e.stuckT = 0;
    e.bestDist = 999;
    e.hasWork = false;
    if (task === 'deliver') {
      this.depositCarry(e, city, civ);
      this.restInPlace(e, '', 0.4, 1.1);
      return;
    }
    if (task === 'pickup') {
      this.arrivePickup(e, city, civ);
      return;
    }
    if (task === 'haul') {
      this.deliverHaul(e, city);
      this.restInPlace(e, '', 0.15, 0.45);
      return;
    }
    if (task === 'explore') {
      if (city.official && Math.hypot(e.x - (city.cx + 0.5), e.y - (city.cy + 0.5)) > 9) {
        // scouted far lands help the settlement decide on a new colony site
        city.nextSettle = Math.max(this.w.tick, city.nextSettle - 30);
        this.game.fx?.burstAt(e.x, e.y, 'spark', 0.35);
      }
      this.restInPlace(e, 'explore', 1.2, 2.4);
      return;
    }
    switch (task) {
      case 'chop':
        e.state = 'work';
        e.timer = 2.6 + Math.random() * 1.6;
        e.fxT = 0.05;
        break;
      case 'mine':
        e.state = 'work';
        e.timer = 3.0 + Math.random() * 1.6;
        e.fxT = 0.05;
        break;
      case 'farm':
        e.state = 'work';
        e.timer = 2.8 + Math.random() * 1.6;
        e.fxT = 0.05;
        break;
      case 'build':
        e.state = 'work';
        e.timer = 2.4 + Math.random() * 1.6;
        e.fxT = 0.05;
        break;
      case 'berries':
        e.state = 'work';
        e.timer = 2.2 + Math.random() * 1.0;
        e.fxT = 0.05;
        break;
      case 'fish':
        e.state = 'work';
        e.timer = 2.6 + Math.random() * 1.4;
        e.fxT = 0.05;
        break;
      case 'water':
        e.state = 'work';
        e.timer = 1.6 + Math.random() * 0.8;
        e.fxT = 0.05;
        break;
      case 'trade':
        e.state = 'work';
        e.timer = 3.0 + Math.random() * 2.0;
        e.fxT = 0.05;
        break;
      case 'mill':
      case 'bake':
      case 'saw':
      case 'smelt':
      case 'smith':
      case 'repair':
      case 'teach':
      case 'heal':
        e.state = 'work';
        e.timer = 2.6 + Math.random() * 1.6;
        e.fxT = 0.05;
        break;
      case 'sail':
        e.state = 'work';
        e.timer = 3.2 + Math.random() * 2.0;
        e.fxT = 0.05;
        break;
      case 'social': {
        e.state = 'talk';
        e.timer = 1.6 + Math.random() * 1.8;
        const p = this.byId.get(e.targetId);
        if (p && p.alive) e.dir = Math.atan2(p.x - e.x, p.y - e.y);
        break;
      }
      case 'play':
        this.restInPlace(e, 'play', 0.2, 0.7);
        break;
      case 'home':
        this.restInPlace(e, 'home', 4, 8);
        break;
      default:
        this.restInPlace(e, task, 0.6, 2.0);
        break;
    }
  }

  private updateVillager(e: Entity, tick: number, dt: number, civ: Civ): void {
    const city = this.game.civs.getCity(e.cityId);
    if (!city) {
      this.restInPlace(e, '', 2, 4);
      return;
    }
    const def = SPECIES[civ.race];
    const child = e.age < CHILD_AGE;
    if (!child && !e.adult && e.age >= TEEN_AGE) {
      e.adult = true;
      e.think = 0;
      lifeEvent(e, this.w.day, 'Достиг(ла) совершеннолетия');
    }
    if (child) {
      const s = def.scale * (0.68 + 0.32 * Math.min(1, e.age / CHILD_AGE));
      if (e.scale < s) e.scale = s;
    } else if (e.scale !== def.scale) {
      e.scale = def.scale;
    }
    const task = (e.task || '') as TaskKind;

    if (e.think-- <= 0) {
      e.think = 8 + ((e.id * 5) % 8);
      const threat = this.findVillagerThreat(e, civ);
      if (threat) {
        const fp = this.fleePoint(e, threat.x, threat.y, 8.5);
        e.tx = fp.x;
        e.ty = fp.y;
        e.state = 'flee';
        e.timer = 2.8 + Math.random() * 0.9;
        e.task = '';
        e.targetCell = -1;
        e.targetId = 0;
        e.stuckT = 0;
        e.bestDist = 999;
        e.hasWork = false;
        e.moving = true;
        e.think = 6;
        return;
      }
    }

    if (e.state === 'flee') {
      e.timer -= dt;
      this.moveTowards(e, e.tx, e.ty, dt, 1.5);
      if (e.timer <= 0) this.restInPlace(e, '', 0.3, 0.9);
      return;
    }

    if (e.state === 'idle' || e.state === 'talk') {
      if (e.timer > 0) {
        e.timer -= dt;
        e.moving = false;
        if (e.state === 'talk' && e.targetId) {
          const p = this.byId.get(e.targetId);
          if (p && p.alive) e.dir = Math.atan2(p.x - e.x, p.y - e.y);
        }
        return;
      }
      if (child) this.planChild(e, city);
      else this.planVillager(e, city, civ);
      return;
    }

    if (e.state === 'work') {
      e.moving = false;
      e.timer -= dt;
      this.workFx(e, task, dt);
      if (e.timer > 0) return;
      this.finishWork(e, city, civ, tick);
      return;
    }

    // hunter pursues a live animal instead of a fixed point
    if (task === 'hunt') {
      e.timer -= dt;
      const prey = this.byId.get(e.targetId);
      if (!prey || !prey.alive || prey.kind !== 'animal' || e.timer <= 0) {
        this.restInPlace(e, '', 0.3, 0.8);
        return;
      }
      const d = Math.hypot(prey.x - e.x, prey.y - e.y);
      if (d < 1.1) {
        e.state = 'work';
        e.tx = prey.x;
        e.ty = prey.y;
        e.timer = 1.2 + Math.random() * 0.7;
        e.fxT = 0.05;
        e.moving = false;
        return;
      }
      this.moveTowards(e, prey.x, prey.y, dt, 1.12);
      return;
    }

    // walk / run / deliver: hold one destination until arrival, bail out only when truly stuck
    const mult = e.state === 'deliver' ? 1.02 : e.state === 'run' ? 1.3 : task === 'stroll' || task === 'home' ? 0.9 : 0.95;
    const arrived = this.followTravel(e, dt, mult);
    if (arrived) {
      this.onArrive(e, city, civ);
      return;
    }
    const dNow = this.travelMetric(e);
    if (dNow < (e.bestDist ?? 999) - 0.25) {
      e.bestDist = dNow;
      e.stuckT = 0;
    } else {
      e.stuckT = (e.stuckT || 0) + dt;
      if (e.stuckT > 3.5) {
        if (e.state === 'deliver' && task === 'haul') this.returnHaul(e, city);
        else if (e.state === 'deliver') this.depositCarry(e, city, civ);
        this.restInPlace(e, '', 0.2, 0.6);
      }
    }
  }

  // ---------------- nomads (no settlement yet) ----------------
  private updateNomad(e: Entity, tick: number, dt: number): void {
    const task = (e.task || '') as TaskKind;
    if (e.think-- <= 0) {
      e.think = 10 + ((e.id * 5) % 8);
      let bear: Entity | null = null;
      let bd = VILLAGER_BEAST_SENSE;
      this.forEachInRadius(e.x, e.y, VILLAGER_BEAST_SENSE, (o, d) => {
        if (o.alive && o.kind === 'animal' && o.species === 'bear' && d < bd) {
          bd = d;
          bear = o;
        }
      });
      if (bear) {
        const b = bear as Entity;
        const fp = this.fleePoint(e, b.x, b.y, 8.5);
        e.tx = fp.x;
        e.ty = fp.y;
        e.state = 'flee';
        e.timer = 2.8 + Math.random() * 0.9;
        e.task = '';
        e.targetCell = -1;
        e.targetId = 0;
        e.stuckT = 0;
        e.bestDist = 999;
        e.hasWork = false;
        e.moving = true;
        e.think = 6;
        return;
      }
      if (e.state !== 'flee' && e.state !== 'work' && this.game.civs.tryFoundFromNomads(e)) return;
    }

    if (e.state === 'flee') {
      e.timer -= dt;
      this.moveTowards(e, e.tx, e.ty, dt, 1.5);
      if (e.timer <= 0) this.restInPlace(e, '', 0.3, 0.9);
      return;
    }

    if (e.state === 'idle' || e.state === 'talk') {
      if (e.timer > 0) {
        e.timer -= dt;
        e.moving = false;
        if (e.state === 'talk' && e.targetId) {
          const p = this.byId.get(e.targetId);
          if (p && p.alive) e.dir = Math.atan2(p.x - e.x, p.y - e.y);
        }
        return;
      }
      this.planNomad(e);
      return;
    }

    if (e.state === 'work') {
      e.moving = false;
      e.timer -= dt;
      this.workFx(e, task, dt);
      if (e.timer > 0) return;
      this.finishNomadWork(e, task);
      return;
    }

    const arrived = this.followTravel(e, dt, e.state === 'run' ? 1.05 : 0.8);
    if (arrived) {
      e.moving = false;
      e.stuckT = 0;
      e.bestDist = 999;
      e.hasWork = false;
      if (task === 'chop' || task === 'berries') {
        e.state = 'work';
        e.timer = 2.2 + Math.random() * 1.4;
        e.fxT = 0.05;
      } else if (task === 'social') {
        e.state = 'talk';
        e.timer = 1.2 + Math.random() * 1.4;
        const p = this.byId.get(e.targetId);
        if (p && p.alive) e.dir = Math.atan2(p.x - e.x, p.y - e.y);
      } else {
        this.restInPlace(e, '', 1.0 + Math.random() * 1.4, 2.2 + Math.random() * 1.8);
      }
      return;
    }
    const dNow = this.travelMetric(e);
    if (dNow < (e.bestDist ?? 999) - 0.25) {
      e.bestDist = dNow;
      e.stuckT = 0;
    } else {
      e.stuckT = (e.stuckT || 0) + dt;
      if (e.stuckT > 3.5) this.restInPlace(e, '', 0.2, 0.6);
    }
    void tick;
  }

  private planNomad(e: Entity): void {
    const w = this.w;
    const S = w.size;
    const night = w.timeOfDay < 0.23 || w.timeOfDay > 0.8;
    if (night && Math.random() < 0.85) {
      this.restInPlace(e, '', 4, 8);
      return;
    }
    // companions of the same race keep together
    let sx = 0;
    let sy = 0;
    let n = 0;
    this.forEachInRadius(e.x, e.y, 13, (o) => {
      if (o.alive && o.kind === 'villager' && o.civId < 0 && o.species === e.species) {
        sx += o.x;
        sy += o.y;
        n++;
      }
    });
    const roll = Math.random();
    // gather firewood on the way
    if (roll < 0.3 && (e.invWood || 0) < 4) {
      const cell = this.findCellNear(e.x, e.y, 4, (i) => {
        if (!this.passCell(i)) return false;
        const list = w.treesByCell[i];
        if (!list) return false;
        for (let k = 0; k < list.length; k++) if (EntitySystem.isWoodTree(list[k].kind)) return true;
        return false;
      });
      if (cell >= 0) {
        const fxX = (cell % S) + 0.5;
        const fxY = ((cell / S) | 0) + 0.5;
        const p = this.standPoint(fxX, fxY, e.x, e.y, 0.72) || this.standPoint(fxX, fxY, e.x, e.y, 0.9);
        if (p) {
          this.beginTravel(e, p.x, p.y, 'walk', 'chop', cell);
          return;
        }
      }
    }
    // forage berries
    if (roll < 0.48 && (e.invFood || 0) < 5) {
      const cell = this.findCellNear(e.x, e.y, 5, (i) => {
        if (!this.passCell(i)) return false;
        const list = w.treesByCell[i];
        if (!list) return false;
        for (let k = 0; k < list.length; k++) if (list[k].kind === TreeKind.Bush) return true;
        return false;
      });
      if (cell >= 0) {
        const fxX = (cell % S) + 0.5;
        const fxY = ((cell / S) | 0) + 0.5;
        const p = this.standPoint(fxX, fxY, e.x, e.y, 0.72);
        if (p) {
          this.beginTravel(e, p.x, p.y, 'walk', 'berries', cell);
          return;
        }
      }
    }
    // talk to a companion
    if (roll < 0.6 && n > 1) {
      let mate: Entity | null = null;
      this.forEachInRadius(e.x, e.y, 7, (o) => {
        if (mate || o.id === e.id || !o.alive) return;
        if (o.kind !== 'villager' || o.civId >= 0 || o.species !== e.species || o.state === 'flee') return;
        if (Math.random() < 0.5) mate = o;
      });
      const m = mate as Entity | null;
      if (m) {
        const ang = Math.random() * Math.PI * 2;
        const px = m.x + Math.cos(ang) * 0.9;
        const py = m.y + Math.sin(ang) * 0.9;
        if (this.passableAt(px, py)) {
          this.beginTravel(e, px, py, 'walk', 'social', -1);
          e.targetId = m.id;
          return;
        }
      }
    }
    // wander around the group centroid
    const bx = n > 1 ? sx / n : e.x;
    const by = n > 1 ? sy / n : e.y;
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = n > 1 ? 1.5 + Math.random() * 4 : 3 + Math.random() * 5;
      const px = clamp(bx + Math.cos(a) * r, 1.5, S - 1.5);
      const py = clamp(by + Math.sin(a) * r, 1.5, S - 1.5);
      if (this.passableAt(px, py)) {
        const cell = clamp(Math.floor(py), 0, S - 1) * S + clamp(Math.floor(px), 0, S - 1);
        this.beginTravel(e, px, py, k < 2 && Math.random() < 0.4 ? 'run' : 'walk', '', cell);
        return;
      }
    }
    this.restInPlace(e, '', 0.8, 1.8);
  }

  private finishNomadWork(e: Entity, task: TaskKind): void {
    const w = this.w;
    const S = w.size;
    e.fxT = 0;
    if (task === 'chop') {
      if (e.targetCell >= 0 && this.fellWoodTree(e.targetCell, w.tick, e)) {
        this.game.fx?.burstAt((e.targetCell % S) + 0.5, ((e.targetCell / S) | 0) + 0.5, 'debris', 0.55);
        e.invWood = Math.min(6, (e.invWood || 0) + 1);
      }
    } else if (task === 'berries') {
      this.game.fx?.burstAt(e.x, e.y, 'spark', 0.25);
      e.invFood = Math.min(6, (e.invFood || 0) + 1.2);
    }
    this.restInPlace(e, '', 0.3, 0.8);
  }

  private updateSoldier(e: Entity, tick: number, dt: number, civ: Civ): void {
    const game = this.game;
    const S = this.w.size;
    let bear: Entity | null = null;
    let bearD = 2.6;
    this.forEachInRadius(e.x, e.y, 2.6, (o, d) => {
      if (o.alive && o.kind === 'animal' && o.species === 'bear' && d < bearD) {
        bearD = d;
        bear = o;
      }
    });
    if (bear) {
      const b = bear as Entity;
      e.dir = Math.atan2(b.x - e.x, b.y - e.y);
      e.moving = false;
      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        e.attackCd = 0.65 + Math.random() * 0.1;
        b.hp -= 15 + Math.random() * 12;
        game.fx?.burstAt(b.x, b.y, 'spark', 0.5);
        if (b.hp <= 0) {
          this.killEntity(b, 'battle');
          e.think = 0;
        }
      }
      return;
    }
    // stationed garrison: hold the post and defend the settlement
    if (typeof e.garrisonIdx === 'number' && e.garrisonIdx >= 0) {
      const gcity = game.civs.getCity(e.cityId);
      const gb = gcity && gcity.buildings[e.garrisonIdx];
      if (!gcity || !gb || !gb.built) {
        e.garrisonIdx = -1;
      } else {
        this.updateGarrison(e, tick, dt, civ, gcity, gb);
        return;
      }
    }
    const plan = game.civs.getArmyOrder(civ);
    if (!plan) {
      e.state = 'idle';
      e.path = null;
      if (e.timer <= 0) {
        const city = game.civs.getCity(e.cityId);
        if (city) {
          const a = Math.random() * Math.PI * 2;
          const r = 1.5 + Math.random() * 4;
          const px = city.cx + 0.5 + Math.cos(a) * r;
          const py = city.cy + 0.5 + Math.sin(a) * r;
          if (this.passableAt(px, py)) {
            e.tx = px;
            e.ty = py;
          }
        }
        e.timer = 3 + Math.random() * 5;
      } else {
        e.timer -= dt;
      }
      if (e.moving || Math.hypot(e.tx - e.x, e.ty - e.y) > 0.2) this.moveTowards(e, e.tx, e.ty, dt, 0.55);
      return;
    }
    const tcity = game.civs.getCity(plan.targetCity);
    if (!tcity || tcity.civId === civ.id) return;
    const tcx = tcity.cx + 0.5;
    const tcy = tcity.cy + 0.5;
    const dCity = Math.hypot(tcx - e.x, tcy - e.y);

    if (e.path !== plan.path) {
      e.path = plan.path;
      // start near the closest waypoint
      e.pathI = 0;
    }
    e.orderTick = plan.tick;

    // march along the path
    if (e.state !== 'assault') {
      if (plan.path && plan.path.length) {
        const path = plan.path;
        let pi = e.pathI;
        if (pi >= path.length) pi = path.length - 1;
        // advance while near waypoint; if too far from current waypoint, search nearest in a window
        let wx = (path[pi] % S) + 0.5;
        let wy = ((path[pi] / S) | 0) + 0.5;
        if (Math.hypot(e.x - wx, e.y - wy) > 3.5) {
          let best = pi;
          let bestD = Infinity;
          const lim = Math.min(path.length, pi + 16);
          for (let k = pi; k < lim; k++) {
            const d = Math.hypot(e.x - ((path[k] % S) + 0.5), e.y - (((path[k] / S) | 0) + 0.5));
            if (d < bestD) { bestD = d; best = k; }
          }
          pi = best;
          e.pathI = pi;
          wx = (path[pi] % S) + 0.5;
          wy = ((path[pi] / S) | 0) + 0.5;
        }
        while (Math.hypot(e.x - wx, e.y - wy) < 0.55 && pi < path.length - 1) {
          pi++;
          e.pathI = pi;
          wx = (path[pi] % S) + 0.5;
          wy = ((path[pi] / S) | 0) + 0.5;
        }
        if (dCity < 3.2) {
          e.state = 'assault';
        } else if (pi === path.length - 1 && Math.hypot(e.x - wx, e.y - wy) < 0.7 && dCity > 4) {
          // reached end but city still far: go straight
          this.moveTowards(e, tcx, tcy, dt, 1.1);
        } else {
          e.state = 'march';
          e.tx = wx;
          e.ty = wy;
          this.moveTowards(e, wx, wy, dt, 1.08);
        }
      } else {
        e.state = 'assault';
      }
    }

    if (e.state === 'assault' || dCity < 3.4) {
      e.state = 'assault';
      e.tx = tcx;
      e.ty = tcy;
      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        e.attackCd = 0.55 + Math.random() * 0.18;
        let target: Entity | null = null;
        let bestD = 2.8;
        this.forEachInRadius(e.x, e.y, 2.8, (o, d) => {
          if (o !== e && o.alive && o.kind === 'soldier' && game.civs.atWar(civ.id, o.civId) && d < bestD) {
            bestD = d;
            target = o;
          }
        });
        if (target) {
          const t = target as Entity;
          e.dir = Math.atan2(t.x - e.x, t.y - e.y);
          const dmg = 14 + Math.random() * 13;
          t.hp -= dmg;
          game.fx?.burstAt(t.x, t.y, 'spark', 0.55);
          if (t.hp <= 0) {
            game.civs.notifyKill(civ, t);
            this.killEntity(t, 'battle');
          } else {
            // knockback duel
            const back = 0.25;
            const dd = Math.max(0.1, Math.hypot(t.x - e.x, t.y - e.y));
            const nx = t.x + ((t.x - e.x) / dd) * back;
            const ny = t.y + ((t.y - e.y) / dd) * back;
            if (this.passableAt(nx, ny)) {
              t.x = nx;
              t.y = ny;
            }
          }
        } else if (tcity.civId !== civ.id) {
          const dc = Math.hypot(tcx - e.x, tcy - e.y);
          if (dc < 4.6) {
            game.civs.damageCity(tcity, 6 + Math.random() * 4, civ);
            const a = Math.random() * Math.PI * 2;
            game.fx?.burstAt(tcx + Math.cos(a) * 1.2, tcy + Math.sin(a) * 1.2, 'spark', 0.6);
          } else {
            this.moveTowards(e, tcx, tcy, dt, 1.05);
          }
        }
      }
      if (dCity > 1.4 && e.attackCd > 0.3) {
        this.moveTowards(e, tcx, tcy, dt, 0.45);
      }
    }
  }

  /** garrison soldier: stays at the tower / fortress / barracks and defends the settlement with ranged attacks */
  private updateGarrison(e: Entity, tick: number, dt: number, civ: Civ, city: City, b: Building): void {
    const game = this.game;
    const bx = city.cx + 0.5 + b.ox;
    const by = city.cy + 0.5 + b.oz;
    const range = b.type === 'fortress' ? 9.5 : b.type === 'tower' ? 8 : 5.5;
    let target: Entity | null = null;
    let bestD = range;
    this.forEachInRadius(bx, by, range, (o, d) => {
      if (o !== e && o.alive && o.kind === 'soldier' && game.civs.atWar(civ.id, o.civId) && d < bestD) {
        bestD = d;
        target = o;
      }
    });
    const a = (e.id * 2.399) % (Math.PI * 2);
    const pr = b.type === 'fortress' ? 1.5 : 1.15;
    const px = bx + Math.cos(a) * pr;
    const py = by + Math.sin(a) * pr;
    if (target) {
      const t = target as Entity;
      e.state = 'idle';
      e.moving = false;
      e.path = null;
      e.dir = Math.atan2(t.x - e.x, t.y - e.y);
      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        e.attackCd = (b.type === 'tower' ? 0.85 : b.type === 'fortress' ? 0.75 : 0.65) + Math.random() * 0.2;
        const dmg = b.type === 'fortress' ? 12 + Math.random() * 9 : b.type === 'tower' ? 10 + Math.random() * 8 : 11 + Math.random() * 9;
        t.hp -= dmg;
        game.fx?.burstAt(t.x, t.y, 'spark', 0.5);
        game.fx?.burstAt(e.x, e.y, 'steam', 0.22);
        if (t.hp <= 0) {
          game.civs.notifyKill(civ, t);
          this.killEntity(t, 'battle');
        }
      }
      return;
    }
    e.attackCd = Math.min(0, e.attackCd);
    const dPost = Math.hypot(px - e.x, py - e.y);
    if (dPost > 0.35 && this.passableAt(px, py)) {
      e.state = 'idle';
      e.tx = px;
      e.ty = py;
      this.moveTowards(e, px, py, dt, 0.8);
    } else {
      e.moving = false;
      e.state = 'idle';
      e.dir = Math.atan2(e.x - bx, e.y - by);
    }
  }

  // ---------------- population upkeep ----------------
  private maintainPopulation(tick: number): void {
    const w = this.w;
    const target = QUALITY[this.game.quality].animalTarget;
    for (const sp of ANIMAL_ORDER) {
      const want = Math.round(target * ANIMAL_WEIGHTS[sp]);
      const have = this.counts[sp] || 0;
      if (have < want) {
        // find existing member
        let parent: Entity | null = null;
        const list = this.entities;
        const start = (Math.random() * list.length) | 0;
        for (let k = 0; k < list.length; k++) {
          const e = list[(start + k) % list.length];
          if (e.kind === 'animal' && e.species === sp && e.age > 25) {
            parent = e;
            break;
          }
        }
        if (parent) {
          if (have < 2 || Math.random() < 0.45) {
            const a = Math.random() * Math.PI * 2;
            const px = parent.x + Math.cos(a) * (0.8 + Math.random() * 1.2);
            const py = parent.y + Math.sin(a) * (0.8 + Math.random() * 1.2);
            if (this.passableAt(px, py)) {
              const baby = this.spawnEntity(sp, px, py, 'animal', { age: 0, scale: SPECIES[sp].scale * 0.5, hunger: 20 });
              if (baby) baby.think = 20;
            }
          }
        } else if (have === 0) {
          const cell = this.findHabitatCell(sp);
          if (cell >= 0) {
            const cx = (cell % w.size) + 0.5;
            const cy = ((cell / w.size) | 0) + 0.5;
            this.spawnCluster(sp, cx, cy, Math.min(4, want));
          }
        }
      }
    }
    // old age for civ units & animals (rare)
    if (this.entities.length > 0) {
      for (let k = 0; k < 4; k++) {
        const e = this.entities[(Math.random() * this.entities.length) | 0];
        if (e.kind === 'animal') {
          if (e.age > 220 + (e.id % 60)) this.killEntity(e, 'oldage');
        } else if (e.kind === 'villager' || e.kind === 'soldier') {
          const race = e.species as RaceId;
          const lifeSec = RACES[race].lifespanDays * 24;
          if (e.age > lifeSec) this.killEntity(e, 'oldage');
        }
      }
    }
    // slow regrowth of felled trees
    for (let k = 0; k < 3; k++) {
      const x = 2 + ((Math.random() * (w.size - 4)) | 0);
      const y = 2 + ((Math.random() * (w.size - 4)) | 0);
      const i = y * w.size + x;
      const b = w.biome[i] as Biome;
      if (b !== Biome.Forest && b !== Biome.Jungle && b !== Biome.Swamp && b !== Biome.Grass) continue;
      if (w.countTrees(i) >= 2) continue;
      if (b === Biome.Grass && w.countTrees(i) === 0) continue;
      growTree(w, i, Math.random);
      break;
    }
    void tick;
  }

  // ---------------- main update ----------------
  update(tick: number): void {
    this.rebuildHash();
    const list = this.entities;
    for (let s = list.length - 1; s >= 0; s--) {
      const e = list[s];
      if (!e || !e.alive) continue;
      this.updateEntity(e, tick, DT);
    }
    this.hashDirty = true;
    if (tick % 90 === 0) this.maintainPopulation(tick);
  }

  private updateEntity(e: Entity, tick: number, dt: number): void {
    const w = this.w;
    e.age += dt;
    const cx = clamp(Math.floor(e.x), 0, w.size - 1);
    const cy = clamp(Math.floor(e.y), 0, w.size - 1);
    const ci = cy * w.size + cx;
    const fire = w.fire[ci];
    const lava = w.lava[ci];

    if (lava > 0.28) {
      e.hp -= 110 * dt;
      if (e.hp <= 0) {
        this.killEntity(e, 'lava');
        return;
      }
      e.state = 'flee';
      e.timer = 2;
      if (tick % 12 === 0) {
        const a = Math.random() * Math.PI * 2;
        e.tx = e.x + Math.cos(a) * 8;
        e.ty = e.y + Math.sin(a) * 8;
      }
    } else if (fire > 0.25) {
      e.hp -= 30 * dt;
      if (e.hp <= 0) {
        this.killEntity(e, 'fire');
        return;
      }
      if (e.state !== 'flee') {
        e.state = 'flee';
        e.timer = 2.5;
        const a = Math.atan2(e.y - (cy + 0.5), e.x - (cx + 0.5)) + (Math.random() - 0.5);
        e.tx = e.x + Math.cos(a) * 8;
        e.ty = e.y + Math.sin(a) * 8;
        e.think = 12;
      }
    }

    if (w.isWater(ci)) {
      e.hp -= 22 * dt;
      if (e.hp <= 0) {
        this.killEntity(e, 'water');
        return;
      }
      if (tick % 12 === 0) {
        const land = this.findNearestPassable(e.x, e.y, 7);
        if (land >= 0) {
          e.tx = (land % w.size) + 0.5;
          e.ty = ((land / w.size) | 0) + 0.5;
        }
      }
      this.moveTowards(e, e.tx, e.ty, dt, 1.25);
      return;
    }

    if (e.kind === 'animal') this.updateAnimal(e, tick, dt);
    else this.updateUnit(e, tick, dt);
  }
}
