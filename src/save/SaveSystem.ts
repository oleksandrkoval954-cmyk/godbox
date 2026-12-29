import { SPECIES_ORDER, TILES, clamp, type RaceId } from '../core/constants';
import type { Caravan, Civ, City, Entity, HistoryEvent, Ship, Tree, Volcano, WorldParams } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { emptyStats } from '../sim/Civic';
import { ensureCitizen } from '../sim/Citizen';
import { randPersonName } from '../sim/names';
import { recomputeAll } from '../world/BiomeSystem';
import { World } from '../world/World';

const KEY_AUTOSAVE = 'godbox_autosave_v1';
const KEY_SLOT = (slot: number): string => `godbox_save_slot_${slot}_v1`;
const KEY_META = 'godbox_save_meta_v1';
export const SLOT_COUNT = 3;

interface SaveWorld {
  seed: string;
  name: string;
  params: WorldParams;
  tick: number;
  timeOfDay: number;
  globalTemp: number;
  rainfall: number;
  windX: number;
  windY: number;
  eventSeq: number;
  events: HistoryEvent[];
  arr: Record<string, string>;
  trees: string;
}

interface SaveData {
  v: number;
  savedAt: number;
  world: SaveWorld;
  civs: Civ[];
  cities: City[];
  entities: Entity[];
  nextEntityId: number;
  ships?: Ship[];
  caravans?: Caravan[];
  volcanoes: Volcano[];
  speed: number;
}

export interface SaveMeta {
  slot: number;
  name: string;
  savedAt: number;
  seed: string;
  day: number;
  pop: number;
  cities: number;
}

// ---------------- base64 helpers ----------------
function b64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}
function unb64(str: string): Uint8Array {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encU8(src: Float32Array, lo: number, hi: number): string {
  const out = new Uint8Array(src.length);
  const k = 255 / (hi - lo);
  for (let i = 0; i < src.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round((src[i] - lo) * k)));
  }
  return b64(out);
}
function decU8(dst: Float32Array, str: string, lo: number, hi: number): void {
  const src = unb64(str);
  const k = (hi - lo) / 255;
  const n = Math.min(dst.length, src.length);
  for (let i = 0; i < n; i++) dst[i] = lo + src[i] * k;
}

