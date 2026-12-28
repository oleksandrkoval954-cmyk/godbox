import {
  ANIMAL_ORDER, Biome, CIV_PALETTE, QUALITY, RACES, RACE_ORDER, SEA_LEVEL, SPECIES, TICKS_PER_DAY, TILES, clamp, otherRaceRace,
  type RaceId,
} from '../core/constants';
import { hashString, mulberry32 } from '../core/noise';
import type {
  Building, BuildingType, City, CityStats, Civ, CivInfo, EventType, Relation, WarPlan,
} from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { hexToLinear, recomputeColor } from '../world/BiomeSystem';
import type { World } from '../world/World';
import { ANIMAL_WEIGHTS } from './EntitySystem';
import { randCityName, randCivName, randRuler } from './names';

const BUILD_COST: Record<BuildingType, { wood: number; stone: number; gold: number }> = {
  townhall: { wood: 0, stone: 0, gold: 0 },
  house: { wood: 5, stone: 2, gold: 0 },
  farm: { wood: 4, stone: 0, gold: 0 },
  barracks: { wood: 10, stone: 6, gold: 8 },
  tower: { wood: 4, stone: 10, gold: 4 },
  temple: { wood: 8, stone: 8, gold: 12 },
  mine: { wood: 8, stone: 4, gold: 6 },
  dock: { wood: 8, stone: 2, gold: 4 },
};

function emptyStats(): CityStats {
  return { cells: 0, grass: 0, forest: 0, swamp: 0, mountain: 0, water: 0, desert: 0, snow: 0, savanna: 0, jungle: 0, houses: 0, farms: 0, barracks: 0, temples: 0 };
}

export interface SpawnPeopleResult {
  ok: boolean;
  msg: string;
}

export class CivSystem {
  civs: Civ[] = [];
  cities: City[] = [];
  civById = new Map<number, Civ>();
  cityById = new Map<number, City>();
  nextCivId = 1;
  nextCityId = 1;
  builderCount = new Map<number, number>();
  private usedColors = new Set<string>();
  private rng: () => number = Math.random;

  // land connectivity cache
  private compVer = -1;
  private comp = new Int32Array(TILES);
  private bfsBuf = new Int32Array(TILES);
  private visitBuf = new Int32Array(TILES);
  private visitVal = 0;
  private starveCooldown = 0;

  constructor(private game: GameEngine) {
    this.bfsBuf = new Int32Array(TILES);
    this.visitBuf = new Int32Array(TILES);
  }

  get w(): World {
    return this.game.world;
  }

  reset(): void {
    this.civs = [];
    this.cities = [];
    this.civById.clear();
    this.cityById.clear();
    this.nextCivId = 1;
    this.nextCityId = 1;
    this.builderCount.clear();
    this.usedColors.clear();
    this.compVer = -1;
    this.visitBuf.fill(0);
    this.visitVal = 0;
    this.rng = mulberry32(hashString(this.w.seed + '|civs'));
    this.w.civColors = {};
    this.w.owner.fill(0);
  }

  rebuildMaps(): void {
    this.civById.clear();
    this.cityById.clear();
    this.usedColors.clear();
    for (const c of this.civs) {
      this.civById.set(c.id, c);
      this.usedColors.add(c.color);
      this.w.civColors[c.id] = hexToLinear(c.color);
      this.nextCivId = Math.max(this.nextCivId, c.id + 1);
    }
    for (const c of this.cities) {
      this.cityById.set(c.id, c);
      this.nextCityId = Math.max(this.nextCityId, c.id + 1);
    }
    // relink shared relation objects
    for (const a of this.civs) {
      for (const b of this.civs) {
        if (a.id >= b.id) continue;
        const ra = a.rel[b.id];
        const rb = b.rel[a.id];
        if (ra && rb) {
          a.rel[b.id] = ra;
          b.rel[a.id] = ra;
        } else if (ra) {
          b.rel[a.id] = ra;
        } else if (rb) {
          a.rel[b.id] = rb;
        }
      }
    }
    this.compVer = -1;
  }

  getCiv(id: number): Civ | undefined {
    return this.civById.get(id);
  }

  getCity(id: number): City | undefined {
    return this.cityById.get(id);
  }

  aliveCivs(): Civ[] {
    return this.civs.filter((c) => c.alive);
  }

  totalPop(): number {
    let n = 0;
    for (const c of this.cities) n += c.pop;
    return n;
  }

  // ---------------- events ----------------
  private emit(civ: Civ, type: EventType, text: string, x?: number, y?: number): void {
    const ev = this.w.addEvent(type, text, { civIds: [civ.id], x, y, color: civ.color });
    civ.history.push(ev);
    if (civ.history.length > 80) civ.history.splice(0, civ.history.length - 80);
  }

  private emitMulti(civs: Civ[], type: EventType, text: string, x?: number, y?: number): void {
    const ids = civs.map((c) => c.id);
    const ev = this.w.addEvent(type, text, { civIds: ids, x, y, color: civs[0]?.color });
    for (const c of civs) {
      c.history.push(ev);
      if (c.history.length > 80) c.history.splice(0, c.history.length - 80);
    }
  }

  // ---------------- civ creation ----------------
  createCiv(race: RaceId, opts?: { name?: string; color?: string; aggression?: number }): Civ {
    this.rng = this.rng || Math.random;
    const rng = this.rng;
    const def = RACES[race];
    const usedNames = new Set(this.civs.map((c) => c.name));
    let name = opts?.name || '';
    for (let k = 0; k < 12 && !name; k++) {
      const n = randCivName(rng, race);
      if (!usedNames.has(n)) name = n;
    }
    if (!name) name = randCivName(rng, race);
    let color = opts?.color || '';
    if (!color) {
      if (!this.usedColors.has(def.color)) color = def.color;
      else color = CIV_PALETTE.find((c) => !this.usedColors.has(c)) || def.color;
    }
    this.usedColors.add(color);
    const ruler = randRuler(rng, race);
    const id = this.nextCivId++;
    const civ: Civ = {
      id,
      name,
      race,
      color,
      ruler: ruler.name,
      title: ruler.title,
      capital: -1,
      cities: [],
      pop: 0,
      soldiers: 0,
      gold: 35,
      wood: 20,
      stone: 12,
      food: 30,
      culture: 0,
      tech: 0,
      aggression: opts?.aggression ?? clamp(def.aggression + (rng() - 0.5) * 0.22, 0.05, 1),
      alive: true,
      foundedTick: this.w.tick,
      rel: {},
      history: [],
      warPlans: {},
      nextThink: this.w.tick + ((this.civs.length * 9) % 40),
      rulerAge: 20 + rng() * 20,
      peakPop: 0,
      peakCities: 0,
      kills: 0,
      losses: 0,
      nextRulerChange: this.w.tick + (30 + rng() * 45) * TICKS_PER_DAY,
    };
    for (const o of this.civs) {
      if (!o.alive) continue;
      const op = clamp(otherRaceRace(race, o.race) + (rng() - 0.5) * 14, -60, 60);
      const rel: Relation = { op, state: 'peace', until: 0, trade: false };
      civ.rel[o.id] = rel;
      o.rel[civ.id] = rel;
    }
    this.civs.push(civ);
    this.civById.set(id, civ);
    this.w.civColors[id] = hexToLinear(color);
    return civ;
  }

  // ---------------- city creation ----------------
  private claimTarget(city: City): number {
    return 4.0 + city.level * 1.25 + Math.min(3.5, Math.sqrt(Math.max(0, city.pop)) * 0.32) + Math.min(1.2, city.stats.cells * 0.006);
  }

