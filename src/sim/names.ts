import { RACES, type RaceId } from '../core/constants';

const WORLD_NAMES = [
  'Эльдоран', 'Авалон', 'Титания', 'Аркадия', 'Вальгалла', 'Орион', 'Дракония', 'Аурелия',
  'Гелиос', 'Солярис', 'Эдем', 'Астрея', 'Ксандрия', 'Люминар', 'Террамор', 'Мистерия',
  'Нибелунг', 'Фантом', 'Небула', 'Альбион', 'Гиперион', 'Пандора', 'Терра Нова', 'Элизиум',
];

const SYL_A = [
  'Аль', 'Вал', 'Эль', 'Дра', 'Гор', 'Тан', 'Зар', 'Мор', 'Кор', 'Лин', 'Ним', 'Ор', 'Тир', 'Фал',
  'Хал', 'Эр', 'Бран', 'Вел', 'Грим', 'Дур', 'Каз', 'Лот', 'Мир', 'Нур', 'Пел', 'Ран', 'Сил', 'Тор',
  'Уль', 'Фен', 'Цир', 'Шан', 'Юр', 'Ярм', 'Кель', 'Аэл', 'Гвин', 'Ирис', 'Лор', 'Наэль',
];
const SYL_B = [
  'дор', 'тания', 'мар', 'гард', 'лон', 'андрия', 'ор', 'хейм', 'град', 'виль', 'нор', 'рия', 'тис',
  'фол', 'брук', 'стен', 'вал', 'мир', 'рат', 'дун', 'кар', 'ния', 'ол', 'ум', 'эль', 'ант', 'ион',
  'ур', 'гар', 'рик', 'он', 'ея',
];
const CITY_A = [
  'Альд', 'Бриз', 'Камне', 'Свето', 'Тихо', 'Воль', 'Злато', 'Серебро', 'Крово', 'Дуб', 'Темно',
  'Бело', 'Красно', 'Ветро', 'Огне', 'Солнце', 'Луно', 'Звездо', 'Железо', 'Камен', 'Лес', 'Речно',
  'Озер', 'Мор', 'Гром', 'Тен', 'Пепло', 'Снеж', 'Весн', 'Ясн',
];
const CITY_B = [
  'град', 'поль', 'холм', 'форт', 'хейм', 'брук', 'гард', 'дол', 'стен', 'вилль', 'тон', 'мир',
  'ров', 'ск', 'ный', 'ный край', 'ная', 'ный бор', 'ново', 'бург', 'фелл', 'хольм', 'рат', 'дон',
];

const RULERS: Record<RaceId, { m: string[]; f: string[] }> = {
  human: {
    m: ['Алдрик', 'Роланд', 'Годвин', 'Эдвин', 'Бертран', 'Кассиан', 'Магнус', 'Освальд', 'Ричард', 'Теодор', 'Артур', 'Люций'],
    f: ['Элеонора', 'Изольда', 'Марго', 'Алиенора', 'Беатриса', 'Гвиневра', 'Эвелина', 'Матильда', 'Аврора'],
  },
  elf: {
    m: ['Эларион', 'Сильван', 'Аэлион', 'Келебор', 'Турион', 'Финдар', 'Ольвен', 'Лириан', 'Талион', 'Эрендил'],
    f: ['Аэрин', 'Элария', 'Лиэль', 'Мириэль', 'Сильвана', 'Тинвиэль', 'Иллирия', 'Наэлли'],
  },
  dwarf: {
    m: ['Дурин', 'Барин', 'Громли', 'Мордин', 'Норин', 'Двалин', 'Трагнар', 'Халдор', 'Бруннар', 'Карди'],
    f: ['Хельга', 'Брунхильда', 'Дагни', 'Торгрид', 'Ингрид', 'Сигрун', 'Астрид'],
  },
  orc: {
    m: ['Громмар', 'Краг', 'Зугрук', 'Моргаш', 'Тхарг', 'Углук', 'Брутог', 'Назгат', 'Горгак', 'Скарг'],
    f: ['Грукза', 'Шазра', 'Морга', 'Угла', 'Крисса', 'Зарга', 'Тхора'],
  },
};

export function randWorldName(rng: () => number): string {
  return WORLD_NAMES[Math.floor(rng() * WORLD_NAMES.length)];
}

export function randCivName(rng: () => number, race: RaceId): string {
  const root = SYL_A[Math.floor(rng() * SYL_A.length)] + SYL_B[Math.floor(rng() * SYL_B.length)];
  const pref = rng() < 0.5 ? RACES[race].statePrefix.kingdom : RACES[race].statePrefix.lands;
  return `${pref} ${root}`;
}

export function randCityName(rng: () => number, race: RaceId): string {
  let name = '';
  if (rng() < 0.55) {
    name = SYL_A[Math.floor(rng() * SYL_A.length)] + SYL_B[Math.floor(rng() * SYL_B.length)];
  } else {
    name = CITY_A[Math.floor(rng() * CITY_A.length)] + CITY_B[Math.floor(rng() * CITY_B.length)];
  }
  void race;
  return name.replace(/\s+/g, ' ').trim();
}

export function randRuler(rng: () => number, race: RaceId): { name: string; title: string } {
  const r = RULERS[race];
  const def = RACES[race];
  const female = rng() < 0.35;
  const name = female ? r.f[Math.floor(rng() * r.f.length)] : r.m[Math.floor(rng() * r.m.length)];
  const title = def.titles[female ? 1 : 0];
  return { name, title };
}

const PERSON_SUFFIX = [
  'дор', 'рин', 'ли', 'ан', 'иэль', 'орн', 'ар', 'ия', 'ук', 'аг', 'ин', 'етта', 'ик', 'ус', 'аш', 'иль',
];

/** personal name for an ordinary resident */
export function randPersonName(rng: () => number, race: RaceId): string {
  const r = RULERS[race];
  const pool = rng() < 0.5 ? r.m : r.f;
  const base = pool[Math.floor(rng() * pool.length)];
  if (rng() < 0.45) {
    const suf = PERSON_SUFFIX[Math.floor(rng() * PERSON_SUFFIX.length)];
    return base.slice(0, Math.max(3, base.length - 2)) + suf;
  }
  return base;
}
