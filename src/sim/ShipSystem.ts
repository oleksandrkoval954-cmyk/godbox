import type { GameEngine } from '../engine/GameEngine';
import type { City, Civ, Entity, ResourceStock, Ship, ShipKind } from '../core/types';
import { SEASON_FISH, seasonOf } from '../core/constants';
import { RES_NAMES, RES_VALUE, TEEN_AGE, cityLabel, logCity } from './Civic';

export interface ShipSpec {
  name: string;
  costWood: number;
  costPlanks: number;
  capacity: number;
  speed: number;
  hp: number;
  scale: number;
}

export const SHIP_SPECS: Record<ShipKind, ShipSpec> = {
  fish: { name: 'Рыболовецкая лодка', costWood: 4, costPlanks: 0, capacity: 5, speed: 1.15, hp: 40, scale: 0.62 },
  trade: { name: 'Торговый корабль', costWood: 6, costPlanks: 0, capacity: 8, speed: 1.35, hp: 60, scale: 0.78 },
  explore: { name: 'Разведывательный корабль', costWood: 8, costPlanks: 2, capacity: 2, speed: 1.75, hp: 50, scale: 0.74 },
  transport: { name: 'Транспортный корабль', costWood: 10, costPlanks: 3, capacity: 6, speed: 1.05, hp: 80, scale: 0.86 },
};

export const SHIP_KIND_ORDER: ShipKind[] = ['fish', 'trade', 'explore', 'transport'];

const MAX_SHIPS = 72;
const MAX_SHIPS_PER_CITY = 3;
const MAX_COLONY_SITES = 8;

function angLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}

/** real ships sailing over the water: trade, fishing, exploration and colonization */
export class ShipSystem {
  ships: Ship[] = [];
  nextId = 1;
  private bfsPrev: Int32Array | null = null;
  private bfsQueue: Int32Array | null = null;
  private logCd = 0;

  constructor(private game: GameEngine) {}

  private get w() {
    return this.game.world;
  }

  reset(): void {
    this.ships = [];
    this.nextId = 1;
    this.bfsPrev = null;
    this.bfsQueue = null;
    this.logCd = 0;
  }

  rebuild(): void {
    let mx = 0;
    for (const s of this.ships) {
      mx = Math.max(mx, s.id);
      // defaults for saves created before ship types existed
      if (!s.kind) s.kind = 'trade';
      if (s.fishing === undefined) s.fishing = false;
      if (s.exploring === undefined) s.exploring = false;
      if (s.settlers === undefined) s.settlers = 0;
      if (s.colonyX === undefined) s.colonyX = -1;
      if (s.colonyY === undefined) s.colonyY = -1;
      if (s.trips === undefined) s.trips = 0;
      if (typeof s.capacity !== 'number') s.capacity = SHIP_SPECS[s.kind].capacity;
      if (typeof s.maxHp !== 'number') s.maxHp = SHIP_SPECS[s.kind].hp;
      if (typeof s.hp !== 'number' || s.hp > s.maxHp) s.hp = s.maxHp;
      if (s.state !== 'docked' && s.state !== 'sail' && s.state !== 'fish') s.state = 'docked';
      if (!s.color || s.color === '#ffffff') {
        const civ = this.game.civs.getCiv(s.civId);
        if (civ) s.color = civ.color;
      }
    }
    this.nextId = Math.max(this.nextId, mx + 1);
  }

  countFor(cityId: number): number {
    let n = 0;
    for (const s of this.ships) if (s.homeCityId === cityId) n++;
    return n;
  }

  countForCiv(civId: number): number {
    let n = 0;
    for (const s of this.ships) if (s.civId === civId) n++;
    return n;
  }

  countByKind(cityId: number, kind: ShipKind): number {
    let n = 0;
    for (const s of this.ships) if (s.homeCityId === cityId && s.kind === kind) n++;
    return n;
  }

  /** short fleet description for the settlement card */
  fleetLabel(cityId: number): string {
    const parts: string[] = [];
    for (const k of SHIP_KIND_ORDER) {
      const n = this.countByKind(cityId, k);
      if (n > 0) parts.push(`${SHIP_SPECS[k].name} ×${n}`);
    }
    return parts.length ? parts.join(', ') : '—';
  }

