import type { RaceId } from '../core/constants';
import type {
  BuildingType, City, CityLevelReq, CityLogEntry, CityStats, Civ, OreKind, ResourceStock, Role,
} from '../core/types';

export const RES_KEYS: (keyof ResourceStock)[] = [
  'wood', 'stone', 'food', 'iron', 'coal', 'gold', 'planks', 'grain', 'flour', 'metal', 'tools',
];
export const RES_NAMES: Record<keyof ResourceStock, string> = {
  wood: 'Дерево', stone: 'Камень', food: 'Еда', iron: 'Железо', coal: 'Уголь', gold: 'Золото',
  planks: 'Доски', grain: 'Зерно', flour: 'Мука', metal: 'Металл', tools: 'Инструменты',
};
/** rough market value used by trade */
export const RES_VALUE: Record<keyof ResourceStock, number> = {
  wood: 0.6, stone: 0.6, food: 0.5, iron: 2, coal: 1, gold: 0, planks: 1.6, grain: 0.5, flour: 1.2, metal: 2.6, tools: 4.2,
};

export const CARRY = {
  NONE: 0, WOOD: 1, STONE: 2, FOOD: 3, WATER: 4, IRON: 5, COAL: 6, GOLD: 7,
  GRAIN: 8, PLANKS: 9, METAL: 10, TOOLS: 11,
} as const;

/** age units: 24 per year; residents younger than this are children */
export const CHILD_AGE = 12 * 24;
/** age units: full adults */
export const TEEN_AGE = 18 * 24;

export function cityLabel(city: { name: string }): string {
  return city.name || 'Стоянка основателей';
}

export const CARRY_OF: Record<keyof ResourceStock, number> = {
  wood: CARRY.WOOD, stone: CARRY.STONE, food: CARRY.FOOD,
  iron: CARRY.IRON, coal: CARRY.COAL, gold: CARRY.GOLD,
  planks: CARRY.PLANKS, grain: CARRY.GRAIN, flour: CARRY.NONE, metal: CARRY.METAL, tools: CARRY.TOOLS,
};

export const CARRY_KIND: Record<number, keyof ResourceStock> = {
  [CARRY.WOOD]: 'wood', [CARRY.STONE]: 'stone', [CARRY.FOOD]: 'food',
  [CARRY.IRON]: 'iron', [CARRY.COAL]: 'coal', [CARRY.GOLD]: 'gold',
  [CARRY.GRAIN]: 'grain', [CARRY.PLANKS]: 'planks', [CARRY.METAL]: 'metal', [CARRY.TOOLS]: 'tools',
};

/** how much a worker can carry in one trip */
export const CARRY_AMOUNT: Record<string, number> = {
  wood: 5, stone: 4, iron: 2, coal: 3, gold: 2, grain: 5, planks: 4, metal: 2, tools: 2,
};

export const ROLE_NAMES: Record<Role, string> = {
  villager: 'Житель',
  farmer: 'Земледелец',
  woodcutter: 'Лесоруб',
  builder: 'Строитель',
  miner: 'Шахтёр',
  soldier: 'Воин',
  settler: 'Переселенец',
  hunter: 'Охотник',
  fisher: 'Рыбак',
  trader: 'Торговец',
  explorer: 'Исследователь',
  miller: 'Мельник',
  baker: 'Пекарь',
  carpenter: 'Плотник',
  smith: 'Кузнец',
  smelter: 'Плавильщик',
  sailor: 'Моряк',
  healer: 'Лекарь',
  teacher: 'Учитель',
};

/** skill track of every role (also shown in the resident card) */
export const ROLE_SKILL_NAMES: Record<Role, string> = {
  villager: 'Труд',
  farmer: 'Земледелие',
  woodcutter: 'Лесозаготовка',
  builder: 'Строительство',
  miner: 'Горное дело',
  soldier: 'Военное дело',
  settler: 'Труд',
  hunter: 'Охота',
  fisher: 'Рыболовство',
  trader: 'Торговля',
  explorer: 'Разведка',
  miller: 'Мельничное дело',
  baker: 'Пекарное дело',
  carpenter: 'Плотницкое дело',
  smith: 'Кузнечное дело',
  smelter: 'Плавильное дело',
  sailor: 'Мореходство',
  healer: 'Лечение',
  teacher: 'Обучение',
};

export interface TraitDef {
  id: string;
  name: string;
  desc: string;
}

