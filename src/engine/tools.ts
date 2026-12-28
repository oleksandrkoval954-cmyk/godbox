import type { ToolCategory, ToolDef } from '../core/types';

export const CATEGORY_NAMES: Record<ToolCategory, string> = {
  nature: 'Природа',
  animals: 'Животные',
  races: 'Расы',
  weather: 'Погода',
  forces: 'Силы',
  world: 'Мир',
};

export const CATEGORY_ORDER: ToolCategory[] = ['nature', 'animals', 'races', 'weather', 'forces', 'world'];

export const TOOL_DEFS: ToolDef[] = [
  {
    id: 'inspect', cats: [], name: 'Осмотр', icon: 'inspect',
    desc: 'Выбирайте существ, города и государства. Клик по земле покажет сведения о клетке.',
  },
  // ---- nature ----
  { id: 'raise', cats: ['nature'], name: 'Поднять землю', icon: 'up', brush: true, desc: 'Поднимает сушу из воды и океана, создавая новые острова и материки.' },
  { id: 'lower', cats: ['nature'], name: 'Опустить землю', icon: 'down', brush: true, desc: 'Опускает почву. Затопленные участки превращаются в океан.' },
  { id: 'water', cats: ['nature'], name: 'Вода', icon: 'water', brush: true, desc: 'Заливает территорию водой: реки, озёра, проливы.' },
  { id: 'sand', cats: ['nature'], name: 'Песок', icon: 'sand', brush: true, desc: 'Превращает почву в песчаные пляжи и пустынные участки.' },
  { id: 'grass', cats: ['nature'], name: 'Плодородная почва', icon: 'grass', brush: true, desc: 'Возвращает земле плодородие: луга вместо пепла, лавы и пустыни.' },
  { id: 'hills', cats: ['nature'], name: 'Холмы', icon: 'hills', brush: true, desc: 'Поднимает плавные холмы и предгорья.' },
  { id: 'mountains', cats: ['nature'], name: 'Горы', icon: 'mountain', brush: true, desc: 'Вздымает высокие горные хребты со снежными вершинами.' },
  { id: 'forest', cats: ['nature'], name: 'Лес', icon: 'tree', brush: true, desc: 'Выращивает густые леса и меняет биом на лесной.' },
  { id: 'plants', cats: ['nature'], name: 'Растительность', icon: 'flower', brush: true, desc: 'Расселяет цветы и кустарники, оживляя землю.' },
  { id: 'lava', cats: ['nature'], name: 'Лава', icon: 'lava', brush: true, desc: 'Изливает раскалённую лаву, сжигающую всё на пути.', accent: '#ff7a2a' },
  // ---- animals ----
  { id: 'wolf', cats: ['animals'], name: 'Волк', icon: 'wolf', click: true, cooldown: 0.12, desc: 'Хищник. Охотится на оленей, кроликов и овец.' },
  { id: 'bear', cats: ['animals'], name: 'Медведь', icon: 'bear', click: true, cooldown: 0.15, desc: 'Крупный хищник лесов и гор. Опасен для оленей и кроликов.' },
  { id: 'deer', cats: ['animals'], name: 'Олень', icon: 'deer', click: true, cooldown: 0.12, desc: 'Мирное травоядное. Держится лесов и лугов, убегает от хищников.' },
  { id: 'rabbit', cats: ['animals'], name: 'Кролик', icon: 'rabbit', click: true, cooldown: 0.1, desc: 'Быстро размножается на лугах и в лесах.' },
  { id: 'horse', cats: ['animals'], name: 'Лошадь', icon: 'horse', click: true, cooldown: 0.14, desc: 'Быстрое стадное животное открытых равнин.' },
  { id: 'sheep', cats: ['animals'], name: 'Овца', icon: 'sheep', click: true, cooldown: 0.12, desc: 'Мирное стадное животное лугов и предгорий.' },
  // ---- races ----
  { id: 'human', cats: ['races'], name: 'Люди', icon: 'human', click: true, cooldown: 0.5, desc: 'Универсальный народ. Призывает странников: они собираются в группы, сами ищут место, добывают дерево и камень и строят первую ратушу.', accent: '#3e8ef7' },
  { id: 'elf', cats: ['races'], name: 'Эльфы', icon: 'elf', click: true, cooldown: 0.5, desc: 'Лесной народ. Странники селятся у лесов, строят деревянные дома и берегут природу.', accent: '#2fa867' },
  { id: 'dwarf', cats: ['races'], name: 'Гномы', icon: 'dwarf', click: true, cooldown: 0.5, desc: 'Горный народ. Странники ищут горы и руду, славятся каменным зодчеством и шахтами.', accent: '#f5a524' },
  { id: 'orc', cats: ['races'], name: 'Орки', icon: 'orc', click: true, cooldown: 0.5, desc: 'Суровые воители. Странники строят крепкие дома, быстро размножаются и часто воюют.', accent: '#e5484d' },
  // ---- weather ----
  { id: 'rain', cats: ['weather'], name: 'Дождь', icon: 'rain', brush: true, desc: 'Проливной дождь: увлажняет землю, тушит пожары, питает растения.' },
  { id: 'snow', cats: ['weather'], name: 'Снег', icon: 'snow', brush: true, desc: 'Снегопад: укрывает землю снегом и понижает температуру.' },
  { id: 'storm', cats: ['weather'], name: 'Гроза', icon: 'storm', brush: true, desc: 'Тяжёлые тучи, ливень и автоматические удары молний.', accent: '#9bd7ff' },
  { id: 'fog', cats: ['weather'], name: 'Туман', icon: 'fog', brush: true, desc: 'Стелит густой туман над землёй.' },
  { id: 'wind', cats: ['weather'], name: 'Ветер', icon: 'wind', brush: true, desc: 'Проведите по карте — ветер разгонится в направлении движения. Влияет на облака, дождь и деревья.' },
  // ---- forces ----
  { id: 'lightning', cats: ['weather', 'forces'], name: 'Молния', icon: 'lightning', click: true, cooldown: 0.18, desc: 'Удар молнии: поджигает лес, испепеляет существ, бьёт по поселениям.', accent: '#9bd7ff' },
  { id: 'fire', cats: ['forces'], name: 'Огонь', icon: 'fire', brush: true, desc: 'Поджигает леса и постройки. Огонь распространяется и выгорает дотла.', accent: '#ff7a2a' },
  { id: 'meteor', cats: ['forces'], name: 'Метеорит', icon: 'meteor', click: true, cooldown: 0.6, desc: 'Обрушивает с неба пылающий метеорит: кратер, лава, пожары и разрушения.', accent: '#ffb066' },
  { id: 'volcano', cats: ['forces'], name: 'Вулкан', icon: 'volcano', click: true, cooldown: 0.9, desc: 'Пробуждает вулкан: конус пепла, потоки лавы и долгие извержения.', accent: '#ff7a2a' },
  { id: 'earthquake', cats: ['forces'], name: 'Землетрясение', icon: 'earthquake', click: true, cooldown: 1.2, desc: 'Сотрясает землю в большом радиусе: трещины, разрушенные здания, паника.', accent: '#d9b38c' },
  { id: 'bless', cats: ['forces'], name: 'Благословение', icon: 'bless', brush: true, desc: 'Исцеляет землю: остужает лаву, изгоняет пепел, возвращает плодородие и цветы.', accent: '#f6c453' },
  // ---- world ----
  { id: 'temp', cats: ['world'], name: 'Температура', icon: 'temp', panel: true, brush: true, desc: 'Нагревайте или охлаждайте выбранную область. Влияет на биомы, снег и урожай.', accent: '#ff8a5c' },
  { id: 'time', cats: ['world'], name: 'Время суток', icon: 'clock', panel: true, desc: 'Управляйте временем суток: рассвет, полдень, закат, ночь.' },
  { id: 'speed', cats: ['world'], name: 'Скорость времени', icon: 'speed', panel: true, desc: 'Пауза и ускорение течения времени мира.' },
  { id: 'climate', cats: ['world'], name: 'Климат', icon: 'climate', panel: true, desc: 'Глобальная температура, количество осадков и ветер.' },
];

export const TOOL_MAP: Record<string, ToolDef> = {};
for (const t of TOOL_DEFS) TOOL_MAP[t.id] = t;

export function toolsByCategory(cat: ToolCategory): ToolDef[] {
  return TOOL_DEFS.filter((t) => t.cats.includes(cat));
}
