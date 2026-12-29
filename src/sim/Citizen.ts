import type { CitizenStats, Entity } from '../core/types';
import { CHILD_AGE, TEEN_AGE, TRAIT_BY_ID } from './Civic';

export const STAT_NAMES: { key: keyof CitizenStats; name: string }[] = [
  { key: 'str', name: 'Сила' },
  { key: 'spd', name: 'Скорость' },
  { key: 'int', name: 'Интеллект' },
  { key: 'end', name: 'Выносливость' },
  { key: 'brv', name: 'Смелость' },
  { key: 'agi', name: 'Ловкость' },
  { key: 'att', name: 'Внимательность' },
  { key: 'soc', name: 'Общительность' },
  { key: 'ind', name: 'Трудолюбие' },
  { key: 'lrn', name: 'Обучаемость' },
];

const PHYSICAL = new Set(['woodcutter', 'miner', 'builder', 'farmer', 'smith', 'smelter', 'carpenter', 'soldier', 'hunter', 'fisher', 'sailor']);

const TRAIT_GOALS: Record<string, string> = {
  strong: 'Трудиться так, чтобы все уважали',
  weak: 'Найти дело по силам и жить спокойно',
  fast: 'Повидать весь мир',
  slow: 'Обзавестись надёжным домом',
  smart: 'Постичь новые знания и ремёсла',
  talented: 'Стать лучшим мастером своего дела',
  hardworking: 'Стать лучшим мастером своего дела',
  lazy: 'Жить в достатке и покое',
  brave: 'Прославиться в бою',
  cautious: 'Прожить долгую и безопасную жизнь',
  sociable: 'Найти верных друзей и семью',
  reserved: 'Обзавестись надёжным домом',
  attentive: 'Не упустить ничего важного',
  inventive: 'Придумать новые механизмы',
  merchant: 'Разбогатеть на торговле',
  builder: 'Возвести величественные здания',
  warrior: 'Защитить родное поселение',
};

export function hash01(n: number, salt: number): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 100000) / 100000;
}

function rollStat(e: Entity, salt: number, race: string): number {
  let v = 1 + hash01(e.id, salt) * 0.85;
  if (race === 'dwarf' && (salt === 1 || salt === 4)) v += 0.12;
  if (race === 'elf' && (salt === 2 || salt === 7 || salt === 3)) v += 0.1;
  if (race === 'orc' && (salt === 1 || salt === 5)) v += 0.16;
  if (race === 'human' && salt === 10) v += 0.1;
  return Math.round(Math.min(2, v) * 100) / 100;
}

function rollTraits(e: Entity): string[] {
  const h = hash01(e.id, 41);
  const count = h < 0.16 ? 0 : h < 0.6 ? 1 : 2;
  const opposites: Record<string, string> = {
    strong: 'weak', weak: 'strong', fast: 'slow', slow: 'fast',
    hardworking: 'lazy', lazy: 'hardworking', brave: 'cautious', cautious: 'brave',
  };
  const all = ['strong', 'weak', 'fast', 'slow', 'smart', 'talented', 'hardworking', 'lazy', 'brave', 'cautious',
    'sociable', 'reserved', 'attentive', 'inventive', 'merchant', 'builder', 'warrior'];
  const out: string[] = [];
  let tries = 0;
  let salt = 50;
  while (out.length < count && tries < 24) {
    const idx = Math.floor(hash01(e.id, salt++) * all.length) % all.length;
    const id = all[idx];
    tries++;
    if (out.includes(id)) continue;
    if (out.some((x) => opposites[x] === id)) continue;
    out.push(id);
  }
  return out;
}

function goalFor(e: Entity): string {
  for (const t of e.traits || []) {
    const g = TRAIT_GOALS[t];
    if (g) return g;
  }
  return 'Вырастить детей и оставить след';
}