export const TRAITS: TraitDef[] = [
  { id: 'strong', name: 'Сильный', desc: 'Носит больше груза, быстрее справляется с тяжёлой работой.' },
  { id: 'weak', name: 'Слабый', desc: 'Меньше переносит и медленнее работает физически.' },
  { id: 'fast', name: 'Быстрый', desc: 'Передвигается заметно быстрее остальных.' },
  { id: 'slow', name: 'Медлительный', desc: 'Ходит медленнее, зато основателен.' },
  { id: 'smart', name: 'Умный', desc: 'Быстрее обучается, выгоднее торгует.' },
  { id: 'talented', name: 'Талантливый', desc: 'Осваивает навыки гораздо быстрее.' },
  { id: 'hardworking', name: 'Трудолюбивый', desc: 'Работает продуктивнее.' },
  { id: 'lazy', name: 'Ленивый', desc: 'Работает медленнее, но не унывает.' },
  { id: 'brave', name: 'Храбрый', desc: 'Стойко сражается и не паникует.' },
  { id: 'cautious', name: 'Осторожный', desc: 'Рано замечает угрозу и успевает уйти.' },
  { id: 'sociable', name: 'Общительный', desc: 'Чаще общается с соседями.' },
  { id: 'reserved', name: 'Замкнутый', desc: 'Держится особняком, но собран.' },
  { id: 'attentive', name: 'Внимательный', desc: 'Аккуратен в работе, замечает опасность.' },
  { id: 'inventive', name: 'Изобретательный', desc: 'Быстрее учится и лучше мастерит.' },
  { id: 'merchant', name: 'Прирождённый торговец', desc: 'Приносит больше золота с торговли.' },
  { id: 'builder', name: 'Талантливый строитель', desc: 'Строит и чинит быстрее.' },
  { id: 'warrior', name: 'Хороший воин', desc: 'Наносит больше урона в бою.' },
];

export const TRAIT_BY_ID: Record<string, TraitDef> = Object.fromEntries(TRAITS.map((t) => [t.id, t]));

export interface TechDef {
  id: string;
  name: string;
  branch: string;
  cost: number;
  popReq: number;
  desc: string;
}

export const TECHS: TechDef[] = [
  { id: 'agriculture', name: 'Земледелие', branch: 'Сельское хозяйство', cost: 14, popReq: 8, desc: 'Открывает мельницы и пекарни.' },
  { id: 'metallurgy', name: 'Металлургия', branch: 'Металлургия', cost: 24, popReq: 16, desc: 'Открывает плавильни и производство инструментов.' },
  { id: 'trade', name: 'Торговое дело', branch: 'Торговля', cost: 22, popReq: 14, desc: 'Развитая торговля и выгодные сделки.' },
  { id: 'shipbuilding', name: 'Кораблестроение', branch: 'Кораблестроение', cost: 28, popReq: 16, desc: 'Позволяет строить корабли на пристанях.' },
  { id: 'education', name: 'Образование', branch: 'Образование', cost: 24, popReq: 18, desc: 'Появляются учителя, дети быстрее учатся.' },
  { id: 'medicine', name: 'Медицина', branch: 'Медицина', cost: 26, popReq: 20, desc: 'Появляются лекари в храмах.' },
  { id: 'warfare', name: 'Военное дело', branch: 'Военное дело', cost: 24, popReq: 16, desc: 'Укрепляет армию и оборону.' },
  { id: 'architecture', name: 'Зодчество', branch: 'Архитектура', cost: 32, popReq: 26, desc: 'Улучшенные дома и прочные постройки.' },
  { id: 'engineering', name: 'Инженерия', branch: 'Инженерия', cost: 34, popReq: 30, desc: 'Эффективнее строительство и механизмы.' },
];

export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

export function defaultTechs(civ: { cities: number[]; techs?: string[] }, cityLevelFn: (id: number) => number, cityDocksFn: (id: number) => number): string[] {
  const set = new Set<string>(['construction']);
  let maxLvl = 0;
  let docks = 0;
  for (const id of civ.cities) {
    maxLvl = Math.max(maxLvl, cityLevelFn(id));
    docks += cityDocksFn(id);
  }
  if (maxLvl >= 3) set.add('agriculture');
  if (maxLvl >= 4) { set.add('metallurgy'); set.add('trade'); }
  if (maxLvl >= 4 && docks > 0) set.add('shipbuilding');
  if (maxLvl >= 5) { set.add('education'); set.add('medicine'); set.add('warfare'); }
  if (maxLvl >= 6) { set.add('architecture'); set.add('engineering'); }
  return [...set];
}