// ---------------- tree packing (8 bytes per tree) ----------------
function packTrees(treesByCell: Array<Tree[] | null>): string {
  let count = 0;
  for (let i = 0; i < treesByCell.length; i++) {
    const l = treesByCell[i];
    if (l) count += l.length;
  }
  if (count === 0) return '';
  const buf = new Uint8Array(count * 8);
  const dv = new DataView(buf.buffer);
  let o = 0;
  for (let cell = 0; cell < treesByCell.length; cell++) {
    const l = treesByCell[cell];
    if (!l) continue;
    for (let k = 0; k < l.length; k++) {
      const t = l[k];
      dv.setUint16(o, cell, true);
      buf[o + 2] = clamp(t.kind, 0, 255);
      dv.setInt8(o + 3, Math.round(clamp(t.ox, -0.36, 0.36) / 0.36 * 127));
      dv.setInt8(o + 4, Math.round(clamp(t.oz, -0.36, 0.36) / 0.36 * 127));
      buf[o + 5] = Math.round(clamp(t.scale, 0, 2.55) * 100);
      buf[o + 6] = Math.round(((t.rot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2) * 255);
      buf[o + 7] = Math.round(clamp(t.tint, 0, 1) * 255);
      o += 8;
    }
  }
  return b64(buf);
}

function unpackTrees(w: World, str: string): void {
  w.treesByCell = new Array(TILES).fill(null);
  w.treeCount = 0;
  w.treeVersion++;
  if (!str) return;
  const bytes = unb64(str);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Math.floor(bytes.length / 8);
  for (let i = 0; i < n; i++) {
    const o = i * 8;
    const cell = dv.getUint16(o, true);
    if (cell >= TILES) continue;
    const tree: Tree = {
      kind: bytes[o + 2],
      ox: dv.getInt8(o + 3) * 0.36 / 127,
      oz: dv.getInt8(o + 4) * 0.36 / 127,
      scale: bytes[o + 5] / 100,
      rot: bytes[o + 6] / 255 * Math.PI * 2,
      tint: bytes[o + 7] / 255,
    };
    let list = w.treesByCell[cell];
    if (!list) {
      list = [];
      w.treesByCell[cell] = list;
    }
    list.push(tree);
    w.treeCount++;
  }
}

// ---------------- serialize ----------------
function serialize(engine: GameEngine): SaveData {
  const w = engine.world;
  const arr: Record<string, string> = {
    elev: encU8(w.elev, 0, 1),
    inland: encU8(w.inland, 0, 1),
    tempBase: encU8(w.tempBase, -40, 40),
    localTemp: encU8(w.localTemp, -30, 30),
    moist: encU8(w.moist, 0, 1),
    veg: encU8(w.veg, 0, 1),
    lava: encU8(w.lava, 0, 1.3),
    biome: b64(w.biome),
    override: b64(w.override),
    river: b64(w.river),
    owner: b64(new Uint8Array(w.owner.buffer, w.owner.byteOffset, w.owner.byteLength)),
    cityOwner: b64(new Uint8Array(w.cityOwner.buffer, w.cityOwner.byteOffset, w.cityOwner.byteLength)),
  };
  return {
    v: 1,
    savedAt: Date.now(),
    world: {
      seed: w.seed,
      name: w.name,
      params: w.params,
      tick: w.tick,
      timeOfDay: w.timeOfDay,
      globalTemp: w.globalTemp,
      rainfall: w.rainfall,
      windX: w.windX,
      windY: w.windY,
      eventSeq: w.eventSeq,
      events: w.events.slice(-160),
      arr,
      trees: packTrees(w.treesByCell),
    },
    civs: engine.civs.civs,
    cities: engine.civs.cities,
    entities: engine.entities.entities,
    nextEntityId: engine.entities.nextId,
    ships: engine.ships.ships,
    caravans: engine.caravans.caravans,
    volcanoes: engine.physics.volcanoes,
    speed: engine.speed,
  };
}

// ---------------- deserialize ----------------
function applySave(engine: GameEngine, d: SaveData): void {
  // round-trip through JSON clone so live objects are not shared with parsed data
  const data: SaveData = JSON.parse(JSON.stringify(d));
  const w = new World();
  const sw = data.world;
  w.seed = sw.seed;
  w.name = sw.name;
  w.params = sw.params;
  w.tick = sw.tick;
  w.timeOfDay = sw.timeOfDay;
  w.globalTemp = sw.globalTemp;
  w.rainfall = sw.rainfall;
  w.windX = sw.windX;
  w.windY = sw.windY;
  w.eventSeq = sw.eventSeq;
  w.events = sw.events || [];
  const a = sw.arr;
  decU8(w.elev, a.elev, 0, 1);
  decU8(w.inland, a.inland, 0, 1);
  decU8(w.tempBase, a.tempBase, -40, 40);
  decU8(w.localTemp, a.localTemp, -30, 30);
  decU8(w.moist, a.moist, 0, 1);
  decU8(w.veg, a.veg, 0, 1);
  decU8(w.lava, a.lava, 0, 1.3);
  w.biome.set(unb64(a.biome).subarray(0, TILES));
  w.override.set(unb64(a.override).subarray(0, TILES));
  w.river.set(unb64(a.river).subarray(0, TILES));
  const ownBytes = unb64(a.owner);
  const ownSrc = new Int16Array(ownBytes.buffer, ownBytes.byteOffset, Math.floor(ownBytes.byteLength / 2));
  w.owner.set(ownSrc.subarray(0, TILES));
  if (a.cityOwner) {
    const coBytes = unb64(a.cityOwner);
    const coSrc = new Int16Array(coBytes.buffer, coBytes.byteOffset, Math.floor(coBytes.byteLength / 2));
    w.cityOwner.set(coSrc.subarray(0, TILES));
  } else {
    w.cityOwner.fill(0);
  }
  w.ore.fill(0);
  w.oreReady = false;
  unpackTrees(w, sw.trees);

  engine.world = w;

  // civs / cities
  engine.civs.civs = data.civs || [];
  engine.civs.cities = data.cities || [];
  for (const c of engine.civs.cities) {
    c.stats = c.stats ? { ...emptyStats(), ...c.stats } : emptyStats();
    if (typeof c.nextSettle !== 'number') c.nextSettle = 0;
  }
  // entities
  const es = engine.entities;
  es.entities = (data.entities || []).filter((e) => e.alive !== false);
  es.byId.clear();
  for (const k of SPECIES_ORDER) es.counts[k] = 0;
  for (const e of es.entities) {
    // defaults for saves created by older versions
    if (typeof e.jobIdx !== 'number') e.jobIdx = -1;
    if (typeof e.garrisonIdx !== 'number') e.garrisonIdx = -1;
    if (typeof e.haulKind !== 'number') e.haulKind = 0;
    if (typeof e.haulAmt !== 'number') e.haulAmt = 0;
    if (typeof e.invWood !== 'number') e.invWood = 0;
    if (typeof e.invStone !== 'number') e.invStone = 0;
    if (typeof e.invFood !== 'number') e.invFood = 0;
    if (typeof e.targetCell !== 'number') e.targetCell = -1;
    if (typeof e.carry !== 'number') e.carry = 0;
    if (typeof e.task !== 'string') e.task = '';
    if (typeof e.think !== 'number') e.think = 4;
    if (typeof e.name !== 'string') e.name = '';
    if (!e.name && e.kind !== 'animal') e.name = randPersonName(Math.random, e.species as RaceId);
    if (e.kind !== 'animal') ensureCitizen(e);
    es.byId.set(e.id, e);
    es.counts[e.species] = (es.counts[e.species] || 0) + 1;
  }
  es.nextId = Math.max(1, data.nextEntityId || 1);
  for (const e of es.entities) es.nextId = Math.max(es.nextId, e.id + 1);
  es.hashDirty = true;

  engine.ships.ships = data.ships || [];
  engine.ships.rebuild();
  engine.caravans.caravans = data.caravans || [];
  engine.caravans.rebuild();
  engine.physics.volcanoes = data.volcanoes || [];
  engine.physics.meteors = [];

  engine.civs.rebuildMaps();
  recomputeAll(w);
  engine.speed = data.speed || 1;
  engine.paused = false;

  // weather fields start clear; recompute snow/lava bookkeeping
  engine.onWorldLoaded();
  engine.toast(`Мир «${w.name}» загружен`, 'success');
  engine.emit();
}

// ---------------- public API ----------------
function metaOf(d: SaveData): Omit<SaveMeta, 'slot'> {
  const pop = (d.cities || []).reduce((s, c) => s + (c.pop || 0), 0);
  return {
    name: d.world.name,
    savedAt: d.savedAt,
    seed: d.world.seed,
    day: Math.floor((d.world.tick || 0) / 480),
    pop,
    cities: (d.cities || []).length,
  };
}

function readMeta(): Array<SaveMeta | null> {
  try {
    const raw = localStorage.getItem(KEY_META);
    if (!raw) return new Array(SLOT_COUNT).fill(null);
    const arr = JSON.parse(raw) as Array<SaveMeta | null>;
    while (arr.length < SLOT_COUNT) arr.push(null);
    return arr.slice(0, SLOT_COUNT);
  } catch {
    return new Array(SLOT_COUNT).fill(null);
  }
}
function writeMeta(arr: Array<SaveMeta | null>): void {
  try { localStorage.setItem(KEY_META, JSON.stringify(arr)); } catch { /* ignore */ }
}

export function getSlots(): Array<SaveMeta | null> {
  return readMeta();
}

export function saveToSlot(engine: GameEngine, slot: number): { ok: boolean; msg: string } {
  try {
    const data = serialize(engine);
    localStorage.setItem(KEY_SLOT(slot), JSON.stringify(data));
    const metas = readMeta();
    metas[slot] = { slot, ...metaOf(data) };
    writeMeta(metas);
    return { ok: true, msg: `Сохранено в слот ${slot + 1}` };
  } catch (e) {
    return { ok: false, msg: 'Не удалось сохранить: хранилище переполнено' };
  }
}

export function loadFromSlot(engine: GameEngine, slot: number): { ok: boolean; msg: string } {
  try {
    const raw = localStorage.getItem(KEY_SLOT(slot));
    if (!raw) return { ok: false, msg: 'Слот пуст' };
    const data = JSON.parse(raw) as SaveData;
    applySave(engine, data);
    return { ok: true, msg: 'Мир загружен' };
  } catch (e) {
    return { ok: false, msg: 'Файл сохранения повреждён' };
  }
}

export function deleteSlot(slot: number): void {
  try { localStorage.removeItem(KEY_SLOT(slot)); } catch { /* ignore */ }
  const metas = readMeta();
  metas[slot] = null;
  writeMeta(metas);
}

export function saveAutosave(engine: GameEngine): void {
  try {
    const data = serialize(engine);
    localStorage.setItem(KEY_AUTOSAVE, JSON.stringify(data));
  } catch {
    try { localStorage.removeItem(KEY_AUTOSAVE); } catch { /* ignore */ }
  }
}

export function hasAutosave(): boolean {
  try { return !!localStorage.getItem(KEY_AUTOSAVE); } catch { return false; }
}

export function loadAutosave(engine: GameEngine): { ok: boolean; msg: string } {
  try {
    const raw = localStorage.getItem(KEY_AUTOSAVE);
    if (!raw) return { ok: false, msg: 'Автосохранение не найдено' };
    applySave(engine, JSON.parse(raw) as SaveData);
    return { ok: true, msg: 'Автосохранение загружено' };
  } catch (e) {
    return { ok: false, msg: 'Автосохранение повреждено' };
  }
}

export function exportSave(engine: GameEngine): string {
  return JSON.stringify(serialize(engine));
}

export function importSave(engine: GameEngine, json: string): { ok: boolean; msg: string } {
  try {
    const data = JSON.parse(json) as SaveData;
    if (!data || data.v !== 1 || !data.world || !data.world.arr) {
      return { ok: false, msg: 'Неверный формат файла' };
    }
    applySave(engine, data);
    return { ok: true, msg: 'Мир импортирован' };
  } catch (e) {
    return { ok: false, msg: 'Не удалось прочитать файл' };
  }
}

export function downloadSave(engine: GameEngine): void {
  const json = exportSave(engine);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `godbox_${engine.world.seed}_day${engine.world.day}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