/** creates personal characteristics, traits, skills and life log for a resident */
export function ensureCitizen(e: Entity): void {
  if (e.kind === 'animal') return;
  if (!e.stats) {
    const race = e.species;
    e.stats = {
      str: rollStat(e, 1, race),
      spd: rollStat(e, 2, race),
      int: rollStat(e, 3, race),
      end: rollStat(e, 4, race),
      brv: rollStat(e, 5, race),
      agi: rollStat(e, 6, race),
      att: rollStat(e, 7, race),
      soc: rollStat(e, 8, race),
      ind: rollStat(e, 9, race),
      lrn: rollStat(e, 10, race),
    };
  }
  if (!e.traits) e.traits = rollTraits(e);
  if (!e.skills) e.skills = {};
  if (!e.life) e.life = [];
  if (e.sex === undefined) e.sex = hash01(e.id, 31) < 0.5 ? 0 : 1;
  if (e.parentIds === undefined) e.parentIds = [];
  if (e.parentNames === undefined) e.parentNames = [];
  if (e.childNames === undefined) e.childNames = [];
  if (e.spouseId === undefined) e.spouseId = 0;
  if (!e.goal) e.goal = goalFor(e);
  if (e.age >= TEEN_AGE) e.adult = true;
}

export function hasTrait(e: Entity, id: string): boolean {
  return !!e.traits && e.traits.includes(id);
}

/** physical / professional work efficiency */
export function workMult(e: Entity, roleKey?: string): number {
  const s = e.stats;
  if (!s) return 1;
  const role = roleKey || e.role;
  const tr = e.traits || [];
  let m = 1 + (s.ind - 1) * 0.32 + (s.att - 1) * 0.14 + (s.agi - 1) * 0.1;
  const skill = (e.skills && e.skills[role]) || 0;
  m *= 1 + (skill / 100) * 0.55;
  if (tr.includes('hardworking')) m *= 1.18;
  if (tr.includes('lazy')) m *= 0.84;
  if (PHYSICAL.has(role)) {
    if (tr.includes('strong')) m *= 1.12;
    if (tr.includes('weak')) m *= 0.9;
  }
  if (tr.includes('builder') && role === 'builder') m *= 1.28;
  if (tr.includes('merchant') && role === 'trader') m *= 1.35;
  if (tr.includes('smart') && role === 'trader') m *= 1.15;
  if (tr.includes('inventive') && (role === 'carpenter' || role === 'smith' || role === 'miller' || role === 'baker' || role === 'smelter')) m *= 1.15;
  if (tr.includes('attentive') && (role === 'farmer' || role === 'fisher' || role === 'hunter')) m *= 1.08;
  if (tr.includes('brave') && role === 'soldier') m *= 1.15;
  if (tr.includes('warrior') && role === 'soldier') m *= 1.2;
  if (e.age < TEEN_AGE) m *= 0.62;
  return m;
}

export function carryMult(e: Entity): number {
  const s = e.stats;
  if (!s) return 1;
  const tr = e.traits || [];
  let m = 1 + (s.str - 1) * 0.45 + (s.end - 1) * 0.15;
  if (tr.includes('strong')) m *= 1.3;
  if (tr.includes('weak')) m *= 0.8;
  if (e.age < TEEN_AGE) m *= 0.75;
  return m;
}

export function speedMult(e: Entity): number {
  const s = e.stats;
  if (!s) return 1;
  const tr = e.traits || [];
  let m = 1 + (s.spd - 1) * 0.32 + (s.agi - 1) * 0.12;
  if (tr.includes('fast')) m *= 1.16;
  if (tr.includes('slow')) m *= 0.86;
  if (tr.includes('lazy')) m *= 0.97;
  return m;
}

export function xpMult(e: Entity): number {
  const s = e.stats;
  if (!s) return 1;
  const tr = e.traits || [];
  let m = 1 + (s.lrn - 1) * 0.55;
  if (tr.includes('smart')) m *= 1.25;
  if (tr.includes('talented')) m *= 1.45;
  if (tr.includes('inventive')) m *= 1.2;
  if (e.age < TEEN_AGE) m *= 1.7;
  return m;
}

/** how early a resident notices danger */
export function cautionMult(e: Entity): number {
  let m = 1;
  if (hasTrait(e, 'cautious')) m *= 1.35;
  if (hasTrait(e, 'attentive')) m *= 1.15;
  if (hasTrait(e, 'brave')) m *= 0.9;
  return m;
}

