import type { GameEngine } from '../engine/GameEngine';
import type { Caravan, City, Civ, ResourceStock } from '../core/types';
import { RES_NAMES, RES_VALUE, cityLabel } from './Civic';

export const CARAVAN_SPEC = { name: 'Торговый караван', costWood: 4, capacity: 10, speed: 0.95 };

const MAX_CARAVANS = 64;
const MIN_DIST = 8;

function angLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}

/** horse-drawn trade caravans hauling surplus goods overland between markets of allied and friendly states */
export class CaravanSystem {
  caravans: Caravan[] = [];
  nextId = 1;
  private logCd = 0;

  constructor(private game: GameEngine) {}

  reset(): void {
    this.caravans = [];
    this.nextId = 1;
    this.logCd = 0;
  }

  rebuild(): void {
    let mx = 0;
    for (const c of this.caravans) {
      mx = Math.max(mx, c.id);
      if (c.state !== 'wait' && c.state !== 'travel') c.state = 'wait';
      if (c.path === undefined) c.path = null;
      if (typeof c.pathI !== 'number') c.pathI = 0;
    }
    this.nextId = Math.max(this.nextId, mx + 1);
  }

  countFor(cityId: number): number {
    let n = 0;
    for (const c of this.caravans) if (c.homeCityId === cityId) n++;
    return n;
  }

  countForCiv(civId: number): number {
    let n = 0;
    for (const c of this.caravans) if (c.civId === civId) n++;
    return n;
  }

  update(tick: number): void {
    const dt = 1 / 20;
    if (this.logCd > 0) this.logCd -= dt;
    const civs = this.game.civs;
    if (tick % 20 === 0) {
      for (const city of civs.cities) {
        if (!city.official) continue;
        const civ = civs.getCiv(city.civId);
        if (!civ || !civ.alive) continue;
        if ((city.stats?.markets || 0) <= 0) continue;
        if (city.pop < 6) continue;
        const rate = 0.02 * (civ.techs && civ.techs.includes('trade') ? 1.6 : 1);
        city.caravanProg = Math.min(1, (city.caravanProg || 0) + rate);
        if (city.caravanProg >= 1 && this.tryDispatch(city, civ)) city.caravanProg = 0;
      }
    }
    for (let i = this.caravans.length - 1; i >= 0; i--) {
      const c = this.caravans[i];
      const home = civs.getCity(c.homeCityId);
      if (!home) {
        this.caravans.splice(i, 1);
        continue;
      }
      if (c.state === 'wait') {
        c.timer -= dt;
        if (c.timer <= 0) this.depart(c, home);
      } else {
        this.moveCaravan(c, dt, home);
      }
    }
  }

  private tryDispatch(city: City, civ: Civ): boolean {
    if (this.caravans.length >= MAX_CARAVANS) return false;
    const maxPerCity = 1 + (city.level >= 4 ? 1 : 0) + (civ.techs && civ.techs.includes('trade') ? 1 : 0);
    if (this.countFor(city.id) >= Math.min(3, maxPerCity)) return false;
    if (city.res.wood < CARAVAN_SPEC.costWood) return false;
    if (!this.hasPartner(city)) return false;
    city.res.wood -= CARAVAN_SPEC.costWood;
    const c: Caravan = {
      id: this.nextId++,
      civId: civ.id,
      color: civ.color,
      homeCityId: city.id,
      destCityId: -1,
      x: city.cx + 0.5,
      y: city.cy + 0.5,
      dir: 0,
      speed: CARAVAN_SPEC.speed,
      cargoKind: '',
      cargoAmt: 0,
      capacity: CARAVAN_SPEC.capacity,
      state: 'wait',
      timer: 1 + Math.random() * 2,
      path: null,
      pathI: 0,
    };
    this.caravans.push(c);
    return true;
  }

  private hasPartner(home: City): boolean {
    const civs = this.game.civs;
    const homeCiv = civs.getCiv(home.civId);
    for (const city of civs.cities) {
      if (city.id === home.id || !city.official || city.pop <= 0) continue;
      if (!city.buildings.some((b) => b.type === 'market' && b.built)) continue;
      if (Math.hypot(city.cx - home.cx, city.cy - home.cy) < MIN_DIST) continue;
      if (city.civId === home.civId) return true;
      const rel = homeCiv ? homeCiv.rel[city.civId] : undefined;
      if (rel && rel.state !== 'war' && (rel.state === 'alliance' || rel.trade || rel.op >= 5)) return true;
    }
    return false;
  }

  private pickDest(c: Caravan, home: City): City | null {
    const civs = this.game.civs;
    const homeCiv = civs.getCiv(c.civId);
    const cands: { city: City; score: number }[] = [];
    for (const city of civs.cities) {
      if (city.id === home.id || !city.official || city.pop <= 0) continue;
      if (!city.buildings.some((b) => b.type === 'market' && b.built)) continue;
      const dist = Math.hypot(city.cx - home.cx, city.cy - home.cy);
      if (dist < MIN_DIST) continue;
      if (city.civId === c.civId) {
        cands.push({ city, score: 1000 - dist });
      } else {
        const rel = homeCiv ? homeCiv.rel[city.civId] : undefined;
        if (!rel || rel.state === 'war') continue;
        if (rel.state !== 'alliance' && !rel.trade && rel.op < 5) continue;
        cands.push({ city, score: 500 - dist + rel.op * 2 });
      }
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.score - a.score);
    return cands[0].city;
  }

