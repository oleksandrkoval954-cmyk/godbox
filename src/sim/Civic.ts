import type { RaceId } from '../core/constants';
import type {
  BuildingType, City, CityLevelReq, CityLogEntry, CityStats, Civ, OreKind, ResourceStock,
} from '../core/types';

export const RES_KEYS: (keyof ResourceStock)[] = ['wood', 'stone', 'food', 'iron', 'coal', 'gold'];
export const RES_NAMES: Record<keyof ResourceStock, string> = {
  wood: 'Дерево', stone: 'Камень', food: 'Еда', iron: 'Железо', coal: 'Уголь', gold: 'Золото',
};

export const CARRY = {
  NONE: 0, WOOD: 1, STONE: 2, FOOD: 3, WATER: 4, IRON: 5, COAL: 6, GOLD: 7,
} as const;

/** age units: 24 per year; residents younger than this are children */
export const CHILD_AGE = 12 * 24;

export function cityLabel(city: { name: string }): string {
  return city.name || 'Стоянка основателей';
}

export const CARRY_OF: Record<keyof ResourceStock, number> = {
  wood: CARRY.WOOD, stone: CARRY.STONE, food: CARRY.FOOD,
  iron: CARRY.IRON, coal: CARRY.COAL, gold: CARRY.GOLD,
};

export const CARRY_KIND: Record<number, keyof ResourceStock> = {
  [CARRY.WOOD]: 'wood', [CARRY.STONE]: 'stone', [CARRY.FOOD]: 'food',
  [CARRY.IRON]: 'iron', [CARRY.COAL]: 'coal', [CARRY.GOLD]: 'gold',
};

/** how much a worker can carry in one trip */
export const CARRY_AMOUNT: Record<string, number> = {
  wood: 5, stone: 4, iron: 2, coal: 3, gold: 2,
};

export const BUILDING_NAMES: Record<BuildingType, string> = {
  townhall: 'Ратуша',
  house: 'Дом',
  temple: 'Храм',
  tower: 'Башня',
  barracks: 'Казарма',
  farm: 'Ферма',
  mine: 'Рудник',
  dock: 'Пристань',
  warehouse: 'Склад',
  sawmill: 'Лесопилка',
  workshop: 'Мастерская',
  forge: 'Кузница',
  market: 'Рынок',
  road: 'Дорога',
};

export const ORE_NAMES: Record<OreKind, string> = {
  stone: 'Камень', iron: 'Железная руда', coal: 'Уголь', gold: 'Золотая руда',
};

export const HOUSE_VARIANT_NAMES = [
  'Малый деревянный дом',
  'Деревянный дом',
  'Каменный дом',
  'Большой дом',
  'Улучшенный дом',
];

export interface HouseSpec {
  name: string;
  cap: number;
  needs: Partial<ResourceStock>;
  buildTime: number;
}

export const HOUSE_SPECS: HouseSpec[] = [
  { name: 'Малый деревянный дом', cap: 3, needs: { wood: 3, stone: 1 }, buildTime: 5 },
  { name: 'Деревянный дом', cap: 4, needs: { wood: 5, stone: 2 }, buildTime: 6 },
  { name: 'Каменный дом', cap: 6, needs: { wood: 4, stone: 7 }, buildTime: 8 },
  { name: 'Большой дом', cap: 8, needs: { wood: 9, stone: 9 }, buildTime: 11 },
  { name: 'Улучшенный дом', cap: 10, needs: { wood: 12, stone: 10, iron: 2 }, buildTime: 13 },
];

export interface BuildSpec {
  name: string;
  needs: Partial<ResourceStock>;
  buildTime: number;
}

export const BUILD_SPECS: Record<Exclude<BuildingType, 'house' | 'road'>, BuildSpec> = {
  townhall: { name: 'Ратуша', needs: { wood: 12, stone: 8 }, buildTime: 16 },
  farm: { name: 'Ферма', needs: { wood: 4 }, buildTime: 5 },
  warehouse: { name: 'Склад', needs: { wood: 8, stone: 3 }, buildTime: 7 },
  sawmill: { name: 'Лесопилка', needs: { wood: 8, stone: 4 }, buildTime: 7 },
  mine: { name: 'Рудник', needs: { wood: 8, stone: 4 }, buildTime: 7 },
  workshop: { name: 'Мастерская', needs: { wood: 10, stone: 6 }, buildTime: 8 },
  forge: { name: 'Кузница', needs: { wood: 8, stone: 10, iron: 2 }, buildTime: 9 },
  market: { name: 'Рынок', needs: { wood: 12, stone: 8, gold: 4 }, buildTime: 10 },
  barracks: { name: 'Казарма', needs: { wood: 10, stone: 6 }, buildTime: 9 },
  tower: { name: 'Башня', needs: { wood: 4, stone: 10 }, buildTime: 7 },
  temple: { name: 'Храм', needs: { wood: 8, stone: 8, gold: 4 }, buildTime: 11 },
  dock: { name: 'Пристань', needs: { wood: 8, stone: 2 }, buildTime: 6 },
};

