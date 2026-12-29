import type { GameEngine } from '../engine/GameEngine';
import type { City, Civ, ResourceStock, Ship } from '../core/types';
import { RES_NAMES, RES_VALUE, cityLabel } from './Civic';

const SHIP_COST_WOOD = 6;
const SHIP_CAPACITY = 8;
const SHIP_SPEED = 1.35;
const MAX_SHIPS = 64;

function angLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}

/** real ships sailing over the water between ports of the same or friendly states */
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
  }

  rebuild(): void {
    let mx = 0;
    for (const s of this.ships) mx = Math.max(mx, s.id);
    this.nextId = Math.max(this.nextId, mx + 1);
  }

  countFor(cityId: number): number {
    let n = 0;
    for (const s of this.ships) if (s.homeCityId === cityId) n++;
    return n;
  }

  /** ships of a civ (used by the city/civ cards) */
  countForCiv(civId: number): number {
    let n = 0;
    for (const s of this.ships) if (s.civId === civId) n++;
    return n;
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
      } else {
        this.moveShip(s, dt, home);
      }
    }
  }

  private tryBuildShip(city: City, civ: Civ): void {
    if ((city.shipProg || 0) < 1) return;
    const maxShips = Math.min(2, city.stats.docks || 0);
    if (this.ships.length >= MAX_SHIPS || this.countFor(city.id) >= maxShips) return;
    if (city.res.wood < SHIP_COST_WOOD) return;
    const cell = this.nearestWaterCellForCity(city);
    if (cell < 0) { city.shipProg = 0; return; }
    city.res.wood -= SHIP_COST_WOOD;
    city.shipProg = 0;
    const w = this.w;
    const ship: Ship = {
      id: this.nextId++,
      civId: civ.id,
      color: '#ffffff',
      homeCityId: city.id,
      destCityId: -1,
      x: (cell % w.size) + 0.5,
      y: Math.floor(cell / w.size) + 0.5,
      dir: 0,
      speed: SHIP_SPEED,
      kind: 'trade',
      cargoKind: '',
      cargoAmt: 0,
      capacity: SHIP_CAPACITY,
      state: 'docked',
      timer: 2 + Math.random() * 2,
      path: null,
      pathI: 0,
      hp: 60,
      maxHp: 60,
    };
    this.ships.push(ship);
    this.game.civs.emit(civ, 'trade', `${civ.name}: на верфи «${cityLabel(city)}» спущен на воду корабль`, city.cx, city.cy);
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
          this.game.civs.emit(homeCiv, 'trade', `Корабль из «${cityLabel(home)}» доставил в «${cityLabel(city)}»: ${RES_NAMES[kind]} ×${Math.round(added)} (+${income} золота)`, city.cx, city.cy);
        }
      }
    }
    s.cargoAmt = left;
    if (s.cargoAmt <= 0) s.cargoKind = '';
  }

  private arrive(s: Ship, home: City): void {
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
    const fromCell = this.cellOf(s.x, s.y);
    if (s.destCityId >= 0) {
      // docked at the destination: take return cargo and sail home
      const dest = this.game.civs.getCity(s.destCityId);
      if (dest && dest.id !== home.id) this.loadCargo(s, dest);
      const toCell = this.nearestWaterCellForCity(home);
      const path = toCell >= 0 ? this.findWaterPath(fromCell, toCell) : null;
      if (!path) {
        // cannot sail home: unload and keep waiting
        if (dest) this.unloadCargo(s, dest);
        s.destCityId = -1;
        s.timer = 8;
        return;
      }
      s.destCityId = -1;
      s.path = path;
      s.pathI = 0;
      s.state = 'sail';
      return;
    }
    // docked at home: load local surplus and choose a destination
    if (!this.loadCargo(s, home)) { s.timer = 5; return; }
    const first = this.pickDest(s, home);
    if (!first) { this.unloadCargo(s, home); s.timer = 10; return; }
    const candidates: City[] = [first];
    if (candidates.length < 2) {
      for (const c of this.game.civs.cities) {
        if (c.id === home.id || c.id === first.id || !c.official || c.pop <= 0) continue;
        if (!c.buildings.some((b) => b.type === 'dock' && b.built)) continue;
        if (c.civId !== s.civId) {
          const rel = this.game.civs.getCiv(s.civId)?.rel[c.civId];
          if (!rel || rel.state === 'war') continue;
        }
        candidates.push(c);
        if (candidates.length >= 3) break;
      }
    }
    for (const dest of candidates) {
      const toCell = this.nearestWaterCellForCity(dest);
      if (toCell < 0) continue;
      const path = this.findWaterPath(fromCell, toCell);
      if (!path) continue;
      s.destCityId = dest.id;
      s.path = path;
      s.pathI = 0;
      s.state = 'sail';
      return;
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
