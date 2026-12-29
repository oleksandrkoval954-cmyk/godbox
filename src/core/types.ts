import type { Biome, RaceId, SpeciesId, WaterQualityId } from './constants';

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

export type Role =
  | 'villager' | 'farmer' | 'woodcutter' | 'builder' | 'miner' | 'soldier' | 'settler'
  | 'hunter' | 'fisher' | 'trader' | 'explorer'
  | 'miller' | 'baker' | 'carpenter' | 'smith' | 'smelter' | 'sailor' | 'healer' | 'teacher';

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
  | 'deliver'
  | 'hunt'
  | 'fish'
  | 'trade'
  | 'explore'
  | 'pickup'
  | 'haul'
  | 'forage'
  | 'mill'
  | 'bake'
  | 'saw'
  | 'smelt'
  | 'smith'
  | 'repair'
  | 'sail'
  | 'teach'
  | 'heal';

export interface ResourceStock {
  wood: number;
  stone: number;
  food: number;
  iron: number;
  coal: number;
  gold: number;
  planks: number;
  grain: number;
  flour: number;
  metal: number;
  tools: number;
}

export type OreKind = 'stone' | 'iron' | 'coal' | 'gold';

export interface Relation {
  op: number;
  state: 'peace' | 'war' | 'alliance' | 'truce';
  until: number;
  trade: boolean;
  warStart?: number;
  losses?: number;
}

export type BuildingType =
  | 'townhall' | 'house' | 'temple' | 'tower' | 'barracks' | 'farm' | 'mine' | 'dock'
  | 'warehouse' | 'sawmill' | 'workshop' | 'forge' | 'market' | 'road'
  | 'mill' | 'bakery' | 'smelter' | 'wall' | 'gate' | 'fortress';

export interface BuildingLogEntry {
  day: number;
  text: string;
}

export interface Building {
  type: BuildingType;
  ox: number;
  oz: number;
  rot: number;
  progress: number;
  built: boolean;
  seed: number;
  /** house style: 0 small wooden, 1 wooden, 2 stone, 3 big, 4 upgraded */
  variant?: number;
  /** materials required on site */
  needs?: Partial<ResourceStock>;
  /** materials delivered by builders */
  got?: Partial<ResourceStock>;
  /** mine ore reserve */
  reserve?: number;
  maxReserve?: number;
  ore?: OreKind;
  depleted?: boolean;
  /** 0..100 structural condition, decays with weather and time */
  condition?: number;
  /** construction / repair / upgrade chronicle */
  log?: BuildingLogEntry[];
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
  warehouses: number;
  mines: number;
  sawmills: number;
  workshops: number;
  forges: number;
  markets: number;
  roads: number;
  towers: number;
  docks: number;
  mills: number;
  bakeries: number;
  smelters: number;
  walls: number;
  gates: number;
  fortresses: number;
  /** ore-rich cells in territory */
  ore: number;
  ironOre: number;
  goldOre: number;
  trees: number;
}

export interface CityLogEntry {
  day: number;
  text: string;
}

export interface CityLevelReq {
  label: string;
  have: number;
  need: number;
  ok: boolean;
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
  /** townhall finished: settlement has official status and name */
  official: boolean;
  /** settlement color on the territory map */
  color: string;
  /** settlement stockpile */
  res: ResourceStock;
  stockCap: number;
  adults: number;
  children: number;
  workers: number;
  warriors: number;
  territoryCells: number;
  occupiedCells: number;
  freeCells: number;
  /** unowned land cells adjacent to the border in each direction */
  frontier: { n: number; e: number; s: number; w: number };
  log: CityLogEntry[];
  /** consecutive empty-city checks (0 population) before the settlement is abandoned */
  deadTicks?: number;
  /** shipwright progress at the dock (0..1), set by sailors */
  shipProg?: number;
  /** caravan yard progress at the market (0..1) */
  caravanProg?: number;
  /** frozen geometry of the defensive ring (radius in tiles, number of slots), set when the first wall is laid out */
  wallR?: number;
  wallN?: number;
}

export interface CitizenStats {
  str: number;
  spd: number;
  int: number;
  end: number;
  brv: number;
  agi: number;
  att: number;
  soc: number;
  ind: number;
  lrn: number;
}

export interface LifeEntry {
  day: number;
  text: string;
}

export type ShipKind = 'trade' | 'fish' | 'transport' | 'explore';

export interface Ship {
  id: number;
  civId: number;
  color: string;
  homeCityId: number;
  destCityId: number;
  x: number;
  y: number;
  dir: number;
  speed: number;
  kind: ShipKind;
  cargoKind: keyof ResourceStock | '';
  cargoAmt: number;
  capacity: number;
  state: 'docked' | 'sail' | 'fish';
  timer: number;
  path: number[] | null;
  pathI: number;
  hp: number;
  maxHp: number;
  /** sailing to a fishing ground */
  fishing?: boolean;
  /** sailing on a reconnaissance cruise */
  exploring?: boolean;
  /** number of reconnaissance voyages made so far (sweeps new headings each trip) */
  trips?: number;
  /** colonists aboard a transport ship */
  settlers?: number;
  /** target shore cell of a colonization voyage */
  colonyX?: number;
  colonyY?: number;
}

export interface Caravan {
  id: number;
  civId: number;
  color: string;
  homeCityId: number;
  destCityId: number;
  x: number;
  y: number;
  dir: number;
  speed: number;
  cargoKind: keyof ResourceStock | '';
  cargoAmt: number;
  capacity: number;
  state: 'wait' | 'travel';
  timer: number;
  path: number[] | null;
  pathI: number;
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
  /** unlocked technology branch ids */
  techs?: string[];
  /** progress toward the next technology */
  techXp?: number;
  /** overseas shores discovered by explorers, suitable for a colony */
  colonySites?: { x: number; y: number }[];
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
  /** personal name of a resident */
  name: string;
  /** index of the building the resident is working on */
  jobIdx: number;
  /** index of the fortification (tower / fortress / barracks) this soldier is stationed at, -1 if in the field */
  garrisonIdx?: number;
  /** resource type being hauled to a construction site */
  haulKind: number;
  haulAmt: number;
  /** nomad personal supplies */
  invWood: number;
  invStone: number;
  invFood: number;
  /** tick when this woodcutter last felled a tree */
  fellTick?: number;
  /** individual characteristics (absent on animals) */
  stats?: CitizenStats;
  /** individual trait ids */
  traits?: string[];
  /** profession skill progress 0..100 by role key */
  skills?: Record<string, number>;
  /** 0 or 1 */
  sex?: number;
  parentIds?: number[];
  parentNames?: string[];
  spouseId?: number;
  spouseName?: string;
  childNames?: string[];
  life?: LifeEntry[];
  goal?: string;
  /** coming-of-age event already recorded */
  adult?: boolean;
  /** last role a life-log coincidence was noted for */
  lastRole?: string;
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

export interface SelectionSection {
  title: string;
  rows: { label: string; value: string; color?: string }[];
}

export interface SelectionInfo {
  type: 'entity' | 'city' | 'tile' | 'civ' | 'building';
  entityId?: number;
  cityId?: number;
  buildingIndex?: number;
  civId?: number;
  x: number;
  y: number;
  title: string;
  subtitle: string;
  color?: string;
  icon?: string;
  rows: { label: string; value: string; color?: string }[];
  sections?: SelectionSection[];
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
  season: string;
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
  waterQuality: WaterQualityId;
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
  showTerritories: boolean;
}