export const ROAD_SPEC: BuildSpec = { name: 'Дорога', needs: { stone: 1 }, buildTime: 1.6 };

export function specFor(type: BuildingType, variant = 0): BuildSpec {
  if (type === 'house') {
    const h = HOUSE_SPECS[Math.max(0, Math.min(HOUSE_SPECS.length - 1, variant))];
    return { name: h.name, needs: h.needs, buildTime: h.buildTime };
  }
  if (type === 'road') return ROAD_SPEC;
  return BUILD_SPECS[type];
}

export interface RaceTraits {
  label: string;
  desc: string;
  woodYield: number;
  stoneYield: number;
  foodYield: number;
  huntYield: number;
  minYield: number;
  buildSpeed: number;
  mineReserve: number;
  /** best house variant shift: elves prefer wood, dwarves stone */
  roofTint: [number, number, number];
}

export const RACE_TRAITS: Record<RaceId, RaceTraits> = {
  human: {
    label: 'Универсалы',
    desc: 'Сбалансированное развитие, разнообразная архитектура, быстрый рост городов.',
    woodYield: 1.0, stoneYield: 1.0, foodYield: 1.0, huntYield: 1.0, minYield: 1.0, buildSpeed: 1.05, mineReserve: 1.0,
    roofTint: [1, 1, 1],
  },
  elf: {
    label: 'Лесной народ',
    desc: 'Лесные поселения, деревянная архитектура, собирательство и охота, меньше дерева на постройки.',
    woodYield: 1.1, stoneYield: 0.85, foodYield: 1.15, huntYield: 1.2, minYield: 0.9, buildSpeed: 1.0, mineReserve: 0.85,
    roofTint: [0.75, 1.12, 0.72],
  },
  dwarf: {
    label: 'Горный народ',
    desc: 'Каменные и подземные постройки, богатые рудники, прочные стены.',
    woodYield: 0.9, stoneYield: 1.2, foodYield: 0.9, huntYield: 0.9, minYield: 1.3, buildSpeed: 1.0, mineReserve: 1.45,
    roofTint: [0.82, 0.84, 0.9],
  },
  orc: {
    label: 'Суровые воители',
    desc: 'Крепкие грубые постройки, охота и добыча, воинственные нравы.',
    woodYield: 1.1, stoneYield: 1.05, foodYield: 0.95, huntYield: 1.45, minYield: 1.1, buildSpeed: 1.1, mineReserve: 1.15,
    roofTint: [1.05, 0.72, 0.6],
  },
};

export const LEVEL_NAMES = [
  'Стоянка основателей',
  'Небольшое поселение',
  'Небольшая деревня',
  'Развитая деревня',
  'Крупное поселение',
  'Город',
  'Столица',
];

export function levelName(level: number): string {
  return LEVEL_NAMES[Math.max(0, Math.min(LEVEL_NAMES.length - 1, level))];
}

export function emptyStats(): CityStats {
  return {
    cells: 0, grass: 0, forest: 0, swamp: 0, mountain: 0, water: 0, desert: 0, snow: 0, savanna: 0, jungle: 0,
    houses: 0, farms: 0, barracks: 0, temples: 0, warehouses: 0, mines: 0, sawmills: 0,
    workshops: 0, forges: 0, markets: 0, roads: 0, towers: 0, docks: 0,
    ore: 0, ironOre: 0, goldOre: 0, trees: 0,
  };
}

export function emptyRes(): ResourceStock {
  return { wood: 0, stone: 0, food: 0, iron: 0, coal: 0, gold: 0 };
}

/** chosen house style for a settlement at its current level */
export function houseVariantFor(level: number, race: RaceId): number {
  if (level <= 1) return 0;
  if (level === 2) return race === 'elf' ? 0 : 1;
  if (level === 3) return race === 'elf' ? 1 : 2;
  if (level === 4) return race === 'orc' ? 2 : 3;
  return race === 'dwarf' ? 3 : 4;
}

