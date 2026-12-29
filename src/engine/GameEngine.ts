import {
  BIOME_INFO, DAYS_PER_YEAR, RACES, SEA_LEVEL, SEASON_NAMES, SPECIES, SPECIES_ORDER, TICKS_PER_DAY, TICKS_PER_SECOND, TILES,
  WATER_QUALITIES, clamp, fmtNum, seasonOf, type AnimalId, type QualityId, type RaceId, type SpeciesId, type WaterQualityId,
} from '../core/constants';
import type {
  SelectionInfo, SelectionSection, SpeciesCount, Toast, ToolCategory, ToolDef, UiSnapshot, WorldParams,
} from '../core/types';
import { Renderer } from '../render/Renderer';
import { saveAutosave } from '../save/SaveSystem';
import { CivSystem } from '../sim/CivSystem';
import {
  BUILDING_NAMES, CARRY, CARRY_KIND, CHILD_AGE, CONSTRUCTION_STAGES, GARRISON_SLOTS, HOUSE_SPECS, HOUSE_VARIANT_NAMES, ORE_NAMES,
  RES_KEYS, RES_NAMES, RACE_TRAITS, ROLE_SKILL_NAMES, TECHS, TRAIT_BY_ID,
  buildingStage, cityLabel, houseCapacity, levelName, levelRequirements, resTotal, stageNameOf,
} from '../sim/Civic';
import { STAT_NAMES, ageStageName, skillLevel, traitName } from '../sim/Citizen';
import { EntitySystem } from '../sim/EntitySystem';
import { ShipSystem } from '../sim/ShipSystem';
import { CaravanSystem } from '../sim/CaravanSystem';
import { World } from '../world/World';
import { generateWorld } from '../world/WorldGenerator';
import { PhysicsSystem } from '../world/PhysicsSystem';
import { TerrainEngine } from '../world/TerrainEngine';
import { WeatherSystem } from '../world/WeatherSystem';
import { TOOL_DEFS, TOOL_MAP, toolsByCategory } from './tools';
import type { EffectsRenderer } from '../render/EffectsRenderer';

const STORAGE_QUALITY = 'godbox_quality_v1';
const STORAGE_WATER_QUALITY = 'godbox_water_quality_v1';
const STORAGE_PARAMS = 'godbox_params_v1';