export const CONSTRUCTION_STAGES = [
  'Выбор места',
  'Проектирование',
  'Подготовка территории',
  'Разметка',
  'Фундамент',
  'Каркас',
  'Основное сооружение',
  'Стены',
  'Кровля',
  'Двери и окна',
  'Внутренние помещения',
  'Отделка',
  'Завершение',
];

/** construction stage index 0..12 for a building */
export function buildingStage(b: { progress: number; built: boolean; got?: Partial<ResourceStock>; needs?: Partial<ResourceStock> }): number {
  if (b.built) return 12;
  const p = Math.max(0, Math.min(1, b.progress || 0));
  if (p <= 0) {
    const needs = b.needs || {};
    const got = b.got || {};
    let anyDelivered = false;
    for (const k of RES_KEYS) if ((got[k] || 0) > 0.001) anyDelivered = true;
    let anyNeed = false;
    for (const k of RES_KEYS) if ((needs[k] || 0) > 0.001) anyNeed = true;
    if (!anyNeed) return 1;
    return anyDelivered ? 3 : 1;
  }
  return Math.min(11, Math.floor(p * 12));
}

export function stageNameOf(stage: number): string {
  return CONSTRUCTION_STAGES[Math.max(0, Math.min(CONSTRUCTION_STAGES.length - 1, stage))];
}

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
  mill: 'Мельница',
  bakery: 'Пекарня',
  smelter: 'Плавильня',
  wall: 'Стена',
  gate: 'Ворота',
  fortress: 'Крепость',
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
  { name: 'Большой дом', cap: 8, needs: { wood: 8, stone: 8, planks: 2 }, buildTime: 11 },
  { name: 'Улучшенный дом', cap: 10, needs: { wood: 10, stone: 9, planks: 3, iron: 2 }, buildTime: 13 },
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
  mill: { name: 'Мельница', needs: { wood: 8, stone: 8 }, buildTime: 9 },
  bakery: { name: 'Пекарня', needs: { wood: 8, stone: 10 }, buildTime: 9 },
  smelter: { name: 'Плавильня', needs: { wood: 6, stone: 16 }, buildTime: 10 },
  wall: { name: 'Стена', needs: { wood: 2, stone: 6 }, buildTime: 5 },
  gate: { name: 'Ворота', needs: { wood: 6, stone: 10, iron: 2 }, buildTime: 9 },
  fortress: { name: 'Крепость', needs: { wood: 10, stone: 26, planks: 4, iron: 2 }, buildTime: 20 },
};

/** defensive value each fortification adds to its settlement */
export const DEFENSE_VALUE: Partial<Record<BuildingType, number>> = {
  tower: 6,
  barracks: 4,
  wall: 0.8,
  gate: 6,
  fortress: 16,
};

/** how many soldiers a fortification can hold */
export const GARRISON_SLOTS: Partial<Record<BuildingType, number>> = {
  tower: 1,
  barracks: 1,
  fortress: 3,
};

/** defensive ring of a settlement: radius and slot count (one gate, the rest are wall segments) */
export function wallRing(radius: number, level: number): { R: number; N: number } {
  const N = level >= 4 ? 16 : 10;
  const R = Math.max(5.2, Math.min(9.0, radius * 0.55));
  return { R, N };
}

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
    mills: 0, bakeries: 0, smelters: 0,
    walls: 0, gates: 0, fortresses: 0,
    ore: 0, ironOre: 0, goldOre: 0, trees: 0,
  };
}

export function emptyRes(): ResourceStock {
  return {
    wood: 0, stone: 0, food: 0, iron: 0, coal: 0, gold: 0,
    planks: 0, grain: 0, flour: 0, metal: 0, tools: 0,
  };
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
  // ore only counts as obtainable when a working mine actually extracts it
  const mineOf = (k: OreKind): boolean =>
    city.buildings.some((b) => b.type === 'mine' && b.built && !b.depleted && (b.ore || 'stone') === k);
  return {
    wood: st.trees > 0,
    stone: st.mountain > 2 || st.mines > 0 || st.ore > 0,
    food: true,
    iron: mineOf('iron'),
    coal: mineOf('coal') || mineOf('iron'),
    gold: mineOf('gold') || city.buildings.some((b) => b.type === 'market' && b.built),
    planks: st.sawmills > 0,
    grain: st.farms > 0,
    flour: st.mills > 0,
    metal: st.smelters > 0,
    tools: st.forges > 0 && st.smelters > 0,
  };
}

export function hasBuiltBuilding(city: City, type: BuildingType): boolean {
  for (const b of city.buildings) if (b.type === type && b.built) return true;
  return false;
}