export function houseCapacity(city: City): number {
  let cap = 5 + (city.official ? city.level * 2 : 0);
  for (const b of city.buildings) {
    if (b.type === 'house' && b.built) cap += HOUSE_SPECS[Math.max(0, Math.min(HOUSE_SPECS.length - 1, b.variant || 0))].cap;
  }
  return cap;
}

export function resTotal(r: Partial<ResourceStock>): number {
  let s = 0;
  for (const k of RES_KEYS) s += r[k] || 0;
  return s;
}

function ready(city: City, type: BuildingType): number {
  let n = 0;
  for (const b of city.buildings) if (b.type === type && b.built && !b.depleted) n++;
  return n;
}

function countBuildings(city: City, type: BuildingType): number {
  let n = 0;
  for (const b of city.buildings) if (b.type === type && b.built) n++;
  return n;
}

/** conditions for reaching the next development level */
export function levelRequirements(city: City, civ: Civ | undefined): CityLevelReq[] {
  const lvl = city.level;
  const req = (label: string, have: number, need: number): CityLevelReq => ({ label, have: Math.floor(have), need, ok: have >= need });
  const reqs: CityLevelReq[] = [];
  if (lvl >= 6) return reqs;
  switch (lvl) {
    case 1:
      reqs.push(req('Население', city.pop, 10));
      reqs.push(req('Дома', countBuildings(city, 'house'), 3));
      reqs.push(req('Фермы', countBuildings(city, 'farm'), 2));
      reqs.push(req('Запас дерева', city.res.wood, 15));
      reqs.push(req('Запас еды', city.res.food, 20));
      break;
    case 2:
      reqs.push(req('Население', city.pop, 18));
      reqs.push(req('Дома', countBuildings(city, 'house'), 6));
      reqs.push(req('Каменные постройки', ready(city, 'mine') + ready(city, 'workshop') + ready(city, 'forge') + ready(city, 'warehouse') + ready(city, 'tower'), 2));
      reqs.push(req('Запас камня', city.res.stone, 25));
      reqs.push(req('Запас еды', city.res.food, 30));
      break;
    case 3:
      reqs.push(req('Население', city.pop, 28));
      reqs.push(req('Дома', countBuildings(city, 'house'), 11));
      reqs.push(req('Рынок', countBuildings(city, 'market'), 1));
      reqs.push(req('Склады', countBuildings(city, 'warehouse'), 2));
      reqs.push(req('Дороги', countBuildings(city, 'road'), 4));
      reqs.push(req('Запас золота', city.res.gold, 20));
      break;
    case 4:
      reqs.push(req('Население', city.pop, 42));
      reqs.push(req('Дома', countBuildings(city, 'house'), 17));
      reqs.push(req('Мастерские', countBuildings(city, 'workshop'), 2));
      reqs.push(req('Кузницы', countBuildings(city, 'forge'), 1));
      reqs.push(req('Казармы', countBuildings(city, 'barracks'), 1));
      reqs.push(req('Башни', countBuildings(city, 'tower'), 2));
      reqs.push(req('Запас железа', city.res.iron, 10));
      break;
    case 5:
      reqs.push(req('Население', city.pop, 60));
      reqs.push(req('Дома', countBuildings(city, 'house'), 24));
      reqs.push(req('Храмы', countBuildings(city, 'temple'), 2));
      reqs.push(req('Рынки', countBuildings(city, 'market'), 2));
      reqs.push(req('Запас золота', city.res.gold, 60));
      reqs.push(req('Воины', city.warriors, 10));
      reqs.push(req('Столица государства', city.capital && !!civ && civ.cities.length >= 2 ? 1 : 0, 1));
      break;
  }
  return reqs;
}

export function logCity(city: City, w: { tick: number }, text: string): void {
  const day = Math.floor(w.tick / 480);
  const entry: CityLogEntry = { day, text };
  city.log.push(entry);
  if (city.log.length > 24) city.log.splice(0, city.log.length - 24);
}

/** resources the settlement can realistically obtain right now */
export function obtainableRes(city: City): Record<keyof ResourceStock, boolean> {
  const st = city.stats;
  return {
    wood: st.trees > 0,
    stone: st.mountain > 2 || st.mines > 0 || st.ore > 0,
    food: true,
    iron: st.ironOre > 0,
    coal: st.ironOre > 0 || st.mines > 0,
    gold: st.goldOre > 0 || city.buildings.some((b) => b.type === 'market' && b.built),
  };
}
