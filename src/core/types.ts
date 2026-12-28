import type { Biome, RaceId, SpeciesId } from './constants';

export interface Tree {
  kind: number;
  ox: number;
  oz: number;
  scale: number;
  rot: number;
  tint: number;
}

export type EventType =
  | 'founded'
  | 'city'
  | 'war'
  | 'battle'
  | 'captured'
  | 'peace'
  | 'alliance'
  | 'trade'
  | 'revolt'
  | 'destroyed'
  | 'disaster'
  | 'meteor'
  | 'volcano'
  | 'lightning'
  | 'earthquake'
  | 'divine'
  | 'ruler'
  | 'starve'
  | 'capital'
  | 'tech';

export interface HistoryEvent {
  id: number;
  tick: number;
  day: number;
  type: EventType;
  text: string;
  civIds?: number[];
  x?: number;
  y?: number;
  color?: string;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'warn' | 'danger';
}

export type ToolCategory = 'nature' | 'animals' | 'races' | 'weather' | 'forces' | 'world';

export interface ToolDef {
  id: string;
  cats: ToolCategory[];
  name: string;
  desc: string;
  icon: string;
  /** continuous brush (hold to apply) */
  brush?: boolean;
  /** apply on click with cooldown */
  click?: boolean;
  /** shows in left panel as controls instead of a map tool */
  panel?: boolean;
  cooldown?: number;
  accent?: string;
}

export interface WorldParams {
  seed: string;
  name: string;
  landAmount: number;
  globalTemp: number;
  rainfall: number;
  populate: boolean;
}

export type Role = 'villager' | 'farmer' | 'woodcutter' | 'builder' | 'miner' | 'soldier' | 'settler';

export type TaskKind =
  | ''
  | 'chop'
  | 'mine'
  | 'farm'
  | 'build'
  | 'berries'
  | 'water'
  | 'stroll'
  | 'play'
  | 'social'
  | 'home'
  | 'deliver';

export interface Relation {
  op: number;
  state: 'peace' | 'war' | 'alliance' | 'truce';
  until: number;
  trade: boolean;
  warStart?: number;
  losses?: number;
}

export type BuildingType = 'townhall' | 'house' | 'temple' | 'tower' | 'barracks' | 'farm' | 'mine' | 'dock';

export interface Building {
  type: BuildingType;
  ox: number;
  oz: number;
  rot: number;
  progress: number;
  built: boolean;
  seed: number;
}

export interface CityStats {
  cells: number;
  grass: number;
  forest: number;
  swamp: number;
  mountain: number;
  water: number;
  desert: number;
  snow: number;
  savanna: number;
  jungle: number;
  houses: number;
  farms: number;
  barracks: number;
  temples: number;
}

export interface City {
  id: number;
  civId: number;
  name: string;
  cx: number;
  cy: number;
  radius: number;
  level: number;
  pop: number;
  food: number;
  foodCap: number;
  foodRate: number;
  eatRate: number;
  growthAcc: number;
  happiness: number;
  buildings: Building[];
  builtCount: number;
  capital: boolean;
  foundedTick: number;
  hp: number;
  maxHp: number;
  defense: number;
  expandAcc: number;
  buildTimer: number;
  starving: number;
  underSiege: number;
  lastSiegeTick: number;
  stats: CityStats;
  statsTick: number;
  nextSettle: number;
  unhappyTicks: number;
}

export interface Civ {
  id: number;
  name: string;
  race: RaceId;
  color: string;
  ruler: string;
  title: string;
  capital: number;
  cities: number[];
  pop: number;
  soldiers: number;
  gold: number;
  wood: number;
  stone: number;
  food: number;
  culture: number;
  tech: number;
  aggression: number;
  alive: boolean;
  foundedTick: number;
  rel: Record<number, Relation>;
  history: HistoryEvent[];
  warPlans: Record<number, WarPlan>;
  nextThink: number;
  rulerAge: number;
  peakPop: number;
  peakCities: number;
  kills: number;
  losses: number;
  nextRulerChange: number;
}

export interface WarPlan {
  targetCity: number;
  fromCity: number;
  path: number[] | null;
  tick: number;
  failed: boolean;
}

export type EntityKind = 'villager' | 'soldier' | 'settler' | 'animal';

export interface Entity {
  id: number;
  slot: number;
  species: SpeciesId;
  kind: EntityKind;
  x: number;
  y: number;
  dir: number;
  moving: boolean;
  speed: number;
  hp: number;
  maxHp: number;
  civId: number;
  cityId: number;
  role: Role;
  state: string;
  tx: number;
  ty: number;
  timer: number;
  think: number;
  phase: number;
  scale: number;
  age: number;
  targetId: number;
  path: number[] | null;
  pathI: number;
  orderTick: number;
  attackCd: number;
  hunger: number;
  shade: number;
  alive: boolean;
  workplaceX: number;
  workplaceY: number;
  hasWork: boolean;
  task: TaskKind;
  targetCell: number;
  carry: number;
  stuckT: number;
  bestDist: number;
  fxT: number;
}

export interface Volcano {
  x: number;
  y: number;
  ticksLeft: number;
  nextEmit: number;
  power: number;
}

export interface Meteor {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
  radius: number;
}

export interface SelectionInfo {
  type: 'entity' | 'city' | 'tile' | 'civ';
  entityId?: number;
  cityId?: number;
  civId?: number;
  x: number;
  y: number;
  title: string;
  subtitle: string;
  color?: string;
  icon?: string;
  rows: { label: string; value: string; color?: string }[];
  hp?: { cur: number; max: number };
  tags?: string[];
  biome?: Biome;
}

export interface CivInfo {
  id: number;
  name: string;
  race: RaceId;
  color: string;
  ruler: string;
  title: string;
  alive: boolean;
  pop: number;
  soldiers: number;
  cities: {
    id: number;
    name: string;
    pop: number;
    level: number;
    capital: boolean;
    hp: number;
    maxHp: number;
    x: number;
    y: number;
  }[];
  gold: number;
  wood: number;
  stone: number;
  food: number;
  culture: number;
  tech: number;
  aggression: number;
  foundedDay: number;
  relations: { civId: number; op: number; state: Relation['state']; trade: boolean }[];
  history: HistoryEvent[];
  atWar: boolean;
}

export interface SpeciesCount {
  species: SpeciesId;
  count: number;
}

export interface UiSnapshot {
  booted: boolean;
  worldName: string;
  seed: string;
  tick: number;
  day: number;
  hour: number;
  year: number;
  timeOfDay: number;
  speed: number;
  paused: boolean;
  mode: 'god' | 'observe';
  tool: string;
  category: ToolCategory;
  brushSize: number;
  strength: number;
  brushShape: 'circle' | 'square';
  tempMode: 1 | -1;
  windDir: number;
  windStrength: number;
  globalTemp: number;
  rainfall: number;
  quality: 'low' | 'medium' | 'high';
  stats: {
    pop: number;
    animals: number;
    civs: number;
    cities: number;
    trees: number;
    landPct: number;
    waterPct: number;
    species: SpeciesCount[];
    biomes: { biome: Biome; name: string; pct: number; color: string }[];
  };
  civs: CivInfo[];
  events: HistoryEvent[];
  selection: SelectionInfo | null;
  selectedCivId: number | null;
  hover: { x: number; y: number; text: string } | null;
  toasts: Toast[];
  recentTools: string[];
  fps: number;
  simSpeedEffective: number;
  counts: { volcanoes: number; fires: number; storms: number };
}
