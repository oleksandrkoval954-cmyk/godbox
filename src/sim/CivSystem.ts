import {
  ANIMAL_ORDER, Biome, CIV_PALETTE, QUALITY, RACES, RACE_ORDER, SEASON_FARM, SEA_LEVEL, SPECIES, TICKS_PER_DAY, TILES, TreeKind, clamp, otherRaceRace,
  seasonOf,
  type RaceId,
} from '../core/constants';
import { hashString, mulberry32 } from '../core/noise';
import type {
  Building, BuildingType, City, Civ, CivInfo, Entity, EventType, OreKind, Relation, ResourceStock, Role, WarPlan,
} from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { hexToLinear, recomputeColor } from '../world/BiomeSystem';
import type { World } from '../world/World';
import {
  BUILDING_NAMES, CARRY_KIND, CHILD_AGE, DEFENSE_VALUE, GARRISON_SLOTS, HOUSE_SPECS, HOUSE_VARIANT_NAMES, RACE_TRAITS, RES_KEYS, ROLE_NAMES, TECHS, TEEN_AGE,
  defaultTechs, resTotal, specFor, emptyRes, emptyStats, houseCapacity, houseVariantFor, levelName, levelRequirements, logCity,
  obtainableRes, cityLabel, wallRing,
} from './Civic';
import { ensureCitizen, jobAffinity, lifeEvent, workMult } from './Citizen';
import { ANIMAL_WEIGHTS } from './EntitySystem';
import { randCityName, randCivName, randPersonName, randRuler } from './names';
import { growTree } from '../world/WorldGenerator';

export interface SpawnPeopleResult {
  ok: boolean;
  msg: string;
}

/** minimal nomads needed to group up and found a settlement */
export const NOMAD_GROUP_MIN = 5;

/** wood-yielding tree kinds (bushes, flowers and rocks do not count) */
function isWoodKind(kind: number): boolean {
  return kind === TreeKind.Broadleaf || kind === TreeKind.Pine || kind === TreeKind.Palm || kind === TreeKind.Dead;
}

function woodTreesAt(w: World, i: number): number {
  const l = w.treesByCell[i];
  if (!l) return 0;
  let n = 0;
  for (let k = 0; k < l.length; k++) if (isWoodKind(l[k].kind)) n++;
  return n;
}

