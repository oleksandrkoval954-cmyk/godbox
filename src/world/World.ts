import {
  CHUNKS, CHUNK, HALF_WORLD, HEIGHT_SCALE, MAP_SIZE, SEA_LEVEL, TILES, TICKS_PER_DAY,
  clamp,
} from '../core/constants';
import type { EventType, HistoryEvent, Tree, WorldParams } from '../core/types';

export class World {
  readonly size = MAP_SIZE;

  elev = new Float32Array(TILES);
  /** surface level of inland water (rivers/lakes); 0 when none */
  inland = new Float32Array(TILES);
  tempBase = new Float32Array(TILES);
  localTemp = new Float32Array(TILES);
  moist = new Float32Array(TILES);
  biome = new Uint8Array(TILES);
  /** 255 = natural biome, otherwise forced Biome id */
  override = new Uint8Array(TILES).fill(255);
  veg = new Float32Array(TILES);
  /** 0 = unowned, otherwise civId + 1 (state-level territory) */
  owner = new Int16Array(TILES);
  /** 0 = unowned, otherwise cityId + 1 (settlement-level territory) */
  cityOwner = new Int16Array(TILES);
  /** mineral richness 0..1 computed lazily by CivSystem */
  ore = new Float32Array(TILES);
  oreReady = false;
  territoryVersion = 0;
  lava = new Float32Array(TILES);
  fire = new Float32Array(TILES);
  snow = new Float32Array(TILES);
  cloud = new Float32Array(TILES);
  rain = new Float32Array(TILES);
  fog = new Float32Array(TILES);
  river = new Uint8Array(TILES);
  cellColor = new Float32Array(TILES * 3);

  treesByCell: Array<Tree[] | null> = new Array(TILES).fill(null);
  treeCount = 0;
  treeVersion = 0;

  dirty = new Uint8Array(CHUNKS * CHUNKS);
  terrainVersion = 0;

  name = 'Безымянный мир';
  seed = 'godbox';
  params: WorldParams = { seed: 'godbox', name: 'Безымянный мир', landAmount: 0.5, globalTemp: 0, rainfall: 0, populate: true };

  tick = 0;
  timeOfDay = 0.32;
  globalTemp = 0;
  rainfall = 0;
  windX = 0.45;
  windY = 0.12;

  events: HistoryEvent[] = [];
  eventSeq = 1;
  /** linear RGB per civ id, registered by CivSystem for territory tinting */
  civColors: Record<number, [number, number, number]> = {};
  /** linear RGB per city id, registered by CivSystem for territory overlay */
  cityColors: Record<number, [number, number, number]> = {};

  get day(): number {
    return Math.floor(this.tick / TICKS_PER_DAY);
  }

  get hour(): number {
    return this.timeOfDay * 24;
  }

  idx(x: number, y: number): number {
    return y * this.size + x;
  }

  cx(i: number): number {
    return i % this.size;
  }

  cy(i: number): number {
    return (i / this.size) | 0;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.size && y < this.size;
  }

  /** water surface level of the cell or -1 when dry */
  waterAt(i: number): number {
    const h = this.elev[i];
    if (h < SEA_LEVEL) return SEA_LEVEL;
    const s = this.inland[i];
    if (s > h + 0.003) return s;
    return -1;
  }

  isWater(i: number): boolean {
    return this.elev[i] < SEA_LEVEL || this.inland[i] > this.elev[i] + 0.003;
  }

  isLand(i: number): boolean {
    return !this.isWater(i);
  }

  effTemp(i: number): number {
    return this.tempBase[i] + this.localTemp[i] + this.globalTemp - this.snow[i] * 15;
  }

  effMoist(i: number): number {
    return clamp(this.moist[i] + this.rainfall, 0, 1);
  }

  /** bilinear terrain height in world units at world x/z */
  heightAt(wx: number, wz: number): number {
    const gx = wx + HALF_WORLD - 0.5;
    const gz = wz + HALF_WORLD - 0.5;
    let x0 = Math.floor(gx);
    let z0 = Math.floor(gz);
    const fx = gx - x0;
    const fz = gz - z0;
    const s = this.size;
    const x1 = clamp(x0 + 1, 0, s - 1);
    const z1 = clamp(z0 + 1, 0, s - 1);
    x0 = clamp(x0, 0, s - 1);
    z0 = clamp(z0, 0, s - 1);
    const e = this.elev;
    const a = e[z0 * s + x0];
    const b = e[z0 * s + x1];
    const c = e[z1 * s + x0];
    const d = e[z1 * s + x1];
    const top = a + (b - a) * fx;
    const bot = c + (d - c) * fx;
    return (top + (bot - top) * fz) * HEIGHT_SCALE;
  }

  markChunk(cx: number, cy: number): void {
    if (cx < 0 || cy < 0 || cx >= CHUNKS || cy >= CHUNKS) return;
    this.dirty[cy * CHUNKS + cx] = 1;
  }

  markDirtyCell(i: number): void {
    const x = i % this.size;
    const y = (i / this.size) | 0;
    const cx = (x / CHUNK) | 0;
    const cy = (y / CHUNK) | 0;
    this.markChunk(cx, cy);
    const lx = x & (CHUNK - 1);
    const ly = y & (CHUNK - 1);
    if (lx === 0) this.markChunk(cx - 1, cy);
    if (lx === CHUNK - 1) this.markChunk(cx + 1, cy);
    if (ly === 0) this.markChunk(cx, cy - 1);
    if (ly === CHUNK - 1) this.markChunk(cx, cy + 1);
  }

  markDirtyAround(x: number, y: number): void {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= this.size || ny >= this.size) continue;
        this.markChunk((nx / CHUNK) | 0, (ny / CHUNK) | 0);
      }
    }
  }

  markAllDirty(): void {
    this.dirty.fill(1);
    this.terrainVersion++;
  }

  addTree(cell: number, tree: Tree): void {
    let list = this.treesByCell[cell];
    if (!list) {
      list = [];
      this.treesByCell[cell] = list;
    }
    list.push(tree);
    this.treeCount++;
    this.treeVersion++;
  }

  clearCellTrees(cell: number): number {
    const list = this.treesByCell[cell];
    if (!list || list.length === 0) return 0;
    const n = list.length;
    this.treesByCell[cell] = null;
    this.treeCount -= n;
    this.treeVersion++;
    return n;
  }

  countTrees(cell: number): number {
    const l = this.treesByCell[cell];
    return l ? l.length : 0;
  }

  addEvent(type: EventType, text: string, opts?: { civIds?: number[]; x?: number; y?: number; color?: string }): HistoryEvent {
    const ev: HistoryEvent = {
      id: this.eventSeq++,
      tick: this.tick,
      day: Math.floor(this.tick / TICKS_PER_DAY),
      type,
      text,
      civIds: opts?.civIds,
      x: opts?.x,
      y: opts?.y,
      color: opts?.color,
    };
    this.events.push(ev);
    if (this.events.length > 450) this.events.splice(0, this.events.length - 450);
    return ev;
  }
}
