export const MAP_SIZE = 192;
export const TILES = MAP_SIZE * MAP_SIZE;
export const CHUNK = 32;
export const CHUNKS = MAP_SIZE / CHUNK;
export const SEA_LEVEL = 0.4;
export const HEIGHT_SCALE = 16;
export const WORLD_SIZE = MAP_SIZE;
export const HALF_WORLD = WORLD_SIZE / 2;
export const TICKS_PER_SECOND = 20;
export const TICKS_PER_DAY = 480;
export const DAYS_PER_YEAR = 120;

export const SEASON_LEN = DAYS_PER_YEAR / 4;
export const SEASON_NAMES = ['Весна', 'Лето', 'Осень', 'Зима'];
/** farm yield multiplier by season: spring, summer, autumn, winter */
export const SEASON_FARM = [1.0, 1.18, 1.05, 0.5];
export const SEASON_FISH = [1.0, 1.12, 1.0, 0.72];
export function seasonOf(day: number): number {
  return Math.floor((((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR) / SEASON_LEN) % 4;
}

export enum Biome {
  DeepOcean = 0,
  Ocean = 1,
  Shallow = 2,
  Beach = 3,
  Grass = 4,
  Forest = 5,
  Jungle = 6,
  Savanna = 7,
  Desert = 8,
  Tundra = 9,
  Snow = 10,
  Mountain = 11,
  Swamp = 12,
  Ash = 13,
}

export enum TreeKind {
  Broadleaf = 0,
  Pine = 1,
  Palm = 2,
  Cactus = 3,
  Dead = 4,
  Bush = 5,
  Flower = 6,
  Rock = 7,
}

export interface BiomeInfo {
  name: string;
  hex: string;
  hex2: string;
  minimap: string;
}

export const BIOME_INFO: BiomeInfo[] = [
  { name: 'Глубокий океан', hex: '#143049', hex2: '#0e2438', minimap: '#0b2238' },
  { name: 'Океан', hex: '#2a5876', hex2: '#22486a', minimap: '#1a4468' },
  { name: 'Отмель', hex: '#4a8b95', hex2: '#3f7c88', minimap: '#2f7388' },
  { name: 'Пляж', hex: '#e0cb95', hex2: '#d4bc82', minimap: '#e0cb95' },
  { name: 'Луга', hex: '#7fae4f', hex2: '#92bd5c', minimap: '#7fae4f' },
  { name: 'Лес', hex: '#538e41', hex2: '#487e3a', minimap: '#4a843c' },
  { name: 'Джунгли', hex: '#2f8a4c', hex2: '#3a9a50', minimap: '#2f8a4c' },
  { name: 'Саванна', hex: '#b5a556', hex2: '#c2ae5e', minimap: '#b5a556' },
  { name: 'Пустыня', hex: '#e3c684', hex2: '#edc97e', minimap: '#e3c684' },
  { name: 'Тундра', hex: '#93a487', hex2: '#a3b09a', minimap: '#93a487' },
  { name: 'Снега', hex: '#e8eff4', hex2: '#d8e4ee', minimap: '#e8eff4' },
  { name: 'Горы', hex: '#8e9096', hex2: '#767a82', minimap: '#8e9096' },
  { name: 'Болото', hex: '#5f7a4e', hex2: '#55704a', minimap: '#5f7a4e' },
  { name: 'Пепелище', hex: '#403834', hex2: '#4c433d', minimap: '#403834' },
];

export type RaceId = 'human' | 'elf' | 'dwarf' | 'orc';
export type AnimalId = 'wolf' | 'bear' | 'deer' | 'rabbit' | 'horse' | 'sheep';
export type SpeciesId = RaceId | AnimalId;

export interface SpeciesDef {
  id: SpeciesId;
  name: string;
  plural: string;
  isRace: boolean;
  scale: number;
  speed: number;
  hp: number;
  diet: 'herbivore' | 'predator' | 'none';
  prey?: AnimalId[];
}

export const SPECIES_ORDER: SpeciesId[] = [
  'human', 'elf', 'dwarf', 'orc',
  'wolf', 'bear', 'deer', 'rabbit', 'horse', 'sheep',
];

export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  human: { id: 'human', name: 'Человек', plural: 'Люди', isRace: true, scale: 1.0, speed: 1.55, hp: 100, diet: 'none' },
  elf: { id: 'elf', name: 'Эльф', plural: 'Эльфы', isRace: true, scale: 1.08, speed: 1.72, hp: 90, diet: 'none' },
  dwarf: { id: 'dwarf', name: 'Гном', plural: 'Гномы', isRace: true, scale: 0.8, speed: 1.32, hp: 120, diet: 'none' },
  orc: { id: 'orc', name: 'Орк', plural: 'Орки', isRace: true, scale: 1.06, speed: 1.5, hp: 125, diet: 'none' },
  wolf: { id: 'wolf', name: 'Волк', plural: 'Волки', isRace: false, scale: 1.0, speed: 2.25, hp: 55, diet: 'predator', prey: ['deer', 'rabbit', 'sheep'] },
  bear: { id: 'bear', name: 'Медведь', plural: 'Медведи', isRace: false, scale: 1.35, speed: 1.7, hp: 160, diet: 'predator', prey: ['deer', 'rabbit'] },
  deer: { id: 'deer', name: 'Олень', plural: 'Олени', isRace: false, scale: 1.0, speed: 2.1, hp: 45, diet: 'herbivore' },
  rabbit: { id: 'rabbit', name: 'Кролик', plural: 'Кролики', isRace: false, scale: 0.9, speed: 2.15, hp: 16, diet: 'herbivore' },
  horse: { id: 'horse', name: 'Лошадь', plural: 'Лошади', isRace: false, scale: 1.12, speed: 2.35, hp: 60, diet: 'herbivore' },
  sheep: { id: 'sheep', name: 'Овца', plural: 'Овцы', isRace: false, scale: 0.95, speed: 1.35, hp: 35, diet: 'herbivore' },
};

export const RACE_ORDER: RaceId[] = ['human', 'elf', 'dwarf', 'orc'];
export const ANIMAL_ORDER: AnimalId[] = ['wolf', 'bear', 'deer', 'rabbit', 'horse', 'sheep'];

export interface RaceDef {
  id: RaceId;
  name: string;
  adjective: string;
  color: string;
  aggression: number;
  growth: number;
  lifespanDays: number;
  titles: string[];
  statePrefix: { kingdom: string; lands: string };
  prefer: Biome[];
  dislike: Biome[];
}

export const RACES: Record<RaceId, RaceDef> = {
  human: {
    id: 'human',
    name: 'Люди',
    adjective: 'человеческое',
    color: '#3e8ef7',
    aggression: 0.45,
    growth: 1.0,
    lifespanDays: 150,
    titles: ['Король', 'Королева'],
    statePrefix: { kingdom: 'Королевство', lands: 'Земли' },
    prefer: [Biome.Grass, Biome.Forest, Biome.Savanna],
    dislike: [Biome.Snow, Biome.Desert, Biome.Ash],
  },
  elf: {
    id: 'elf',
    name: 'Эльфы',
    adjective: 'эльфийское',
    color: '#2fa867',
    aggression: 0.26,
    growth: 0.85,
    lifespanDays: 320,
    titles: ['Владыка', 'Владычица'],
    statePrefix: { kingdom: 'Владычество', lands: 'Леса' },
    prefer: [Biome.Forest, Biome.Jungle, Biome.Grass],
    dislike: [Biome.Ash, Biome.Desert, Biome.Mountain],
  },
  dwarf: {
    id: 'dwarf',
    name: 'Гномы',
    adjective: 'гномье',
    color: '#f5a524',
    aggression: 0.36,
    growth: 0.82,
    lifespanDays: 260,
    titles: ['Тан', 'Танша'],
    statePrefix: { kingdom: 'Подгорное царство', lands: 'Чертоги' },
    prefer: [Biome.Mountain, Biome.Grass, Biome.Tundra],
    dislike: [Biome.Jungle, Biome.Swamp, Biome.Snow],
  },
  orc: {
    id: 'orc',
    name: 'Орки',
    adjective: 'орочье',
    color: '#e5484d',
    aggression: 0.85,
    growth: 1.12,
    lifespanDays: 110,
    titles: ['Вождь', 'Верховный вождь'],
    statePrefix: { kingdom: 'Орочья орда', lands: 'Дикие земли' },
    prefer: [Biome.Savanna, Biome.Swamp, Biome.Tundra, Biome.Grass],
    dislike: [Biome.Snow, Biome.DeepOcean],
  },
};

export const CIV_PALETTE = [
  '#e5484d', '#3e8ef7', '#2fa867', '#f5a524', '#9b5de5', '#12a594',
  '#e93d82', '#8bc34a', '#38bdf8', '#f97316', '#6366f1', '#fb7185',
  '#d4b106', '#0ea5e9', '#c026d3', '#65a30d',
];

export const RACE_CSS: Record<string, string> = {
  human: '#f0c49a',
  elf: '#a7e3b8',
  dwarf: '#f2c57a',
  orc: '#9bd36b',
  wolf: '#9aa3ad',
  bear: '#b07a4f',
  deer: '#d3a26b',
  rabbit: '#e2d6c6',
  horse: '#b8845a',
  sheep: '#f1ede2',
};

export function otherRaceRace(a: RaceId, b: RaceId): number {
  if (a === b) return 18;
  const pair = (a + b).split('').sort().join('');
  // normalized pair keys
  const key = [a, b].sort().join('-');
  switch (key) {
    case 'dwarf-elf': return -14;
    case 'elf-human': return 6;
    case 'human-orc': return -16;
    case 'dwarf-orc': return -12;
    case 'elf-orc': return -10;
    case 'dwarf-human': return 4;
    default: return 0;
  }
}

export const QUALITY = {
  low: { entityCap: 650, animalTarget: 190, treeDensity: 0.55, shadows: false, bloom: false, pixelRatio: 1, particles: 0.5, dpr: 1 },
  medium: { entityCap: 950, animalTarget: 270, treeDensity: 0.8, shadows: true, bloom: false, pixelRatio: 1.25, particles: 0.8, dpr: 1.25 },
  high: { entityCap: 1350, animalTarget: 330, treeDensity: 1.0, shadows: true, bloom: true, pixelRatio: 1.75, particles: 1.0, dpr: 1.6 },
} as const;
export type QualityId = keyof typeof QUALITY;

export const WATER_QUALITIES = ['low', 'medium', 'high', 'ultra'] as const;
export type WaterQualityId = (typeof WATER_QUALITIES)[number];
export const WATER_QUALITY_LEVEL: Record<WaterQualityId, number> = { low: 0, medium: 1, high: 2, ultra: 3 };

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export function fmtNum(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' млн';
  if (n >= 10000) return (n / 1000).toFixed(1).replace('.', ',') + ' тыс.';
  return Math.round(n).toLocaleString('ru-RU');
}