export function addSkillXp(e: Entity, role: string, base: number): { levelUp: boolean; skill: number } {
  if (!e.skills) e.skills = {};
  const prev = e.skills[role] || 0;
  const next = Math.min(100, prev + base * xpMult(e));
  e.skills[role] = next;
  return { levelUp: Math.floor(next / 10) > Math.floor(prev / 10), skill: next };
}

export function skillOf(e: Entity, role: string): number {
  return (e.skills && e.skills[role]) || 0;
}

export function skillLevel(skill: number): number {
  return Math.floor(skill / 10);
}

/** preference score used when handing out professions */
export function jobAffinity(e: Entity, role: string): number {
  const s = e.stats;
  if (!s) return 0;
  const tr = e.traits || [];
  let sc = ((e.skills && e.skills[role]) || 0) * 1.2;
  switch (role) {
    case 'builder':
      if (tr.includes('builder')) sc += 30;
      sc += (s.ind - 1) * 10;
      if (tr.includes('strong')) sc += 8;
      break;
    case 'miner':
      if (tr.includes('strong')) sc += 22;
      sc += (s.str - 1) * 16 + (s.end - 1) * 8;
      break;
    case 'woodcutter':
      if (tr.includes('strong')) sc += 18;
      sc += (s.str - 1) * 12 + (s.ind - 1) * 8;
      break;
    case 'farmer':
      sc += (s.ind - 1) * 10 + (s.att - 1) * 12;
      if (tr.includes('attentive')) sc += 12;
      break;
    case 'trader':
      if (tr.includes('merchant')) sc += 32;
      if (tr.includes('smart')) sc += 18;
      sc += (s.int - 1) * 14 + (s.soc - 1) * 10;
      break;
    case 'hunter':
      if (tr.includes('brave')) sc += 14;
      if (tr.includes('attentive')) sc += 10;
      sc += (s.agi - 1) * 14;
      break;
    case 'fisher':
      if (tr.includes('attentive')) sc += 14;
      sc += (s.att - 1) * 8;
      break;
    case 'explorer':
      if (tr.includes('fast')) sc += 14;
      if (tr.includes('brave')) sc += 10;
      sc += (s.spd - 1) * 12 + (s.end - 1) * 10;
      break;
    case 'miller':
    case 'baker':
      sc += (s.ind - 1) * 10;
      if (tr.includes('inventive')) sc += 10;
      break;
    case 'carpenter':
      if (tr.includes('inventive')) sc += 22;
      if (tr.includes('builder')) sc += 14;
      sc += (s.agi - 1) * 10;
      break;
    case 'smith':
      if (tr.includes('strong')) sc += 12;
      if (tr.includes('inventive')) sc += 18;
      sc += (s.str - 1) * 10;
      break;
    case 'smelter':
      if (tr.includes('strong')) sc += 12;
      sc += (s.end - 1) * 12;
      break;
    case 'sailor':
      sc += (s.end - 1) * 12 + (s.spd - 1) * 8;
      break;
    case 'healer':
      if (tr.includes('smart')) sc += 16;
      sc += (s.int - 1) * 12 + (s.soc - 1) * 10;
      break;
    case 'teacher':
      if (tr.includes('smart')) sc += 20;
      sc += (s.int - 1) * 14 + (s.lrn - 1) * 12 + (s.soc - 1) * 8;
      break;
    default:
      break;
  }
  if (tr.includes('sociable')) sc += role === 'trader' || role === 'teacher' || role === 'healer' ? 10 : 2;
  if (tr.includes('reserved')) sc += 2;
  if (tr.includes('lazy') && role !== 'sailor') sc -= 6;
  if (tr.includes('hardworking')) sc += 8;
  return sc;
}

export function lifeEvent(e: Entity, day: number, text: string): void {
  if (!e.life) e.life = [];
  e.life.push({ day, text });
  if (e.life.length > 16) e.life.splice(0, e.life.length - 16);
}

export function ageStageName(e: { age: number }): string {
  if (e.age < CHILD_AGE) return 'Ребёнок';
  if (e.age < TEEN_AGE) return 'Подросток';
  return 'Взрослый';
}

export function traitName(id: string): string {
  return TRAIT_BY_ID[id]?.name || id;
}