  private placeBuildingSpot(city: City, minR: number, maxR: number): { ox: number; oz: number } {
    const w = this.w;
    for (let k = 0; k < 28; k++) {
      const a = this.rng() * Math.PI * 2;
      const r = minR + this.rng() * Math.max(0.1, maxR - minR);
      const ox = Math.cos(a) * r;
      const oz = Math.sin(a) * r;
      const tx = Math.floor(city.cx + 0.5 + ox);
      const ty = Math.floor(city.cy + 0.5 + oz);
      if (!w.inBounds(tx, ty)) continue;
      const i = ty * w.size + tx;
      if (!this.game.terrain.setPassableCheck(i)) continue;
      if (w.lava[i] > 0.05 || w.fire[i] > 0.2) continue;
      let clash = false;
      for (const b of city.buildings) {
        if (Math.hypot(b.ox - ox, b.oz - oz) < 0.82) {
          clash = true;
          break;
        }
      }
      if (clash) continue;
      return { ox, oz };
    }
    // fallback: spiral outward
    for (let r = 1; r < 8; r += 0.7) {
      const a = this.rng() * Math.PI * 2;
      const ox = Math.cos(a) * r;
      const oz = Math.sin(a) * r;
      let clash = false;
      for (const b of city.buildings) if (Math.hypot(b.ox - ox, b.oz - oz) < 0.7) clash = true;
      if (!clash) return { ox, oz };
    }
    return { ox: minR, oz: 0 };
  }

  foundCity(civ: Civ, cx: number, cy: number, opts?: { capital?: boolean; pop?: number; noSpawn?: boolean; silent?: boolean }): City | null {
    const w = this.w;
    const S = w.size;
    cx = clamp(Math.floor(cx), 1, S - 2);
    cy = clamp(Math.floor(cy), 1, S - 2);
    let ci = cy * S + cx;
    if (!this.game.terrain.setPassableCheck(ci)) {
      const alt = this.game.entities.findNearestPassable(cx + 0.5, cy + 0.5, 4);
      if (alt < 0) return null;
      ci = alt;
      cx = alt % S;
      cy = (alt / S) | 0;
    }
    const id = this.nextCityId++;
    const city: City = {
      id,
      civId: civ.id,
      name: randCityName(this.rng, civ.race),
      cx,
      cy,
      radius: 4,
      level: 1,
      pop: 0,
      food: 25,
      foodCap: 60,
      foodRate: 0,
      eatRate: 0,
      growthAcc: 0,
      happiness: 62,
      buildings: [],
      builtCount: 0,
      capital: false,
      foundedTick: w.tick,
      hp: 120,
      maxHp: 120,
      defense: 0,
      expandAcc: 0,
      buildTimer: 0,
      starving: 0,
      underSiege: 0,
      lastSiegeTick: -999,
      stats: emptyStats(),
      statsTick: -999,
      nextSettle: w.tick + 500,
      unhappyTicks: 0,
    };
    const addB = (type: BuildingType, ox: number, oz: number, built: boolean): void => {
      city.buildings.push({ type, ox, oz, rot: -(this.rng() - 0.5) * 0.5, progress: built ? 1 : 0, built, seed: this.rng() });
    };
    addB('townhall', 0, 0, true);
    if (opts?.capital === false) {
      addB('house', 1.4, 0.6, true);
      addB('farm', -1.5, 0.9, true);
    } else {
      addB('house', 1.4, 0.6, true);
      addB('house', -1.4, -0.7, true);
      addB('farm', -1.5, 1.1, true);
      addB('farm', 1.2, -1.6, true);
    }
    city.builtCount = city.buildings.length;
    this.cities.push(city);
    this.cityById.set(id, city);
    civ.cities.push(id);
    if (civ.capital < 0 || opts?.capital) {
      if (civ.capital >= 0) {
        const old = this.cityById.get(civ.capital);
        if (old) old.capital = false;
      }
      civ.capital = id;
      city.capital = true;
    }
    // initial territory
    for (let k = 0; k < 8; k++) this.claimPulse(city);
    this.recountCity(city);
    city.radius = this.claimTarget(city);
    const initialPop = opts?.pop ?? 7;
    if (!opts?.noSpawn) {
      for (let k = 0; k < initialPop; k++) {
        this.spawnVillager(civ, city);
      }
    }
    if (!opts?.silent) {
      if (city.capital) {
        this.emit(civ, 'founded', `Основано государство ${civ.name}. Столица — ${city.name}`, cx + 0.5, cy + 0.5);
      } else {
        this.emit(civ, 'city', `Основан город ${city.name} (${civ.name})`, cx + 0.5, cy + 0.5);
      }
    }
    return city;
  }