  update(tick: number): void {
    const dt = 1 / 20;
    if (this.logCd > 0) this.logCd -= dt;
    if (tick % 20 === 0) {
      const civs = this.game.civs;
      for (const city of civs.cities) {
        if (!city.official) continue;
        const civ = civs.getCiv(city.civId);
        if (!civ || !civ.alive) continue;
        if ((city.stats?.docks || 0) > 0) this.tryBuildShip(city, civ);
        else if (city.shipProg) city.shipProg = 0;
      }
    }
    const civs = this.game.civs;
    for (let i = this.ships.length - 1; i >= 0; i--) {
      const s = this.ships[i];
      const home = civs.getCity(s.homeCityId);
      if (!home) {
        this.ships.splice(i, 1);
        continue;
      }
      if (s.state === 'docked') {
        s.timer -= dt;
        if (s.timer <= 0) this.depart(s, home);
      } else if (s.state === 'fish') {
        s.timer -= dt;
        if (s.timer <= 0) {
          const season = seasonOf(this.w.day);
          const yieldF = s.capacity * SEASON_FISH[season] * (0.8 + Math.random() * 0.4);
          s.cargoKind = 'food';
          s.cargoAmt = Math.max(1, Math.round(yieldF));
          s.fishing = false;
          s.timer = 0;
          if (!this.sailHome(s, home)) { s.state = 'docked'; s.timer = 6; }
        }
      } else {
        this.moveShip(s, dt, home);
      }
    }
  }

  /** which vessel the shipyard lays down next, depending on the needs of the state */
  private pickKind(city: City, civ: Civ): ShipKind {
    const techs = civ.techs || [];
    const count = (k: ShipKind): number => this.countByKind(city.id, k);
    const sites = civ.colonySites || [];
    const hasTech = (id: string): boolean => techs.includes(id);
    // 1) a transport for a discovered overseas shore
    if (hasTech('shipbuilding') && city.level >= 2 && count('transport') === 0 && sites.length > 0 && city.pop >= 14 && civ.gold >= 30 + 20 * civ.cities.length) return 'transport';
    // 2) a scout ship while no overseas shore is known
    const civExplorers = this.ships.filter((s) => s.civId === civ.id && s.kind === 'explore').length;
    if (city.level >= 2 && count('explore') === 0 && civExplorers === 0 && sites.length === 0) return 'explore';
    // 3) a fishing boat when the settlement depends on the sea for food
    if (count('fish') === 0 && city.stats.farms <= 2 + city.level && city.res.food < city.foodCap * 0.7) return 'fish';
    return 'trade';
  }

  private tryBuildShip(city: City, civ: Civ): void {
    if ((city.shipProg || 0) < 1) return;
    const maxShips = Math.min(MAX_SHIPS_PER_CITY, (city.stats.docks || 0) + 1);
    if (this.ships.length >= MAX_SHIPS || this.countFor(city.id) >= maxShips) return;
    const kind = this.pickKind(city, civ);
    const spec = SHIP_SPECS[kind];
    if (city.res.wood < spec.costWood || (spec.costPlanks > 0 && city.res.planks < spec.costPlanks)) {
      // let the shipwright wait for planks only if it is a plank ship; otherwise reset progress slowly
      return;
    }
    const cell = this.nearestWaterCellForCity(city);
    if (cell < 0 || !this.openWater(cell)) { city.shipProg = 0; return; }
    city.res.wood -= spec.costWood;
    if (spec.costPlanks > 0) city.res.planks -= spec.costPlanks;
    city.shipProg = 0;
    const w = this.w;
    const ship: Ship = {
      id: this.nextId++,
      civId: civ.id,
      color: civ.color,
      homeCityId: city.id,
      destCityId: -1,
      x: (cell % w.size) + 0.5,
      y: Math.floor(cell / w.size) + 0.5,
      dir: 0,
      speed: spec.speed,
      kind,
      cargoKind: '',
      cargoAmt: 0,
      capacity: spec.capacity,
      state: 'docked',
      timer: 2 + Math.random() * 2,
      path: null,
      pathI: 0,
      hp: spec.hp,
      maxHp: spec.hp,
      fishing: false,
      exploring: false,
      settlers: 0,
      colonyX: -1,
      colonyY: -1,
    };
    this.ships.push(ship);
    this.game.civs.emit(civ, 'trade', `${civ.name}: на верфи «${cityLabel(city)}» спущен на воду ${spec.name.toLowerCase()}`, city.cx, city.cy);
  }