  private loadCargo(c: Caravan, city: City): boolean {
    if (c.cargoAmt > 0) return true;
    const order: (keyof ResourceStock)[] = ['tools', 'metal', 'planks', 'food', 'wood', 'stone', 'grain', 'flour'];
    let bestKind: keyof ResourceStock | '' = '';
    let bestAmt = 0;
    let bestVal = 0;
    for (const k of order) {
      const res = city.res[k] || 0;
      const keep = k === 'food'
        ? Math.max(10, (city.foodCap || 60) * 0.5)
        : k === 'grain' || k === 'flour' ? 6
          : k === 'planks' || k === 'metal' || k === 'tools' ? 12 : 26;
      const amt = Math.floor(Math.min(c.capacity, res - keep));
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
    c.cargoKind = bestKind;
    c.cargoAmt = bestAmt;
    return true;
  }

  private unloadCargo(c: Caravan, city: City): void {
    if (c.cargoAmt <= 0 || !c.cargoKind) return;
    const kind = c.cargoKind;
    const amt = c.cargoAmt;
    if (c.civId !== city.civId) {
      const homeCiv = this.game.civs.getCiv(c.civId);
      const rel = homeCiv ? homeCiv.rel[city.civId] : undefined;
      // borders closed: the caravan carries its goods back home
      if (!homeCiv || !rel || rel.state === 'war') return;
    }
    const added = this.game.civs.addCityRes(city, kind, amt);
    const left = Math.max(0, amt - added);
    if (c.civId !== city.civId && added > 0) {
      const homeCiv = this.game.civs.getCiv(c.civId);
      const home = this.game.civs.getCity(c.homeCityId);
      if (homeCiv) {
        const income = Math.round(added * RES_VALUE[kind] * 0.9 * 10) / 10;
        homeCiv.gold = Math.max(0, (homeCiv.gold || 0) + income);
        const rel = homeCiv.rel[city.civId];
        if (rel) rel.op = Math.min(100, rel.op + 1.2);
        if (home && this.logCd <= 0) {
          this.logCd = 1.5;
          this.game.civs.emit(homeCiv, 'trade', `Караван из «${cityLabel(home)}» доставил в «${cityLabel(city)}»: ${RES_NAMES[kind]} ×${Math.round(added)} (+${income} золота)`, city.cx, city.cy);
        }
      }
    }
    c.cargoAmt = left;
    if (c.cargoAmt <= 0) c.cargoKind = '';
  }

  private depart(c: Caravan, home: City): void {
    const civs = this.game.civs;
    const civ = civs.getCiv(c.civId);
    if (!civ) { c.timer = 8; return; }
    const paths = this.game.entities;
    if (c.destCityId >= 0) {
      const dest = civs.getCity(c.destCityId);
      if (dest && dest.id !== home.id) {
        const rel = civ.rel[dest.civId];
        if (dest.civId === c.civId || (rel && rel.state !== 'war')) this.loadCargo(c, dest);
      }
      const path = paths.findPath(c.x, c.y, home.cx + 0.5, home.cy + 0.5);
      if (!path || !path.length) { c.timer = 8; return; }
      c.destCityId = -1;
      c.path = path;
      c.pathI = 0;
      c.state = 'travel';
      return;
    }
    if (!this.loadCargo(c, home)) { c.timer = 6; return; }
    const first = this.pickDest(c, home);
    if (!first) { this.unloadCargo(c, home); c.timer = 10; return; }
    const candidates: City[] = [first];
    for (const city of civs.cities) {
      if (candidates.length >= 3) break;
      if (city.id === home.id || city.id === first.id || !city.official || city.pop <= 0) continue;
      if (!city.buildings.some((b) => b.type === 'market' && b.built)) continue;
      if (city.civId !== c.civId) {
        const rel = civ.rel[city.civId];
        if (!rel || rel.state === 'war') continue;
        if (rel.state !== 'alliance' && !rel.trade && rel.op < 5) continue;
      }
      candidates.push(city);
    }
    for (const dest of candidates) {
      const path = paths.findPath(c.x, c.y, dest.cx + 0.5, dest.cy + 0.5);
      if (!path || !path.length) continue;
      c.destCityId = dest.id;
      c.path = path;
      c.pathI = 0;
      c.state = 'travel';
      return;
    }
    this.unloadCargo(c, home);
    c.timer = 12;
  }

  private arrive(c: Caravan, home: City): void {
    c.state = 'wait';
    c.path = null;
    c.pathI = 0;
    c.timer = 2 + Math.random() * 3;
    const dest = c.destCityId >= 0 ? this.game.civs.getCity(c.destCityId) : home;
    if (!dest) {
      c.destCityId = -1;
      return;
    }
    this.unloadCargo(c, dest);
  }

  private moveCaravan(c: Caravan, dt: number, home: City): void {
    const path = c.path;
    if (!path || c.pathI >= path.length) {
      this.arrive(c, home);
      return;
    }
    const w = this.game.world;
    const cell = path[c.pathI];
    const tx = (cell % w.size) + 0.5;
    const ty = Math.floor(cell / w.size) + 0.5;
    const dx = tx - c.x;
    const dy = ty - c.y;
    const d = Math.hypot(dx, dy);
    const step = c.speed * dt;
    const targetDir = Math.atan2(dx, dy);
    c.dir = angLerp(c.dir, targetDir, dt * 7);
    if (d <= step || d < 0.02) {
      c.x = tx;
      c.y = ty;
      c.pathI++;
      if (c.pathI >= path.length) this.arrive(c, home);
      else {
        const nc = path[c.pathI];
        c.dir = Math.atan2((nc % w.size) + 0.5 - c.x, Math.floor(nc / w.size) + 0.5 - c.y);
      }
    } else {
      c.x += (dx / d) * step;
      c.y += (dy / d) * step;
    }
  }
}