  spawnVillager(civ: Civ, city: City): boolean {
    const w = this.w;
    const S = w.size;
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.4 + Math.random() * 1.6;
      const px = city.cx + 0.5 + Math.cos(a) * r;
      const py = city.cy + 0.5 + Math.sin(a) * r;
      const ix = clamp(Math.floor(px), 0, S - 1);
      const iy = clamp(Math.floor(py), 0, S - 1);
      if (!this.game.terrain.setPassableCheck(iy * S + ix)) continue;
      const e = this.game.entities.spawnEntity(civ.race, px, py, 'villager', {
        civId: civ.id, cityId: city.id, role: 'villager',
      });
      if (e) {
        city.pop++;
        civ.pop++;
        return true;
      }
      return false;
    }
    return false;
  }

  // ---------------- territory ----------------
  private nearOtherCity(civId: number, x: number, y: number, others: { cx: number; cy: number; lim: number }[]): boolean {
    for (let k = 0; k < others.length; k++) {
      const o = others[k];
      if (Math.hypot(o.cx + 0.5 - (x + 0.5), o.cy + 0.5 - (y + 0.5)) < o.lim) return true;
    }
    return false;
  }

  private claimPulse(city: City): number {
    const w = this.w;
    const S = w.size;
    const tag = city.civId + 1;
    const rad = this.claimTarget(city);
    const sx = city.cx;
    const sy = city.cy;
    const others: { cx: number; cy: number; lim: number }[] = [];
    for (const c of this.cities) {
      if (c.civId === city.civId) continue;
      const d = Math.hypot(c.cx - sx, c.cy - sy);
      if (d < rad + 16) others.push({ cx: c.cx, cy: c.cy, lim: Math.min(rad, this.claimTarget(c) * 0.8) });
    }
    const q = this.bfsBuf;
    const vis = this.visitBuf;
    this.visitVal++;
    const vv = this.visitVal;
    let qh = 0;
    let qt = 0;
    const start = sy * S + sx;
    q[qt++] = start;
    vis[start] = vv;
    let claimed = 0;
    while (qh < qt && claimed < 14) {
      const cur = q[qh++];
      const cx = cur % S;
      const cy = (cur / S) | 0;
      const d = Math.hypot(cx - sx, cy - sy);
      if (d > rad) continue;
      const elev = w.elev[cur];
      const landOk = elev >= SEA_LEVEL || elev >= SEA_LEVEL - 0.045;
      if (!landOk) continue;
      const own = w.owner[cur];
      if (own === 0 && d >= 0.5 && !this.nearOtherCity(city.civId, cx, cy, others)) {
        w.owner[cur] = tag;
        recomputeColor(w, cur);
        w.markDirtyCell(cur);
        claimed++;
      } else if (own !== 0 && own !== tag && d > rad - 2) {
        continue;
      }
      if (cx > 0 && vis[cur - 1] !== vv) { vis[cur - 1] = vv; if (Math.hypot(cx - 1 - sx, cy - sy) <= rad) q[qt++] = cur - 1; }
      if (cx < S - 1 && vis[cur + 1] !== vv) { vis[cur + 1] = vv; if (Math.hypot(cx + 1 - sx, cy - sy) <= rad) q[qt++] = cur + 1; }
      if (cy > 0 && vis[cur - S] !== vv) { vis[cur - S] = vv; if (Math.hypot(cx - sx, cy - 1 - sy) <= rad) q[qt++] = cur - S; }
      if (cy < S - 1 && vis[cur + S] !== vv) { vis[cur + S] = vv; if (Math.hypot(cx - sx, cy + 1 - sy) <= rad) q[qt++] = cur + S; }
    }
    return claimed;
  }

  private repaintTerritory(civId: number, sx: number, sy: number, rad: number, fromOwnerTag?: number): void {
    const w = this.w;
    const S = w.size;
    const tag = civId + 1;
    const r = Math.ceil(rad);
    for (let dy = -r; dy <= r; dy++) {
      const y = sy + dy;
      if (y < 0 || y >= S) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = sx + dx;
        if (x < 0 || x >= S) continue;
        if (dx * dx + dy * dy > rad * rad) continue;
        const i = y * S + x;
        const own = w.owner[i];
        if (own === tag) continue;
        if (fromOwnerTag !== undefined ? own === fromOwnerTag : own === 0) {
          w.owner[i] = tag;
          recomputeColor(w, i);
          w.markDirtyCell(i);
        }
      }
    }
  }

  recountCity(city: City): void {
    const w = this.w;
    const S = w.size;
    const tag = city.civId + 1;
    const R = Math.ceil(this.claimTarget(city));
    const st = emptyStats();
    for (let dy = -R; dy <= R; dy++) {
      const y = city.cy + dy;
      if (y < 0 || y >= S) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = city.cx + dx;
        if (x < 0 || x >= S) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > R * R) continue;
        const i = y * S + x;
        if (d2 > 0.25 && w.owner[i] === tag) st.cells++;
        switch (w.biome[i] as Biome) {
          case Biome.Grass: st.grass++; break;
          case Biome.Forest: st.forest++; break;
          case Biome.Swamp: st.swamp++; break;
          case Biome.Mountain: st.mountain++; break;
          case Biome.Shallow: case Biome.Ocean: case Biome.DeepOcean: st.water++; break;
          case Biome.Desert: st.desert++; break;
          case Biome.Snow: st.snow++; break;
          case Biome.Savanna: st.savanna++; break;
          case Biome.Jungle: st.jungle++; break;
          default: break;
        }
      }
    }
    for (const b of city.buildings) {
      if (!b.built) continue;
      if (b.type === 'house') st.houses++;
      else if (b.type === 'farm') st.farms++;
      else if (b.type === 'barracks') st.barracks++;
      else if (b.type === 'temple') st.temples++;
    }
    city.stats = st;
    city.statsTick = w.tick;
    const towers = city.buildings.filter((b) => b.built && b.type === 'tower').length;
    city.defense = towers * 6 + st.barracks * 4;
    city.radius = this.claimTarget(city);
  }

  // ---------------- buildings ----------------
  private civAtWar(civ: Civ): boolean {
    for (const k in civ.rel) {
      if (civ.rel[k].state === 'war') {
        const o = this.civById.get(Number(k));
        if (o && o.alive) return true;
      }
    }
    return false;
  }

  private ensureCityBuildings(city: City, civ: Civ): void {
    const st = city.stats;
    let pending = 0;
    const count: Record<string, number> = {};
    for (const b of city.buildings) {
      count[b.type] = (count[b.type] || 0) + 1;
      if (!b.built) pending++;
    }
    if (pending > 0) return;
    const targets: [BuildingType, number][] = [
      ['house', Math.min(20, 1 + Math.floor(city.pop / 4.5) + (city.level - 1))],
      ['farm', Math.min(6, 1 + Math.floor(city.pop / 10) + (city.level - 1))],
      ['barracks', city.level >= 2 || this.civAtWar(civ) ? Math.min(2, city.level - 1) : 0],
      ['tower', city.level >= 2 ? Math.min(3, city.level - 1) : 0],
      ['temple', city.level >= 2 ? 1 : 0],
      ['mine', st.mountain > 4 || (civ.race === 'dwarf' && city.level >= 1) ? 1 : 0],
      ['dock', st.water > 6 ? 1 : 0],
    ];
    for (const [type, target] of targets) {
      if ((count[type] || 0) >= target) continue;
      const cost = BUILD_COST[type];
      if (civ.wood < cost.wood || civ.stone < cost.stone || civ.gold < cost.gold) continue;
      civ.wood -= cost.wood;
      civ.stone -= cost.stone;
      civ.gold -= cost.gold;
      const maxR = 2.0 + city.level * 0.8;
      const minR = type === 'farm' || type === 'dock' ? 1.6 : 1.15;
      const spot = this.placeBuildingSpot(city, minR, maxR);
      city.buildings.push({ type, ox: spot.ox, oz: spot.oz, rot: -(this.rng() - 0.5) * 0.45, progress: 0, built: false, seed: this.rng() });
      return;
    }
  }

  // ---------------- city tick ----------------
  private updateCity(city: City, tick: number): void {
    const w = this.w;
    const civ = this.civById.get(city.civId);
    if (!civ || !civ.alive) return;
    const dt = 0.5;

    if (tick - city.statsTick >= 10) this.recountCity(city);
    const st = city.stats;
    if (city.foodCap !== 40 + city.level * 30 + st.farms * 10) city.foodCap = 40 + city.level * 30 + st.farms * 10;

    // food
    const techMult = 1 + civ.tech * 0.03;
    const prod = (st.farms * 2.0 + st.grass * 0.16 + st.forest * 0.07 + st.jungle * 0.14 + st.swamp * 0.06 +
      st.water * 0.09 + st.savanna * 0.08 + st.mountain * 0.03 + st.desert * 0.01 + st.snow * 0.01 + 0.6 + city.level * 0.5) * techMult;
    const eat = city.pop * 0.24;
    city.foodRate = prod;
    city.eatRate = eat;
    city.food = clamp(city.food + (prod - eat) * dt, 0, city.foodCap);
    let starving = 0;
    if (prod < eat) starving = 1;
    if (city.food <= 0.3 && city.pop > 0) starving = 1;
    city.starving = city.starving + (starving ? dt * 0.25 : -dt * 0.25);
    city.starving = clamp(city.starving, 0, 1);
    if (city.starving > 0.85 && city.pop > 0 && this.starveCooldown <= 0) {
      // one villager dies of hunger
      const ents = this.game.entities.entities;
      for (let k = 0; k < ents.length; k++) {
        const e = ents[k];
        if (e.alive && e.kind === 'villager' && e.cityId === city.id) {
          this.game.entities.killEntity(e, 'starve');
          break;
        }
      }
      this.starveCooldown = 60;
      if (this.rng() < 0.25) this.emit(civ, 'starve', `В городе ${city.name} начался голод`, city.cx + 0.5, city.cy + 0.5);
    }

    // happiness
    const atWar = this.civAtWar(civ) ? 10 : 0;
    let ally = 0;
    let trade = 0;
    for (const k in civ.rel) {
      const r = civ.rel[k];
      if (r.state === 'alliance') ally++;
      if (r.trade) trade++;
    }
    const hTarget = clamp(62 + Math.min(18, civ.culture * 0.25) + city.level * 3 + Math.min(6, ally * 3) + Math.min(4, trade) - city.starving * 28 - atWar - city.underSiege * 20, 0, 100);
    city.happiness += (hTarget - city.happiness) * Math.min(1, dt * 0.12);

    // growth
    const capacity = 5 + st.houses * 5 + city.level * 4;
    if (prod > eat && city.food > 2 && city.pop < capacity) {
      city.growthAcc += (prod - eat) * dt * 0.22 * RACES[civ.race].growth * (0.6 + city.happiness / 160);
      const need = 6 + city.pop * 0.85;
      if (city.growthAcc >= need) {
        if (this.spawnVillager(civ, city)) city.growthAcc = 0;
        else city.growthAcc = need;
      }
    } else if (city.growthAcc > 0) {
      city.growthAcc = Math.max(0, city.growthAcc - dt * 0.05);
    }

    // level ups
    const lvl = city.pop >= 46 ? 4 : city.pop >= 30 ? 3 : city.pop >= 15 ? 2 : 1;
    if (lvl > city.level) {
      city.level = lvl;
      city.maxHp += 80;
      city.hp = Math.min(city.maxHp, city.hp + 60);
      this.emit(civ, 'city', `Город ${city.name} разросся (уровень ${lvl})`, city.cx + 0.5, city.cy + 0.5);
      this.game.fx?.ringAt(city.cx + 0.5, city.cy + 0.5, 4 + lvl, parseInt(civ.color.slice(1), 16), 0.9);
    }

    // expansion
    city.expandAcc++;
    if (city.expandAcc >= 4) {
      city.expandAcc = 0;
      this.claimPulse(city);
    }

    // buildings
    this.ensureCityBuildings(city, civ);
    for (const b of city.buildings) {
      if (b.built) continue;
      const builders = this.builderCount.get(city.id) || 0;
      b.progress += dt * (0.045 + builders * 0.04) * (1 + civ.tech * 0.02);
      if (b.progress >= 1) {
        b.progress = 1;
        b.built = true;
        city.builtCount++;
        const bx = city.cx + 0.5 + b.ox;
        const by = city.cy + 0.5 + b.oz;
        this.game.fx?.burstAt(bx, by, 'smoke', 0.5);
        this.game.fx?.burstAt(bx, by, 'spark', 0.45);
        this.recountCity(city);
      }
      break;
    }

    if (city.underSiege > 0 && tick - city.lastSiegeTick > 80) city.underSiege = 0;
  }

  // ---------------- jobs & army ----------------
  private assignJobs(city: City, civ: Civ): void {
    const ents = this.game.entities.entities;
    const villagers: import('../core/types').Entity[] = [];
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.alive && e.kind === 'villager' && e.cityId === city.id) villagers.push(e);
    }
    if (villagers.length === 0) {
      this.builderCount.set(city.id, 0);
      return;
    }
    const n = villagers.length;
    const unbuilt = city.buildings.some((b) => !b.built);
    const st = city.stats;
    const want: Record<string, number> = {
      builder: unbuilt ? Math.min(3, 1 + Math.floor(n / 10)) : 0,
      woodcutter: st.forest > 2 || st.jungle > 2 || st.grass > 6 ? Math.min(3, Math.max(1, Math.floor(n / 9))) : 0,
      miner: st.mountain > 3 ? Math.min(2, Math.floor(n / 12) + (civ.race === 'dwarf' ? 1 : 0)) : 0,
      farmer: Math.min(st.farms, Math.floor(n * 0.45)),
    };
    const cur: Record<string, number> = { builder: 0, woodcutter: 0, miner: 0, farmer: 0 };
    for (const e of villagers) if (e.role !== 'villager' && cur[e.role] !== undefined) cur[e.role]++;
    for (const e of villagers) {
      const role = e.role;
      if (role !== 'villager' && cur[role] !== undefined) {
        if (cur[role] <= want[role]) continue;
        cur[role]--;
      }
      // assign to a deficit
      let chosen = 'villager';
      for (const key of ['builder', 'woodcutter', 'miner', 'farmer']) {
        if (cur[key] < want[key]) {
          cur[key]++;
          chosen = key;
          break;
        }
      }
      if (e.role !== chosen) {
        e.role = chosen as import('../core/types').Role;
        e.hasWork = false;
        e.timer = 0;
        e.state = 'idle';
        e.task = '';
        e.targetCell = -1;
        e.carry = 0;
        e.stuckT = 0;
        e.bestDist = 999;
        e.targetId = 0;
      }
    }
    this.builderCount.set(city.id, cur.builder);
  }

  private manageArmy(civ: Civ): void {
    const ents = this.game.entities.entities;
    const order = this.getArmyOrder(civ);
    let barracks = 0;
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (c) barracks += c.stats.barracks;
    }
    const soldiers: import('../core/types').Entity[] = [];
    const villagers: import('../core/types').Entity[] = [];
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (!e.alive || e.civId !== civ.id) continue;
      if (e.kind === 'soldier') soldiers.push(e);
      else if (e.kind === 'villager') villagers.push(e);
    }
    civ.soldiers = soldiers.length;
    const desired = order
      ? Math.min(14 + barracks * 5, Math.floor(civ.pop * 0.42))
      : Math.min(6, 1 + barracks * 2);
    let deficit = desired - soldiers.length;
    const peaceCap = Math.floor(civ.pop * 0.2);
    if (deficit > 0 && civ.pop >= 6 && (order || soldiers.length < peaceCap)) {
      // convert villagers (prefer ones from cities with barracks / not builders)
      for (let k = villagers.length - 1; k >= 0 && deficit > 0; k--) {
        if (civ.gold < 6) break;
        const e = villagers[k];
        if (e.role === 'builder') continue;
        const city = this.cityById.get(e.cityId);
        if (city && city.pop <= 3) continue;
        e.kind = 'soldier';
        e.role = 'soldier';
        e.hp = Math.round(SPECIES[civ.race].hp * 1.15);
        e.maxHp = e.hp;
        e.scale = SPECIES[civ.race].scale * 1.08;
        e.path = null;
        e.pathI = 0;
        e.state = 'march';
        e.timer = 0;
        e.hasWork = false;
        e.task = '';
        e.targetCell = -1;
        e.carry = 0;
        e.stuckT = 0;
        e.bestDist = 999;
        e.targetId = 0;
        civ.gold -= 6;
        deficit--;
      }
    } else if (deficit < 0) {
      for (let k = soldiers.length - 1; k >= 0 && deficit < 0; k--) {
        const e = soldiers[k];
        e.kind = 'villager';
        e.role = 'villager';
        e.hp = e.maxHp = SPECIES[civ.race].hp;
        e.scale = SPECIES[civ.race].scale;
        e.path = null;
        e.state = 'idle';
        e.timer = 1 + Math.random() * 3;
        e.task = '';
        e.targetCell = -1;
        e.carry = 0;
        e.stuckT = 0;
        e.bestDist = 999;
        e.targetId = 0;
        deficit++;
      }
    }
    civ.soldiers = this.game.entities.countCivSoldiers(civ.id);
  }

  notifyKill(civ: Civ, victim: import('../core/types').Entity): void {
    civ.kills++;
    const other = this.civById.get(victim.civId);
    if (other) {
      other.losses++;
      const rel = civ.rel[other.id];
      if (rel) rel.op = clamp(rel.op - 2.5, -100, 100);
    }
  }

  // ---------------- diplomacy ----------------
  private declareWar(a: Civ, b: Civ, calledToArms = false): void {
    const rel = a.rel[b.id];
    if (!rel || rel.state === 'war') return;
    rel.state = 'war';
    rel.warStart = this.w.tick;
    rel.trade = false;
    a.warPlans[b.id] = { targetCity: -1, fromCity: -1, path: null, tick: -999, failed: false };
    a.nextThink = Math.min(a.nextThink, this.w.tick + 1);
    const cap = this.cityById.get(b.capital) || this.cityById.get(b.cities[0]);
    this.emitMulti([a, b], 'war', calledToArms
      ? `Союзник вступает в войну: ${a.name} против ${b.name}`
      : `Война объявлена: ${a.name} против ${b.name}!`, cap ? cap.cx + 0.5 : undefined, cap ? cap.cy + 0.5 : undefined);
    if (!calledToArms) {
      // call allies of a
      for (const c of this.civs) {
        if (!c.alive || c.id === a.id || c.id === b.id) continue;
        const rAc = a.rel[c.id];
        const rCb = c.rel[b.id];
        if (rAc && rCb && rAc.state === 'alliance' && rCb.state !== 'war' && rCb.state !== 'alliance' && this.rng() < 0.65) {
          this.declareWar(c, b, true);
        }
      }
    }
    // defensive allies of b join
    for (const c of this.civs) {
      if (!c.alive || c.id === a.id || c.id === b.id) continue;
      const rBc = b.rel[c.id];
      const rCa = c.rel[a.id];
      if (rBc && rCa && rBc.state === 'alliance' && rCa.state === 'peace' && this.rng() < 0.5) {
        this.declareWar(c, a, true);
      }
    }
  }

  private makePeace(a: Civ, b: Civ): void {
    const rel = a.rel[b.id];
    if (!rel || rel.state !== 'war') return;
    rel.state = 'truce';
    rel.until = this.w.tick + 300 + Math.floor(this.rng() * 360);
    rel.op = Math.max(rel.op, -28);
    delete a.warPlans[b.id];
    delete b.warPlans[a.id];
    // send soldiers home
    const ents = this.game.entities.entities;
    for (const e of ents) {
      if (e.alive && e.kind === 'soldier' && (e.civId === a.id || e.civId === b.id)) {
        e.path = null;
        e.state = 'idle';
        e.timer = 0;
      }
    }
    const cap = this.cityById.get(b.capital) || this.cityById.get(b.cities[0]);
    this.emitMulti([a, b], 'peace', `${a.name} и ${b.name} заключили мир`, cap ? cap.cx + 0.5 : undefined, cap ? cap.cy + 0.5 : undefined);
  }

  private formAlliance(a: Civ, b: Civ): void {
    const rel = a.rel[b.id];
    if (!rel || rel.state === 'war') return;
    rel.state = 'alliance';
    rel.op = Math.max(rel.op, 62);
    const cap = this.cityById.get(b.capital) || this.cityById.get(b.cities[0]);
    this.emitMulti([a, b], 'alliance', `${a.name} и ${b.name} заключили вечный союз`, cap ? cap.cx + 0.5 : undefined, cap ? cap.cy + 0.5 : undefined);
  }

  atWar(a: number, b: number): boolean {
    if (a === b) return false;
    const civ = this.civById.get(a);
    if (!civ) return false;
    const rel = civ.rel[b];
    return !!rel && rel.state === 'war';
  }

  private minCityDist(a: Civ, b: Civ): number {
    let best = Infinity;
    for (const ia of a.cities) {
      const ca = this.cityById.get(ia);
      if (!ca) continue;
      for (const ib of b.cities) {
        const cb = this.cityById.get(ib);
        if (!cb) continue;
        const d = Math.hypot(ca.cx - cb.cx, ca.cy - cb.cy);
        if (d < best) best = d;
      }
    }
    return best;
  }

  private ensureComponents(): void {
    if (this.compVer === this.w.terrainVersion) return;
    this.compVer = this.w.terrainVersion;
    const comp = this.comp;
    comp.fill(-1);
    const S = this.w.size;
    const terrain = this.game.terrain;
    const q = this.bfsBuf;
    let cc = 0;
    for (let s = 0; s < TILES; s++) {
      if (comp[s] !== -1) continue;
      if (!terrain.setPassableCheck(s)) {
        comp[s] = -2;
        continue;
      }
      let qh = 0;
      let qt = 0;
      q[qt++] = s;
      comp[s] = cc;
      while (qh < qt) {
        const cur = q[qh++];
        const cx = cur % S;
        const cy = (cur / S) | 0;
        if (cx > 0 && comp[cur - 1] === -1 && terrain.setPassableCheck(cur - 1)) { comp[cur - 1] = cc; q[qt++] = cur - 1; }
        if (cx < S - 1 && comp[cur + 1] === -1 && terrain.setPassableCheck(cur + 1)) { comp[cur + 1] = cc; q[qt++] = cur + 1; }
        if (cy > 0 && comp[cur - S] === -1 && terrain.setPassableCheck(cur - S)) { comp[cur - S] = cc; q[qt++] = cur - S; }
        if (cy < S - 1 && comp[cur + S] === -1 && terrain.setPassableCheck(cur + S)) { comp[cur + S] = cc; q[qt++] = cur + S; }
      }
      cc++;
    }
  }

  private canReachAnyCity(a: Civ, b: Civ): boolean {
    this.ensureComponents();
    const S = this.w.size;
    for (const ia of a.cities) {
      const ca = this.cityById.get(ia);
      if (!ca) continue;
      const ka = this.comp[ca.cy * S + ca.cx];
      if (ka < 0) continue;
      for (const ib of b.cities) {
        const cb = this.cityById.get(ib);
        if (!cb) continue;
        if (this.comp[cb.cy * S + cb.cx] === ka) return true;
      }
    }
    return false;
  }

  private diplomacy(civ: Civ, tick: number): void {
    for (const other of this.civs) {
      if (!other.alive || other.id === civ.id) continue;
      const rel = civ.rel[other.id];
      if (!rel) continue;
      if (tick < rel.until && rel.state === 'truce') continue;
      if (rel.state === 'truce' && tick >= rel.until) rel.state = 'peace';

      // drift
      const d = this.minCityDist(civ, other);
      if (d < 26) rel.op -= 0.6 * (1 - d / 34);
      if (rel.state === 'war') rel.op -= 0.8;
      else if (rel.state === 'alliance') rel.op += 0.7;
      else if (rel.state === 'truce') rel.op += 0.35;
      if (rel.trade) {
        rel.op += 0.45;
        civ.gold += 0.35;
      }
      rel.op = clamp(rel.op, -100, 100);

      // trade
      if (rel.state !== 'war' && !rel.trade && rel.op > 24 && this.rng() < 0.08) {
        rel.trade = true;
        this.emitMulti([civ, other], 'trade', `${civ.name} и ${other.name} заключили торговый договор`);
      } else if (rel.trade && rel.op < 8) {
        rel.trade = false;
      }
      // alliance
      if (rel.state === 'peace' && rel.op > 58 && this.rng() < 0.1) {
        this.formAlliance(civ, other);
      } else if (rel.state === 'alliance' && rel.op < 22) {
        rel.state = 'peace';
        this.emitMulti([civ, other], 'peace', `Союз ${civ.name} и ${other.name} распался`);
      }
      // war
      if (rel.state === 'peace' && rel.op < -30 && civ.pop >= 10 && civ.soldiers >= 3 && this.rng() < civ.aggression * 0.085) {
        let wars = 0;
        for (const k in civ.rel) if (civ.rel[k].state === 'war') wars++;
        if (wars < 2 && this.canReachAnyCity(civ, other) && this.canReachAnyCity(other, civ)) {
          this.declareWar(civ, other);
        }
      }
      // peace
      if (rel.state === 'war') {
        const dur = tick - (rel.warStart ?? tick);
        if (dur > 900) {
          const exhausted = civ.soldiers < 2 || civ.pop < 8 || other.soldiers < 2;
          if (this.rng() < (exhausted ? 0.35 : 0.1)) this.makePeace(civ, other);
        } else if (civ.soldiers === 0 && dur > 400 && this.rng() < 0.2) {
          this.makePeace(civ, other);
        }
      }
    }
  }

  // ---------------- war ----------------
  private warManagement(civ: Civ, tick: number): void {
    for (const key in civ.warPlans) {
      const enemyId = Number(key);
      const enemy = this.civById.get(enemyId);
      const rel = civ.rel[enemyId];
      if (!enemy || !enemy.alive || !rel || rel.state !== 'war') {
        delete civ.warPlans[enemyId];
        continue;
      }
      let plan: WarPlan | undefined = civ.warPlans[enemyId];
      const target = plan ? this.cityById.get(plan.targetCity) : undefined;
      const needPlan = !plan || plan.targetCity < 0 || tick - plan.tick > 300 || !target || target.civId !== enemyId;
      if (!needPlan) continue;
      // pick closest pair
      let bestFrom: City | null = null;
      let bestTarget: City | null = null;
      let bestD = Infinity;
      for (const ida of civ.cities) {
        const ca = this.cityById.get(ida);
        if (!ca) continue;
        for (const idb of enemy.cities) {
          const cb = this.cityById.get(idb);
          if (!cb) continue;
          const d = Math.hypot(ca.cx - cb.cx, ca.cy - cb.cy);
          if (d < bestD) {
            bestD = d;
            bestFrom = ca;
            bestTarget = cb;
          }
        }
      }
      if (!bestFrom || !bestTarget) continue;
      const path = this.game.entities.findPath(bestFrom.cx + 0.5, bestFrom.cy + 0.5, bestTarget.cx + 0.5, bestTarget.cy + 0.5);
      civ.warPlans[enemyId] = {
        targetCity: bestTarget.id,
        fromCity: bestFrom.id,
        path,
        tick,
        failed: !path,
      };
    }
  }

  getArmyOrder(civ: Civ): WarPlan | null {
    for (const key in civ.warPlans) {
      const plan = civ.warPlans[key];
      if (!plan || plan.failed || !plan.path || plan.targetCity < 0) continue;
      const tc = this.cityById.get(plan.targetCity);
      if (!tc || tc.civId === civ.id) continue;
      if (!this.atWar(civ.id, tc.civId)) continue;
      return plan;
    }
    return null;
  }

  damageCity(city: City, dmg: number, attacker: Civ): void {
    if (!attacker || !attacker.alive) return;
    const defender = this.civById.get(city.civId);
    if (!defender || defender.id === attacker.id) return;
    if (!this.atWar(attacker.id, defender.id)) {
      this.declareWar(attacker, defender);
    }
    const eff = dmg * (1 - Math.min(0.45, city.defense * 0.015));
    city.hp -= eff;
    city.lastSiegeTick = this.w.tick;
    city.underSiege = 1;
    if (city.hp <= 0) this.captureCity(city, attacker);
  }

  damageCityStructure(city: City, dmg: number, destroyCount: number): void {
    if (dmg <= 0 && destroyCount <= 0) return;
    city.hp = Math.max(1, city.hp - dmg);
    const built = city.buildings.filter((b) => b.built && b.type !== 'townhall');
    for (let k = 0; k < destroyCount && built.length > 0; k++) {
      const idx = Math.floor(Math.random() * built.length);
      const b = built.splice(idx, 1)[0];
      b.built = false;
      b.progress = 0;
      city.builtCount = Math.max(0, city.builtCount - 1);
      const bx = city.cx + 0.5 + b.ox;
      const by = city.cy + 0.5 + b.oz;
      this.game.fx?.burstAt(bx, by, 'explosion', 1.1);
      this.game.fx?.burstAt(bx, by, 'smoke', 1.3);
    }
  }

  private releaseOwner(civId: number): void {
    const w = this.w;
    const tag = civId + 1;
    for (let i = 0; i < TILES; i++) {
      if (w.owner[i] === tag) {
        w.owner[i] = 0;
        recomputeColor(w, i);
        w.markDirtyCell(i);
      }
    }
  }

  private captureCity(city: City, newCiv: Civ): void {
    const oldCiv = this.civById.get(city.civId);
    if (!oldCiv || oldCiv.id === newCiv.id) return;
    const wasCapital = city.capital;
    const oldPop = city.pop;
    oldCiv.cities = oldCiv.cities.filter((id) => id !== city.id);

    // territory repaint
    const rad = Math.max(5, this.claimTarget(city));
    this.repaintTerritory(newCiv.id, city.cx, city.cy, rad, oldCiv.id + 1);
    this.repaintTerritory(newCiv.id, city.cx, city.cy, 3.2, 0);

    // units
    const ents = this.game.entities.entities;
    let newPop = 0;
    for (let k = ents.length - 1; k >= 0; k--) {
      const e = ents[k];
      if (!e.alive || e.civId !== oldCiv.id) continue;
      if (e.kind === 'soldier') {
        this.notifyKill(newCiv, e);
        this.game.entities.killEntity(e, 'battle');
      } else if (e.cityId === city.id) {
        // convert to the conqueror
        e.civId = newCiv.id;
        e.path = null;
        e.state = 'idle';
        e.timer = Math.random() * 3;
        e.hasWork = false;
        e.task = '';
        e.targetCell = -1;
        e.carry = 0;
        e.stuckT = 0;
        e.bestDist = 999;
        e.targetId = 0;
        e.role = e.kind === 'settler' ? 'villager' : e.role;
        if (e.kind === 'settler') e.kind = 'villager';
        if (e.kind === 'villager') newPop++;
      }
    }
    oldCiv.pop = Math.max(0, oldCiv.pop - oldPop);
    oldCiv.soldiers = this.game.entities.countCivSoldiers(oldCiv.id);

    // spoils & ruins
    newCiv.gold += 12 + city.level * 6;
    for (let k = city.buildings.length - 1; k >= 0; k--) {
      const b = city.buildings[k];
      if (b.type === 'townhall') continue;
      const r = this.rng();
      if (r < 0.28) {
        city.buildings.splice(k, 1);
      } else if (r < 0.6 && b.built) {
        b.built = false;
        b.progress = 0;
      }
    }
    city.builtCount = city.buildings.filter((b) => b.built).length;

    city.civId = newCiv.id;
    city.pop = newPop;
    city.hp = Math.round(city.maxHp * 0.5);
    city.underSiege = 0;
    city.unhappyTicks = 0;
    city.happiness = 45;
    city.capital = false;
    city.growthAcc = 0;
    city.statsTick = -999;
    newCiv.cities.push(city.id);
    newCiv.pop += newPop;
    this.recountCity(city);
    delete newCiv.warPlans[oldCiv.id];

    const colorNum = parseInt(newCiv.color.slice(1), 16);
    this.game.fx?.ringAt(city.cx + 0.5, city.cy + 0.5, 6, colorNum, 1.0);
    this.emitMulti([oldCiv, newCiv], 'captured', `Город ${city.name} перешёл к ${newCiv.name} (захвачен у ${oldCiv.name})`, city.cx + 0.5, city.cy + 0.5);

    if (oldCiv.cities.length === 0) {
      this.cityById.delete(city.id);
      this.destroyCiv(oldCiv, newCiv);
      return;
    }
    if (wasCapital) {
      const newCapId = oldCiv.cities[0];
      const nc = this.cityById.get(newCapId);
      if (nc) {
        nc.capital = true;
        oldCiv.capital = nc.id;
        this.emit(oldCiv, 'capital', `Столица ${oldCiv.name} перенесена в ${nc.name}`, nc.cx + 0.5, nc.cy + 0.5);
      }
    }
  }

  destroyCiv(civ: Civ, by?: Civ): void {
    if (!civ.alive) return;
    civ.alive = false;
    civ.cities = [];
    civ.pop = 0;
    civ.soldiers = 0;
    const ents = this.game.entities.entities;
    for (let k = ents.length - 1; k >= 0; k--) {
      const e = ents[k];
      if (e.alive && e.civId === civ.id) this.game.entities.killEntity(e, 'civ_gone');
    }
    this.releaseOwner(civ.id);
    for (const c of this.civs) {
      delete c.warPlans[civ.id];
      const rel = c.rel[civ.id];
      if (rel) {
        rel.state = 'peace';
        rel.trade = false;
      }
    }
    civ.warPlans = {};
    this.emit(civ, 'destroyed', by ? `Государство ${civ.name} пало под ударами ${by.name}` : `Государство ${civ.name} исчезло с лица земли`);
  }

  private revolt(city: City): void {
    const oldCiv = this.civById.get(city.civId);
    if (!oldCiv || oldCiv.cities.length <= 1) {
      city.unhappyTicks = 0;
      return;
    }
    const newCiv = this.createCiv(oldCiv.race, { aggression: Math.max(0.3, oldCiv.aggression) });
    oldCiv.cities = oldCiv.cities.filter((id) => id !== city.id);
    city.civId = newCiv.id;
    city.capital = true;
    city.hp = city.maxHp;
    city.happiness = 58;
    city.unhappyTicks = 0;
    city.underSiege = 0;
    newCiv.capital = city.id;
    newCiv.cities = [city.id];
    newCiv.gold = 10;
    newCiv.foundedTick = this.w.tick;
    const oldPop = city.pop;
    const ents = this.game.entities.entities;
    let pop = 0;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (!e.alive || e.civId !== oldCiv.id || e.cityId !== city.id) continue;
      e.civId = newCiv.id;
      if (e.kind === 'villager') pop++;
    }
    oldCiv.pop = Math.max(0, oldCiv.pop - oldPop);
    city.pop = pop;
    newCiv.pop = pop;
    this.repaintTerritory(newCiv.id, city.cx, city.cy, this.claimTarget(city), oldCiv.id + 1);
    this.recountCity(city);
    // war of independence
    const rel: Relation = { op: -70, state: 'war', until: 0, trade: false, warStart: this.w.tick };
    newCiv.rel[oldCiv.id] = rel;
    oldCiv.rel[newCiv.id] = rel;
    oldCiv.warPlans[newCiv.id] = { targetCity: -1, fromCity: -1, path: null, tick: -999, failed: false };
    newCiv.warPlans[oldCiv.id] = { targetCity: -1, fromCity: -1, path: null, tick: -999, failed: false };
    this.emitMulti([oldCiv, newCiv], 'revolt', `Город ${city.name} восстал и провозгласил государство ${newCiv.name}`, city.cx + 0.5, city.cy + 0.5);
    this.game.fx?.ringAt(city.cx + 0.5, city.cy + 0.5, 6, parseInt(newCiv.color.slice(1), 16), 1.0);
  }

  // ---------------- new cities ----------------
  private countSettlers(civ: Civ): number {
    let n = 0;
    const ents = this.game.entities.entities;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.alive && e.kind === 'settler' && e.civId === civ.id) n++;
    }
    return n;
  }

  private siteScore(civ: Civ, x: number, y: number): number {
    const w = this.w;
    const def = RACES[civ.race];
    let score = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!w.inBounds(nx, ny)) continue;
        const b = w.biome[ny * w.size + nx] as Biome;
        const wt = 1 / (1 + Math.abs(dx) + Math.abs(dy));
        if (def.prefer.includes(b)) score += 2 * wt;
        else if (def.dislike.includes(b)) score -= 2.5 * wt;
        else if (b === Biome.Shallow) score += 0.8 * wt;
        else if (b === Biome.Beach) score += 0.3 * wt;
        else if (b >= Biome.Desert) score -= 0.5 * wt;
        if (w.river[ny * w.size + nx] > 0) score += 0.9 * wt;
      }
    }
    if (w.river[y * w.size + x] > 0) score += 2;
    return score;
  }

  private considerNewCity(civ: Civ, tick: number): void {
    const maxCities = Math.min(7, 2 + Math.floor(civ.peakPop / 22));
    if (civ.cities.length >= maxCities) return;
    const cost = 45 + 25 * civ.cities.length;
    if (civ.gold < cost) return;
    if (this.countSettlers(civ) > 0) return;
    const w = this.w;
    const S = w.size;
    const needPop = 11 + civ.cities.length * 2;
    // candidate parent cities
    const parents = civ.cities
      .map((id) => this.cityById.get(id))
      .filter((c): c is City => !!c && c.pop >= needPop && tick >= c.nextSettle)
      .sort((a, b) => b.pop - a.pop);
    if (parents.length === 0) return;
    const parent = parents[0];
    let best: { x: number; y: number; s: number } | null = null;
    for (let k = 0; k < 26; k++) {
      const ang = this.rng() * Math.PI * 2;
      const dist = 10 + this.rng() * 14;
      const x = Math.floor(parent.cx + Math.cos(ang) * dist);
      const y = Math.floor(parent.cy + Math.sin(ang) * dist);
      if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) continue;
      const ci = y * S + x;
      if (!this.game.terrain.setPassableCheck(ci)) continue;
      // surrounding cells passable
      let okN = 0;
      for (const d of [1, -1, S, -S, S + 1, S - 1, -S + 1, -S - 1]) if (this.game.terrain.setPassableCheck(ci + d)) okN++;
      if (okN < 5) continue;
      if (w.lava[ci] > 0.05 || w.fire[ci] > 0.2) continue;
      let tooClose = false;
      for (const c of this.cities) {
        if (Math.hypot(c.cx - x, c.cy - y) < 8.5) { tooClose = true; break; }
      }
      if (tooClose) continue;
      // connectivity to parent
      this.ensureComponents();
      if (this.comp[ci] !== this.comp[parent.cy * S + parent.cx]) continue;
      const sc = this.siteScore(civ, x, y) + this.rng() * 2;
      if (!best || sc > best.s) best = { x, y, s: sc };
    }
    if (!best) {
      parent.nextSettle = tick + 200;
      return;
    }
    const site = best;
    // reserve 4 settlers from the parent
    const send = Math.min(4, Math.max(1, parent.pop - 2));
    if (parent.pop - send < 2) return;
    parent.pop -= send;
    parent.nextSettle = tick + 600 + Math.floor(this.rng() * 500);
    civ.gold -= cost;
    // spawn settlers (each is reserved in the new city's pop via killEntity bookkeeping)
    let spawned = 0;
    for (let k = 0; k < send; k++) {
      const a = (k / send) * Math.PI * 2;
      const px = parent.cx + 0.5 + Math.cos(a) * 1.2;
      const py = parent.cy + 0.5 + Math.sin(a) * 1.2;
      if (!this.game.entities.passableAt(px, py)) continue;
      const e = this.game.entities.spawnEntity(civ.race, px, py, 'settler', { civId: civ.id, cityId: -1, role: 'settler' });
      if (e) spawned++;
    }
    if (spawned === 0) {
      parent.pop += send;
      civ.gold += cost;
      return;
    }
    const nc = this.foundCity(civ, site.x, site.y, { capital: false, noSpawn: true, silent: true, pop: spawned });
    if (!nc) {
      parent.pop += send;
      civ.gold += cost;
      return;
    }
    // assign the new city id to the settlers in transit
    const ents = this.game.entities.entities;
    let left = spawned;
    for (let k = ents.length - 1; k >= 0 && left > 0; k--) {
      const e = ents[k];
      if (e.alive && e.kind === 'settler' && e.civId === civ.id && e.cityId === -1) {
        e.cityId = nc.id;
        left--;
      }
    }
    nc.pop = spawned;
    this.emit(civ, 'city', `Переселенцы из ${parent.name} основали город ${nc.name}`, site.x + 0.5, site.y + 0.5);
  }

  // ---------------- think ----------------
  private think(civ: Civ, tick: number): void {
    civ.nextThink = tick + 40;
    if (!civ.alive) return;
    if (civ.cities.length === 0) {
      this.destroyCiv(civ);
      return;
    }
    // sync population
    let pop = 0;
    let food = 0;
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (!c) continue;
      pop += c.pop;
      food += c.food;
    }
    civ.pop = pop;
    civ.food = food;
    civ.soldiers = this.game.entities.countCivSoldiers(civ.id);
    civ.peakPop = Math.max(civ.peakPop, civ.pop);
    civ.peakCities = Math.max(civ.peakCities, civ.cities.length);

    // economy trickle
    const temples = civ.cities.reduce((n, id) => n + (this.cityById.get(id)?.stats.temples || 0), 0);
    civ.gold += 0.05 * civ.pop + 0.03 * civ.culture + 0.4;
    civ.culture += 0.014 * civ.pop + 0.05 * temples + 0.02;
    if (civ.tech < 15 && civ.culture >= (civ.tech + 1) * 16) {
      civ.culture -= (civ.tech + 1) * 16;
      civ.tech++;
      this.emit(civ, 'tech', `${civ.name}: технологии достигли уровня ${civ.tech}`);
    }

    // jobs
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (c) this.assignJobs(c, civ);
    }
    this.manageArmy(civ);
    this.diplomacy(civ, tick);
    this.warManagement(civ, tick);
    this.considerNewCity(civ, tick);

    // ruler
    civ.rulerAge += 40 / TICKS_PER_DAY;
    if (tick >= civ.nextRulerChange) {
      const r = randRuler(this.rng, civ.race);
      civ.ruler = r.name;
      civ.title = r.title;
      civ.rulerAge = 18 + this.rng() * 18;
      civ.nextRulerChange = tick + (30 + this.rng() * 45) * TICKS_PER_DAY;
      this.emit(civ, 'ruler', `Новый правитель ${civ.name} — ${civ.title} ${civ.ruler}`);
    }

    // revolts
    for (const id of civ.cities) {
      if (id === civ.capital) continue;
      const c = this.cityById.get(id);
      if (!c) continue;
      if (c.happiness < 22) {
        c.unhappyTicks++;
        if (c.unhappyTicks >= 200 && this.rng() < 0.03) {
          this.revolt(c);
          break;
        }
      } else {
        c.unhappyTicks = Math.max(0, c.unhappyTicks - 2);
      }
    }
  }

  // ---------------- main update ----------------
  update(tick: number): void {
    if (this.starveCooldown > 0) this.starveCooldown--;
    // staggered city updates
    for (let k = 0; k < this.cities.length; k++) {
      const c = this.cities[k];
      if ((tick + c.id * 3) % 10 === 0) this.updateCity(c, tick);
    }
    // civ think
    for (let k = 0; k < this.civs.length; k++) {
      const c = this.civs[k];
      if (c.alive && tick >= c.nextThink) this.think(c, tick);
    }
  }

  // ---------------- population setup ----------------
  foundStartingCivs(): void {
    const w = this.w;
    const S = w.size;
    const chosen: { x: number; y: number }[] = [];
    for (const race of RACE_ORDER) {
      const civ = this.createCiv(race);
      let best: { x: number; y: number; s: number } | null = null;
      for (let k = 0; k < 1200; k++) {
        const x = 6 + Math.floor(this.rng() * (S - 12));
        const y = 6 + Math.floor(this.rng() * (S - 12));
        const i = y * S + x;
        if (!this.game.terrain.setPassableCheck(i)) continue;
        if (w.elev[i] > 0.72) continue;
        let okN = 0;
        for (const d of [1, -1, S, -S, S + 1, S - 1, -S + 1, -S - 1]) if (this.game.terrain.setPassableCheck(i + d)) okN++;
        if (okN < 6) continue;
        let tooClose = false;
        for (const c of chosen) if (Math.hypot(c.x - x, c.y - y) < 36) { tooClose = true; break; }
        if (tooClose) continue;
        const sc = this.siteScore(civ, x, y) + this.rng() * 1.5;
        if (!best || sc > best.s) best = { x, y, s: sc };
      }
      if (!best) {
        // fallback: any passable cell
        const alt = this.game.entities.findNearestPassable(S / 2 + (this.rng() - 0.5) * S * 0.6, S / 2 + (this.rng() - 0.5) * S * 0.6, 30);
        if (alt >= 0) best = { x: alt % S, y: (alt / S) | 0, s: 0 };
      }
      if (!best) {
        civ.alive = false;
        continue;
      }
      chosen.push({ x: best.x, y: best.y });
      const city = this.foundCity(civ, best.x, best.y, { capital: true, pop: 7 });
      if (!city) civ.alive = false;
    }
  }

  populateAnimals(): void {
    const target = QUALITY[this.game.quality].animalTarget;
    const w = this.w;
    for (const sp of ANIMAL_ORDER) {
      const want = Math.round(target * ANIMAL_WEIGHTS[sp]);
      let have = 0;
      let guard = 0;
      while (have < want && guard++ < 120) {
        const cell = this.game.entities.findHabitatCell(sp);
        if (cell < 0) break;
        const tx = (cell % w.size) + 0.5;
        const ty = ((cell / w.size) | 0) + 0.5;
        const size = Math.min(want - have, 3 + Math.floor(this.rng() * 4));
        for (let k = 0; k < size; k++) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * 2.6;
          const px = tx + Math.cos(a) * r;
          const py = ty + Math.sin(a) * r;
          if (!this.game.entities.passableAt(px, py)) continue;
          if (this.game.entities.spawnEntity(sp, px, py, 'animal')) have++;
        }
      }
    }
  }

  // ---------------- race tool ----------------
  spawnPeople(race: RaceId, tx: number, ty: number): SpawnPeopleResult {
    const w = this.w;
    const S = w.size;
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (!w.inBounds(x, y)) return { ok: false, msg: 'За пределами мира' };
    let i = y * S + x;
    if (!this.game.terrain.setPassableCheck(i)) return { ok: false, msg: 'Здесь нельзя основать поселение' };
    // existing city of the same race nearby → add settlers
    for (const c of this.cities) {
      const civ = this.civById.get(c.civId);
      if (!civ || civ.race !== race) continue;
      if (Math.hypot(c.cx - tx, c.cy - ty) < 6.5) {
        let added = 0;
        for (let k = 0; k < 3; k++) if (this.spawnVillager(civ, c)) added++;
        if (added > 0) {
          this.emit(civ, 'divine', `Божественная сила привела новых жителей в ${c.name}`, c.cx + 0.5, c.cy + 0.5);
          return { ok: true, msg: `${c.name}: +${added} жителей` };
        }
        return { ok: false, msg: 'Не удалось разместить жителей' };
      }
    }
    for (const c of this.cities) {
      if (Math.hypot(c.cx - tx, c.cy - ty) < 5.5) return { ok: false, msg: 'Слишком близко к другому поселению' };
    }
    const owner = w.owner[i];
    if (owner > 0) {
      const o = this.civById.get(owner - 1);
      if (o) return { ok: false, msg: `Земля принадлежит государству ${o.name}` };
    }
    const civ = this.createCiv(race);
    const city = this.foundCity(civ, x, y, { capital: true, pop: 6 });
    if (!city) {
      this.destroyCiv(civ);
      return { ok: false, msg: 'Не удалось основать поселение' };
    }
    return { ok: true, msg: `Основано государство ${civ.name} (${city.name})` };
  }

  // ---------------- info ----------------
  getCivInfos(): CivInfo[] {
    const out: CivInfo[] = [];
    for (const c of this.civs) {
      const cities = c.cities
        .map((id) => this.cityById.get(id))
        .filter((x): x is City => !!x)
        .map((x) => ({
          id: x.id,
          name: x.name,
          pop: x.pop,
          level: x.level,
          capital: x.capital,
          hp: Math.max(0, Math.round(x.hp)),
          maxHp: Math.round(x.maxHp),
          x: x.cx + 0.5,
          y: x.cy + 0.5,
        }));
      const relations: CivInfo['relations'] = [];
      for (const k in c.rel) {
        const oid = Number(k);
        const o = this.civById.get(oid);
        if (!o || !o.alive) continue;
        const r = c.rel[k];
        relations.push({ civId: oid, op: Math.round(r.op), state: r.state, trade: r.trade });
      }
      out.push({
        id: c.id,
        name: c.name,
        race: c.race,
        color: c.color,
        ruler: c.ruler,
        title: c.title,
        alive: c.alive,
        pop: c.pop,
        soldiers: c.soldiers,
        cities,
        gold: Math.round(c.gold),
        wood: Math.round(c.wood),
        stone: Math.round(c.stone),
        food: Math.round(c.food),
        culture: Math.round(c.culture),
        tech: c.tech,
        aggression: c.aggression,
        foundedDay: Math.floor(c.foundedTick / TICKS_PER_DAY),
        relations,
        history: c.history.slice(-14).reverse(),
        atWar: relations.some((r) => r.state === 'war'),
      });
    }
    return out;
  }
}