  private cellOf(x: number, y: number): number {
    const w = this.w;
    const cx = Math.max(0, Math.min(w.size - 1, Math.floor(x)));
    const cy = Math.max(0, Math.min(w.size - 1, Math.floor(y)));
    return cy * w.size + cx;
  }

  private waterNear(bx: number, by: number, r: number): number {
    const w = this.w;
    let best = -1;
    let bestD = 1e9;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = bx + dx;
        const y = by + dy;
        if (!w.inBounds(x, y)) continue;
        const c = y * w.size + x;
        if (!w.isWater(c)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = c; }
      }
    }
    return best;
  }

  /** a harbor must reach open water: a tiny landlocked pond cannot launch voyages */
  private openWater(cell: number): boolean {
    const w = this.w;
    const S = w.size;
    if (!w.isWater(cell)) return false;
    const seen = new Set<number>([cell]);
    const q: number[] = [cell];
    for (let i = 0; i < q.length; i++) {
      if (seen.size >= 250) return true;
      const c = q[i];
      const cx = c % S;
      const cy = (c / S) | 0;
      if (cx > 0) { const n = c - 1; if (!seen.has(n) && w.isWater(n)) { seen.add(n); q.push(n); } }
      if (cx < S - 1) { const n = c + 1; if (!seen.has(n) && w.isWater(n)) { seen.add(n); q.push(n); } }
      if (cy > 0) { const n = c - S; if (!seen.has(n) && w.isWater(n)) { seen.add(n); q.push(n); } }
      if (cy < S - 1) { const n = c + S; if (!seen.has(n) && w.isWater(n)) { seen.add(n); q.push(n); } }
    }
    return false;
  }

  private nearestWaterCellForCity(city: City): number {
    for (const b of city.buildings) {
      if (!b.built) continue;
      if (b.type !== 'dock') continue;
      const bx = Math.floor(city.cx + 0.5 + b.ox);
      const by = Math.floor(city.cy + 0.5 + b.oz);
      const c = this.waterNear(bx, by, 7);
      if (c >= 0) return c;
    }
    for (const b of city.buildings) {
      if (!b.built) continue;
      const bx = Math.floor(city.cx + 0.5 + b.ox);
      const by = Math.floor(city.cy + 0.5 + b.oz);
      const c = this.waterNear(bx, by, 9);
      if (c >= 0) return c;
    }
    return -1;
  }

  private findWaterPath(from: number, to: number): number[] | null {
    const w = this.w;
    const S = w.size;
    const N = S * S;
    if (from === to) return [from];
    if (!w.isWater(from) || !w.isWater(to)) return null;
    if (!this.bfsPrev || this.bfsPrev.length !== N) {
      this.bfsPrev = new Int32Array(N);
      this.bfsQueue = new Int32Array(N);
    }
    const prev = this.bfsPrev;
    const q = this.bfsQueue!;
    prev.fill(-1);
    let qh = 0;
    let qt = 0;
    q[qt++] = from;
    prev[from] = from;
    let expanded = 0;
    while (qh < qt && expanded < 70000) {
      const c = q[qh++];
      expanded++;
      const cx = c % S;
      const cy = (c / S) | 0;
      if (cx > 0) {
        const n = c - 1;
        if (prev[n] === -1 && w.isWater(n)) { prev[n] = c; if (n === to) { qh = qt; qt = -2; break; } q[qt++] = n; }
      }
      if (cx < S - 1) {
        const n = c + 1;
        if (prev[n] === -1 && w.isWater(n)) { prev[n] = c; if (n === to) { qh = qt; qt = -2; break; } q[qt++] = n; }
      }
      if (cy > 0) {
        const n = c - S;
        if (prev[n] === -1 && w.isWater(n)) { prev[n] = c; if (n === to) { qh = qt; qt = -2; break; } q[qt++] = n; }
      }
      if (cy < S - 1) {
        const n = c + S;
        if (prev[n] === -1 && w.isWater(n)) { prev[n] = c; if (n === to) { qh = qt; qt = -2; break; } q[qt++] = n; }
      }
    }
    if (prev[to] === -1) return null;
    const path: number[] = [];
    let cur = to;
    let guard = 0;
    while (cur !== from && guard < N) {
      path.push(cur);
      const p = prev[cur];
      if (p === cur || p < 0) break;
      cur = p;
      guard++;
    }
    path.push(from);
    path.reverse();
    return path;
  }

  private pickDest(s: Ship, home: City): City | null {
    const civs = this.game.civs;
    const homeCiv = civs.getCiv(s.civId);
    const cands: { city: City; score: number }[] = [];
    for (const c of civs.cities) {
      if (c.id === home.id || !c.official) continue;
      if (c.pop <= 0) continue;
      if (!c.buildings.some((b) => b.type === 'dock' && b.built)) continue;
      const dist = Math.hypot(c.cx - home.cx, c.cy - home.cy);
      if (dist < 8) continue;
      if (c.civId === s.civId) {
        cands.push({ city: c, score: 1000 - dist });
      } else {
        const rel = homeCiv ? homeCiv.rel[c.civId] : undefined;
        if (!rel || rel.state === 'war') continue;
        if (rel.state !== 'alliance' && !rel.trade && rel.op < 5) continue;
        cands.push({ city: c, score: 500 - dist + rel.op * 2 });
      }
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.score - a.score);
    return cands[0].city;
  }

  private loadCargo(s: Ship, city: City): boolean {
    if (s.cargoAmt > 0) return true;
    const order: (keyof ResourceStock)[] = ['tools', 'metal', 'planks', 'food', 'wood', 'stone', 'grain', 'flour'];
    let bestKind: keyof ResourceStock | '' = '';
    let bestAmt = 0;
    let bestVal = 0;
    for (const k of order) {
      const res = city.res[k] || 0;
      // keep a working reserve in the home port, load everything above it
      const keep = k === 'food'
        ? Math.max(10, (city.foodCap || 60) * 0.5)
        : k === 'grain' || k === 'flour' ? 6
          : k === 'planks' || k === 'metal' || k === 'tools' ? 12 : 26;
      const amt = Math.floor(Math.min(s.capacity, res - keep));
      if (amt < 2) continue;
      const val = amt * RES_VALUE[k];
      if (val > bestVal) {
        bestVal = val;
        bestKind = k;
        bestAmt = amt;
      }
    }
    if (!bestKind || bestAmt < 1) return false;
    city.res[bestKind] -= bestAmt;
    if (bestKind === 'food') city.food = city.res.food;
    s.cargoKind = bestKind;
    s.cargoAmt = bestAmt;
    return true;
  }

  private unloadCargo(s: Ship, city: City): void {
    if (s.cargoAmt <= 0 || !s.cargoKind) return;
    const kind = s.cargoKind;
    const amt = s.cargoAmt;
    const added = this.game.civs.addCityRes(city, kind, amt);
    const left = Math.max(0, amt - added);
    if (s.civId !== city.civId && added > 0) {
      const homeCiv = this.game.civs.getCiv(s.civId);
      const home = this.game.civs.getCity(s.homeCityId);
      if (homeCiv) {
        const income = Math.round(added * RES_VALUE[kind] * 0.95 * 10) / 10;
        homeCiv.gold = Math.max(0, (homeCiv.gold || 0) + income);
        const rel = homeCiv.rel[city.civId];
        if (rel) rel.op = Math.min(100, rel.op + 1.5);
        if (home && this.logCd <= 0) {
          this.logCd = 1.5;
          const vessel = s.kind === 'fish' ? 'Лодка' : 'Корабль';
          this.game.civs.emit(homeCiv, 'trade', `${vessel} из «${cityLabel(home)}» доставил в «${cityLabel(city)}»: ${RES_NAMES[kind]} ×${Math.round(added)} (+${income} золота)`, city.cx, city.cy);
        }
      }
    }
    s.cargoAmt = left;
    if (s.cargoAmt <= 0) s.cargoKind = '';
  }

  /** sail to a port city; returns false when no water route exists */
  private sailTo(s: Ship, dest: City, fromCell: number): boolean {
    const toCell = this.nearestWaterCellForCity(dest);
    if (toCell < 0) return false;
    const path = this.findWaterPath(fromCell, toCell);
    if (!path || path.length < 2) return false;
    s.destCityId = dest.id;
    s.path = path;
    s.pathI = 0;
    s.state = 'sail';
    return true;
  }

  /** sail back to the home harbor */
  private sailHome(s: Ship, home: City): boolean {
    const fromCell = this.cellOf(s.x, s.y);
    const toCell = this.nearestWaterCellForCity(home);
    if (toCell < 0) return false;
    const path = this.findWaterPath(fromCell, toCell);
    if (!path || path.length < 2) return false;
    s.destCityId = -1;
    s.path = path;
    s.pathI = 0;
    s.state = 'sail';
    return true;
  }

  /** look for a suitable overseas shore around (sx, sy) and remember it for future colonization */
  private scanColonySites(civ: Civ, sx: number, sy: number, home: City, radius: number): void {
    const w = this.w;
    const S = w.size;
    const sites = civ.colonySites || (civ.colonySites = []);
    for (let dy = -radius; dy <= radius; dy += 2) {
      for (let dx = -radius; dx <= radius; dx += 2) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const x = Math.floor(sx + dx);
        const y = Math.floor(sy + dy);
        if (x < 3 || y < 3 || x >= S - 3 || y >= S - 3) continue;
        if (!this.game.civs.isValidColonySite(civ, x, y)) continue;
        if (sites.some((st) => Math.hypot(st.x - x, st.y - y) < 8)) continue;
        if (sites.length >= MAX_COLONY_SITES) continue;
        sites.push({ x, y });
        logCity(home, w, `Разведан берег для колонии (${x} : ${y}).`);
        this.game.civs.emit(civ, 'trade', `Мореходы ${civ.name} нашли землю для колонии`, x + 0.5, y + 0.5);
      }
    }
  }

  private departFish(s: Ship, home: City, fromCell: number): boolean {
    const w = this.w;
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = 6 + Math.random() * 10;
      const tx = Math.max(2, Math.min(w.size - 3, Math.floor(home.cx + Math.cos(a) * d)));
      const ty = Math.max(2, Math.min(w.size - 3, Math.floor(home.cy + Math.sin(a) * d)));
      const spot = this.waterNear(tx, ty, 3);
      if (spot < 0) continue;
      const path = this.findWaterPath(fromCell, spot);
      if (!path || path.length < 2) continue;
      s.fishing = true;
      s.exploring = false;
      s.destCityId = -1;
      s.path = path;
      s.pathI = 0;
      s.state = 'sail';
      return true;
    }
    return false;
  }

  private departExplore(s: Ship, home: City, fromCell: number, _civ: Civ): boolean {
    const w = this.w;
    const trips = s.trips || 0;
    // each new voyage heads into a fresh sector so the whole sea gets surveyed over time
    const baseA = (home.cx + home.cy) * 0.7 + trips * 2.399;
    for (let k = 0; k < 20; k++) {
      const far = k < 12;
      const a = far ? baseA + (Math.random() - 0.5) * 0.9 : Math.random() * Math.PI * 2;
      const d = far ? 55 + Math.random() * 45 : 25 + Math.random() * 50;
      const tx = Math.max(3, Math.min(w.size - 4, Math.floor(home.cx + Math.cos(a) * d)));
      const ty = Math.max(3, Math.min(w.size - 4, Math.floor(home.cy + Math.sin(a) * d)));
      const spot = this.waterNear(tx, ty, 5);
      if (spot < 0) continue;
      const path = this.findWaterPath(fromCell, spot);
      if (!path || path.length < 8) continue;
      s.trips = trips + 1;
      s.exploring = true;
      s.fishing = false;
      s.destCityId = -1;
      s.path = path;
      s.pathI = 0;
      s.state = 'sail';
      s.timer = 0;
      return true;
    }
    return false;
  }

  /** bring stranded colonists back home as ordinary villagers */
  private landAtHome(s: Ship, home: City, civ: Civ): void {
    const n = s.settlers || 0;
    s.settlers = 0;
    s.colonyX = -1;
    s.colonyY = -1;
    if (n <= 0) return;
    let back = 0;
    const ents = this.game.entities;
    ents.capBonus += n;
    for (let k = 0; k < n; k++) {
      if (this.game.civs.spawnVillager(civ, home)) back++;
    }
    ents.capBonus = Math.max(0, ents.capBonus - n);
    if (back > 0) logCity(home, this.w, `Колонисты (${back} чел.) вернулись домой: подходящего берега не нашлось.`);
  }

  private departTransport(s: Ship, home: City, fromCell: number, civ: Civ): boolean {
    const sites = civ.colonySites || [];
    if (!sites.length) return false;
    if (this.game.civs.overseasColonies(civ) >= this.game.civs.maxOverseasColonies(civ)) return false;
    if (home.pop < 14) return false;
    const cost = 30 + 20 * civ.cities.length;
    if (civ.gold < cost) return false;
    if (this.ships.some((o) => o !== s && o.civId === civ.id && o.kind === 'transport' && (o.settlers || 0) > 0)) return false;
    for (let si = sites.length - 1; si >= 0; si--) {
      const site = sites[si];
      if (!this.game.civs.isValidColonySite(civ, site.x, site.y)) { sites.splice(si, 1); continue; }
      const wc = this.waterNear(site.x, site.y, 4);
      if (wc < 0) continue;
      const path = this.findWaterPath(fromCell, wc);
      if (!path || path.length < 2) continue;
      const pool: Entity[] = [];
      for (const e of this.game.entities.entities) {
        if (!e.alive || e.kind !== 'villager' || e.cityId !== home.id || e.civId !== civ.id) continue;
        if (e.age < TEEN_AGE) continue;
        pool.push(e);
      }
      const want = Math.min(s.capacity, Math.max(2, Math.floor(home.pop * 0.2)));
      if (pool.length < want || home.pop - want < 4) return false;
      const nonBuilders = pool.filter((e) => e.role !== 'builder');
      const chosen = (nonBuilders.length >= want ? nonBuilders : pool).slice(0, want);
      let boarded = 0;
      for (const e of chosen) {
        this.game.entities.killEntity(e, 'settle');
        boarded++;
      }
      if (boarded === 0) return false;
      civ.gold -= cost;
      s.settlers = boarded;
      s.colonyX = site.x;
      s.colonyY = site.y;
      s.fishing = false;
      s.exploring = false;
      s.destCityId = -1;
      s.path = path;
      s.pathI = 0;
      s.state = 'sail';
      logCity(home, this.w, `Колонисты (${boarded} чел.) отплыли на корабле к новым берегам.`);
      this.game.civs.emit(civ, 'city', `Колонисты из ${cityLabel(home)} отплыли за море`, home.cx + 0.5, home.cy + 0.5);
      return true;
    }
    return false;
  }

  private arrive(s: Ship, home: City): void {
    const civ = this.game.civs.getCiv(s.civId);
    if ((s.settlers || 0) > 0 && (s.colonyX ?? -1) >= 0 && (s.colonyY ?? -1) >= 0 && civ) {
      const nc = this.game.civs.foundSeaColony(civ, s.colonyX!, s.colonyY!, s.settlers!, s.x, s.y);
      if (nc) {
        logCity(home, this.w, `Колония основана: поселенцы с корабля «${cityLabel(home)}» высадились на новом берегу.`);
        s.settlers = 0;
        s.colonyX = -1;
        s.colonyY = -1;
      } else {
        // shore no longer suits a colony: carry the settlers back home
        s.colonyX = -1;
        s.colonyY = -1;
      }
      if (!this.sailHome(s, home)) {
        s.state = 'docked';
        s.path = null;
        s.pathI = 0;
        s.timer = 8;
      }
      return;
    }
    if (s.fishing) {
      s.fishing = false;
      s.state = 'fish';
      s.path = null;
      s.pathI = 0;
      s.timer = 9 + Math.random() * 5;
      return;
    }
    if (s.exploring) {
      s.exploring = false;
      if (civ) this.scanColonySites(civ, s.x, s.y, home, 30);
      if (!this.sailHome(s, home)) {
        s.state = 'docked';
        s.path = null;
        s.pathI = 0;
        s.timer = 8;
      }
      return;
    }
    s.state = 'docked';
    s.path = null;
    s.pathI = 0;
    s.timer = 3 + Math.random() * 4;
    const dest = s.destCityId >= 0 ? this.game.civs.getCity(s.destCityId) : home;
    if (!dest) {
      s.destCityId = -1;
      return;
    }
    this.unloadCargo(s, dest);
  }

  private depart(s: Ship, home: City): void {
    const civ = this.game.civs.getCiv(s.civId);
    if (!civ) { s.timer = 8; return; }
    const fromCell = this.cellOf(s.x, s.y);
    if (s.kind === 'fish') {
      if (!this.departFish(s, home, fromCell)) s.timer = 6 + Math.random() * 4;
      return;
    }
    if (s.kind === 'explore') {
      if (!this.departExplore(s, home, fromCell, civ)) s.timer = 8 + Math.random() * 4;
      return;
    }
    if (s.kind === 'transport') {
      if ((s.settlers || 0) > 0) this.landAtHome(s, home, civ);
      if (!this.departTransport(s, home, fromCell, civ)) s.timer = 12 + Math.random() * 6;
      return;
    }
    if (s.destCityId >= 0) {
      // docked at the destination: take return cargo and sail home
      const dest = this.game.civs.getCity(s.destCityId);
      if (dest && dest.id !== home.id) {
        const rel = civ.rel[dest.civId];
        if (dest.civId === s.civId || (rel && rel.state !== 'war')) this.loadCargo(s, dest);
      }
      if (!this.sailHome(s, home)) {
        // cannot sail home: unload and keep waiting
        if (dest) this.unloadCargo(s, dest);
        s.destCityId = -1;
        s.timer = 8;
      }
      return;
    }
    // docked at home: load local surplus and choose a destination
    if (!this.loadCargo(s, home)) { s.timer = 5; return; }
    const first = this.pickDest(s, home);
    if (!first) { this.unloadCargo(s, home); s.timer = 10; return; }
    const candidates: City[] = [first];
    for (const c of this.game.civs.cities) {
      if (candidates.length >= 3) break;
      if (c.id === home.id || c.id === first.id || !c.official || c.pop <= 0) continue;
      if (!c.buildings.some((b) => b.type === 'dock' && b.built)) continue;
      if (c.civId !== s.civId) {
        const rel = civ.rel[c.civId];
        if (!rel || rel.state === 'war') continue;
        if (rel.state !== 'alliance' && !rel.trade && rel.op < 5) continue;
      }
      candidates.push(c);
    }
    for (const dest of candidates) {
      if (this.sailTo(s, dest, fromCell)) return;
    }
    this.unloadCargo(s, home);
    s.timer = 12;
  }

  private moveShip(s: Ship, dt: number, home: City): void {
    const path = s.path;
    if (!path || s.pathI >= path.length) {
      this.arrive(s, home);
      return;
    }
    if (s.kind === 'explore' && s.exploring) {
      s.timer += dt;
      if (s.timer >= 1.0) {
        s.timer = 0;
        const civ = this.game.civs.getCiv(s.civId);
        if (civ) this.scanColonySites(civ, s.x, s.y, home, 20);
      }
    }
    const w = this.w;
    const cell = path[s.pathI];
    const tx = (cell % w.size) + 0.5;
    const ty = Math.floor(cell / w.size) + 0.5;
    const dx = tx - s.x;
    const dy = ty - s.y;
    const d = Math.hypot(dx, dy);
    const step = s.speed * dt;
    const targetDir = Math.atan2(dx, dy);
    s.dir = angLerp(s.dir, targetDir, dt * 6);
    if (d <= step || d < 0.02) {
      s.x = tx;
      s.y = ty;
      s.pathI++;
      if (s.pathI >= path.length) this.arrive(s, home);
      else {
        const nc = path[s.pathI];
        s.dir = Math.atan2((nc % w.size) + 0.5 - s.x, Math.floor(nc / w.size) + 0.5 - s.y);
      }
    } else {
      s.x += (dx / d) * step;
      s.y += (dy / d) * step;
    }
  }
}