export function randomSeed(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 7; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

const ROLE_NAMES: Record<string, string> = {
  villager: 'Житель', farmer: 'Земледелец', woodcutter: 'Лесоруб', builder: 'Строитель',
  miner: 'Шахтёр', soldier: 'Воин', settler: 'Переселенец', hunter: 'Охотник',
  fisher: 'Рыбак', trader: 'Торговец', explorer: 'Исследователь',
  miller: 'Мельник', baker: 'Пекарь', carpenter: 'Плотник', smith: 'Кузнец', smelter: 'Плавильщик',
  sailor: 'Моряк', healer: 'Лекарь', teacher: 'Учитель',
};
const STATE_NAMES: Record<string, string> = {
  idle: 'Отдыхает', work: 'Работает', flee: 'Убегает', march: 'На марше', assault: 'Штурм',
  hunt: 'Охотится', wander: 'Бродит', attack: 'Нападает', walk: 'Идёт по делам', run: 'Спешит',
  deliver: 'Несёт добычу', talk: 'Общается', explore: 'Осматривает земли',
};
const TASK_NAMES: Record<string, string> = {
  chop: 'Рубит деревья', mine: 'Добывает ресурсы', farm: 'Работает в поле', build: 'Возводит здание',
  berries: 'Собирает ягоды', water: 'Носит воду', stroll: 'Прогулка по поселению', play: 'Бегает и играет',
  social: 'Общается с жителями', home: 'Отдыхает дома', deliver: 'Доставляет на склад',
  hunt: 'Охотится', fish: 'Рыбачит', trade: 'Торгует', explore: 'Разведывает земли',
  pickup: 'Забирает материалы со склада', haul: 'Несёт материалы на стройку', forage: 'Собирает припасы',
  retreat: 'Отступает', mill: 'Мелит зерно', bake: 'Печёт хлеб', saw: 'Пилит доски', smelt: 'Плавит металл',
  smith: 'Куёт инструменты', repair: 'Ремонтирует здание', sail: 'Строит корабль в порту', teach: 'Обучает детей',
  heal: 'Лечит жителей',
};

type Sel =
  | { kind: 'entity'; id: number }
  | { kind: 'city'; id: number }
  | { kind: 'tile'; x: number; y: number }
  | { kind: 'civ'; id: number }
  | { kind: 'building'; cityId: number; buildingIndex: number }
  | null;

export class GameEngine {
  world: World;
  terrain: TerrainEngine;
  weather: WeatherSystem;
  physics: PhysicsSystem;
  entities: EntitySystem;
  civs: CivSystem;
  ships: ShipSystem;
  caravans: CaravanSystem;
  renderer: Renderer | null = null;

  quality: QualityId = 'high';
  waterQuality: WaterQualityId = 'high';
  speed = 1;
  paused = false;
  mode: 'god' | 'observe' = 'god';
  activeTool = 'inspect';
  category: ToolCategory = 'nature';
  brushSize = 3;
  strength = 0.6;
  brushShape: 'circle' | 'square' = 'circle';
  tempMode: 1 | -1 = 1;
  areaMode = false;
  selectedCivId: number | null = null;
  showTerritories = true;
  recentTools: string[] = ['raise', 'forest', 'lightning', 'human'];
  toasts: Toast[] = [];
  hover: { x: number; y: number; text: string } | null = null;
  fps = 60;
  booted = false;

  private sel: Sel = null;
  private toastSeq = 1;
  private lastToast = new Map<string, number>();
  private listeners = new Set<() => void>();
  private snapshot: UiSnapshot;
  private raf = 0;
  private lastTime = 0;
  private accum = 0;
  private snapTimer = 0;
  private fpsSmooth = 60;
  private autosaveTimer = 0;
  private time = 0;

  // input state
  private pDown = false;
  private pId = -1;
  private pButton = 0;
  private pType = 'mouse';
  private pStartX = 0;
  private pStartY = 0;
  private pLastX = 0;
  private pLastY = 0;
  private pMoved = false;
  private pMode: 'none' | 'paint' | 'pan' | 'area' | 'wind' = 'none';
  private areaStart: { x: number; y: number } | null = null;
  private areaEnd: { x: number; y: number } | null = null;
  private lastWindWorld: { x: number; y: number } | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private pinch = { active: false, dist: 0, mx: 0, my: 0 };
  private keys = new Set<string>();
  private hoverTile: { x: number; y: number } | null = null;
  private toolCooldownUntil = 0;

  // caches
  private miniKey = '';
  private miniData: Uint8ClampedArray = new Uint8ClampedArray(TILES * 3);
  private statsVer = -1;
  private statsTick = -1;
  private cachedBiomes: UiSnapshot['stats']['biomes'] = [];
  private cachedLandPct = 50;

  constructor() {
    const savedQ = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_QUALITY) : null;
    if (savedQ === 'low' || savedQ === 'medium' || savedQ === 'high') this.quality = savedQ;
    const savedWQ = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_WATER_QUALITY) : null;
    if (savedWQ && (WATER_QUALITIES as readonly string[]).includes(savedWQ)) this.waterQuality = savedWQ as WaterQualityId;
    let params = GameEngine.defaultParams();
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_PARAMS) : null;
      if (raw) params = { ...params, ...JSON.parse(raw) };
    } catch { /* ignore */ }
    this.world = generateWorld({ ...params, name: params.name || '', populate: false });
    this.terrain = new TerrainEngine(this as GameEngine);
    this.weather = new WeatherSystem(this as GameEngine);
    this.physics = new PhysicsSystem(this as GameEngine);
    this.entities = new EntitySystem(this as GameEngine);
    this.civs = new CivSystem(this as GameEngine);
    this.ships = new ShipSystem(this as GameEngine);
    this.caravans = new CaravanSystem(this as GameEngine);
    this.snapshot = this.buildSnapshot();
  }

  static defaultParams(): WorldParams {
    return { seed: randomSeed(), name: '', landAmount: 0.5, globalTemp: 0, rainfall: 0, populate: true };
  }

  get fx(): EffectsRenderer | null {
    return this.renderer ? this.renderer.fx : null;
  }

  // ---------------- store ----------------
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getSnapshot = (): UiSnapshot => this.snapshot;

  emit(): void {
    this.snapshot = this.buildSnapshot();
    this.listeners.forEach((cb) => cb());
  }

  // ---------------- lifecycle ----------------
  mount(container: HTMLElement): void {
    if (this.renderer) return;
    this.renderer = new Renderer(this, container);
    this.renderer.setQuality(this.quality);
    this.renderer.setWaterQuality(this.waterQuality);
    this.renderer.setTerritoriesVisible(this.showTerritories);
    const c = this.renderer.canvas;
    c.addEventListener('pointerdown', this.onPointerDown);
    c.addEventListener('pointermove', this.onPointerMove);
    c.addEventListener('pointerup', this.onPointerUp);
    c.addEventListener('pointercancel', this.onPointerUp);
    c.addEventListener('pointerleave', this.onPointerLeave);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    this.newWorld(GameEngine.defaultParams(), true);
    this.booted = true;
    this.emit();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }

  private onResize = (): void => {
    this.renderer?.resize();
  };
  private onBlur = (): void => {
    this.keys.clear();
    this.pDown = false;
    this.pMode = 'none';
  };
  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  // ---------------- world ----------------
  newWorld(params: WorldParams, boot = false): void {
    const full: WorldParams = { ...params, name: params.name || '' };
    this.world = generateWorld(full);
    this.weather.resetSnowEval();
    this.physics.reset();
    this.entities.reset();
    this.civs.reset();
    this.ships.reset();
    this.caravans.reset();
    if (full.populate) {
      this.civs.foundStartingCivs();
      this.civs.populateAnimals();
    }
    this.world.markAllDirty();
    this.sel = null;
    this.selectedCivId = null;
    this.hover = null;
    this.hoverTile = null;
    this.miniKey = '';
    this.statsVer = -1;
    this.accum = 0;
    if (!boot) {
      this.paused = false;
      this.speed = 1;
      this.mode = 'god';
      this.activeTool = 'inspect';
    }
    try {
      localStorage.setItem(STORAGE_PARAMS, JSON.stringify({ ...full, populate: true }));
    } catch { /* ignore */ }
    if (this.renderer) {
      this.renderer.onWorldChanged();
      const cap = this.civs.cities.find((c) => c.capital) || this.civs.cities[0];
      if (cap) {
        this.renderer.focusOn(cap.cx + 0.5, cap.cy + 0.5, 42);
        this.toast(`Мир «${this.world.name}» создан. Семя: ${this.world.seed}`, 'success');
      } else {
        this.renderer.resetCamera();
        this.toast(`Мир «${this.world.name}» создан. Семя: ${this.world.seed}`, 'success');
      }
    }
    this.world.addEvent('divine', `Мир «${this.world.name}» возник из хаоса`, { color: '#f6c453' });
    this.emit();
  }

  /** re-apply systems state after loading a save */
  onWorldLoaded(): void {
    this.weather.resetSnowEval();
    this.physics.reset();
    this.civs.rebuildMaps();
    this.ships.rebuild();
    this.caravans.rebuild();
    this.sel = null;
    this.selectedCivId = null;
    this.miniKey = '';
    this.statsVer = -1;
    this.renderer?.onWorldChanged();
    this.emit();
  }

  resetWorld(): void {
    this.newWorld({ ...this.world.params, seed: randomSeed(), name: '' });
  }

  // ---------------- main loop ----------------
  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dtRaw = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = clamp(dtRaw, 0, 0.1);
    this.time += dt;
    if (dtRaw > 0) {
      const inst = 1 / Math.max(0.0001, dtRaw);
      this.fpsSmooth += (inst - this.fpsSmooth) * 0.06;
      this.fps = this.fpsSmooth;
    }

    // fixed simulation steps
    if (!this.paused) {
      this.accum += dt * this.speed;
      const step = 1 / TICKS_PER_SECOND;
      let steps = 0;
      const maxSteps = 10;
      while (this.accum >= step && steps < maxSteps) {
        this.tick();
        this.accum -= step;
        steps++;
      }
      if (this.accum > step * 5) this.accum = 0;
    } else {
      this.accum = 0;
    }

    // real-time effects & projectiles
    this.physics.updateProjectiles(dt);

    // continuous painting with real dt (works while paused)
    if (this.pDown && this.pMode === 'paint' && this.hoverTile && this.mode === 'god') {
      const tool = TOOL_MAP[this.activeTool];
      if (tool?.brush) this.applyBrushAt(tool.id, this.hoverTile.x, this.hoverTile.y, dt);
      else if (tool?.click) this.clickTool(tool.id, this.hoverTile.x, this.hoverTile.y);
    }

    // keyboard camera pan
    if (this.keys.size > 0 && this.renderer) {
      let kx = 0;
      let ky = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
      if (kx !== 0 || ky !== 0) {
        const sp = 620 * dt;
        this.renderer.panByPixels(kx * sp, ky * sp);
      }
    }

    // brush preview
    if (this.renderer) {
      const tool = TOOL_MAP[this.activeTool];
      const show = this.mode === 'god' && !!tool && (!tool.panel || !!tool.brush) && !!this.hoverTile &&
        this.activeTool !== 'inspect' && this.activeTool !== 'wind';
      if (show && tool) {
        const r = tool.click ? Math.min(2, 0.7 + this.brushSize * 0.12) : this.brushRadius();
        const col = this.toolColor(tool);
        this.renderer.setBrushPreview(true, this.hoverTile!.x, this.hoverTile!.y, r, tool.click ? 'circle' : this.brushShape, col);
      } else {
        this.renderer.setBrushPreview(false, 0, 0, 1, 'circle', 0xffffff);
      }
      this.renderer.render(dt, this.time);
    }

    // snapshot at ~8 Hz
    this.snapTimer += dt;
    if (this.snapTimer >= 0.125) {
      this.snapTimer = 0;
      this.updateHover();
      this.emit();
    }

    // autosave
    this.autosaveTimer += dt;
    if (this.autosaveTimer >= 45) {
      this.autosaveTimer = 0;
      if (this.booted && !this.paused) {
        try {
          saveAutosave(this);
        } catch { /* storage may be full */ }
      }
    }
  };

  tick(): void {
    const w = this.world;
    w.tick++;
    w.timeOfDay += 1 / TICKS_PER_DAY;
    if (w.timeOfDay >= 1) w.timeOfDay -= 1;
    this.weather.update(w.tick);
    this.physics.update(w.tick);
    this.entities.update(w.tick);
    this.civs.update(w.tick);
    this.ships.update(w.tick);
    this.caravans.update(w.tick);
  }

  // ---------------- brush & tools ----------------
  brushRadius(): number {
    return 0.8 + this.brushSize * 0.72;
  }

  private toolColor(tool: ToolDef): number {
    if (tool.accent) return parseInt(tool.accent.slice(1), 16);
    return 0xf6c453;
  }

  private applyBrushAt(toolId: string, tx: number, ty: number, dt: number): void {
    const w = this.world;
    if (!w.inBounds(Math.floor(tx), Math.floor(ty))) return;
    const R = this.brushRadius();
    const shape = this.brushShape;
    const S = clamp(this.strength, 0.1, 1);
    switch (toolId) {
      case 'raise': this.terrain.applyRaise(tx, ty, R, shape, S, dt, 1); break;
      case 'lower': this.terrain.applyRaise(tx, ty, R, shape, S, dt, -1); break;
      case 'water': this.terrain.applyWater(tx, ty, R, shape, S, dt); this.weather.addField('rain', tx, ty, R * 0.5, shape, 0, dt); break;
      case 'sand': this.terrain.applySand(tx, ty, R, shape, S, dt); break;
      case 'grass': this.terrain.applySoil(tx, ty, R, shape, S, dt); break;
      case 'hills': this.terrain.applyHills(tx, ty, R, shape, S, dt); break;
      case 'mountains': this.terrain.applyMountains(tx, ty, R, shape, S, dt); break;
      case 'forest': this.terrain.applyForest(tx, ty, R, shape, S, dt); break;
      case 'plants': this.terrain.applyPlants(tx, ty, R, shape, S, dt); break;
      case 'lava': this.terrain.applyLava(tx, ty, R, shape, S, dt); break;
      case 'temp': this.terrain.applyTemperature(tx, ty, R, shape, S, dt, this.tempMode); break;
      case 'bless': this.terrain.applyBless(tx, ty, R, shape, S, dt); break;
      case 'rain':
        this.weather.addField('rain', tx, ty, R, shape, 2.4 * S + 0.6, dt);
        break;
      case 'snow':
        this.weather.addField('snow', tx, ty, R, shape, 2.2 * S + 0.5, dt);
        this.weather.addField('cloud', tx, ty, R, shape, 1.6 * S + 0.3, dt);
        break;
      case 'storm':
        this.weather.addField('rain', tx, ty, R, shape, 3.0 * S + 0.8, dt);
        this.weather.addField('cloud', tx, ty, R, shape, 3.0 * S + 0.7, dt);
        break;
      case 'fog':
        this.weather.addField('fog', tx, ty, R, shape, 2.2 * S + 0.5, dt);
        break;
      case 'wind':
        this.weather.addField('cloud', tx, ty, R, shape, 0.5, dt);
        break;
      case 'fire': {
        const p = dt * (2.2 + 5.0 * S);
        this.terrain.forEachCell(tx, ty, R, shape, (i, f) => {
          if (f <= 0.15) return;
          if (Math.random() > p * f) return;
          if (w.isWater(i) || w.lava[i] > 0.2) return;
          if (this.physics.flammable(i) || w.veg[i] > 0.3) {
            this.physics.addFire(i, 0.55 + Math.random() * 0.25);
          }
        });
        break;
      }
      default: break;
    }
  }

  private toolCooldown(id: string): number {
    return TOOL_MAP[id]?.cooldown ?? 0.2;
  }

  private clickTool(toolId: string, tx: number, ty: number): boolean {
    const now = this.time;
    if (now < this.toolCooldownUntil) return false;
    const w = this.world;
    const ix = clamp(Math.floor(tx), 0, w.size - 1);
    const iy = clamp(Math.floor(ty), 0, w.size - 1);
    const i = iy * w.size + ix;
    const fx = this.fx;
    switch (toolId) {
      case 'lightning':
        this.physics.lightningStrike(tx, ty, true);
        break;
      case 'meteor':
        this.physics.launchMeteor(tx, ty);
        break;
      case 'volcano':
        if (w.isWater(i)) {
          this.toast('Вулкан можно пробудить только на суше', 'warn');
          return false;
        }
        this.physics.eruptVolcano(tx, ty);
        break;
      case 'earthquake':
        this.physics.earthquake(tx, ty, 10 + this.brushSize * 1.3);
        break;
      case 'human': case 'elf': case 'dwarf': case 'orc': {
        const res = this.civs.spawnPeople(toolId as RaceId, tx, ty);
        this.toast(res.msg, res.ok ? 'success' : 'warn');
        if (!res.ok) return false;
        fx?.ringAt(tx, ty, 2.4, parseInt(RACES[toolId as RaceId].color.slice(1), 16), 0.8);
        fx?.burstAt(tx, ty, 'spark', 1.2);
        break;
      }
      case 'wolf': case 'bear': case 'deer': case 'rabbit': case 'horse': case 'sheep': {
        if (!this.entities.passableAt(tx, ty)) {
          this.toast('Животные не могут здесь появиться', 'warn');
          return false;
        }
        const n = 2 + Math.floor(this.brushSize * 0.7);
        this.entities.spawnCluster(toolId as AnimalId, tx, ty, n);
        fx?.ringAt(tx, ty, 1.6, 0xa8e6a1, 0.45);
        break;
      }
      default:
        return false;
    }
    this.toolCooldownUntil = now + this.toolCooldown(toolId);
    this.pushRecent(toolId);
    return true;
  }

  private applyArea(toolId: string, a: { x: number; y: number }, b: { x: number; y: number }): void {
    const w = this.world;
    const x0 = clamp(Math.min(a.x, b.x), 0, w.size - 1);
    const x1 = clamp(Math.max(a.x, b.x), 0, w.size - 1);
    const y0 = clamp(Math.min(a.y, b.y), 0, w.size - 1);
    const y1 = clamp(Math.max(a.y, b.y), 0, w.size - 1);
    const tool = TOOL_MAP[toolId];
    if (!tool) return;
    if (tool.click) {
      this.toolCooldownUntil = 0;
      if (toolId === 'earthquake') {
        this.physics.earthquake((x0 + x1) / 2 + 0.5, (y0 + y1) / 2 + 0.5, Math.max(x1 - x0, y1 - y0) / 2 + 3);
        this.pushRecent(toolId);
        return;
      }
      const cx = Math.round((x0 + x1) / 2);
      const cy = Math.round((y0 + y1) / 2);
      this.clickTool(toolId, cx + 0.5, cy + 0.5);
      return;
    }
    const span = Math.max(x1 - x0, y1 - y0) + 1;
    if (span > 70) {
      this.toast('Слишком большая область (максимум 70 клеток)', 'warn');
      return;
    }
    const R = this.brushRadius();
    const step = Math.max(1.2, R * 0.95);
    const nx = Math.max(1, Math.min(11, Math.ceil((x1 - x0 + 1) / step)));
    const ny = Math.max(1, Math.min(11, Math.ceil((y1 - y0 + 1) / step)));
    let n = 0;
    for (let iy = 0; iy < ny && n < 160; iy++) {
      const y = y0 + ((y1 - y0 + 1) * (iy + 0.5)) / ny;
      for (let ix = 0; ix < nx && n < 160; ix++) {
        const x = x0 + ((x1 - x0 + 1) * (ix + 0.5)) / nx;
        this.applyBrushAt(toolId, x, y, 0.16);
        n++;
      }
    }
    this.pushRecent(toolId);
    this.toast('Область обработана: ' + tool.name, 'success');
  }

  private updateAreaPreview(): void {
    if (!this.areaStart || !this.areaEnd || !this.renderer) return;
    this.renderer.setAreaPreview({
      x0: Math.min(this.areaStart.x, this.areaEnd.x),
      y0: Math.min(this.areaStart.y, this.areaEnd.y),
      x1: Math.max(this.areaStart.x, this.areaEnd.x) + 1,
      y1: Math.max(this.areaStart.y, this.areaEnd.y) + 1,
    });
  }

  // ---------------- input ----------------
  private onPointerDown = (e: PointerEvent): void => {
    const r = this.renderer;
    if (!r) return;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        this.beginPinch();
        this.pDown = false;
        this.pMode = 'none';
        this.areaStart = null;
        this.areaEnd = null;
        r.setAreaPreview(null);
        return;
      }
      if (this.touches.size > 2) return;
    }
    try { r.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const tile = r.screenToTile(e.clientX, e.clientY);
    this.pDown = true;
    this.pId = e.pointerId;
    this.pButton = e.button;
    this.pType = e.pointerType;
    this.pStartX = this.pLastX = e.clientX;
    this.pStartY = this.pLastY = e.clientY;
    this.pMoved = false;
    this.pMode = 'none';
    const tool = TOOL_MAP[this.activeTool];
    const canUseTool = this.mode === 'god' && !!tool && (!tool.panel || !!tool.brush) && this.activeTool !== 'inspect';
    if (e.button === 1 || e.button === 2 || !canUseTool) {
      this.pMode = 'pan';
      return;
    }
    if (!tile) return;
    if (tool!.brush && e.shiftKey && this.activeTool !== 'wind') {
      this.pMode = 'area';
      this.areaStart = { x: Math.floor(tile.x), y: Math.floor(tile.y) };
      this.areaEnd = { ...this.areaStart };
      this.updateAreaPreview();
      return;
    }
    if (this.activeTool === 'wind') {
      this.pMode = 'wind';
      this.lastWindWorld = { x: tile.x, y: tile.y };
      this.applyBrushAt('wind', tile.x, tile.y, 0.05);
      this.pushRecent('wind');
      return;
    }
    if (tool!.brush) {
      this.pMode = 'paint';
      this.applyBrushAt(tool!.id, tile.x, tile.y, 0.06);
      this.pushRecent(tool!.id);
      r.fx.burstAt(tile.x, tile.y, 'spark', 0.5);
    } else if (tool!.click) {
      this.pMode = 'paint';
      this.clickTool(tool!.id, tile.x, tile.y);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const r = this.renderer;
    if (!r) return;
    if (e.pointerType === 'touch') {
      if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch.active && this.touches.size >= 2) {
        this.updatePinch();
        return;
      }
      if (this.touches.size >= 2) return;
    }
    const tile = r.screenToTile(e.clientX, e.clientY);
    if (tile) this.hoverTile = tile;
    const dx = e.clientX - this.pLastX;
    const dy = e.clientY - this.pLastY;
    if (Math.hypot(e.clientX - this.pStartX, e.clientY - this.pStartY) > 5) this.pMoved = true;
    this.pLastX = e.clientX;
    this.pLastY = e.clientY;
    if (!this.pDown || e.pointerId !== this.pId) return;
    if (this.pMode === 'pan') {
      r.panByPixels(dx, dy);
      return;
    }
    if (!tile) return;
    if (this.pMode === 'area' && this.areaStart) {
      const w = this.world;
      this.areaEnd = { x: clamp(Math.floor(tile.x), 0, w.size - 1), y: clamp(Math.floor(tile.y), 0, w.size - 1) };
      this.updateAreaPreview();
      return;
    }
    if (this.pMode === 'wind' && this.lastWindWorld) {
      const wdx = tile.x - this.lastWindWorld.x;
      const wdy = tile.y - this.lastWindWorld.y;
      const len = Math.hypot(wdx, wdy);
      if (len > 0.01) {
        const f = Math.min(1, len / 1.5 + 0.08);
        this.weather.pushWind(wdx * 0.28 * f, wdy * 0.28 * f);
        this.lastWindWorld = { x: tile.x, y: tile.y };
      }
      return;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const r = this.renderer;
    if (!r) return;
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.touches.size < 2) this.pinch.active = false;
    }
    if (e.pointerId !== this.pId) {
      if (this.touches.size === 1) {
        // re-anchor single remaining finger
        const [id, pt] = this.touches.entries().next().value as [number, { x: number; y: number }];
        this.pId = id;
        this.pLastX = pt.x;
        this.pLastY = pt.y;
      }
      return;
    }
    try { r.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    const wasMode = this.pMode;
    const moved = this.pMoved;
    this.pDown = false;
    this.pId = -1;
    this.pMode = 'none';
    if (wasMode === 'area' && this.areaStart && this.areaEnd) {
      this.applyArea(this.activeTool, this.areaStart, this.areaEnd);
      this.areaStart = null;
      this.areaEnd = null;
      r.setAreaPreview(null);
      return;
    }
    if (!moved) {
      const tile = r.screenToTile(e.clientX, e.clientY);
      if (tile) {
        const tool = TOOL_MAP[this.activeTool];
        const usedClickTool = wasMode === 'paint' && this.mode === 'god' && !!tool?.click;
        if (!usedClickTool) this.selectAt(tile.x, tile.y);
      }
    }
  };

  private onPointerLeave = (): void => {
    this.hoverTile = null;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const r = this.renderer;
    if (!r) return;
    const factor = clamp(Math.exp(-e.deltaY * 0.0012), 0.7, 1.45);
    r.zoomAt(e.clientX, e.clientY, factor);
  };

  private beginPinch(): void {
    const pts = Array.from(this.touches.values());
    if (pts.length < 2) return;
    const [a, b] = pts;
    this.pinch.active = true;
    this.pinch.dist = Math.hypot(a.x - b.x, a.y - b.y);
    this.pinch.mx = (a.x + b.x) / 2;
    this.pinch.my = (a.y + b.y) / 2;
  }

  private updatePinch(): void {
    const r = this.renderer;
    if (!r) return;
    const pts = Array.from(this.touches.values());
    if (pts.length < 2) return;
    const [a, b] = pts;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if (this.pinch.dist > 4 && d > 4) {
      r.zoomAt(mx, my, clamp(d / this.pinch.dist, 0.7, 1.45));
    }
    r.panByPixels(mx - this.pinch.mx, my - this.pinch.my);
    this.pinch.dist = d;
    this.pinch.mx = mx;
    this.pinch.my = my;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const code = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      this.keys.add(code);
      e.preventDefault();
      return;
    }
    if (code === 'Space') {
      e.preventDefault();
      this.togglePause();
    } else if (code === 'Digit1') this.setSpeed(1);
    else if (code === 'Digit2') this.setSpeed(2);
    else if (code === 'Digit3') this.setSpeed(4);
    else if (code === 'Digit4') this.setSpeed(8);
    else if (code === 'BracketLeft') this.setBrushSize(this.brushSize - 1);
    else if (code === 'BracketRight') this.setBrushSize(this.brushSize + 1);
    else if (code === 'KeyV') this.setTool('inspect');
    else if (code === 'Escape') {
      this.areaStart = null;
      this.areaEnd = null;
      this.renderer?.setAreaPreview(null);
      this.setTool('inspect');
    } else if (code === 'KeyR') this.renderer?.resetCamera();
    else if (code === 'KeyT') this.toggleTerritories();
    else if (code === 'Equal') this.stepSpeed(1);
    else if (code === 'Minus') this.stepSpeed(-1);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  // ---------------- selection ----------------
  selectAt(tx: number, ty: number): void {
    const ents = this.entities;
    let bestId = -1;
    let bestD = 1.5;
    const list = ents.entities;
    for (let k = 0; k < list.length; k++) {
      const o = list[k];
      if (!o.alive) continue;
      const dd = Math.hypot(o.x - tx, o.y - ty) - (o.kind === 'animal' ? 0.15 : 0);
      if (dd < bestD) {
        bestD = dd;
        bestId = o.id;
      }
    }
    if (bestId >= 0) {
      const e = ents.byId.get(bestId);
      if (e) {
        this.sel = { kind: 'entity', id: bestId };
        if (e.civId >= 0) this.selectedCivId = e.civId;
        this.publishNow();
        return;
      }
    }
    // individual buildings (the townhall opens the settlement instead)
    let bestB: { cityId: number; idx: number; d: number } | null = null;
    for (const c of this.civs.cities) {
      for (let i = 0; i < c.buildings.length; i++) {
        const b = c.buildings[i];
        if (b.type === 'townhall' || b.type === 'road') continue;
        const d = Math.hypot(c.cx + 0.5 + b.ox - tx, c.cy + 0.5 + b.oz - ty);
        const lim = b.built ? 0.72 : 0.88;
        if (d < lim && (!bestB || d < bestB.d)) bestB = { cityId: c.id, idx: i, d };
      }
    }
    if (bestB) {
      const c = this.civs.getCity(bestB.cityId);
      if (c) {
        this.sel = { kind: 'building', cityId: c.id, buildingIndex: bestB.idx };
        this.selectedCivId = c.civId;
        this.publishNow();
        return;
      }
    }
    let bestCityId = -1;
    let bestCityD = Infinity;
    // townhall is the central object: clicking near it always opens the settlement
    for (const c of this.civs.cities) {
      for (const b of c.buildings) {
        if (b.type !== 'townhall') continue;
        const d = Math.hypot(c.cx + 0.5 + b.ox - tx, c.cy + 0.5 + b.oz - ty);
        if (d < 1.4 && d < bestCityD) {
          bestCityD = d;
          bestCityId = c.id;
        }
      }
    }
    if (bestCityId < 0) {
      // clicking anywhere on a settlement's territory selects it
      const w0 = this.world;
      const ix0 = clamp(Math.floor(tx), 0, w0.size - 1);
      const iy0 = clamp(Math.floor(ty), 0, w0.size - 1);
      const tag = w0.cityOwner[iy0 * w0.size + ix0];
      if (tag > 0) {
        const c = this.civs.getCity(tag - 1);
        if (c) bestCityId = c.id;
      }
    }
    if (bestCityId < 0) {
      for (const c of this.civs.cities) {
        const d = Math.hypot(c.cx + 0.5 - tx, c.cy + 0.5 - ty);
        const lim = Math.max(2.4, c.radius * 0.5);
        if (d < lim && d < bestCityD) {
          bestCityD = d;
          bestCityId = c.id;
        }
      }
    }
    if (bestCityId >= 0) {
      const c = this.civs.getCity(bestCityId);
      if (c) {
        this.sel = { kind: 'city', id: c.id };
        this.selectedCivId = c.civId;
        this.publishNow();
        return;
      }
    }
    const w = this.world;
    const ix = clamp(Math.floor(tx), 0, w.size - 1);
    const iy = clamp(Math.floor(ty), 0, w.size - 1);
    this.sel = { kind: 'tile', x: ix, y: iy };
    this.publishNow();
  }

  selectCiv(civId: number | null): void {
    this.selectedCivId = civId;
    if (civId === null) {
      if (this.sel && (this.sel.kind === 'civ' || this.sel.kind === 'city')) this.sel = null;
    } else {
      const c = this.civs.getCiv(civId);
      if (c) {
        this.sel = { kind: 'civ', id: civId };
        const cap = this.civs.getCity(c.capital) || this.civs.getCity(c.cities[0] ?? -1);
        if (cap) this.renderer?.focusOn(cap.cx + 0.5, cap.cy + 0.5);
      }
    }
    this.publishNow();
  }

  clearSelection(): void {
    this.sel = null;
    this.selectedCivId = null;
    this.publishNow();
  }

  private publishNow(): void {
    this.emit();
  }

  private buildSelection(): SelectionInfo | null {
    const sel = this.sel;
    if (!sel) return null;
    const w = this.world;
    if (sel.kind === 'entity') {
      const e = this.entities.byId.get(sel.id);
      if (!e || !e.alive) {
        this.sel = null;
        return null;
      }
      const def = SPECIES[e.species];
      const civ = e.civId >= 0 ? this.civs.getCiv(e.civId) : undefined;
      const city = e.cityId >= 0 ? this.civs.getCity(e.cityId) : undefined;
      const rows: SelectionInfo['rows'] = [];
      if (!def.isRace || e.kind === 'animal') {
        rows.push({ label: 'Тип', value: def.diet === 'predator' ? 'Хищник' : 'Травоядное' });
        rows.push({ label: 'Голод', value: `${Math.min(100, Math.round(e.hunger))}%` });
        rows.push({ label: 'Состояние', value: STATE_NAMES[e.state] || e.state });
        if (e.task && TASK_NAMES[e.task]) rows.push({ label: 'Задача', value: TASK_NAMES[e.task] });
        rows.push({ label: 'Координаты', value: `${Math.floor(e.x)} : ${Math.floor(e.y)}` });
        return {
          type: 'entity',
          entityId: e.id,
          x: e.x,
          y: e.y,
          title: def.name,
          subtitle: 'Животное',
          icon: e.species,
          rows,
          hp: { cur: Math.max(0, Math.round(e.hp)), max: Math.round(e.maxHp) },
          tags: [],
        };
      }
      const ageYears = Math.floor(e.age / 24);
      const isChild = e.age < CHILD_AGE;
      const nomad = !civ;
      const tags: string[] = [];
      rows.push({ label: 'Возраст', value: `${ageYears} лет`, color: isChild ? '#9ecbff' : undefined });
      if (civ) {
        rows.push({ label: 'Государство', value: civ.name, color: civ.color });
        if (city) rows.push({ label: 'Поселение', value: cityLabel(city) });
        rows.push({ label: 'Занятие', value: isChild ? 'Ребёнок' : (ROLE_NAMES[e.role] || e.role) });
        if (!isChild && city && typeof e.garrisonIdx === 'number' && e.garrisonIdx >= 0) {
          const gb = city.buildings[e.garrisonIdx];
          if (gb && gb.built) rows.push({ label: 'Служба', value: `Гарнизон: ${BUILDING_NAMES[gb.type]}`, color: '#9ecbff' });
        }
      } else {
        rows.push({ label: 'Статус', value: e.kind === 'settler' ? 'Переселенец' : 'Странник' });
        rows.push({ label: 'Занятие', value: e.kind === 'settler' ? 'Идёт основывать поселение' : 'Ищет место для поселения' });
      }
      rows.push({ label: 'Состояние', value: STATE_NAMES[e.state] || e.state });
      if (e.task && TASK_NAMES[e.task]) rows.push({ label: 'Задача', value: TASK_NAMES[e.task] });
      if (e.haulAmt > 0 && e.haulKind > 0) {
        const k = CARRY_KIND[e.haulKind];
        rows.push({ label: 'Несёт', value: `${k ? RES_NAMES[k] : 'Груз'} ×${Math.round(e.haulAmt * 10) / 10}` });
      } else if (e.carry === CARRY.WATER) {
        rows.push({ label: 'Несёт', value: 'Вода' });
      } else if (e.carry !== CARRY.NONE) {
        const k = CARRY_KIND[e.carry];
        if (k) rows.push({ label: 'Несёт', value: RES_NAMES[k] });
      }
      if (nomad && (e.invWood > 0 || e.invStone > 0 || e.invFood > 0)) {
        rows.push({ label: 'Припасы', value: `дерево ${Math.floor(e.invWood)} · камень ${Math.floor(e.invStone)} · еда ${Math.floor(e.invFood)}` });
      }
      rows.push({ label: 'Координаты', value: `${Math.floor(e.x)} : ${Math.floor(e.y)}` });
      if (isChild) tags.push('Ребёнок');
      if (e.kind === 'soldier') tags.push('Воин');
      if (e.kind === 'settler') tags.push('Переселенец');
      if (nomad) tags.push('Странник');
      if (!isChild && civ && ROLE_NAMES[e.role]) tags.push(ROLE_NAMES[e.role]);
      if (e.goal) rows.push({ label: 'Цель', value: e.goal });
      rows.push({ label: 'Этап жизни', value: ageStageName(e) });
      const sections: SelectionSection[] = [];
      if (e.stats) {
        sections.push({
          title: 'ХАРАКТЕРИСТИКИ',
          rows: STAT_NAMES.map((s) => {
            const v = e.stats ? e.stats[s.key] : 1;
            return { label: s.name, value: v.toFixed(2), color: v >= 1.45 ? '#8fe08f' : v <= 0.85 ? '#ff9a8a' : undefined };
          }),
        });
      }
      if (e.traits && e.traits.length > 0) {
        sections.push({
          title: 'ЧЕРТЫ ХАРАКТЕРА',
          rows: e.traits.map((id) => ({ label: traitName(id), value: TRAIT_BY_ID[id]?.desc || '' })),
        });
      }
      if (e.skills) {
        const sk = Object.entries(e.skills).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 6);
        if (sk.length > 0) {
          sections.push({
            title: 'НАВЫКИ',
            rows: sk.map(([k, v]) => ({
              label: ROLE_SKILL_NAMES[k as keyof typeof ROLE_SKILL_NAMES] || k,
              value: `ур. ${skillLevel(v)} · ${Math.floor(v)}/100`,
            })),
          });
        }
      }
      const famRows: { label: string; value: string }[] = [];
      if (e.parentNames && e.parentNames.length > 0) famRows.push({ label: 'Родители', value: e.parentNames.join(', ') });
      if (e.spouseName) famRows.push({ label: 'Супруг(а)', value: e.spouseName });
      if (e.childNames && e.childNames.length > 0) famRows.push({ label: 'Дети', value: e.childNames.join(', ') });
      if (famRows.length > 0) sections.push({ title: 'СЕМЬЯ', rows: famRows });
      if (e.life && e.life.length > 0) {
        sections.push({
          title: 'ИСТОРИЯ ЖИЗНИ',
          rows: e.life.slice(-8).reverse().map((l) => ({ label: `День ${l.day + 1}`, value: l.text })),
        });
      }
      return {
        type: 'entity',
        entityId: e.id,
        civId: civ?.id,
        x: e.x,
        y: e.y,
        title: e.name || def.name,
        subtitle: `${def.name}${civ ? ' · ' + civ.name : ' · вольные странники'}`,
        color: civ?.color,
        icon: e.species,
        rows,
        sections: sections.length > 0 ? sections : undefined,
        hp: { cur: Math.max(0, Math.round(e.hp)), max: Math.round(e.maxHp) },
        tags,
      };
    }
    if (sel.kind === 'building') {
      const c = this.civs.getCity(sel.cityId);
      const b = c && sel.buildingIndex >= 0 ? c.buildings[sel.buildingIndex] : undefined;
      if (!c || !b) {
        this.sel = null;
        return null;
      }
      const civ = this.civs.getCiv(c.civId);
      const stage = buildingStage(b);
      const variant = Math.max(0, Math.min(4, b.variant || 0));
      const typeName = b.type === 'house' ? HOUSE_VARIANT_NAMES[variant] : BUILDING_NAMES[b.type];
      const cond = Math.max(0, Math.min(100, b.condition ?? 100));
      let workers = 0;
      for (const o of this.entities.entities) {
        if (o.alive && o.kind === 'villager' && o.cityId === c.id && o.jobIdx === sel.buildingIndex && o.state === 'work') workers++;
      }
      const rows: SelectionInfo['rows'] = [
        { label: 'Тип', value: b.type === 'house' ? 'Жилой дом' : BUILDING_NAMES[b.type] },
        { label: 'Поселение', value: cityLabel(c), color: civ?.color },
        { label: 'Государство', value: civ ? civ.name : '—', color: civ?.color },
        { label: 'Стадия', value: b.built ? 'Завершено (13/13)' : `${stageNameOf(stage)} (${stage + 1}/13)`, color: b.built ? '#8fe08f' : '#9ecbff' },
        { label: 'Готовность', value: `${Math.floor(Math.min(1, Math.max(0, b.progress)) * 100)}%` },
        { label: 'Состояние', value: `${Math.round(cond)}%`, color: cond < 55 ? '#ff8a8a' : cond < 80 ? '#f6c453' : '#8fe08f' },
      ];
      if (b.type === 'house') rows.push({ label: 'Стиль дома', value: `${variant + 1} из 5 · ${HOUSE_VARIANT_NAMES[variant]}` });
      if (b.ore) rows.push({ label: 'Порода', value: ORE_NAMES[b.ore] });
      if (b.type === 'mine') rows.push({ label: 'Запас руды', value: b.depleted ? 'выработан' : `${Math.floor(b.reserve ?? 0)} / ${Math.floor(b.maxReserve ?? 0)}`, color: b.depleted ? '#ff8a8a' : undefined });
      rows.push({ label: 'Работники', value: `${workers}` });
      const gSlots = GARRISON_SLOTS[b.type] || 0;
      if (gSlots > 0 && b.built) {
        let garrison = 0;
        for (const o of this.entities.entities) {
          if (o.alive && o.kind === 'soldier' && o.cityId === c.id && o.garrisonIdx === sel.buildingIndex) garrison++;
        }
        rows.push({ label: 'Гарнизон', value: `${garrison} / ${gSlots}`, color: garrison >= gSlots ? '#8fe08f' : '#f6c453' });
      }
      const sections: SelectionSection[] = [];
      const matRows = RES_KEYS
        .filter((k) => (b.needs?.[k] || 0) > 0 || (b.got?.[k] || 0) > 0)
        .map((k) => ({
          label: RES_NAMES[k],
          value: `${Math.floor((b.got?.[k] || 0) * 10) / 10} / ${Math.ceil((b.needs?.[k] || 0) * 10) / 10}`,
          color: (b.got?.[k] || 0) >= (b.needs?.[k] || 0) - 0.01 ? '#8fe08f' : '#f6c453',
        }));
      if (matRows.length > 0) sections.push({ title: b.built ? 'МАТЕРИАЛЫ СТРОИТЕЛЬСТВА' : 'МАТЕРИАЛЫ', rows: matRows });
      const buildRows: { label: string; value: string; color?: string }[] = [
        { label: 'Этап', value: b.built ? 'Здание построено' : CONSTRUCTION_STAGES[stage] || stageNameOf(stage) },
        { label: 'Прогресс', value: `${Math.floor(Math.min(1, Math.max(0, b.progress)) * 100)}%` },
      ];
      if (!b.built) {
        for (let s = 0; s < CONSTRUCTION_STAGES.length; s++) {
          buildRows.push({ label: `${s + 1}. ${CONSTRUCTION_STAGES[s]}`, value: s < stage ? 'готово' : s === stage ? 'сейчас' : '—', color: s < stage ? '#8fe08f' : s === stage ? '#9ecbff' : undefined });
        }
      }
      sections.push({ title: 'СТРОИТЕЛЬСТВО', rows: buildRows });
      if (b.log && b.log.length > 0) {
        sections.push({
          title: 'ИСТОРИЯ ЗДАНИЯ',
          rows: b.log.slice(-6).reverse().map((l) => ({ label: `День ${l.day + 1}`, value: l.text })),
        });
      }
      return {
        type: 'building',
        cityId: c.id,
        buildingIndex: sel.buildingIndex,
        civId: c.civId,
        x: c.cx + 0.5 + b.ox,
        y: c.cy + 0.5 + b.oz,
        title: typeName,
        subtitle: `${cityLabel(c)}${civ ? ' · ' + civ.name : ''}${b.built ? '' : ' · строится'}`,
        color: civ?.color,
        icon: 'world',
        rows,
        sections,
        hp: { cur: Math.round(cond), max: 100 },
        tags: b.built ? [] : ['Стройка'],
      };
    }
    if (sel.kind === 'city') {
      const c = this.civs.getCity(sel.id);
      if (!c) {
        this.sel = null;
        return null;
      }
      const civ = this.civs.getCiv(c.civId);
      const name = cityLabel(c);
      const cap = houseCapacity(c);
      const net = c.foodRate - c.eatRate;
      const lvlName = levelName(c.level);
      const day0 = Math.floor(this.world.tick / TICKS_PER_DAY);
      const ageDays = Math.max(0, day0 - Math.floor(c.foundedTick / TICKS_PER_DAY));
      const res = c.res;
      const reqs = levelRequirements(c, civ);
      const projects = c.buildings.filter((b) => !b.built).slice(0, 6);
      const tags: string[] = [];
      if (c.capital) tags.push('Столица');
      if (!c.official) tags.push('Лагерь основателей');
      if (c.starving > 0.3) tags.push('Голод');
      if (c.underSiege > 0) tags.push('В осаде');
      if (c.happiness < 25) tags.push('Недовольство');

      const general: SelectionSection = {
        title: 'ОБЩЕЕ',
        rows: [
          { label: 'Название', value: name },
          { label: 'Раса', value: civ ? `${RACES[civ.race].name} · ${RACE_TRAITS[civ.race].label}` : '—' },
          { label: 'Сезон', value: SEASON_NAMES[seasonOf(this.world.day)] },
          { label: 'Уровень', value: `${c.level} · ${lvlName}` },
          { label: 'Возраст', value: `${ageDays} дн.` },
          { label: 'Государство', value: civ ? civ.name : '—', color: civ?.color },
          { label: 'Правитель', value: civ ? `${civ.title} ${civ.ruler}` : '—' },
          { label: 'Статус', value: c.official ? 'Официальное поселение' : 'Стоянка основателей (ратуша не достроена)' },
        ],
      };
      const population: SelectionSection = {
        title: 'НАСЕЛЕНИЕ',
        rows: [
          { label: 'Всего', value: `${c.pop} / ${cap} мест` },
          { label: 'Взрослые', value: `${c.adults}` },
          { label: 'Дети', value: `${c.children}` },
          { label: 'Работники', value: `${c.workers}` },
          { label: 'Воины', value: `${c.warriors}` },
          {
            label: 'Рост',
            value: c.starving > 0.3 ? 'Голод — рост остановлен' : c.pop < cap ? 'Есть свободные места' : 'Нужны новые дома',
            color: c.starving > 0.3 ? '#ff8a8a' : c.pop < cap ? '#8fe08f' : '#f6c453',
          },
          { label: 'Счастье', value: `${Math.round(c.happiness)}%`, color: c.happiness < 30 ? '#ff7a7a' : c.happiness > 65 ? '#8fe08f' : undefined },
        ],
      };
      const economy: SelectionSection = {
        title: 'ЭКОНОМИКА',
        rows: [
          { label: 'Дерево', value: `${Math.floor(res.wood)} / ${c.stockCap}` },
          { label: 'Камень', value: `${Math.floor(res.stone)} / ${c.stockCap}` },
          { label: 'Еда', value: `${Math.floor(c.food)} / ${c.foodCap}` },
          { label: 'Железо', value: `${Math.floor(res.iron)}` },
          { label: 'Уголь', value: `${Math.floor(res.coal)}` },
          { label: 'Золото', value: `${Math.floor(res.gold)}` },
          { label: 'Доски', value: `${Math.floor(res.planks)} / ${c.stockCap}` },
          { label: 'Зерно', value: `${Math.floor(res.grain)} / ${c.stockCap}` },
          { label: 'Мука', value: `${Math.floor(res.flour)} / ${c.stockCap}` },
          { label: 'Металл', value: `${Math.floor(res.metal)} / ${c.stockCap}` },
          { label: 'Инструменты', value: `${Math.floor(res.tools)} / ${c.stockCap}` },
          { label: 'Производство', value: `+${c.foodRate.toFixed(1)} еды`, color: '#8fe08f' },
          { label: 'Потребление', value: `−${c.eatRate.toFixed(1)} еды`, color: c.eatRate > c.foodRate ? '#ff8a8a' : undefined },
          { label: 'Баланс', value: `${net >= 0 ? '+' : ''}${net.toFixed(1)}`, color: net >= 0 ? '#8fe08f' : '#ff8a8a' },
        ],
      };
      const territory: SelectionSection = {
        title: 'ТЕРРИТОРИЯ',
        rows: [
          { label: 'Размер', value: `${c.territoryCells} клеток` },
          { label: 'Занято', value: `${c.occupiedCells}` },
          { label: 'Свободно', value: `${c.freeCells}` },
          { label: 'Постройки', value: `${c.builtCount} / ${c.buildings.length}` },
          { label: 'Дома', value: `${c.stats.houses}` },
          { label: 'Рудники', value: `${c.stats.mines}` },
          { label: 'Фермы', value: `${c.stats.farms}` },
          { label: 'Мельницы', value: `${c.stats.mills}` },
          { label: 'Пекарни', value: `${c.stats.bakeries}` },
          { label: 'Плавильни', value: `${c.stats.smelters}` },
          { label: 'Стены', value: `${c.stats.walls || 0}` },
          { label: 'Ворота', value: `${c.stats.gates || 0}` },
          { label: 'Крепости', value: `${c.stats.fortresses || 0}` },
          { label: 'Гарнизон', value: `${this.countGarrison(c.id)} чел.` },
          { label: 'Оборона', value: `${Math.round(c.defense)}` },
          { label: 'Флот', value: this.ships.fleetLabel(c.id) },
          { label: 'Караваны', value: `${this.caravans.countFor(c.id)}` },
          { label: 'Расширение', value: `С ${c.frontier.n} · В ${c.frontier.e} · Ю ${c.frontier.s} · З ${c.frontier.w}` },
        ],
      };
      const devRows: { label: string; value: string; color?: string }[] = [
        { label: 'Текущий уровень', value: `${c.level} · ${lvlName}` },
        { label: 'Следующий уровень', value: c.level >= 6 ? 'Максимум достигнут' : `${c.level + 1} · ${levelName(c.level + 1)}` },
      ];
      for (const r of reqs) {
        devRows.push({ label: r.label, value: `${r.have} / ${r.need}`, color: r.ok ? '#8fe08f' : '#ff8a8a' });
      }
      for (const b of projects) {
        const needSum = resTotal(b.needs || {});
        const gotSum = Math.min(needSum, resTotal(b.got || {}));
        const label = b.type === 'house' ? HOUSE_VARIANT_NAMES[Math.max(0, Math.min(4, b.variant || 0))] : BUILDING_NAMES[b.type];
        devRows.push({
          label: `Стройка: ${label}`,
          value: `${stageNameOf(buildingStage(b))} · ${Math.floor(gotSum)} / ${Math.floor(needSum)} мат. · ${Math.floor(Math.min(1, b.progress) * 100)}%`,
          color: gotSum < needSum ? '#f6c453' : '#9ecbff',
        });
      }
      if (projects.length === 0) devRows.push({ label: 'Стройка', value: 'нет активных проектов' });
      if (c.official && c.pop >= cap) devRows.push({ label: 'Жильё', value: 'Не хватает домов', color: '#f6c453' });
      devRows.push({ label: 'Запасы', value: `всего ${Math.floor(resTotal(res))} ед. ресурсов` });
      const sections: SelectionSection[] = [general, population, economy, territory, { title: 'РАЗВИТИЕ', rows: devRows }];
      if (c.log.length > 0) {
        sections.push({
          title: 'ХРОНИКА',
          rows: c.log.slice(-5).reverse().map((l) => ({ label: `День ${l.day + 1}`, value: l.text })),
        });
      }
      return {
        type: 'city',
        cityId: c.id,
        civId: c.civId,
        x: c.cx + 0.5,
        y: c.cy + 0.5,
        title: name,
        subtitle: `${lvlName}${civ ? ' · ' + civ.name : ''}${c.official ? '' : ' · лагерь'}`,
        color: civ?.color,
        icon: 'city',
        rows: [
          { label: 'Население', value: `${c.pop} / ${cap}` },
          { label: 'Уровень', value: `${c.level}` },
          { label: 'Постройки', value: `${c.builtCount} / ${c.buildings.length}` },
          { label: 'Земли', value: `${c.territoryCells} клеток` },
        ],
        sections,
        hp: { cur: Math.max(0, Math.round(c.hp)), max: Math.round(c.maxHp) },
        tags,
      };
    }
    if (sel.kind === 'civ') {
      const civ = this.civs.getCiv(sel.id);
      if (!civ) {
        this.sel = null;
        return null;
      }
      const cap = this.civs.getCity(civ.capital) || this.civs.getCity(civ.cities[0] ?? -1);
      let wars = 0;
      let allies = 0;
      for (const k in civ.rel) {
        const o = this.civs.getCiv(Number(k));
        if (!o || !o.alive) continue;
        if (civ.rel[k].state === 'war') wars++;
        if (civ.rel[k].state === 'alliance') allies++;
      }
      const techList = civ.techs || [];
      const sections: SelectionSection[] = [];
      if (techList.length > 0) {
        sections.push({
          title: 'ТЕХНОЛОГИИ',
          rows: techList.map((id) => {
            const t = TECHS.find((x) => x.id === id);
            if (t) return { label: t.name, value: t.desc };
            if (id === 'construction') return { label: 'Строительство', value: 'Базовые навыки: дома, ратуша, склады.' };
            return { label: id, value: '' };
          }),
        });
      }
      return {
        type: 'civ',
        civId: civ.id,
        x: cap ? cap.cx + 0.5 : 0,
        y: cap ? cap.cy + 0.5 : 0,
        title: civ.name,
        subtitle: `${RACES[civ.race].name} · ${civ.title} ${civ.ruler}`,
        color: civ.color,
        icon: civ.race,
        rows: [
          { label: 'Население', value: fmtNum(civ.pop) },
          { label: 'Городов', value: `${civ.cities.length}` },
          { label: 'Войск', value: `${civ.soldiers}` },
          { label: 'Казна', value: `${Math.round(civ.gold)} зл.` },
          { label: 'Корабли', value: `${this.ships.countForCiv(civ.id)}` },
          { label: 'Караваны', value: `${this.caravans.countForCiv(civ.id)}` },
          { label: 'Технологии', value: `${techList.length}` },
          { label: 'Войны', value: wars > 0 ? `${wars}` : 'нет', color: wars > 0 ? '#ff8a8a' : undefined },
          { label: 'Союзы', value: allies > 0 ? `${allies}` : 'нет' },
        ],
        sections: sections.length > 0 ? sections : undefined,
      };
    }
    // tile
    const ix = sel.x;
    const iy = sel.y;
    if (!w.inBounds(ix, iy)) return null;
    const i = iy * w.size + ix;
    const b = w.biome[i];
    const info = BIOME_INFO[b];
    const temp = w.effTemp(i);
    const moist = w.effMoist(i);
    const owner = w.owner[i] > 0 ? this.civs.getCiv(w.owner[i] - 1) : undefined;
    const rows: SelectionInfo['rows'] = [
      { label: 'Высота', value: `${Math.round(w.elev[i] * 100)}%` },
      { label: 'Температура', value: `${Math.round(temp)}°C` },
      { label: 'Влажность', value: `${Math.round(moist * 100)}%` },
    ];
    if (w.countTrees(i) > 0) rows.push({ label: 'Растения', value: `${w.countTrees(i)}` });
    if (w.fire[i] > 0.02) rows.push({ label: 'Пожар', value: `${Math.round(w.fire[i] * 100)}%`, color: '#ff9a4a' });
    if (w.lava[i] > 0.02) rows.push({ label: 'Лава', value: `${Math.round(w.lava[i] * 100)}%`, color: '#ff7a2a' });
    if (w.snow[i] > 0.05) rows.push({ label: 'Снежный покров', value: `${Math.round(w.snow[i] * 100)}%` });
    if (w.rain[i] > 0.05) rows.push({ label: 'Дождь', value: `${Math.round(w.rain[i] * 100)}%` });
    if (w.river[i] > 0) rows.push({ label: 'Река', value: 'да', color: '#7ec8e3' });
    const cityTag = w.cityOwner[i];
    const city = cityTag > 0 ? this.civs.getCity(cityTag - 1) : undefined;
    if (city) rows.push({ label: 'Поселение', value: cityLabel(city) });
    if (owner) rows.push({ label: 'Государство', value: owner.name, color: owner.color });
    rows.push({ label: 'Координаты', value: `${ix} : ${iy}` });
    const tags: string[] = [];
    if (city) tags.push(cityLabel(city));
    if (owner) tags.push(owner.name);
    return {
      type: 'tile',
      x: ix + 0.5,
      y: iy + 0.5,
      title: info.name,
      subtitle: city ? `Земли поселения ${cityLabel(city)}` : owner ? `Территория: ${owner.name}` : (w.elev[i] < SEA_LEVEL ? 'Воды океана' : 'Ничейные земли'),
      color: city?.color || owner?.color || info.minimap,
      icon: 'tile',
      rows,
      biome: b as SelectionInfo['biome'],
      tags,
    };
  }

  private countGarrison(cityId: number): number {
    let n = 0;
    for (const o of this.entities.entities) {
      if (o.alive && o.kind === 'soldier' && o.cityId === cityId && typeof o.garrisonIdx === 'number' && o.garrisonIdx >= 0) n++;
    }
    return n;
  }

  private updateHover(): void {
    const ht = this.hoverTile;
    if (!ht) {
      this.hover = null;
      return;
    }
    const w = this.world;
    const ix = clamp(Math.floor(ht.x), 0, w.size - 1);
    const iy = clamp(Math.floor(ht.y), 0, w.size - 1);
    const i = iy * w.size + ix;
    const tag = w.cityOwner[i];
    const city = tag > 0 ? this.civs.getCity(tag - 1) : undefined;
    this.hover = {
      x: ht.x, y: ht.y,
      text: `${BIOME_INFO[w.biome[i]].name} · ${Math.round(w.effTemp(i))}°C · выс. ${Math.round(w.elev[i] * 100)}%${city ? ' · ' + cityLabel(city) : ''}`,
    };
  }

  // ---------------- UI actions ----------------
  pushRecent(id: string): void {
    if (id === 'inspect') return;
    this.recentTools = [id, ...this.recentTools.filter((t) => t !== id)].slice(0, 7);
  }

  setTool(id: string): void {
    const tool = TOOL_MAP[id];
    if (!tool) return;
    if (tool.panel) {
      // panel tools open the controls for their category; brush panels (temp) also paint on the map
      this.category = tool.cats[0];
      this.activeTool = id;
      if (tool.brush) this.mode = 'god';
    } else {
      this.activeTool = id;
      if (id !== 'inspect') {
        this.mode = 'god';
        this.category = tool.cats[0];
        this.pushRecent(id);
      }
    }
    this.emit();
  }

  setCategory(cat: ToolCategory): void {
    this.category = cat;
    const list = toolsByCategory(cat);
    const cur = TOOL_MAP[this.activeTool];
    if (!cur || !cur.cats.includes(cat)) {
      const pick = list.find((t) => !t.panel) || list[0] || TOOL_MAP['inspect'];
      this.activeTool = pick.id;
    }
    this.emit();
  }

  setBrushSize(n: number): void {
    this.brushSize = clamp(Math.round(n), 1, 10);
    this.emit();
  }

  setStrength(n: number): void {
    this.strength = clamp(n, 0.15, 1);
    this.emit();
  }

  setBrushShape(s: 'circle' | 'square'): void {
    this.brushShape = s;
    this.emit();
  }

  setTempMode(m: 1 | -1): void {
    this.tempMode = m;
    this.emit();
  }

  setAreaMode(b: boolean): void {
    this.areaMode = b;
    this.emit();
  }

  setSpeed(s: number): void {
    this.speed = s;
    this.paused = false;
    this.emit();
  }

  stepSpeed(dir: 1 | -1): void {
    const speeds = [1, 2, 4, 8];
    const idx = speeds.indexOf(this.speed);
    const next = speeds[clamp(idx + dir, 0, speeds.length - 1)];
    this.setSpeed(next);
  }

  togglePause(): void {
    this.paused = !this.paused;
    this.emit();
  }

  toggleTerritories(): void {
    this.showTerritories = !this.showTerritories;
    this.renderer?.setTerritoriesVisible(this.showTerritories);
    this.emit();
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.emit();
  }

  setMode(mode: 'god' | 'observe'): void {
    this.mode = mode;
    if (mode === 'observe' && this.activeTool !== 'inspect') this.activeTool = 'inspect';
    this.emit();
  }

  setQuality(q: QualityId): void {
    this.quality = q;
    try { localStorage.setItem(STORAGE_QUALITY, q); } catch { /* ignore */ }
    this.renderer?.setQuality(q);
    this.emit();
  }

  setWaterQuality(q: WaterQualityId): void {
    this.waterQuality = q;
    try { localStorage.setItem(STORAGE_WATER_QUALITY, q); } catch { /* ignore */ }
    this.renderer?.setWaterQuality(q);
    this.emit();
  }

  setGlobalTemp(v: number): void {
    this.world.globalTemp = clamp(v, -25, 25);
    this.refreshClimate();
  }

  setRainfall(v: number): void {
    this.world.rainfall = clamp(v, -0.4, 0.5);
    this.refreshClimate();
  }

  private refreshClimate(): void {
    for (let i = 0; i < TILES; i++) this.terrain.reeval(i);
    this.terrain.commit();
    this.emit();
  }

  setWind(dirRad: number, strength: number): void {
    this.weather.setWind(dirRad, strength);
    this.emit();
  }

  setTimeOfDay(t: number): void {
    this.world.timeOfDay = ((t % 1) + 1) % 1;
    this.emit();
  }

  focusOn(x: number, y: number): void {
    this.renderer?.focusOn(x, y);
  }

  toast(text: string, kind: Toast['kind'] = 'info'): void {
    const now = performance.now();
    const last = this.lastToast.get(text);
    if (last && now - last < 1600) return;
    this.lastToast.set(text, now);
    const t: Toast = { id: this.toastSeq++, text, kind };
    this.toasts.push(t);
    if (this.toasts.length > 4) this.toasts.shift();
    window.setTimeout(() => {
      this.toasts = this.toasts.filter((x) => x.id !== t.id);
      this.emit();
    }, 3800);
    this.emit();
  }

  // ---------------- minimap & view ----------------
  getMinimapData(): Uint8ClampedArray {
    const w = this.world;
    const key = `${w.terrainVersion}:${w.tick >> 4}:${this.civs.civs.length}:${this.selectedCivId}`;
    if (key === this.miniKey) return this.miniData;
    this.miniKey = key;
    const data = this.miniData;
    const cc = w.cellColor;
    for (let i = 0; i < TILES; i++) {
      const o = i * 3;
      data[o] = linToSrgb(cc[o]);
      data[o + 1] = linToSrgb(cc[o + 1]);
      data[o + 2] = linToSrgb(cc[o + 2]);
    }
    return data;
  }

  getViewRect(): { x: number; y: number; w: number; h: number } | null {
    return this.renderer ? this.renderer.getViewRect() : null;
  }

  // ---------------- snapshot ----------------
  private buildSnapshot(): UiSnapshot {
    const w = this.world;
    // biome distribution cache (per 8-ticks or terrain version)
    const skey = w.terrainVersion * 100000 + (w.tick >> 3);
    if (this.statsVer !== skey) {
      this.statsVer = skey;
      const counts = new Array<number>(BIOME_INFO.length).fill(0);
      for (let i = 0; i < TILES; i++) counts[w.biome[i]]++;
      const biomes = counts.map((n, idx) => ({
        biome: idx as UiSnapshot['stats']['biomes'][number]['biome'],
        name: BIOME_INFO[idx].name,
        pct: (n / TILES) * 100,
        color: BIOME_INFO[idx].minimap,
      })).sort((a, b) => b.pct - a.pct);
      this.cachedBiomes = biomes;
      const land = TILES - counts[0] - counts[1] - counts[2];
      this.cachedLandPct = (land / TILES) * 100;
    }
    let stormCells = 0;
    const r = w.rain;
    const cl = w.cloud;
    for (let i = 0; i < TILES; i += 3) if (r[i] > 0.48 && cl[i] > 0.3) stormCells++;

    const civsAlive = this.civs.civs.filter((c) => c.alive);
    const species: SpeciesCount[] = SPECIES_ORDER.map((sp) => ({ species: sp, count: this.entities.counts[sp] || 0 }));
    const selection = this.buildSelection();
    return {
      booted: this.booted,
      worldName: w.name,
      seed: w.seed,
      tick: w.tick,
      day: w.day,
      hour: w.hour,
      year: Math.floor(w.day / DAYS_PER_YEAR) + 1,
      season: SEASON_NAMES[seasonOf(w.day)],
      timeOfDay: w.timeOfDay,
      speed: this.speed,
      paused: this.paused,
      mode: this.mode,
      tool: this.activeTool,
      category: this.category,
      brushSize: this.brushSize,
      strength: this.strength,
      brushShape: this.brushShape,
      tempMode: this.tempMode,
      windDir: this.weather.windDir(),
      windStrength: this.weather.windStrength(),
      globalTemp: w.globalTemp,
      rainfall: w.rainfall,
      quality: this.quality,
      waterQuality: this.waterQuality,
      stats: {
        pop: this.civs.totalPop(),
        animals: this.entities.countAnimals(),
        civs: civsAlive.length,
        cities: this.civs.cities.length,
        trees: w.treeCount,
        landPct: this.cachedLandPct,
        waterPct: 100 - this.cachedLandPct,
        species,
        biomes: this.cachedBiomes,
      },
      civs: this.civs.getCivInfos(),
      events: w.events.slice(-70).reverse(),
      selection,
      selectedCivId: this.selectedCivId,
      hover: this.hover,
      toasts: this.toasts.slice(),
      recentTools: this.recentTools.slice(),
      fps: Math.round(this.fps),
      simSpeedEffective: this.paused ? 0 : this.speed,
      counts: {
        volcanoes: this.physics.volcanoes.length,
        fires: this.physics.fireCells.size,
        storms: stormCells > 25 ? 1 : 0,
      },
      showTerritories: this.showTerritories,
    };
  }
}

function linToSrgb(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

export const engine = new GameEngine();