function shadeColor(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt >= 0) {
    r = Math.round(r + (255 - r) * amt);
    g = Math.round(g + (255 - g) * amt);
    b = Math.round(b + (255 - b) * amt);
  } else {
    r = Math.round(r * (1 + amt));
    g = Math.round(g * (1 + amt));
    b = Math.round(b * (1 + amt));
  }
  return `#${((1 << 24) | (clamp(r, 0, 255) << 16) | (clamp(g, 0, 255) << 8) | clamp(b, 0, 255)).toString(16).slice(1)}`;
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
    this.w.cityColors = {};
    this.w.owner.fill(0);
    this.w.cityOwner.fill(0);
    this.w.oreReady = false;
    this.w.territoryVersion++;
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
    // normalize technologies for saves created before technology branches existed
    for (const c of this.civs) {
      if (!c.techs) c.techs = defaultTechs(c, (id) => this.cityById.get(id)?.level || 0, (id) => this.cityById.get(id)?.stats?.docks || 0);
      if (c.techXp === undefined) c.techXp = 0;
      if (!c.colonySites) c.colonySites = [];
    }
    this.w.cityColors = {};
    for (const c of this.cities) {
      this.cityById.set(c.id, c);
      this.nextCityId = Math.max(this.nextCityId, c.id + 1);
      this.normalizeCity(c);
      this.w.cityColors[c.id] = hexToLinear(c.color);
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
    this.ensureOre();
    this.w.territoryVersion++;
  }

  /** fill defaults for saves created by older versions */
  normalizeCity(city: City): void {
    const civ = this.civById.get(city.civId);
    const nCities = Math.max(1, civ ? civ.cities.length : 1);
    if (!city.res) {
      city.res = emptyRes();
      city.res.wood = Math.max(0, Math.round((civ?.wood ?? 0) / nCities));
      city.res.stone = Math.max(0, Math.round((civ?.stone ?? 0) / nCities));
      city.res.food = Math.max(0, Math.round((civ?.food ?? 0) / nCities));
    }
    city.res = { ...emptyRes(), ...city.res };
    if (city.shipProg === undefined) city.shipProg = 0;
    if (city.caravanProg === undefined) city.caravanProg = 0;
    if (city.official === undefined) city.official = true;
    if (city.level === undefined || city.level < (city.official ? 1 : 0)) city.level = city.official ? 1 : 0;
    if (!city.color) city.color = civ ? (city.capital ? civ.color : shadeColor(civ.color, 0.14)) : '#8a8a8a';
    if (!city.log) city.log = [];
    if (!city.frontier) city.frontier = { n: 0, e: 0, s: 0, w: 0 };
    if (city.stockCap === undefined) city.stockCap = 60;
    city.adults = city.adults ?? 0;
    city.children = city.children ?? 0;
    city.workers = city.workers ?? 0;
    city.warriors = city.warriors ?? 0;
    city.territoryCells = city.territoryCells ?? 0;
    city.occupiedCells = city.occupiedCells ?? 0;
    city.freeCells = city.freeCells ?? 0;
    if (city.food === undefined) city.food = city.res.food;
    for (const b of city.buildings) {
      if (b.type === 'house' && b.variant === undefined) b.variant = 1;
      if (b.condition === undefined) b.condition = 100;
      if (!b.log) b.log = [];
      const sp = specFor(b.type, b.variant || 0);
      if (!b.needs) b.needs = { ...sp.needs };
      if (!b.got) {
        b.got = { ...b.needs };
        if (!b.built) b.progress = Math.max(b.progress || 0, 0.35);
      }
      if (b.type === 'mine' && !b.ore) {
        const cell = this.cellOfBuilding(city, b);
        b.ore = this.oreKindAt(cell);
        b.reserve = b.reserve ?? Math.floor(80 + this.w.ore[cell] * 200);
        b.maxReserve = b.maxReserve ?? b.reserve;
      }
    }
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
    for (const c of this.cities) {
      const civ = this.civById.get(c.civId);
      if (!civ || !civ.alive) continue;
      n += c.pop;
    }
    const ents = this.game.entities.entities;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.alive && e.kind === 'villager' && e.civId < 0) n++;
    }
    return n;
  }

  countNomads(): number {
    let n = 0;
    const ents = this.game.entities.entities;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.alive && e.kind === 'villager' && e.civId < 0) n++;
    }
    return n;
  }

  // ---------------- events ----------------
  emit(civ: Civ, type: EventType, text: string, x?: number, y?: number): void {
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

  // ---------------- ore & world helpers ----------------
  ensureOre(): void {
    const w = this.w;
    if (w.oreReady) return;
    w.oreReady = true;
    const seed = hashString(w.seed + '|ore');
    for (let i = 0; i < TILES; i++) {
      if (w.isWater(i)) { w.ore[i] = 0; continue; }
      const n = Math.sin(i * 12.9898 + seed * 0.0173) * 43758.5453;
      const f = n - Math.floor(n);
      const b = w.biome[i] as Biome;
      let o = 0;
      if (b === Biome.Mountain) o = 0.35 + f * 0.55;
      else if (b === Biome.Ash) o = 0.3 + f * 0.4;
      else if (b === Biome.Tundra) o = 0.14 + f * 0.32;
      else if (b === Biome.Snow) o = 0.12 + f * 0.3;
      else if (b === Biome.Savanna || b === Biome.Desert) o = f > 0.62 ? 0.14 + f * 0.32 : 0;
      else o = f > 0.8 ? 0.1 + f * 0.28 : 0;
      w.ore[i] = o;
    }
  }

  oreKindAt(cell: number): OreKind {
    const w = this.w;
    const x = cell % w.size;
    const y = (cell / w.size) | 0;
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    const f = n - Math.floor(n);
    const rich = w.ore[cell] || 0;
    if (rich >= 0.72) return f < 0.34 ? 'gold' : f < 0.66 ? 'iron' : f < 0.82 ? 'coal' : 'stone';
    if (rich >= 0.48) return f < 0.42 ? 'iron' : f < 0.72 ? 'coal' : 'stone';
    return f < 0.32 ? 'coal' : f < 0.58 ? 'iron' : 'stone';
  }

  private cellOfBuilding(city: City, b: Building): number {
    const w = this.w;
    const tx = clamp(Math.floor(city.cx + 0.5 + b.ox), 0, w.size - 1);
    const ty = clamp(Math.floor(city.cy + 0.5 + b.oz), 0, w.size - 1);
    return ty * w.size + tx;
  }

  private cellOf(buildings: Building[], city: City, ox: number, oz: number): number {
    const w = this.w;
    const tx = clamp(Math.floor(city.cx + 0.5 + ox), 0, w.size - 1);
    const ty = clamp(Math.floor(city.cy + 0.5 + oz), 0, w.size - 1);
    return ty * w.size + tx;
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
      gold: 20,
      wood: 0,
      stone: 0,
      food: 0,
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
      techs: ['construction'],
      techXp: 0,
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

  // ---------------- territory helpers ----------------
  private claimTarget(city: City): number {
    const lvl = city.official ? city.level : 0;
    return (city.official ? 4.4 + lvl * 1.25 : 3.2) + Math.min(3.2, Math.sqrt(Math.max(0, city.pop)) * 0.3) + Math.min(1.4, city.builtCount * 0.09);
  }

  private othersFor(city: City): { id: number; cx: number; cy: number; lim: number }[] {
    const out: { id: number; cx: number; cy: number; lim: number }[] = [];
    const rad = this.claimTarget(city);
    for (const o of this.cities) {
      if (o.id === city.id) continue;
      const d = Math.hypot(o.cx - city.cx, o.cy - city.cy);
      if (d > rad + 24) continue;
      const orad = this.claimTarget(o);
      out.push({ id: o.id, cx: o.cx, cy: o.cy, lim: Math.max(5.5, Math.min(rad, orad) + 1.2) });
    }
    return out;
  }

  private canClaim(city: City, i: number, others: { id: number; cx: number; cy: number; lim: number }[]): boolean {
    const w = this.w;
    if (w.isWater(i)) return false;
    if (w.lava[i] > 0.3) return false;
    const own = w.cityOwner[i];
    if (own !== 0) return own === city.id + 1;
    const ow = w.owner[i];
    if (ow !== 0 && ow !== city.civId + 1) return false;
    const x = i % w.size;
    const y = (i / w.size) | 0;
    if (Math.hypot(x - city.cx, y - city.cy) > this.claimTarget(city)) return false;
    for (let k = 0; k < others.length; k++) {
      const o = others[k];
      if (Math.hypot(x - o.cx, y - o.cy) < o.lim) return false;
    }
    return true;
  }

  private setCityCell(city: City, cur: number): void {
    const w = this.w;
    w.cityOwner[cur] = city.id + 1;
    if (w.owner[cur] === 0) w.owner[cur] = city.civId + 1;
    recomputeColor(w, cur);
    w.markDirtyCell(cur);
  }

  /** gradual territory growth: grabs a few adjacent suitable cells per pulse */
  private claimPulse(city: City, maxClaim = 3): number {
    const w = this.w;
    const S = w.size;
    const ownTag = city.id + 1;
    const rad = this.claimTarget(city);
    const others = this.othersFor(city);
    const q = this.bfsBuf;
    const vis = this.visitBuf;
    this.visitVal++;
    const vv = this.visitVal;
    let qh = 0;
    let qt = 0;
    const start = city.cy * S + city.cx;
    q[qt++] = start;
    vis[start] = vv;
    let claimed = 0;
    while (qh < qt && claimed < maxClaim) {
      const cur = q[qh++];
      const cx = cur % S;
      const cy = (cur / S) | 0;
      if (Math.hypot(cx - city.cx, cy - city.cy) > rad + 0.5) continue;
      if (w.isWater(cur)) continue;
      const co = w.cityOwner[cur];
      if (co === ownTag) {
        // already ours, expand further
      } else if (co === 0 && this.canClaim(city, cur, others)) {
        this.setCityCell(city, cur);
        claimed++;
      } else {
        continue;
      }
      if (cx > 0 && vis[cur - 1] !== vv) { vis[cur - 1] = vv; q[qt++] = cur - 1; }
      if (cx < S - 1 && vis[cur + 1] !== vv) { vis[cur + 1] = vv; q[qt++] = cur + 1; }
      if (cy > 0 && vis[cur - S] !== vv) { vis[cur - S] = vv; q[qt++] = cur - S; }
      if (cy < S - 1 && vis[cur + S] !== vv) { vis[cur + S] = vv; q[qt++] = cur + S; }
    }
    if (claimed > 0) w.territoryVersion++;
    return claimed;
  }

  /** repaint state-level owner tag of all cells belonging to this settlement */
  private recolorCityCells(city: City, newCivId: number): void {
    const w = this.w;
    const tag = city.id + 1;
    let any = false;
    for (let i = 0; i < TILES; i++) {
      if (w.cityOwner[i] !== tag) continue;
      if (w.owner[i] !== newCivId + 1) {
        w.owner[i] = newCivId + 1;
        recomputeColor(w, i);
        w.markDirtyCell(i);
        any = true;
      }
    }
    if (any) w.territoryVersion++;
  }

  private clearCityCells(city: City): void {
    const w = this.w;
    const tag = city.id + 1;
    let any = false;
    for (let i = 0; i < TILES; i++) {
      if (w.cityOwner[i] !== tag) continue;
      w.cityOwner[i] = 0;
      if (w.owner[i] !== 0) { w.owner[i] = 0; recomputeColor(w, i); w.markDirtyCell(i); }
      any = true;
    }
    delete w.cityColors[city.id];
    if (any) w.territoryVersion++;
  }

  /** claim a single cell for a settlement (mine placement) */
  private claimCellFor(city: City, cell: number): void {
    const w = this.w;
    if (w.cityOwner[cell] === city.id + 1) return;
    if (w.cityOwner[cell] !== 0) return;
    w.cityOwner[cell] = city.id + 1;
    if (w.owner[cell] === 0) w.owner[cell] = city.civId + 1;
    recomputeColor(w, cell);
    w.markDirtyCell(cell);
    w.territoryVersion++;
  }

  recountCity(city: City): void {
    const w = this.w;
    const S = w.size;
    this.ensureOre();
    const ownTag = city.id + 1;
    const R = Math.ceil(this.claimTarget(city)) + 1;
    const st = emptyStats();
    const builtCells = new Set<number>();
    let built = 0;
    for (const b of city.buildings) {
      if (!b.built) continue;
      built++;
      builtCells.add(this.cellOfBuilding(city, b));
      if (b.type === 'house') st.houses++;
      else if (b.type === 'farm') st.farms++;
      else if (b.type === 'barracks') st.barracks++;
      else if (b.type === 'temple') st.temples++;
      else if (b.type === 'warehouse') st.warehouses++;
      else if (b.type === 'mine') { if (!b.depleted) st.mines++; }
      else if (b.type === 'sawmill') st.sawmills++;
      else if (b.type === 'workshop') st.workshops++;
      else if (b.type === 'forge') st.forges++;
      else if (b.type === 'market') st.markets++;
      else if (b.type === 'road') st.roads++;
      else if (b.type === 'tower') st.towers++;
      else if (b.type === 'dock') st.docks++;
      else if (b.type === 'mill') st.mills++;
      else if (b.type === 'bakery') st.bakeries++;
      else if (b.type === 'smelter') st.smelters++;
      else if (b.type === 'wall') st.walls++;
      else if (b.type === 'gate') st.gates++;
      else if (b.type === 'fortress') st.fortresses++;
    }
    city.builtCount = built;

    let cells = 0;
    let occ = 0;
    const others = this.othersFor(city);
    const frontier = { n: 0, e: 0, s: 0, w: 0 };
    for (let dy = -R; dy <= R; dy++) {
      const y = city.cy + dy;
      if (y < 0 || y >= S) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = city.cx + dx;
        if (x < 0 || x >= S) continue;
        if (dx * dx + dy * dy > R * R) continue;
        const i = y * S + x;
        if (w.cityOwner[i] !== ownTag) {
          // water cannot be claimed: count coastal water around the settlement (capped so the bonus stays modest)
          if (st.water < 24 && dx * dx + dy * dy <= 36 && w.isWater(i)) st.water++;
          continue;
        }
        cells++;
        if (builtCells.has(i)) occ++;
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
        if (woodTreesAt(w, i) > 0) st.trees++;
        if (w.ore[i] > 0.24) {
          st.ore++;
          const k = this.oreKindAt(i);
          if (k === 'iron') st.ironOre++;
          else if (k === 'gold') st.goldOre++;
        }
        // frontier: unowned land next to our cells
        const r2 = Math.ceil(this.claimTarget(city));
        const pdx = dx * dx + dy * dy;
        if (pdx <= r2 * r2) {
          const nb = [i - 1, i + 1, i - S, i + S];
          for (let k = 0; k < 4; k++) {
            const nx = x + (k === 0 ? -1 : k === 1 ? 1 : 0);
            const ny = y + (k === 2 ? -1 : k === 3 ? 1 : 0);
            if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
            if (this.canClaim(city, nb[k], others)) {
              if (Math.abs(dx) > Math.abs(dy)) { if (dx > 0) frontier.e++; else frontier.w++; }
              else { if (dy > 0) frontier.s++; else frontier.n++; }
            }
          }
        }
      }
    }
    st.cells = cells;
    city.stats = st;
    city.statsTick = w.tick;
    city.defense =
      st.towers * (DEFENSE_VALUE.tower || 0) +
      st.barracks * (DEFENSE_VALUE.barracks || 0) +
      Math.min(16, st.walls * (DEFENSE_VALUE.wall || 0)) +
      st.gates * (DEFENSE_VALUE.gate || 0) +
      st.fortresses * (DEFENSE_VALUE.fortress || 0);
    city.territoryCells = cells;
    city.occupiedCells = occ;
    let free = 0;
    for (let dy = -R; dy <= R; dy++) {
      const y = city.cy + dy;
      if (y < 0 || y >= S) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = city.cx + dx;
        if (x < 0 || x >= S) continue;
        const i = y * S + x;
        if (this.canClaim(city, i, others)) free++;
      }
    }
    city.freeCells = free;
    city.frontier = frontier;

    // population breakdown
    let pop = 0;
    let adults = 0;
    let children = 0;
    let warriors = 0;
    const ents = this.game.entities.entities;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (!e.alive || e.cityId !== city.id) continue;
      if (e.kind === 'animal') continue;
      if (e.kind !== 'villager' && e.kind !== 'soldier' && e.kind !== 'settler') continue;
      pop++;
      if (e.kind === 'soldier') { warriors++; adults++; }
      else if (e.age < CHILD_AGE) children++;
      else adults++;
    }
    city.pop = pop;
    city.adults = adults;
    city.children = children;
    city.warriors = warriors;
    city.workers = Math.max(0, adults - warriors);
    city.radius = this.claimTarget(city);
  }

  // ---------------- city creation & founding ----------------
  private uniqueCityName(civ: Civ): string {
    const used = new Set(this.cities.map((c) => c.name));
    for (let k = 0; k < 14; k++) {
      const n = randCityName(this.rng, civ.race);
      if (!used.has(n)) return n;
    }
    return randCityName(this.rng, civ.race);
  }

  private newCityShell(civ: Civ, cx: number, cy: number, capital: boolean): City {
    const w = this.w;
    const id = this.nextCityId++;
    const isCap = capital || civ.capital < 0;
    const color = isCap ? civ.color : shadeColor(civ.color, id % 2 === 0 ? 0.16 : -0.1);
    const city: City = {
      id,
      civId: civ.id,
      name: '',
      cx,
      cy,
      radius: 3.2,
      level: 0,
      pop: 0,
      food: 8,
      foodCap: 50,
      foodRate: 0,
      eatRate: 0,
      growthAcc: 0,
      happiness: 60,
      buildings: [],
      builtCount: 0,
      capital: false,
      foundedTick: w.tick,
      hp: 100,
      maxHp: 100,
      defense: 0,
      expandAcc: 0,
      buildTimer: 0,
      starving: 0,
      underSiege: 0,
      lastSiegeTick: -999,
      stats: emptyStats(),
      statsTick: -999,
      nextSettle: w.tick + 600,
      unhappyTicks: 0,
      official: false,
      color,
      res: { ...emptyRes(), food: 8 },
      stockCap: 60,
      adults: 0,
      children: 0,
      workers: 0,
      warriors: 0,
      territoryCells: 0,
      occupiedCells: 0,
      freeCells: 0,
      frontier: { n: 0, e: 0, s: 0, w: 0 },
      log: [],
      shipProg: 0,
    };
    const thSpec = specFor('townhall');
    city.buildings.push({
      type: 'townhall', ox: 0, oz: 0, rot: -(this.rng() - 0.5) * 0.2, progress: 0, built: false, seed: this.rng(),
      needs: { ...thSpec.needs }, got: { wood: 0, stone: 0 }, condition: 100, log: [{ day: w.day, text: 'Начато строительство' }],
    });
    this.cities.push(city);
    this.cityById.set(id, city);
    civ.cities.push(id);
    if (isCap) {
      if (civ.capital >= 0) {
        const old = this.cityById.get(civ.capital);
        if (old) old.capital = false;
      }
      civ.capital = id;
      city.capital = true;
    }
    this.w.cityColors[id] = hexToLinear(color);
    return city;
  }

  /** create a provisional founding camp: the townhall is only a construction site */
  createFoundingCity(civ: Civ, cx: number, cy: number, opts?: { capital?: boolean; silent?: boolean }): City | null {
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
    const city = this.newCityShell(civ, cx, cy, !!opts?.capital);
    for (let k = 0; k < 6; k++) this.claimPulse(city, 4);
    this.recountCity(city);
    city.radius = this.claimTarget(city);
    // founders can only require what their land can actually provide
    const th = city.buildings[0];
    th.needs = this.resolveNeeds(city, th.needs || {});
    th.got = {};
    logCity(city, w, 'Основана стоянка. Начато строительство ратуши.');
    return city;
  }

  foundCity(civ: Civ, cx: number, cy: number, opts?: { capital?: boolean; pop?: number; noSpawn?: boolean; silent?: boolean }): City | null {
    const city = this.createFoundingCity(civ, cx, cy, { capital: opts?.capital, silent: true });
    if (!city) return null;
    if (!opts?.noSpawn) {
      const n = opts?.pop ?? 6;
      for (let k = 0; k < n; k++) this.spawnVillager(civ, city);
      this.recountCity(city);
    }
    if (!opts?.silent) {
      this.emit(civ, 'city', `Странники (${RACES[civ.race].name.toLowerCase()}) разбили лагерь основателей`, city.cx + 0.5, city.cy + 0.5);
    }
    return city;
  }

  private completeTownhall(city: City, civ: Civ): void {
    const w = this.w;
    city.official = true;
    city.level = 1;
    city.maxHp = 160;
    city.hp = city.maxHp;
    city.name = this.uniqueCityName(civ);
    city.happiness = Math.max(city.happiness, 66);
    logCity(city, w, `Ратуша достроена. Поселение получило имя ${city.name} и официальный статус.`);
    city.radius = this.claimTarget(city);
    for (let k = 0; k < 8; k++) this.claimPulse(city, 4);
    this.recountCity(city);
    const x = city.cx + 0.5;
    const y = city.cy + 0.5;
    if (city.capital) {
      this.emit(civ, 'founded', `Основано государство ${civ.name}. Столица — ${city.name}`, x, y);
    } else {
      this.emit(civ, 'city', `Основан город ${city.name} (${civ.name})`, x, y);
    }
    this.game.fx?.ringAt(x, y, 6, parseInt(civ.color.slice(1), 16), 1.0);
    this.game.fx?.burstAt(x, y, 'spark', 1.0);
  }

  spawnVillager(civ: Civ, city: City, opts?: { child?: boolean }): boolean {
    const w = this.w;
    const S = w.size;
    const def = SPECIES[civ.race];
    const child = !!opts?.child;
    const ents = this.game.entities.entities;
    const lifespan = RACES[civ.race].lifespanDays * 24;
    let pa: Entity | null = null;
    let pb: Entity | null = null;
    if (child) {
      // a newborn needs real parents: a married couple or two single adults of the settlement
      const adults: Entity[] = [];
      for (const e of ents) {
        if (!e.alive || e.kind !== 'villager' || e.cityId !== city.id || e.civId !== civ.id) continue;
        if (e.age < TEEN_AGE || e.age > lifespan * 0.82) continue;
        adults.push(e);
      }
      for (const e of adults) {
        if (!e.spouseId) continue;
        const sp = ents.find((o) => o.id === e.spouseId && o.alive && o.cityId === city.id && o.age >= TEEN_AGE);
        if (sp) { pa = e; pb = sp; break; }
      }
      if (!pa) {
        const singles = adults.filter((e) => !e.spouseId || !ents.some((o) => o.id === e.spouseId && o.alive));
        if (singles.length >= 2) {
          const m = singles.find((e) => e.sex === 0);
          const f = singles.find((e) => e.sex === 1 && e !== m);
          if (m && f) { pa = m; pb = f; } else { pa = singles[0]; pb = singles[1]; }
        }
      }
      if (!pa || !pb) return false;
    }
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
        name: randPersonName(this.rng, civ.race),
        age: child ? 0 : (20 + Math.random() * 20) * 24,
        scale: child ? def.scale * 0.68 : def.scale,
      });
      if (e) {
        ensureCitizen(e);
        const day = w.day;
        if (child && pa && pb) {
          e.parentIds = [pa.id, pb.id];
          e.parentNames = [pa.name, pb.name];
          if (pa.spouseId !== pb.id) {
            pa.spouseId = pb.id;
            pa.spouseName = pb.name;
            pb.spouseId = pa.id;
            pb.spouseName = pa.name;
            lifeEvent(pa, day, `Заключён(а) брак с ${pb.name}`);
            lifeEvent(pb, day, `Заключён(а) брак с ${pa.name}`);
          }
          if (!pa.childNames) pa.childNames = [];
          if (!pb.childNames) pb.childNames = [];
          pa.childNames.push(e.name);
          pb.childNames.push(e.name);
          if (pa.childNames.length > 8) pa.childNames.shift();
          if (pb.childNames.length > 8) pb.childNames.shift();
          lifeEvent(pa, day, `Родился ребёнок: ${e.name}`);
          lifeEvent(pb, day, `Родился ребёнок: ${e.name}`);
          lifeEvent(e, day, `Родился(ась) в поселении ${cityLabel(city)}. Родители: ${pa.name} и ${pb.name}`);
        } else if (child) {
          lifeEvent(e, day, `Родился(ась) в поселении ${cityLabel(city)}`);
        } else {
          lifeEvent(e, day, `Прибыл(а) в поселение ${cityLabel(city)}`);
        }
        city.pop++;
        civ.pop++;
        return true;
      }
      return false;
    }
    return false;
  }

  // ---------------- resources ----------------
  /** store resources in the settlement stockpile; returns amount actually stored */
  addCityRes(city: City, kind: keyof ResourceStock, amount: number): number {
    const cap = kind === 'food' ? city.foodCap : kind === 'gold' ? city.stockCap * 2 : city.stockCap;
    const room = Math.max(0, cap - city.res[kind]);
    const add = Math.min(room, amount);
    if (add <= 0) return 0;
    city.res[kind] += add;
    if (kind === 'food') city.food = city.res.food;
    if (kind === 'gold') {
      const civ = this.civById.get(city.civId);
      if (civ) civ.gold += add;
    }
    return add;
  }

  /** drop materials the settlement has no way of getting, replacing them with obtainable ones */
  private resolveNeeds(city: City, base: Partial<ResourceStock>): Partial<ResourceStock> {
    const ob = obtainableRes(city);
    const out: Partial<ResourceStock> = {};
    for (const k of RES_KEYS) {
      const v = base[k] || 0;
      if (v <= 0) continue;
      if (ob[k]) { out[k] = (out[k] || 0) + v; continue; }
      if (k === 'stone' || k === 'planks' || k === 'iron' || k === 'metal' || k === 'tools') {
        if (ob.wood) out.wood = (out.wood || 0) + Math.ceil(v * (k === 'stone' || k === 'planks' ? 1.2 : 2));
        if (ob.stone && k !== 'stone') out.stone = (out.stone || 0) + (k === 'planks' ? Math.ceil(v * 0.5) : v * 2);
      } else if (k === 'gold') {
        if (ob.wood) out.wood = (out.wood || 0) + Math.ceil(v / 2);
        if (ob.stone) out.stone = (out.stone || 0) + Math.ceil(v / 2);
      }
    }
    return out;
  }

  materialsReady(b: Building): boolean {
    const needs = b.needs;
    if (!needs) return true;
    const got = b.got || {};
    for (const k of RES_KEYS) {
      if ((got[k] || 0) < (needs[k] || 0) - 0.01) return false;
    }
    return true;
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

  /** angle of the settlement gate: towards the nearest friendly settlement, or east */
  private gateAngle(city: City): number {
    const civ = this.civById.get(city.civId);
    let best = 0;
    let bestD = 1e9;
    if (civ) {
      for (const id of civ.cities) {
        const o = this.cityById.get(id);
        if (!o || o.id === city.id) continue;
        const d = Math.hypot(o.cx - city.cx, o.cy - city.cy);
        if (d > 1 && d < bestD) { bestD = d; best = Math.atan2(o.cy - city.cy, o.cx - city.cx); }
      }
    }
    return best;
  }

  /** deterministic slot on the defensive ring: slot 0 is the gate, slots 1..N-1 are wall segments */
  private wallSlotFor(city: City, isGate: boolean): { ox: number; oz: number; rot: number } | null {
    const w = this.w;
    const ring = wallRing(this.claimTarget(city), city.level);
    if (city.wallR === undefined || city.wallN === undefined) {
      city.wallR = ring.R;
      city.wallN = ring.N;
    }
    const R = city.wallR;
    const N = city.wallN;
    const base = this.gateAngle(city);
    const used = new Set<number>();
    for (const b of city.buildings) {
      if (b.type !== 'wall' && b.type !== 'gate') continue;
      const a = Math.atan2(b.oz, b.ox) - base;
      let k = Math.round((a / (Math.PI * 2)) * N);
      k = ((k % N) + N) % N;
      used.add(k);
    }
    const cand: number[] = [];
    if (isGate) {
      if (!used.has(0)) cand.push(0);
    }
    for (let k = 1; k < N; k++) {
      if (!used.has(k)) cand.push(k);
    }
    // a blocked slot (water, foreign land, clash with a building) is skipped so the ring still grows
    for (const idx of cand) {
      const a = base + (idx / N) * Math.PI * 2;
      const ox = Math.cos(a) * R;
      const oz = Math.sin(a) * R;
      const gx = Math.floor(city.cx + 0.5 + ox);
      const gy = Math.floor(city.cy + 0.5 + oz);
      if (!w.inBounds(gx, gy)) continue;
      const ci = gy * w.size + gx;
      if (w.isWater(ci) || w.lava[ci] > 0.25) continue;
      if (!this.game.terrain.setPassableCheck(ci)) continue;
      let clash = false;
      for (const b of city.buildings) {
        if (b.type === 'wall' || b.type === 'gate') continue;
        if (Math.hypot(b.ox - ox, b.oz - oz) < 0.95) { clash = true; break; }
      }
      if (clash) continue;
      const co = w.cityOwner[ci];
      if (co === 0) {
        if (!this.reachable(city.cx + 0.5, city.cy + 0.5, gx + 0.5, gy + 0.5, 1200)) continue;
        this.claimCellFor(city, ci);
      } else if (co !== city.id + 1) {
        continue;
      }
      // local +Z of gate/wall models points radially outward: rotate by angle a around Y
      const rot = Math.PI / 2 - a;
      return { ox, oz, rot };
    }
    return null;
  }

  private placeBuildingSpot(city: City, minR: number, maxR: number): { ox: number; oz: number } {
    const w = this.w;
    const rad = this.claimTarget(city) - 0.4;
    const hi = Math.min(maxR, Math.max(minR + 0.1, rad));
    for (let k = 0; k < 36; k++) {
      const a = this.rng() * Math.PI * 2;
      const r = minR + this.rng() * Math.max(0.1, hi - minR);
      const ox = Math.cos(a) * r;
      const oz = Math.sin(a) * r;
      const tx = Math.floor(city.cx + 0.5 + ox);
      const ty = Math.floor(city.cy + 0.5 + oz);
      if (!w.inBounds(tx, ty)) continue;
      const i = ty * w.size + tx;
      if (!this.game.terrain.setPassableCheck(i)) continue;
      if (w.lava[i] > 0.05 || w.fire[i] > 0.2) continue;
      const co = w.cityOwner[i];
      if (co !== 0 && co !== city.id + 1) continue;
      if (w.owner[i] !== 0 && w.owner[i] !== city.civId + 1) continue;
      if (w.ore[i] > 0.5) continue;
      let clash = false;
      for (const b of city.buildings) {
        if (Math.hypot(b.ox - ox, b.oz - oz) < 0.82) { clash = true; break; }
      }
      if (clash) continue;
      if (co === 0) {
        if (!this.reachable(city.cx + 0.5, city.cy + 0.5, tx + 0.5, ty + 0.5, 1200)) continue;
        this.claimCellFor(city, i);
      }
      return { ox, oz };
    }
    // fallback: spiral outward
    for (let r = 1.2; r < 8; r += 0.6) {
      for (let k = 0; k < 8; k++) {
        const a = this.rng() * Math.PI * 2;
        const ox = Math.cos(a) * r;
        const oz = Math.sin(a) * r;
        let clash = false;
        for (const b of city.buildings) if (Math.hypot(b.ox - ox, b.oz - oz) < 0.68) clash = true;
        if (!clash) return { ox, oz };
      }
    }
    return { ox: minR, oz: 0 };
  }

  /** find an ore-rich cell for a new mine */
  private findMineSite(city: City): { ox: number; oz: number; ore: OreKind; reserve: number; cell: number } | null {
    const w = this.w;
    const S = w.size;
    this.ensureOre();
    const dwarf = (this.civById.get(city.civId)?.race) === 'dwarf';
    const minOre = dwarf ? 0.18 : 0.24;
    const R = Math.min(18, Math.ceil(this.claimTarget(city)) + 3);
    const used = new Set<number>();
    for (const b of city.buildings) {
      if (b.type === 'mine') used.add(this.cellOfBuilding(city, b));
    }
    const others = this.othersFor(city);
    let best: { ox: number; oz: number; ore: OreKind; reserve: number; cell: number; s: number } | null = null;
    for (let dy = -R; dy <= R; dy++) {
      const y = city.cy + dy;
      if (y < 1 || y >= S - 1) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = city.cx + dx;
        if (x < 1 || x >= S - 1) continue;
        if (dx * dx + dy * dy > R * R) continue;
        const i = y * S + x;
        if (used.has(i)) continue;
        if (w.ore[i] < minOre) continue;
        if (!this.game.terrain.setPassableCheck(i)) continue;
        if (w.lava[i] > 0.05 || w.fire[i] > 0.2) continue;
        const co = w.cityOwner[i];
        if (co !== 0 && co !== city.id + 1) continue;
        const ow = w.owner[i];
        if (ow !== 0 && ow !== city.civId + 1) continue;
        let nearOther = false;
        for (const o of others) if (Math.hypot(x - o.cx, y - o.cy) < 4.5) { nearOther = true; break; }
        if (nearOther) continue;
        let clash = false;
        for (const b of city.buildings) {
          if (Math.hypot((city.cx + 0.5 + b.ox) - (x + 0.5), (city.cy + 0.5 + b.oz) - (y + 0.5)) < 1.0) { clash = true; break; }
        }
        if (clash) continue;
        if (Math.hypot(dx, dy) < 1.1) continue;
        const kind = this.oreKindAt(i);
        const sc = w.ore[i] + this.rng() * 0.22 + (dwarf ? 0.08 : 0) - Math.hypot(dx, dy) * 0.012;
        if (!best || sc > best.s) {
          const tr = RACE_TRAITS[this.civById.get(city.civId)?.race || 'human'];
          const reserve = Math.floor((70 + w.ore[i] * 240) * tr.mineReserve);
          best = { ox: x - city.cx, oz: y - city.cy, ore: kind, reserve, cell: i, s: sc };
        }
      }
    }
    if (!best) return null;
    if (w.cityOwner[best.cell] !== city.id + 1) {
      const bx = (best.cell % S) + 0.5;
      const by = ((best.cell / S) | 0) + 0.5;
      if (!this.reachable(city.cx + 0.5, city.cy + 0.5, bx, by, 1200)) return null;
    }
    return { ox: best.ox, oz: best.oz, ore: best.ore, reserve: best.reserve, cell: best.cell };
  }

  /** shore spot for a dock: buildable land cell close to water, connected to the settlement */
  private findDockSpot(city: City): { ox: number; oz: number } | null {
    const w = this.w;
    const S = w.size;
    const rad = Math.min(10, this.claimTarget(city) - 0.3);
    const R = Math.ceil(rad);
    let best: { ox: number; oz: number; s: number } | null = null;
    for (let dz = -R; dz <= R; dz++) {
      const z = city.cy + dz;
      if (z < 1 || z >= S - 1) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = city.cx + dx;
        if (x < 1 || x >= S - 1) continue;
        const d = Math.hypot(dx, dz);
        if (d < 1.2 || d > rad) continue;
        const i = z * S + x;
        if (!this.game.terrain.setPassableCheck(i)) continue;
        if (w.lava[i] > 0.05 || w.fire[i] > 0.2 || w.ore[i] > 0.5) continue;
        const co = w.cityOwner[i];
        if (co !== 0 && co !== city.id + 1) continue;
        const ow = w.owner[i];
        if (ow !== 0 && ow !== city.civId + 1) continue;
        let clash = false;
        for (const b of city.buildings) {
          if (Math.hypot(b.ox - dx, b.oz - dz) < 0.85) { clash = true; break; }
        }
        if (clash) continue;
        let wd = 9;
        for (let dd = -2; dd <= 2; dd++) {
          for (let ddx = -2; ddx <= 2; ddx++) {
            const m = Math.abs(ddx) + Math.abs(dd);
            if (m < 1 || m > 2) continue;
            if (w.isWater((z + dd) * S + (x + ddx))) { wd = Math.min(wd, m); }
          }
        }
        if (wd > 2) continue;
        // prefer a cell right on the shore, close to the centre so workers reach it easily
        const sc = wd * 2 + d * 0.35 + this.rng() * 0.5;
        if (!best || sc < best.s) best = { ox: dx, oz: dz, s: sc };
      }
    }
    if (!best) return null;
    const bi = (city.cy + best.oz) * S + (city.cx + best.ox);
    if (w.cityOwner[bi] === 0) this.claimCellFor(city, bi);
    return { ox: best.ox, oz: best.oz };
  }

  private ensureCityBuildings(city: City, civ: Civ): void {
    if (!city.official) return;
    let pending = false;
    const count: Record<string, number> = {};
    for (const b of city.buildings) {
      if (!b.built) { pending = true; break; }
      if (b.type === 'mine' && b.depleted) continue;
      count[b.type] = (count[b.type] || 0) + 1;
    }
    if (pending) return;
    const st = city.stats;
    const lvl = city.level;
    const pop = city.pop;
    const ob = obtainableRes(city);
    const cap = houseCapacity(city);
    const techs = civ.techs || [];
    const hasTech = (id: string): boolean => techs.includes(id);

    // house development: a built house below the current style is rebuilt into the next variant
    if (lvl >= 2) {
      const targetV = houseVariantFor(lvl, civ.race);
      if (targetV >= 1 && (targetV < 3 || ob.planks)) {
        let upIdx = -1;
        let bestV = 99;
        for (let i = 0; i < city.buildings.length; i++) {
          const b = city.buildings[i];
          if (b.type !== 'house' || !b.built) continue;
          const v = b.variant || 0;
          if (v < targetV && v < bestV) { bestV = v; upIdx = i; }
        }
        const basics = (count.house || 0) >= Math.max(2, Math.floor(pop / 2.6)) && (count.farm || 0) >= Math.min(4, 1 + Math.floor(pop / 9));
        if (upIdx >= 0 && basics) {
          const b = city.buildings[upIdx];
          const fromV = b.variant || 0;
          const toV = fromV + 1;
          let needsU: Partial<ResourceStock> = { ...specFor('house', toV).needs };
          if (civ.race === 'elf') needsU = { ...needsU, wood: Math.max(1, (needsU.wood || 1) - 1) };
          else if (civ.race === 'dwarf') needsU = { ...needsU, wood: Math.max(1, (needsU.wood || 1) - 1), stone: (needsU.stone || 0) + 1 };
          needsU = this.resolveNeeds(city, needsU);
          b.variant = toV;
          b.built = false;
          b.progress = 0;
          b.got = {};
          b.needs = needsU;
          b.condition = 100;
          b.log = b.log || [];
          b.log.push({ day: this.w.day, text: `Начато улучшение: ${HOUSE_VARIANT_NAMES[fromV]} → ${HOUSE_VARIANT_NAMES[toV]}` });
          if (b.log.length > 12) b.log.splice(0, b.log.length - 12);
          logCity(city, this.w, `Начато улучшение дома: ${HOUSE_VARIANT_NAMES[toV].toLowerCase()}`);
          return;
        }
      }
    }

    const queen: { type: BuildingType; target: number; minR: number; maxR: number }[] = [];
    const pushQ = (type: BuildingType, target: number, minR = 1.15, maxR = 2.0 + lvl * 0.55): void => {
      if ((count[type] || 0) < target) queen.push({ type, target, minR, maxR });
    };
    const dockSpot = lvl >= 2 && hasTech('shipbuilding') && st.water > 6 ? this.findDockSpot(city) : null;
    const farmTarget = Math.min(9, 1 + Math.floor(pop / 7) + (lvl >= 2 ? 1 : 0));
    const houseNeed = (): void => {
      if (cap - pop <= 1 || (count.house || 0) < Math.floor(pop / 3.2)) pushQ('house', 999, 1.05, 1.9 + lvl * 0.4);
    };
    // 1) immediate survival: no free bed or the settlement is out of food
    if (cap - pop <= 0) houseNeed();
    if ((count.farm || 0) < 1 || (city.res.food <= 0.6 && (city.starving > 0.15 || city.res.food <= 0.1))) pushQ('farm', farmTarget, 1.6);
    // 2) economy & production chains: storage, wood, grain → mill → bakery, ore → smelter → metal, mines, coast
    pushQ('warehouse', lvl >= 2 ? Math.min(3, lvl - 1) : pop >= 8 ? 1 : 0, 1.4);
    if (st.trees > 3) pushQ('sawmill', lvl >= 4 ? 2 : lvl >= 2 ? 1 : 0, 1.4);
    if (lvl >= 2 && hasTech('agriculture') && st.farms >= 2) pushQ('mill', lvl >= 4 ? 2 : 1, 1.45);
    if (lvl >= 3 && hasTech('metallurgy') && (st.ironOre > 0 || (count.mine || 0) > 0)) pushQ('smelter', lvl >= 5 ? 2 : 1, 1.4);
    if (lvl >= 3 && hasTech('agriculture') && (count.mill || 0) >= 1) pushQ('bakery', lvl >= 5 ? 2 : 1, 1.35);
    if (st.ore > 0 || ob.stone) {
      const mineTarget = lvl >= 4 ? 3 : lvl >= 3 ? 2 : 1;
      if ((count.mine || 0) < mineTarget) {
        const site = this.findMineSite(city);
        if (site) queen.push({ type: 'mine', target: mineTarget, minR: 0, maxR: 0 });
      }
    }
    // targets at level N cover the requirements of level N+1 so a settlement can keep advancing
    if (dockSpot) pushQ('dock', 1, 1.7);
    pushQ('workshop', lvl >= 3 ? 2 : 0, 1.3);
    pushQ('forge', lvl >= 3 ? 1 : 0, 1.3);
    pushQ('market', lvl >= 4 ? 2 : lvl >= 3 ? 1 : 0, 1.5);
    // 3) military, fortifications, culture and roads: a settlement that reached town level builds its defenses before further growth
    pushQ('barracks', lvl >= 5 ? 2 : lvl >= 2 || this.civAtWar(civ) ? 1 : 0, 1.6);
    pushQ('tower', lvl >= 5 ? 3 : lvl >= 3 ? 2 : 0, 1.5);
    const wallN = city.wallN || (lvl >= 4 ? 16 : 10);
    if (lvl >= 3) {
      if ((count.wall || 0) + (count.gate || 0) >= 2) pushQ('gate', 1, 1.5);
      pushQ('fortress', lvl >= 4 ? 1 : 0, 2.2, 3.4);
      pushQ('wall', wallN - 1, 1.5);
    }
    pushQ('temple', lvl >= 5 ? 2 : lvl >= 3 ? 1 : 0, 1.5);
    pushQ('road', lvl >= 3 ? Math.min(12, 2 + lvl * 2) : 0, 0.85, 1.9);
    // 4) steady growth of housing and fields
    houseNeed();
    pushQ('farm', farmTarget, 1.6);

    const item = queen[0];
    if (!item) return;
    const type = item.type;
    let variant: number | undefined;
    if (type === 'house') {
      variant = houseVariantFor(lvl, civ.race);
      if (!ob.stone) variant = Math.min(variant, 1);
    }
    const sp = specFor(type, variant || 0);
    let needs: Partial<ResourceStock> = { ...sp.needs };
    // race adjustments
    if (civ.race === 'elf') {
      if (type === 'house') needs = { ...needs, wood: Math.max(1, (needs.wood || 1) - 1) };
      if (type === 'farm') needs = { ...needs, wood: Math.max(1, (needs.wood || 1) - 1) };
    } else if (civ.race === 'dwarf') {
      if (type === 'house') needs = { ...needs, wood: Math.max(1, (needs.wood || 1) - 1), stone: (needs.stone || 0) + (variant && variant >= 2 ? 1 : 0) };
      if (type === 'mine') needs = { ...needs, stone: Math.max(2, (needs.stone || 2) - 2) };
    } else if (civ.race === 'orc') {
      if (type === 'barracks') needs = { ...needs, wood: Math.max(2, (needs.wood || 2) - 2) };
    }
    needs = this.resolveNeeds(city, needs);

    let ox = 0;
    let oz = 0;
    let rot = -(this.rng() - 0.5) * 0.45;
    let ore: OreKind | undefined;
    let reserve: number | undefined;
    let maxReserve: number | undefined;
    if (type === 'dock' && dockSpot) {
      ox = dockSpot.ox;
      oz = dockSpot.oz;
    } else if (type === 'wall' || type === 'gate') {
      const spot = this.wallSlotFor(city, type === 'gate');
      if (!spot) return;
      ox = spot.ox;
      oz = spot.oz;
      rot = spot.rot;
    } else if (type === 'mine') {
      const site = this.findMineSite(city);
      if (!site) return;
      ox = site.ox;
      oz = site.oz;
      ore = site.ore;
      reserve = site.reserve;
      maxReserve = site.reserve;
      this.claimCellFor(city, site.cell);
    } else {
      const spot = this.placeBuildingSpot(city, item.minR, item.maxR);
      ox = spot.ox;
      oz = spot.oz;
    }
    const b: Building = {
      type, ox, oz, rot, progress: 0, built: false, seed: this.rng(),
      variant, needs, got: {}, ore, reserve, maxReserve, condition: 100,
      log: [{ day: this.w.day, text: type === 'road' ? 'Начато строительство' : `Начато строительство: ${BUILDING_NAMES[type]}` }],
    };
    city.buildings.push(b);
    if (type !== 'road') {
      logCity(city, this.w, `Начато строительство: ${BUILDING_NAMES[type]}${type === 'house' && variant !== undefined ? ` (${HOUSE_VARIANT_NAMES[variant].toLowerCase()})` : ''}`);
    }
  }

  // ---------------- city tick ----------------
  private updateCity(city: City, tick: number): void {
    const w = this.w;
    const civ = this.civById.get(city.civId);
    if (!civ || !civ.alive) return;
    const dt = 0.5;
    const tr = RACE_TRAITS[civ.race];

    if (tick - city.statsTick >= 10) this.recountCity(city);
    if (city.pop <= 0) {
      city.deadTicks = (city.deadTicks || 0) + 1;
      if (city.deadTicks >= 60) { this.abandonCity(city); return; }
    } else if (city.deadTicks) {
      city.deadTicks = 0;
    }
    const st = city.stats;
    city.official = city.official || city.buildings.some((b) => b.type === 'townhall' && b.built);
    city.foodCap = 40 + (city.official ? city.level * 30 : 0) + st.farms * 10 + st.warehouses * 20;
    city.stockCap = 60 + (city.official ? city.level * 50 : 0) + st.warehouses * 90;
    const cap = city.stockCap;
    city.res.wood = Math.min(city.res.wood, cap);
    city.res.stone = Math.min(city.res.stone, cap);
    city.res.iron = Math.min(city.res.iron, cap);
    city.res.coal = Math.min(city.res.coal, cap);
    city.res.gold = Math.min(city.res.gold, cap * 2);
    city.res.planks = Math.min(city.res.planks, cap);
    city.res.grain = Math.min(city.res.grain, cap);
    city.res.flour = Math.min(city.res.flour, cap);
    city.res.metal = Math.min(city.res.metal, cap);
    city.res.tools = Math.min(city.res.tools, cap);

    // food
    const techMult = 1 + civ.tech * 0.03;
    const season = seasonOf(w.day);
    const farmSeason = SEASON_FARM[season];
    let prod: number;
    if (city.official) {
      prod = (st.farms * 2.0 * tr.foodYield * farmSeason + st.grass * 0.14 * (0.7 + 0.3 * farmSeason) + st.forest * 0.05 + st.jungle * 0.1 + st.swamp * 0.05 +
        st.water * 0.07 + st.savanna * 0.07 + st.mountain * 0.02 + st.desert * 0.01 + st.snow * 0.01 + 0.5 + city.level * 0.45 +
        (st.docks > 0 ? 0.6 : 0)) * techMult;
    } else {
      prod = st.grass * 0.08 + st.forest * 0.03 + st.jungle * 0.06 + 0.2;
    }
    const eat = city.pop * 0.24;
    city.foodRate = prod;
    city.eatRate = eat;
    let starving = 0;
    if (city.official) {
      city.res.food = clamp(city.res.food + (prod - eat) * dt, 0, city.foodCap);
      if (prod < eat) starving = 1;
      if (city.res.food <= 0.3 && city.pop > 0) starving = 1;
    } else {
      city.res.food = clamp(city.res.food + (prod - eat * 0.6) * dt, 0, city.foodCap);
      if (city.res.food <= 0.2) starving = 1;
    }
    city.food = city.res.food;
    city.starving = clamp(city.starving + (starving ? dt * 0.25 : -dt * 0.25), 0, 1);
    if (city.official && city.starving > 0.85 && city.pop > 0 && this.starveCooldown <= 0) {
      const ents = this.game.entities.entities;
      for (let k = 0; k < ents.length; k++) {
        const e = ents[k];
        if (e.alive && e.kind === 'villager' && e.cityId === city.id) {
          this.game.entities.killEntity(e, 'starve');
          break;
        }
      }
      this.starveCooldown = 60;
      if (this.rng() < 0.3) this.emit(civ, 'starve', `В поселении ${cityLabel(city)} начался голод`, city.cx + 0.5, city.cy + 0.5);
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
    const lvl = city.official ? city.level : 0;
    const hTarget = clamp(
      60 + Math.min(18, civ.culture * 0.25) + lvl * 3 + Math.min(6, ally * 3) + Math.min(4, trade) + (city.official ? 0 : 6) +
      Math.min(6, st.temples * 3) + Math.min(4, st.markets * 2) - city.starving * 28 - atWar - city.underSiege * 20, 0, 100);
    city.happiness += (hTarget - city.happiness) * Math.min(1, dt * 0.12);

    // growth (winter slows births)
    if (city.official) {
      const capacity = houseCapacity(city);
      if (prod > eat && city.res.food > 2 && city.pop < capacity && !city.starving) {
        const seasonGrowth = season === 3 ? 0.72 : 1;
        city.growthAcc += (prod - eat) * dt * 0.22 * RACES[civ.race].growth * (0.6 + city.happiness / 160) * seasonGrowth;
        const need = 6 + city.pop * 0.85;
        if (city.growthAcc >= need) {
          if (this.spawnVillager(civ, city, { child: true })) city.growthAcc = 0;
          else city.growthAcc = need;
        }
      } else if (city.growthAcc > 0) {
        city.growthAcc = Math.max(0, city.growthAcc - dt * 0.05);
      }
    }

    // level progression: only by real conditions
    if (city.official && city.level < 6) {
      const reqs = levelRequirements(city, civ);
      if (reqs.length > 0 && reqs.every((r) => r.ok)) {
        city.level++;
        city.maxHp += 60;
        city.hp = Math.min(city.maxHp, city.hp + 60);
        const nm = levelName(city.level);
        logCity(city, w, `Поселение достигло нового уровня: ${nm}.`);
        this.emit(civ, city.level === 6 ? 'capital' : 'city', `${city.name} — теперь ${nm} (уровень ${city.level})`, city.cx + 0.5, city.cy + 0.5);
        this.game.fx?.ringAt(city.cx + 0.5, city.cy + 0.5, 4 + city.level, parseInt(civ.color.slice(1), 16), 0.9);
        this.recountCity(city);
      }
    }

    // gradual territory expansion driven by density, housing and stocks
    if (city.official) {
      const capacity = houseCapacity(city);
      const density = capacity > 0 ? city.pop / capacity : 0;
      const hasStock = city.res.wood + city.res.stone >= 6;
      const grow = 0.5 + density * 1.3 + city.level * 0.12 + (hasStock ? 0.25 : 0) - (city.freeCells < 6 ? 0.35 : 0) - city.starving * 1.5;
      city.expandAcc += grow;
      if (city.expandAcc >= 9) {
        city.expandAcc = 0;
        this.claimPulse(city, 2 + city.level);
      }
    } else {
      city.expandAcc += 0.45;
      if (city.expandAcc >= 6) {
        city.expandAcc = 0;
        this.claimPulse(city, 2);
      }
    }

    // young trees take root around the settlement: forests recover from felling
    this.regrowForest(city);

    // building wear: rain and time slowly wear down built structures (builders repair them)
    const S = w.size;
    const ccx = clamp(city.cx, 0, S - 1);
    const ccy = clamp(city.cy, 0, S - 1);
    const rainHere = w.rain[ccy * S + ccx];
    const wear = (0.012 + (rainHere > 0.42 ? 0.024 : 0)) * dt;
    for (const b of city.buildings) {
      if (!b.built || b.type === 'road') continue;
      const cond = b.condition ?? 100;
      if (cond > 18) b.condition = Math.max(18, cond - wear * (b.type === 'townhall' ? 0.6 : 1));
    }

    // construction: every site with its materials on hand advances, the crew's pace is shared between them
    this.ensureCityBuildings(city, civ);
    const toolBonus = 1 + Math.min(0.24, city.res.tools * 0.015);
    const engBonus = (civ.techs && civ.techs.includes('engineering')) ? 1.12 : 1;
    const nB = city.buildings.length;
    let ready = 0;
    for (let bi = 0; bi < nB; bi++) {
      const b = city.buildings[bi];
      if (!b.built && this.materialsReady(b)) ready++;
    }
    if (ready > 0) {
      const builders = this.builderCount.get(city.id) || 0;
      const speed = (0.18 + builders * 0.27) * tr.buildSpeed * (1 + civ.tech * 0.03 + st.workshops * 0.08) * toolBonus * engBonus / ready;
      for (let bi = 0; bi < nB; bi++) {
        const b = city.buildings[bi];
        if (b.built || !this.materialsReady(b)) continue;
        const spec = specFor(b.type, b.variant || 0);
        b.progress = Math.min(1, b.progress + dt * speed / Math.max(0.5, spec.buildTime));
        if (b.progress >= 1) {
          b.progress = 1;
          b.built = true;
          b.condition = 100;
          const bx = city.cx + 0.5 + b.ox;
          const by = city.cy + 0.5 + b.oz;
          this.game.fx?.burstAt(bx, by, 'smoke', 0.5);
          this.game.fx?.burstAt(bx, by, 'spark', 0.45);
          if (b.type === 'townhall' && !city.official) {
            this.completeTownhall(city, civ);
          } else {
            b.log = b.log || [];
            const upgraded = b.type === 'house' && b.log.some((l) => l.text.startsWith('Начато улучшение'));
            logCity(city, w, upgraded
              ? `Улучшение завершено: ${HOUSE_VARIANT_NAMES[b.variant || 0].toLowerCase()}.`
              : `Построено: ${BUILDING_NAMES[b.type]}${b.type === 'house' ? ` (${HOUSE_VARIANT_NAMES[b.variant || 0].toLowerCase()})` : ''}.`);
            b.log.push({ day: w.day, text: upgraded ? 'Улучшение завершено' : 'Строительство завершено' });
            if (b.log.length > 12) b.log.splice(0, b.log.length - 12);
          }
          this.recountCity(city);
        }
      }
    }

    if (city.underSiege > 0 && tick - city.lastSiegeTick > 80) city.underSiege = 0;
  }

  /** forests regrow around settled land: dense stands spread outward, abandoned clearings slowly get new seeds */
  private regrowForest(city: City): void {
    const w = this.w;
    const S = w.size;
    const R = Math.min(16, 6 + city.radius);
    const R2 = R * R;
    let bCells: number[] | null = null;
    const eligible = (x: number, y: number): number => {
      if (x < 1 || y < 1 || x >= S - 1 || y >= S - 1) return -1;
      const i = y * S + x;
      const b = w.biome[i] as Biome;
      if (b !== Biome.Forest && b !== Biome.Grass && b !== Biome.Jungle && b !== Biome.Savanna &&
        b !== Biome.Swamp && b !== Biome.Tundra) return -1;
      if (w.isWater(i)) return -1;
      const l = w.treesByCell[i];
      if (l && l.length >= 3) return -1;
      if (woodTreesAt(w, i) > 0) return -1;
      if (!bCells) {
        bCells = [];
        for (const bb of city.buildings) bCells.push(this.cellOfBuilding(city, bb));
      }
      if (bCells.includes(i)) return -1;
      return i;
    };
    for (let a = 0; a < 2; a++) {
      // look for a stand of trees to spread from
      let sx = -1;
      let sy = -1;
      for (let k = 0; k < 6; k++) {
        const dx = Math.round((this.rng() * 2 - 1) * R);
        const dy = Math.round((this.rng() * 2 - 1) * R);
        if (dx * dx + dy * dy > R2) continue;
        const x = city.cx + dx;
        const y = city.cy + dy;
        if (x < 1 || y < 1 || x >= S - 1 || y >= S - 1) continue;
        if (woodTreesAt(w, y * S + x) > 0) { sx = x; sy = y; break; }
      }
      if (sx >= 0) {
        const x = sx + Math.floor(this.rng() * 5) - 2;
        const y = sy + Math.floor(this.rng() * 5) - 2;
        if (this.rng() >= 0.22) continue;
        const i = eligible(x, y);
        if (i >= 0) growTree(w, i, this.rng);
      } else {
        // no stand nearby: a rare wind-blown seed takes root in open fertile land
        const dx = Math.round((this.rng() * 2 - 1) * R);
        const dy = Math.round((this.rng() * 2 - 1) * R);
        if (dx * dx + dy * dy > R2) continue;
        if (this.rng() >= 0.03) continue;
        const i = eligible(city.cx + dx, city.cy + dy);
        if (i >= 0) growTree(w, i, this.rng);
      }
    }
  }

  // ---------------- jobs & army ----------------
  private assignJobs(city: City, civ: Civ): void {
    const ents = this.game.entities.entities;
    const adults: Entity[] = [];
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.alive && e.kind === 'villager' && e.cityId === city.id && e.civId === civ.id && e.age >= CHILD_AGE) adults.push(e);
    }
    if (adults.length === 0) {
      this.builderCount.set(city.id, 0);
      return;
    }
    const n = adults.length;
    const st = city.stats;
    const res = city.res;
    const lvl = city.official ? city.level : 0;
    const unbuilt = city.buildings.some((b) => !b.built);
    const want: Record<string, number> = {};
    const rest: Role[] = [
      'builder', 'woodcutter', 'miner', 'sailor', 'farmer', 'miller', 'baker', 'carpenter', 'smelter', 'smith',
      'fisher', 'hunter', 'trader', 'healer', 'teacher', 'explorer',
    ];

    const firstUnbuilt = city.buildings.find((b) => !b.built);
    let needWood = false;
    let needStone = false;
    if (firstUnbuilt) {
      const nd = firstUnbuilt.needs || {};
      const gt = firstUnbuilt.got || {};
      needWood = (nd.wood || 0) - (gt.wood || 0) > 0.01;
      needStone = (nd.stone || 0) - (gt.stone || 0) > 0.01;
    }

    // resources reachable from the settlement: trees for wood, rocks / ore for stone
    this.ensureOre();
    const w = this.w;
    const S = w.size;
    const scanR = Math.min(15, Math.ceil(5 + city.radius));
    let nearTrees = 0;
    let minerPossible = st.mines > 0;
    for (let dy = -scanR; dy <= scanR; dy++) {
      const y = city.cy + dy;
      if (y < 0 || y >= S) continue;
      for (let dx = -scanR; dx <= scanR; dx++) {
        const x = city.cx + dx;
        if (x < 0 || x >= S) continue;
        if (dx * dx + dy * dy > scanR * scanR) continue;
        const i = y * S + x;
        if (woodTreesAt(w, i) > 0) nearTrees++;
        if (!minerPossible && !w.isWater(i) && w.lava[i] <= 0.15 && w.fire[i] <= 0.2 &&
          (w.biome[i] === Biome.Mountain || w.elev[i] > 0.66 || w.biome[i] === Biome.Ash || w.ore[i] > 0.24)) minerPossible = true;
      }
    }

    want.builder = unbuilt ? Math.min(4, Math.max(1, Math.floor(n * 0.3))) : 0;

    const woodTarget = 16 + lvl * 10 + (unbuilt ? 14 : 0);
    const woodNeed = res.wood < woodTarget;
    const woodPossible = nearTrees > 0;
    want.woodcutter = woodPossible ? (woodNeed ? Math.min(4, Math.max(1, Math.floor(n * 0.3))) : Math.min(2, Math.floor(n * 0.12))) : 0;

    const stoneNeed = res.stone < 12 + lvl * 8;
    want.miner = (stoneNeed || st.mines > 0) && minerPossible ? Math.min(4, Math.max(1, Math.floor(n * 0.24)) + (civ.race === 'dwarf' ? 1 : 0)) : 0;

    // only when the stockpile cannot cover the current site do gatherers outrank builders
    const first: Role[] = [];
    if (needWood && res.wood < 3 && woodPossible) first.push('woodcutter');
    if (needStone && res.stone < 2 && minerPossible) first.push('miner');
    const order: Role[] = [...first, ...rest.filter((r) => !first.includes(r))];

    const farmWork = Math.max(st.farms, city.official ? 1 : 0);
    want.farmer = Math.min(farmWork, Math.max(0, Math.floor(n * 0.42)));

    want.fisher = st.water > 4 ? Math.min(2, Math.floor(n * 0.14)) : 0;

    const foodLow = res.food < city.foodCap * 0.55;
    want.hunter = (foodLow || want.farmer < 2) ? Math.min(2, Math.max(city.official ? 1 : 0, Math.floor(n * 0.12))) : 0;
    if (n < 4) want.hunter = Math.min(want.hunter, 0);

    want.trader = st.markets > 0 ? Math.min(2, Math.max(1, Math.floor(n * 0.08))) : 0;
    want.explorer = city.official && (lvl >= 3 || city.pop >= 20) && n >= 8 ? 1 : 0;

    // professions of the production chains, services and the fleet
    const techs = civ.techs || [];
    want.miller = st.mills > 0 ? Math.min(st.mills, Math.max(1, Math.floor(n * 0.14))) : 0;
    want.baker = st.bakeries > 0 ? Math.min(st.bakeries, Math.max(1, Math.floor(n * 0.12))) : 0;
    want.carpenter = st.sawmills > 0 ? Math.min(2, Math.max(1, Math.floor(n * 0.1))) : 0;
    want.smith = st.forges > 0 ? Math.min(2, Math.max(1, Math.floor(n * 0.08))) : 0;
    want.smelter = st.smelters > 0 ? Math.min(st.smelters, Math.max(1, Math.floor(n * 0.08))) : 0;
    want.sailor = st.docks > 0 && techs.includes('shipbuilding') ? Math.min(2, Math.max(1, Math.floor(n * 0.08))) : 0;
    want.healer = st.temples > 0 && techs.includes('medicine') ? 1 : 0;
    want.teacher = city.official && techs.includes('education') && city.children > 0 ? 1 : 0;

    const cur: Record<string, number> = {};
    for (const k of order) cur[k] = 0;
    const pool: Entity[] = [];
    for (const e of adults) {
      if (e.kind === 'villager') pool.push(e);
    }
    // single pass in priority order: keep current holders of a role, then fill its
    // remaining slots from idle villagers / surplus holders of lower-priority roles
    for (const key of order) {
      const wnt = want[key] || 0;
      for (let k = 0; k < pool.length && cur[key] < wnt; k++) {
        if (pool[k].role === key) {
          cur[key]++;
          pool.splice(k, 1);
          k--;
        }
      }
      while (cur[key] < wnt && pool.length > 0) {
        // pick the most suitable idle villager for this profession (affinity from stats, traits and skills)
        let bestI = -1;
        let bestS = -1e9;
        for (let i = 0; i < pool.length; i++) {
          const c = pool[i];
          const sc = (c.role === 'villager' ? 30 : 0) + jobAffinity(c, key) + this.rng() * 2.5;
          if (sc > bestS) { bestS = sc; bestI = i; }
        }
        if (bestI < 0) break;
        const e = pool.splice(bestI, 1)[0];
        this.setRole(e, city, key);
        cur[key]++;
      }
    }
    for (const e of pool) this.setRole(e, city, 'villager');
    // builders work with personal efficiency: strong / hardworking / skilled builders advance construction faster
    let bPower = 0;
    for (const e of adults) {
      if (e.role === 'builder' || e.role === 'carpenter') bPower += workMult(e, 'builder') * (e.role === 'builder' ? 1 : 0.45);
    }
    this.builderCount.set(city.id, bPower);
  }

  private setRole(e: Entity, city: City, role: Role): void {
    if (e.role === role) return;
    if (e.haulAmt > 0) {
      const hk = CARRY_KIND[e.haulKind];
      if (hk) this.addCityRes(city, hk, e.haulAmt);
    }
    e.role = role;
    e.hasWork = false;
    e.timer = 0;
    e.state = 'idle';
    e.task = '';
    e.targetCell = -1;
    e.carry = 0;
    e.stuckT = 0;
    e.bestDist = 999;
    e.targetId = 0;
    e.jobIdx = -1;
    e.haulKind = 0;
    e.haulAmt = 0;
    e.path = null;
    e.pathI = 0;
    if (role !== 'villager' && role !== 'settler' && role !== 'soldier' && e.lastRole !== role) {
      e.lastRole = role;
      lifeEvent(e, this.w.day, `Освоил(а) профессию: ${ROLE_NAMES[role]}`);
    }
    if (role === 'villager' && e.lastRole && e.lastRole !== 'villager') {
      lifeEvent(e, this.w.day, `Оставил(а) профессию: ${ROLE_NAMES[e.lastRole as Role]}`);
      e.lastRole = 'villager';
    }
  }

  private manageArmy(civ: Civ): void {
    const ents = this.game.entities.entities;
    const order = this.getArmyOrder(civ);
    let barracks = 0;
    let officialCities = 0;
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (!c || !c.official) continue;
      officialCities++;
      barracks += c.stats.barracks;
    }
    const soldiers: Entity[] = [];
    const villagers: Entity[] = [];
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (!e.alive || e.civId !== civ.id) continue;
      if (e.kind === 'soldier') soldiers.push(e);
      else if (e.kind === 'villager') villagers.push(e);
    }
    civ.soldiers = soldiers.length;
    if (officialCities === 0) {
      for (const e of soldiers) {
        e.kind = 'villager';
        e.role = 'villager';
        e.hp = e.maxHp = SPECIES[civ.race].hp;
        e.scale = SPECIES[civ.race].scale;
        e.state = 'idle';
        e.timer = 1 + Math.random() * 2;
        e.garrisonIdx = -1;
      }
      civ.soldiers = this.game.entities.countCivSoldiers(civ.id);
      return;
    }
    const desired = order
      ? Math.min(16 + barracks * 5, Math.floor(civ.pop * 0.42))
      : Math.min(6, 1 + barracks * 2);
    let deficit = desired - soldiers.length;
    const peaceCap = Math.floor(civ.pop * 0.2);
    if (deficit > 0 && civ.pop >= 6 && (order || soldiers.length < peaceCap)) {
      for (let k = villagers.length - 1; k >= 0 && deficit > 0; k--) {
        if (civ.gold < 6) break;
        const e = villagers[k];
        if (e.role === 'builder' || e.age < CHILD_AGE) continue;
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
        e.jobIdx = -1;
        e.garrisonIdx = -1;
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
        e.garrisonIdx = -1;
        deficit++;
      }
    }
    // garrison posts: towers, barracks and fortresses keep a few soldiers on duty at home
    const posts: { cityId: number; bIdx: number; slots: number }[] = [];
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (!c || !c.official) continue;
      for (let bi = 0; bi < c.buildings.length; bi++) {
        const b = c.buildings[bi];
        if (!b.built) continue;
        if (b.type === 'tower') posts.push({ cityId: c.id, bIdx: bi, slots: 1 });
        else if (b.type === 'fortress') posts.push({ cityId: c.id, bIdx: bi, slots: 3 });
        else if (b.type === 'barracks') posts.push({ cityId: c.id, bIdx: bi, slots: 1 });
      }
    }
    const used = new Map<string, number>();
    for (const e of soldiers) {
      if (!e.alive) continue;
      if (typeof e.garrisonIdx !== 'number' || e.garrisonIdx < 0) continue;
      const c = this.cityById.get(e.cityId);
      const b = c && c.buildings[e.garrisonIdx];
      const cap = b && b.built ? (GARRISON_SLOTS[b.type] || 0) : 0;
      if (!b || cap <= 0) { e.garrisonIdx = -1; continue; }
      const key = `${e.cityId}:${e.garrisonIdx}`;
      const n = used.get(key) || 0;
      if (n >= cap) { e.garrisonIdx = -1; continue; }
      used.set(key, n + 1);
    }
    for (const p of posts) {
      const key = `${p.cityId}:${p.bIdx}`;
      let n = used.get(key) || 0;
      for (const e of soldiers) {
        if (n >= p.slots) break;
        if (!e.alive || e.cityId !== p.cityId) continue;
        if (typeof e.garrisonIdx === 'number' && e.garrisonIdx >= 0) continue;
        e.garrisonIdx = p.bIdx;
        e.kind = 'soldier';
        e.role = 'soldier';
        e.path = null;
        e.pathI = 0;
        e.state = 'idle';
        e.timer = 0.4 + Math.random();
        e.task = '';
        n++;
      }
      used.set(key, n);
    }
    civ.soldiers = this.game.entities.countCivSoldiers(civ.id);
  }

  notifyKill(civ: Civ, victim: Entity): void {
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
      for (const c of this.civs) {
        if (!c.alive || c.id === a.id || c.id === b.id) continue;
        const rAc = a.rel[c.id];
        const rCb = c.rel[b.id];
        if (rAc && rCb && rAc.state === 'alliance' && rCb.state !== 'war' && rCb.state !== 'alliance' && this.rng() < 0.65) {
          this.declareWar(c, b, true);
        }
      }
    }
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

  private hasOfficialCity(civ: Civ): boolean {
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (c && c.official) return true;
    }
    return false;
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
      if (!this.hasOfficialCity(other)) continue;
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
      if (!b.needs) b.needs = { ...specFor(b.type, b.variant || 0).needs };
      b.got = {};
      this.recountCity(city);
      const bx = city.cx + 0.5 + b.ox;
      const by = city.cy + 0.5 + b.oz;
      this.game.fx?.burstAt(bx, by, 'explosion', 1.1);
      this.game.fx?.burstAt(bx, by, 'smoke', 1.3);
    }
  }

  private releaseOwner(civId: number): void {
    const w = this.w;
    const tag = civId + 1;
    let any = false;
    for (let i = 0; i < TILES; i++) {
      if (w.owner[i] === tag) {
        w.owner[i] = 0;
        recomputeColor(w, i);
        w.markDirtyCell(i);
        any = true;
      }
    }
    if (any) w.territoryVersion++;
  }

  private captureCity(city: City, newCiv: Civ): void {
    const oldCiv = this.civById.get(city.civId);
    if (!oldCiv || oldCiv.id === newCiv.id) return;
    const wasCapital = city.capital;
    const oldPop = city.pop;
    oldCiv.cities = oldCiv.cities.filter((id) => id !== city.id);

    // territory changes hands
    this.recolorCityCells(city, newCiv.id);
    if (!wasCapital) {
      city.capital = false;
      city.color = shadeColor(newCiv.color, city.id % 2 === 0 ? 0.16 : -0.1);
    } else {
      city.color = newCiv.color;
    }
    this.w.cityColors[city.id] = hexToLinear(city.color);
    for (let i = 0; i < TILES; i++) {
      if (this.w.cityOwner[i] === city.id + 1) { recomputeColor(this.w, i); this.w.markDirtyCell(i); }
    }
    this.w.territoryVersion++;

    const ents = this.game.entities.entities;
    let newPop = 0;
    for (let k = ents.length - 1; k >= 0; k--) {
      const e = ents[k];
      if (!e.alive || e.civId !== oldCiv.id) continue;
      if (e.kind === 'soldier') {
        this.notifyKill(newCiv, e);
        this.game.entities.killEntity(e, 'battle');
      } else if (e.cityId === city.id) {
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
        e.jobIdx = -1;
        e.role = e.kind === 'settler' ? 'villager' : e.role;
        if (e.kind === 'settler') e.kind = 'villager';
        if (e.kind === 'villager') newPop++;
      }
    }
    oldCiv.pop = Math.max(0, oldCiv.pop - oldPop);
    oldCiv.soldiers = this.game.entities.countCivSoldiers(oldCiv.id);

    newCiv.gold += 12 + city.level * 6;
    city.res.gold = 0;
    for (let k = city.buildings.length - 1; k >= 0; k--) {
      const b = city.buildings[k];
      if (b.type === 'townhall') continue;
      const r = this.rng();
      if (r < 0.28) {
        city.buildings.splice(k, 1);
      } else if (r < 0.6 && b.built) {
        b.built = false;
        b.progress = 0;
        if (!b.needs) b.needs = { ...specFor(b.type, b.variant || 0).needs };
        b.got = {};
      }
    }

    city.civId = newCiv.id;
    city.pop = 0;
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
    this.emitMulti([oldCiv, newCiv], 'captured', `Город ${cityLabel(city)} перешёл к ${newCiv.name} (захвачен у ${oldCiv.name})`, city.cx + 0.5, city.cy + 0.5);

    if (oldCiv.cities.length === 0) {
      this.destroyCiv(oldCiv, newCiv);
      return;
    }
    if (wasCapital) {
      const newCapId = oldCiv.cities[0];
      const nc = this.cityById.get(newCapId);
      if (nc) {
        nc.capital = true;
        nc.color = oldCiv.color;
        this.w.cityColors[nc.id] = hexToLinear(oldCiv.color);
        oldCiv.capital = nc.id;
        this.emit(oldCiv, 'capital', `Столица ${oldCiv.name} перенесена в ${cityLabel(nc)}`, nc.cx + 0.5, nc.cy + 0.5);
      }
    }
  }

  destroyCiv(civ: Civ, by?: Civ): void {
    if (!civ.alive) return;
    civ.alive = false;
    const ents = this.game.entities.entities;
    for (let k = ents.length - 1; k >= 0; k--) {
      const e = ents[k];
      if (e.alive && e.civId === civ.id) this.game.entities.killEntity(e, 'civ_gone');
    }
    for (const id of civ.cities) {
      const city = this.cityById.get(id);
      if (!city) continue;
      this.clearCityCells(city);
      const idx = this.cities.indexOf(city);
      if (idx >= 0) this.cities.splice(idx, 1);
      this.cityById.delete(id);
    }
    civ.cities = [];
    civ.pop = 0;
    civ.soldiers = 0;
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

  private abandonCity(city: City): void {
    const civ = this.civById.get(city.civId);
    const w = this.w;
    this.clearCityCells(city);
    const idx = this.cities.indexOf(city);
    if (idx >= 0) this.cities.splice(idx, 1);
    this.cityById.delete(city.id);
    if (!civ) return;
    civ.cities = civ.cities.filter((id) => id !== city.id);
    this.emit(civ, 'destroyed', `Поселение ${city.official ? city.name : 'Стоянка основателей'} опустело и было покинуто`, city.cx + 0.5, city.cy + 0.5);
    if (civ.cities.length === 0) {
      this.destroyCiv(civ);
      return;
    }
    if (city.capital) {
      const nc = this.cityById.get(civ.cities[0]);
      if (nc) {
        nc.capital = true;
        nc.color = civ.color;
        w.cityColors[nc.id] = hexToLinear(civ.color);
        civ.capital = nc.id;
      }
    }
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
    city.color = newCiv.color;
    this.w.cityColors[city.id] = hexToLinear(newCiv.color);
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
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (!e.alive || e.civId !== oldCiv.id || e.cityId !== city.id) continue;
      e.civId = newCiv.id;
      e.jobIdx = -1;
      e.carry = 0;
      e.task = '';
      e.state = 'idle';
    }
    oldCiv.pop = Math.max(0, oldCiv.pop - oldPop);
    this.recolorCityCells(city, newCiv.id);
    for (let i = 0; i < TILES; i++) {
      if (this.w.cityOwner[i] === city.id + 1) { recomputeColor(this.w, i); this.w.markDirtyCell(i); }
    }
    this.w.territoryVersion++;
    this.recountCity(city);
    newCiv.pop = city.pop;
    logCity(city, this.w, `Восстание! Поселение провозгласило независимость.`);
    const rel: Relation = { op: -70, state: 'war', until: 0, trade: false, warStart: this.w.tick };
    newCiv.rel[oldCiv.id] = rel;
    oldCiv.rel[newCiv.id] = rel;
    oldCiv.warPlans[newCiv.id] = { targetCity: -1, fromCity: -1, path: null, tick: -999, failed: false };
    newCiv.warPlans[oldCiv.id] = { targetCity: -1, fromCity: -1, path: null, tick: -999, failed: false };
    this.emitMulti([oldCiv, newCiv], 'revolt', `Город ${city.name} восстал и провозгласил государство ${newCiv.name}`, city.cx + 0.5, city.cy + 0.5);
    this.game.fx?.ringAt(city.cx + 0.5, city.cy + 0.5, 6, parseInt(newCiv.color.slice(1), 16), 1.0);
  }

  /** peaceful unification of two friendly settlements of the same race into one state */
  private mergeCivs(keep: Civ, join: Civ): void {
    for (const id of join.cities) {
      const city = this.cityById.get(id);
      if (!city) continue;
      city.civId = keep.id;
      city.unhappyTicks = 0;
      if (city.capital) city.capital = false;
      this.recolorCityCells(city, keep.id);
      for (let i = 0; i < TILES; i++) {
        if (this.w.cityOwner[i] === city.id + 1) { recomputeColor(this.w, i); this.w.markDirtyCell(i); }
      }
      keep.cities.push(id);
      logCity(city, this.w, `Поселение вошло в состав государства ${keep.name}.`);
    }
    const ents = this.game.entities.entities;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.alive && e.civId === join.id) {
        e.civId = keep.id;
        e.jobIdx = -1;
        e.carry = 0;
      }
    }
    keep.pop += join.pop;
    keep.soldiers += join.soldiers;
    keep.gold += join.gold;
    keep.culture += join.culture * 0.5;
    keep.peakPop = Math.max(keep.peakPop, keep.pop);
    keep.peakCities = Math.max(keep.peakCities, keep.cities.length);
    keep.history.push(...join.history.slice(-10));
    join.alive = false;
    join.cities = [];
    join.pop = 0;
    join.soldiers = 0;
    const joinTag = join.id + 1;
    for (let i = 0; i < TILES; i++) {
      if (this.w.owner[i] === joinTag) {
        this.w.owner[i] = keep.id + 1;
        recomputeColor(this.w, i);
        this.w.markDirtyCell(i);
      }
    }
    this.w.territoryVersion++;
    for (const o of this.civs) {
      if (!o.alive || o.id === keep.id || o.id === join.id) continue;
      const rj = o.rel[join.id];
      const rk = keep.rel[o.id];
      if (rj) {
        if (rk) {
          rk.op = clamp(Math.max(rk.op, rj.op), -100, 100);
          if (rj.trade) rk.trade = true;
          if (rj.state === 'alliance' && rk.state === 'peace') rk.state = 'alliance';
          o.rel[keep.id] = rk;
        } else {
          keep.rel[o.id] = rj;
          o.rel[keep.id] = rj;
        }
        delete o.rel[join.id];
      }
      delete o.warPlans[join.id];
    }
    delete keep.rel[join.id];
    delete keep.warPlans[join.id];
    this.emitMulti([keep, join], 'alliance', `${keep.name} и ${join.name} объединились в единое государство ${keep.name}`, undefined, undefined);
  }

  private considerMerge(civ: Civ, _tick: number): void {
    for (const other of this.civs) {
      if (!other.alive || other.id === civ.id) continue;
      if (other.race !== civ.race) continue;
      const rel = civ.rel[other.id];
      if (!rel || rel.state !== 'peace' || rel.op < 60) continue;
      if (civ.cities.length + other.cities.length > 8) continue;
      if (this.rng() > 0.08) continue;
      const keep = (civ.cities.length > other.cities.length || (civ.cities.length === other.cities.length && civ.pop >= other.pop)) ? civ : other;
      const join = keep === civ ? other : civ;
      this.mergeCivs(keep, join);
      return;
    }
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

  private siteScoreRace(race: RaceId, x: number, y: number): number {
    const w = this.w;
    const def = RACES[race];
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
    const maxCities = Math.min(7, 1 + Math.floor(civ.peakPop / 20));
    if (civ.cities.length >= maxCities) return;
    const cost = 30 + 20 * civ.cities.length;
    if (civ.gold < cost) return;
    if (this.countSettlers(civ) > 0) return;
    const w = this.w;
    const S = w.size;
    const needPop = 14 + civ.cities.length * 2;
    const parents = civ.cities
      .map((id) => this.cityById.get(id))
      .filter((c): c is City => !!c && c.official && c.level >= 2 && c.pop >= needPop && tick >= c.nextSettle)
      .sort((a, b) => b.pop - a.pop);
    if (parents.length === 0) return;
    const parent = parents[0];
    let best: { x: number; y: number; s: number } | null = null;
    for (let k = 0; k < 30; k++) {
      const ang = this.rng() * Math.PI * 2;
      const dist = 11 + this.rng() * 15;
      const x = Math.floor(parent.cx + Math.cos(ang) * dist);
      const y = Math.floor(parent.cy + Math.sin(ang) * dist);
      if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) continue;
      const ci = y * S + x;
      if (!this.game.terrain.setPassableCheck(ci)) continue;
      let okN = 0;
      for (const d of [1, -1, S, -S, S + 1, S - 1, -S + 1, -S - 1]) if (this.game.terrain.setPassableCheck(ci + d)) okN++;
      if (okN < 5) continue;
      if (w.lava[ci] > 0.05 || w.fire[ci] > 0.2) continue;
      if (w.cityOwner[ci] !== 0 || w.owner[ci] !== 0) continue;
      let tooClose = false;
      for (const c of this.cities) {
        if (Math.hypot(c.cx - x, c.cy - y) < 9) { tooClose = true; break; }
      }
      if (tooClose) continue;
      this.ensureComponents();
      if (this.comp[ci] !== this.comp[parent.cy * S + parent.cx]) continue;
      const sc = this.siteScoreRace(civ.race, x, y) + this.rng() * 2;
      if (!best || sc > best.s) best = { x, y, s: sc };
    }
    if (!best) {
      parent.nextSettle = tick + 200;
      return;
    }
    if (!this.game.entities.findPath(parent.cx + 0.5, parent.cy + 0.5, best.x + 0.5, best.y + 0.5)) {
      // no walkable route (bays, cliffs): wait for a better spot instead of stranding settlers
      parent.nextSettle = tick + 300;
      return;
    }
    const site = best;
    const send = Math.min(4, Math.max(2, Math.floor(parent.pop * 0.2)));
    if (parent.pop - send < 4) return;
    const nc = this.createFoundingCity(civ, site.x, site.y, { capital: false, silent: true });
    if (!nc) {
      parent.nextSettle = tick + 200;
      return;
    }
    parent.nextSettle = tick + 550 + Math.floor(this.rng() * 450);
    civ.gold -= cost;
    let spawned = 0;
    for (let k = 0; k < send; k++) {
      const a = (k / send) * Math.PI * 2;
      const px = parent.cx + 0.5 + Math.cos(a) * 1.2;
      const py = parent.cy + 0.5 + Math.sin(a) * 1.2;
      if (!this.game.entities.passableAt(px, py)) continue;
      const e = this.game.entities.spawnEntity(civ.race, px, py, 'settler', {
        civId: civ.id, cityId: nc.id, role: 'settler', name: randPersonName(this.rng, civ.race), age: (20 + Math.random() * 18) * 24,
      });
      if (e) spawned++;
    }
    if (spawned === 0) {
      // roll back camp: remove camp city
      civ.cities = civ.cities.filter((id) => id !== nc.id);
      this.cities = this.cities.filter((c) => c.id !== nc.id);
      this.cityById.delete(nc.id);
      this.clearCityCells(nc);
      civ.gold += cost;
      return;
    }
    parent.pop = Math.max(0, parent.pop - spawned);
    logCity(parent, w, `Переселенцы (${spawned} чел.) отправились основывать новое поселение.`);
    this.emit(civ, 'city', `Переселенцы из ${parent.name} отправились основывать новое поселение`, site.x + 0.5, site.y + 0.5);
  }

  /** are the two cells connected by land? */
  sameLandmass(ax: number, ay: number, bx: number, by: number): boolean {
    const S = this.w.size;
    this.ensureComponents();
    const a = this.comp[clamp(ay, 0, S - 1) * S + clamp(ax, 0, S - 1)];
    const b = this.comp[clamp(by, 0, S - 1) * S + clamp(bx, 0, S - 1)];
    return a >= 0 && a === b;
  }

  /** overseas colony site check: unowned coastal land on another landmass, away from existing settlements */
  isValidColonySite(civ: Civ, x: number, y: number): boolean {
    const w = this.w;
    const S = w.size;
    if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) return false;
    const ci = y * S + x;
    if (!this.game.terrain.setPassableCheck(ci)) return false;
    if (w.lava[ci] > 0.05 || w.fire[ci] > 0.2) return false;
    if (w.cityOwner[ci] !== 0 || w.owner[ci] !== 0) return false;
    for (const c of this.cities) if (Math.hypot(c.cx - x, c.cy - y) < 9) return false;
    let okN = 0;
    for (const d of [1, -1, S, -S, S + 1, S - 1, -S + 1, -S - 1]) if (this.game.terrain.setPassableCheck(ci + d)) okN++;
    if (okN < 5) return false;
    let coast = false;
    for (let dy = -3; dy <= 3 && !coast; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy > 9) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        if (w.isWater(ny * S + nx)) { coast = true; break; }
      }
    }
    if (!coast) return false;
    this.ensureComponents();
    const k = this.comp[ci];
    if (k < 0) return false;
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (c && this.comp[c.cy * S + c.cx] === k) return false;
    }
    return true;
  }

  /** how many overseas colonies the population can sustain (independent of land conquests) */
  maxOverseasColonies(civ: Civ): number {
    return 1 + Math.floor(civ.peakPop / 60);
  }

  /** settlements the civilization holds on landmasses other than its capital's */
  overseasColonies(civ: Civ): number {
    const S = this.w.size;
    this.ensureComponents();
    const cap = this.cityById.get(civ.capital);
    if (!cap) return 0;
    const k = this.comp[cap.cy * S + cap.cx];
    let n = 0;
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (c && c.id !== cap.id && this.comp[c.cy * S + c.cx] !== k) n++;
    }
    return n;
  }

  /** found an overseas colony: settlers disembark at the shore and walk to the camp site */
  foundSeaColony(civ: Civ, x: number, y: number, count: number, shipX: number, shipY: number): City | null {
    const w = this.w;
    const S = w.size;
    if (!this.isValidColonySite(civ, x, y)) return null;
    if (this.overseasColonies(civ) >= this.maxOverseasColonies(civ)) return null;
    const nc = this.createFoundingCity(civ, x, y, { capital: false, silent: true });
    if (!nc) return null;
    // landing point: passable shore cell nearest to the ship that lies on the camp's landmass
    let lx = x;
    let ly = y;
    let bestLand = 1e9;
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx < 2 || cy < 2 || cx >= S - 2 || cy >= S - 2) continue;
        if (!this.game.terrain.setPassableCheck(cy * S + cx)) continue;
        const ds = Math.hypot(cx + 0.5 - shipX, cy + 0.5 - shipY);
        if (ds >= bestLand) continue;
        if (!this.sameLandmass(cx, cy, x, y)) continue;
        bestLand = ds;
        lx = cx;
        ly = cy;
      }
    }
    let spawned = 0;
    const n = Math.max(1, count);
    const ents = this.game.entities;
    ents.capBonus += n;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      let px = lx + 0.5 + Math.cos(a) * 0.9;
      let py = ly + 0.5 + Math.sin(a) * 0.9;
      if (!ents.passableAt(px, py)) { px = lx + 0.5; py = ly + 0.5; }
      if (!ents.passableAt(px, py)) continue;
      const e = ents.spawnEntity(civ.race, px, py, 'settler', {
        civId: civ.id, cityId: nc.id, role: 'settler', name: randPersonName(this.rng, civ.race), age: (20 + Math.random() * 18) * 24,
      });
      if (e) spawned++;
    }
    ents.capBonus = Math.max(0, ents.capBonus - n);
    if (spawned === 0) {
      civ.cities = civ.cities.filter((id) => id !== nc.id);
      this.cities = this.cities.filter((c) => c.id !== nc.id);
      this.cityById.delete(nc.id);
      this.clearCityCells(nc);
      return null;
    }
    if (civ.colonySites) {
      let bi = -1;
      let bd = 1e9;
      for (let k = 0; k < civ.colonySites.length; k++) {
        const d = Math.hypot(civ.colonySites[k].x - x, civ.colonySites[k].y - y);
        if (d < bd) { bd = d; bi = k; }
      }
      if (bi >= 0 && bd <= 14) civ.colonySites.splice(bi, 1);
    }
    logCity(nc, w, `Заморская колония: на берег высадились поселенцы (${spawned} чел.).`);
    this.emit(civ, 'city', `${civ.name}: основана заморская колония`, x + 0.5, y + 0.5);
    return nc;
  }

  // ---------------- nomad founding ----------------
  /** can a walker get from (ax, ay) to (bx, by) over passable land? bounded flood fill */
  private reachable(ax: number, ay: number, bx: number, by: number, maxNodes = 1200): boolean {
    const w = this.w;
    const S = w.size;
    const pass = (i: number): boolean => this.game.terrain.setPassableCheck(i);
    let ax0 = clamp(Math.floor(ax), 0, S - 1);
    let ay0 = clamp(Math.floor(ay), 0, S - 1);
    const bx0 = clamp(Math.floor(bx), 0, S - 1);
    const by0 = clamp(Math.floor(by), 0, S - 1);
    if (!pass(ay0 * S + ax0)) {
      const c = this.game.entities.findNearestPassable(ax0 + 0.5, ay0 + 0.5, 5);
      if (c < 0) return false;
      ax0 = c % S;
      ay0 = (c / S) | 0;
    }
    const start = ay0 * S + ax0;
    const goal = by0 * S + bx0;
    if (start === goal) return true;
    const seen = new Set<number>();
    seen.add(start);
    const q: number[] = [start];
    let head = 0;
    while (head < q.length && seen.size < maxNodes) {
      const cur = q[head++];
      const cx = cur % S;
      const cy = (cur / S) | 0;
      if (cx > 0) { const n = cur - 1; if (!seen.has(n) && pass(n)) { if (n === goal) return true; seen.add(n); q.push(n); } }
      if (cx < S - 1) { const n = cur + 1; if (!seen.has(n) && pass(n)) { if (n === goal) return true; seen.add(n); q.push(n); } }
      if (cy > 0) { const n = cur - S; if (!seen.has(n) && pass(n)) { if (n === goal) return true; seen.add(n); q.push(n); } }
      if (cy < S - 1) { const n = cur + S; if (!seen.has(n) && pass(n)) { if (n === goal) return true; seen.add(n); q.push(n); } }
    }
    return false;
  }

  private pickNomadSite(race: RaceId, mx: number, my: number, ax = mx, ay = my): { x: number; y: number } | null {
    const w = this.w;
    const S = w.size;
    let best: { x: number; y: number; s: number } | null = null;
    for (let k = 0; k < 18; k++) {
      const a = this.rng() * Math.PI * 2;
      const r = k < 10 ? this.rng() * 4.5 : 3 + this.rng() * 5;
      const x = Math.floor(mx + Math.cos(a) * r);
      const y = Math.floor(my + Math.sin(a) * r);
      if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) continue;
      const ci = y * S + x;
      if (!this.game.terrain.setPassableCheck(ci)) continue;
      if (w.isWater(ci) || w.lava[ci] > 0.05 || w.fire[ci] > 0.2) continue;
      if (w.cityOwner[ci] !== 0 || w.owner[ci] !== 0) continue;
      // the founders must be able to walk to the chosen site (no camps cut off by a ridge or river)
      if (!this.reachable(ax, ay, x + 0.5, y + 0.5, 1200)) continue;
      let okN = 0;
      for (const d of [1, -1, S, -S, S + 1, S - 1, -S + 1, -S - 1]) if (this.game.terrain.setPassableCheck(ci + d)) okN++;
      if (okN < 5) continue;
      let tooClose = false;
      for (const c of this.cities) {
        if (Math.hypot(c.cx - x, c.cy - y) < 8.5) { tooClose = true; break; }
      }
      if (tooClose) continue;
      this.ensureOre();
      let score = this.siteScoreRace(race, x, y);
      // trees nearby
      let trees = 0;
      for (let dy = -7; dy <= 7; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= S) continue;
        for (let dx = -7; dx <= 7; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= S) continue;
          if (dx * dx + dy * dy > 49) continue;
          if (w.treesByCell[yy * S + xx]) trees++;
        }
      }
      score += Math.min(3, trees * 0.4);
      // stone & ore nearby
      let rocks = 0;
      let water = false;
      for (let dy = -9; dy <= 9; dy++) {
        const yy = y + dy;
        if (yy < 1 || yy >= S - 1) continue;
        for (let dx = -9; dx <= 9; dx++) {
          const xx = x + dx;
          if (xx < 1 || xx >= S - 1) continue;
          if (dx * dx + dy * dy > 81) continue;
          const j = yy * S + xx;
          if (w.ore[j] > 0.28 || (w.biome[j] as Biome) === Biome.Mountain) rocks++;
          if (w.isWater(j)) water = true;
        }
      }
      score += Math.min(2.5, rocks * 0.16);
      if (water) score += 1.3;
      score += this.rng() * 1.4;
      if (!best || score > best.s) best = { x, y, s: score };
    }
    if (!best || best.s < 0.6) return null;
    return { x: best.x, y: best.y };
  }

  /** called by nomad AI; when a same-race group is big enough the leader evaluates a site */
  tryFoundFromNomads(e: Entity): boolean {
    const w = this.w;
    if (e.civId >= 0 || e.kind !== 'villager') return false;
    if (w.tick - e.orderTick < 24) return false;
    e.orderTick = w.tick;
    if (e.state === 'flee') return false;
    const R = 11;
    const ents = this.game.entities.entities;
    const members: Entity[] = [];
    for (let k = 0; k < ents.length; k++) {
      const o = ents[k];
      if (!o.alive || o.kind !== 'villager' || o.civId >= 0 || o.species !== e.species) continue;
      if (o.state === 'flee') continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) > R) continue;
      members.push(o);
      if (members.length > 24) break;
    }
    if (members.length < NOMAD_GROUP_MIN) return false;
    for (const m of members) if (m.id < e.id) return false; // only the lowest id decides
    let mx = 0;
    let my = 0;
    for (const m of members) { mx += m.x; my += m.y; }
    mx /= members.length;
    my /= members.length;
    const site = this.pickNomadSite(e.species as RaceId, mx, my, e.x, e.y);
    if (!site) return false;
    this.foundCityFromNomads(e.species as RaceId, site.x, site.y, members);
    return true;
  }

  foundCityFromNomads(race: RaceId, x: number, y: number, members: Entity[]): City | null {
    const civ = this.createCiv(race);
    const city = this.createFoundingCity(civ, x, y, { capital: true });
    if (!city) {
      this.destroyCiv(civ);
      return null;
    }
    let rw = 0;
    let rs = 0;
    let rf = 0;
    for (const m of members) {
      rw += m.invWood || 0;
      rs += m.invStone || 0;
      rf += m.invFood || 0;
      m.civId = civ.id;
      m.cityId = city.id;
      m.kind = 'villager';
      m.role = 'villager';
      m.state = 'idle';
      m.timer = 0.4 + this.rng() * 2;
      m.task = '';
      m.targetCell = -1;
      m.targetId = 0;
      m.jobIdx = -1;
      m.haulKind = 0;
      m.haulAmt = 0;
      m.carry = 0;
      m.path = null;
      m.pathI = 0;
      m.stuckT = 0;
      m.bestDist = 999;
      m.hasWork = false;
      m.invWood = 0;
      m.invStone = 0;
      m.invFood = 0;
      m.think = 4 + this.rng() * 10;
    }
    city.res.wood += rw;
    city.res.stone += rs;
    city.res.food += rf;
    city.food = city.res.food;
    this.recountCity(city);
    this.emit(civ, 'city', `Странники (${RACES[race].name.toLowerCase()}) разбили лагерь основателей`, city.cx + 0.5, city.cy + 0.5);
    this.game.fx?.ringAt(city.cx + 0.5, city.cy + 0.5, 3.5, parseInt(civ.color.slice(1), 16), 0.7);
    return city;
  }

  // ---------------- think ----------------
  private think(civ: Civ, tick: number): void {
    civ.nextThink = tick + 40;
    if (!civ.alive) return;
    if (civ.cities.length === 0) {
      this.destroyCiv(civ);
      return;
    }
    // sync shared resource totals from settlement stockpiles
    let pop = 0;
    let food = 0;
    let wood = 0;
    let stone = 0;
    let official = 0;
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (!c) continue;
      pop += c.pop;
      food += c.res.food;
      wood += c.res.wood;
      stone += c.res.stone;
      if (c.official) official++;
    }
    civ.pop = pop;
    civ.food = food;
    civ.wood = wood;
    civ.stone = stone;
    civ.soldiers = this.game.entities.countCivSoldiers(civ.id);
    civ.peakPop = Math.max(civ.peakPop, civ.pop);
    civ.peakCities = Math.max(civ.peakCities, civ.cities.length);

    if (official > 0) {
      const temples = civ.cities.reduce((n, id) => n + (this.cityById.get(id)?.stats.temples || 0), 0);
      civ.gold += 0.05 * civ.pop + 0.03 * civ.culture + 0.4;
      civ.culture += 0.014 * civ.pop + 0.05 * temples + 0.02;
      if (civ.tech < 15 && civ.culture >= (civ.tech + 1) * 16) {
        civ.culture -= (civ.tech + 1) * 16;
        civ.tech++;
        this.emit(civ, 'tech', `${civ.name}: технологии достигли уровня ${civ.tech}`);
      }
      // branch research: population, culture and temples slowly accumulate knowledge towards the next discovery
      if (!civ.techs) civ.techs = ['construction'];
      const known = civ.techs;
      const avail = TECHS.filter((t) => !known.includes(t.id) && civ.pop >= t.popReq);
      if (avail.length > 0) {
        avail.sort((a, b) => a.cost - b.cost);
        const target = avail[0];
        civ.techXp = (civ.techXp || 0) + (civ.pop * 0.06 + civ.culture * 0.008 + temples * 0.08 + 0.05);
        if (civ.techXp >= target.cost) {
          civ.techXp = 0;
          known.push(target.id);
          let tx: number | undefined;
          let ty: number | undefined;
          const capId = civ.capital >= 0 ? civ.capital : civ.cities[0];
          const capCity = capId !== undefined ? this.cityById.get(capId) : undefined;
          if (capCity) { tx = capCity.cx + 0.5; ty = capCity.cy + 0.5; }
          this.emit(civ, 'tech', `${civ.name}: открыта технология «${target.name}» (${target.branch})`, tx, ty);
        }
      }
    }

    // jobs
    for (const id of civ.cities) {
      const c = this.cityById.get(id);
      if (c) this.assignJobs(c, civ);
    }
    this.manageArmy(civ);
    if (official > 0) {
      this.diplomacy(civ, tick);
      this.warManagement(civ, tick);
      this.considerNewCity(civ, tick);
      this.considerMerge(civ, tick);
    }

    // ruler
    civ.rulerAge += 40 / TICKS_PER_DAY;
    if (tick >= civ.nextRulerChange && official > 0) {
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
      if (!c || !c.official) continue;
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
    for (let k = 0; k < this.cities.length; k++) {
      const c = this.cities[k];
      if ((tick + c.id * 3) % 10 === 0) this.updateCity(c, tick);
    }
    for (let k = 0; k < this.civs.length; k++) {
      const c = this.civs[k];
      if (c.alive && tick >= c.nextThink) this.think(c, tick);
    }
  }

  // ---------------- population setup ----------------
  /** populate the world with nomad bands: they will explore and found settlements themselves */
  foundStartingCivs(): void {
    const w = this.w;
    const S = w.size;
    const chosen: { x: number; y: number }[] = [];
    for (const race of RACE_ORDER) {
      for (let band = 0; band < 2; band++) {
        let best: { x: number; y: number; s: number } | null = null;
        for (let k = 0; k < 1400; k++) {
          const x = 6 + Math.floor(this.rng() * (S - 12));
          const y = 6 + Math.floor(this.rng() * (S - 12));
          const i = y * S + x;
          if (!this.game.terrain.setPassableCheck(i)) continue;
          if (w.elev[i] > 0.72) continue;
          let okN = 0;
          for (const d of [1, -1, S, -S, S + 1, S - 1, -S + 1, -S - 1]) if (this.game.terrain.setPassableCheck(i + d)) okN++;
          if (okN < 6) continue;
          let tooClose = false;
          for (const c of chosen) if (Math.hypot(c.x - x, c.y - y) < 20) { tooClose = true; break; }
          if (tooClose) continue;
          const sc = this.siteScoreRace(race, x, y) + this.rng() * 1.8;
          if (!best || sc > best.s) best = { x, y, s: sc };
        }
        if (!best) {
          const alt = this.game.entities.findNearestPassable(S / 2 + (this.rng() - 0.5) * S * 0.6, S / 2 + (this.rng() - 0.5) * S * 0.6, 30);
          if (alt >= 0) best = { x: alt % S, y: (alt / S) | 0, s: 0 };
        }
        if (!best) continue;
        chosen.push({ x: best.x, y: best.y });
        this.spawnNomadBand(race, best.x + 0.5, best.y + 0.5, 7);
      }
    }
  }

  private spawnNomadBand(race: RaceId, tx: number, ty: number, count: number): number {
    let spawned = 0;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + this.rng();
      const r = 0.4 + this.rng() * 1.6;
      let px = tx + Math.cos(a) * r;
      let py = ty + Math.sin(a) * r;
      if (!this.game.entities.passableAt(px, py)) { px = tx; py = ty; }
      const e = this.game.entities.spawnEntity(race, px, py, 'villager', {
        civId: -1, cityId: -1, role: 'villager',
        name: randPersonName(this.rng, race),
        age: (18 + this.rng() * 24) * 24,
        invWood: Math.floor(this.rng() * 2),
        invStone: Math.floor(this.rng() * 1.5),
        invFood: 1 + Math.floor(this.rng() * 3),
        think: 6 + this.rng() * 14,
      });
      if (e) spawned++;
    }
    return spawned;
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
  /** race tools only summon individual nomads; they decide themselves where to settle */
  spawnPeople(race: RaceId, tx: number, ty: number): SpawnPeopleResult {
    const w = this.w;
    const S = w.size;
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (!w.inBounds(x, y)) return { ok: false, msg: 'За пределами мира' };
    const i = y * S + x;
    if (!this.game.terrain.setPassableCheck(i)) return { ok: false, msg: 'Здесь нельзя призвать существ' };
    const spawned = this.spawnNomadBand(race, tx, ty, NOMAD_GROUP_MIN);
    if (spawned === 0) return { ok: false, msg: 'Не удалось разместить странников' };
    w.addEvent('divine', `На землю призваны странники (${RACES[race].name.toLowerCase()}) — они сами найдут место для поселения`, {
      x: tx, y: ty, color: RACES[race].color,
    });
    return { ok: true, msg: `Призвано странников: ${spawned} (${RACES[race].name}). Они исследуют земли и сами основат поселение` };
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
          name: cityLabel(x),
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
