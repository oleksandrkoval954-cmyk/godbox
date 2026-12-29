import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  BIOME_INFO, RACE_CSS, SPECIES, SPECIES_ORDER, fmtNum, type QualityId, type WaterQualityId,
} from '../core/constants';
import { randomSeed } from '../engine/GameEngine';
import {
  SLOT_COUNT, deleteSlot, downloadSave, getSlots, hasAutosave, importSave, loadAutosave,
  loadFromSlot, saveToSlot, type SaveMeta,
} from '../save/SaveSystem';
import { engine, useSnapshot, type ModalId } from './store';
import { Icon } from './Icons';

interface ModalProps {
  onClose: () => void;
  onOpen: (m: Exclude<ModalId, null>) => void;
}

function Shell({ title, icon, subtitle, wide, onClose, children }: {
  title: string; icon: string; subtitle?: string; wide?: boolean; onClose: () => void; children: ReactNode;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className={`modal glass ${wide ? 'wide' : ''}`} onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <span className="modal-ico"><Icon name={icon} size={20} /></span>
          <div className="modal-titles">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="modal-close" onClick={onClose} title="Закрыть (Esc)">
            <Icon name="close" size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// ============================================================
// NEW WORLD
// ============================================================
function NewWorldModal({ onClose }: ModalProps) {
  const [seed, setSeed] = useState(() => randomSeed());
  const [name, setName] = useState('');
  const [land, setLand] = useState(0.5);
  const [temp, setTemp] = useState(0);
  const [rain, setRain] = useState(0);
  const [populate, setPopulate] = useState(true);
  const [busy, setBusy] = useState(false);

  const create = () => {
    if (busy) return;
    setBusy(true);
    // let the button state paint before the synchronous world generation
    window.setTimeout(() => {
      engine.newWorld({
        seed: seed.trim() || randomSeed(),
        name: name.trim(),
        landAmount: land,
        globalTemp: temp,
        rainfall: rain,
        populate,
      });
      onClose();
    }, 30);
  };

  return (
    <Shell title="Новый мир" icon="shuffle" subtitle="Задайте семя и природные условия — мир будет создан заново" onClose={onClose}>
      <div className="form-row">
        <label className="form-label" htmlFor="nw-seed">Семя мира</label>
        <div className="seed-row">
          <input
            id="nw-seed"
            className="input mono"
            value={seed}
            maxLength={24}
            spellCheck={false}
            onChange={(e) => setSeed(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') create(); }}
            placeholder="например, aurora"
          />
          <button className="btn ghost" onClick={() => setSeed(randomSeed())} title="Случайное семя">
            <Icon name="shuffle" size={15} /> Случайное
          </button>
        </div>
        <span className="form-hint">Одинаковое семя и параметры всегда дают одинаковый мир.</span>
      </div>

      <div className="form-row">
        <label className="form-label" htmlFor="nw-name">Название мира <small>необязательно</small></label>
        <input
          id="nw-name"
          className="input"
          value={name}
          maxLength={28}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') create(); }}
          placeholder="Безымянный — придумается автоматически"
        />
      </div>

      <div className="form-grid">
        <div className="form-row">
          <div className="ctl-row">
            <label className="form-label" htmlFor="nw-land">Площадь суши</label>
            <span className="ctl-value">{Math.round(land * 100)}%</span>
          </div>
          <input id="nw-land" className="slider" type="range" min={0.3} max={0.7} step={0.02} value={land} onChange={(e) => setLand(Number(e.target.value))} />
        </div>
        <div className="form-row">
          <div className="ctl-row">
            <label className="form-label" htmlFor="nw-temp">Глобальная температура</label>
            <span className="ctl-value">{temp > 0 ? '+' : ''}{temp}°C</span>
          </div>
          <input id="nw-temp" className="slider" type="range" min={-15} max={15} step={1} value={temp} onChange={(e) => setTemp(Number(e.target.value))} />
        </div>
        <div className="form-row">
          <div className="ctl-row">
            <label className="form-label" htmlFor="nw-rain">Осадки</label>
            <span className="ctl-value">{rain > 0 ? '+' : ''}{Math.round(rain * 100)}%</span>
          </div>
          <input id="nw-rain" className="slider" type="range" min={-0.3} max={0.4} step={0.02} value={rain} onChange={(e) => setRain(Number(e.target.value))} />
        </div>
      </div>

      <button className={`toggle-row ${populate ? 'on' : ''}`} onClick={() => setPopulate(!populate)} type="button">
        <span className="toggle">
          <i />
        </span>
        <span className="toggle-text">
          <b>Заселить мир</b>
          <small>Основать первые государства четырёх рас и расселить животных</small>
        </span>
      </button>

      <div className="modal-actions">
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn gold" onClick={create} disabled={busy}>
          <Icon name="world" size={16} /> {busy ? 'Создаём…' : 'Создать мир'}
        </button>
      </div>
    </Shell>
  );
}

// ============================================================
// SAVES
// ============================================================
function fmtDate(ts: number): string {
  try {
    return new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function SavesModal({ onClose }: ModalProps) {
  const [slots, setSlots] = useState<Array<SaveMeta | null>>(() => getSlots());
  const [auto, setAuto] = useState(() => hasAutosave());
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refresh = () => {
    setSlots(getSlots());
    setAuto(hasAutosave());
  };

  const doSave = (slot: number) => {
    const r = saveToSlot(engine, slot);
    engine.toast(r.msg, r.ok ? 'success' : 'danger');
    refresh();
  };
  const doLoad = (slot: number) => {
    const r = loadFromSlot(engine, slot);
    engine.toast(r.msg, r.ok ? 'success' : 'danger');
    if (r.ok) onClose();
  };
  const doDelete = (slot: number) => {
    deleteSlot(slot);
    engine.toast(`Слот ${slot + 1} очищен`, 'info');
    refresh();
  };
  const doLoadAuto = () => {
    const r = loadAutosave(engine);
    engine.toast(r.msg, r.ok ? 'success' : 'danger');
    if (r.ok) onClose();
  };
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    f.text().then((text) => {
      const r = importSave(engine, text);
      engine.toast(r.msg, r.ok ? 'success' : 'danger');
      if (r.ok) onClose();
    }).catch(() => engine.toast('Не удалось прочитать файл', 'danger'));
  };

  return (
    <Shell title="Сохранения" icon="save" subtitle="Слоты хранятся в памяти браузера. Автосохранение — каждые 45 секунд." onClose={onClose}>
      <div className="slots">
        {Array.from({ length: SLOT_COUNT }, (_, i) => i).map((slot) => {
          const m = slots[slot];
          return (
            <div className={`slot ${m ? 'filled' : ''}`} key={slot}>
              <div className="slot-num">{slot + 1}</div>
              <div className="slot-info">
                {m ? (
                  <>
                    <div className="slot-name">{m.name || 'Безымянный мир'}</div>
                    <div className="slot-meta">
                      семя {m.seed} · день {m.day + 1} · {fmtNum(m.pop)} чел. · {m.cities} гор.
                    </div>
                    <div className="slot-date">{fmtDate(m.savedAt)}</div>
                  </>
                ) : (
                  <>
                    <div className="slot-name empty">Пустой слот</div>
                    <div className="slot-meta">Нажмите «Сохранить», чтобы записать текущий мир</div>
                  </>
                )}
              </div>
              <div className="slot-actions">
                <button className="btn small gold" onClick={() => doSave(slot)} title={m ? 'Перезаписать слот' : 'Сохранить в слот'}>
                  <Icon name="save" size={13} /> {m ? 'Перезаписать' : 'Сохранить'}
                </button>
                {m && (
                  <>
                    <button className="btn small" onClick={() => doLoad(slot)} title="Загрузить мир из слота">
                      <Icon name="upload" size={13} /> Загрузить
                    </button>
                    <button className="btn small danger icon-only" onClick={() => doDelete(slot)} title="Удалить сохранение">
                      <Icon name="trash" size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="saves-foot">
        <div className="auto-save-box">
          <span className="asb-title"><Icon name="clock" size={14} /> Автосохранение</span>
          {auto ? (
            <button className="btn small" onClick={doLoadAuto}>
              <Icon name="upload" size={13} /> Загрузить последнее
            </button>
          ) : (
            <span className="asb-empty">ещё не создано</span>
          )}
        </div>
        <div className="file-actions">
          <button className="btn small" onClick={() => { downloadSave(engine); engine.toast('Файл сохранения скачан', 'success'); }} title="Скачать текущий мир в файл">
            <Icon name="download" size={13} /> Скачать файл
          </button>
          <button className="btn small" onClick={() => fileRef.current?.click()} title="Загрузить мир из файла">
            <Icon name="upload" size={13} /> Импорт из файла
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={onFile} />
        </div>
      </div>
    </Shell>
  );
}

// ============================================================
// SETTINGS
// ============================================================
const QUALITY_OPTIONS: { id: QualityId; name: string; desc: string; icon: string }[] = [
  { id: 'low', name: 'Низкое', desc: 'Без теней, свечения и половины частиц. Для слабых устройств.', icon: 'leaf' },
  { id: 'medium', name: 'Среднее', desc: 'Тени, повышенное разрешение, больше растительности и животных.', icon: 'star' },
  { id: 'high', name: 'Высокое', desc: 'Мягкие тени, свечение, максимум деревьев, существ и эффектов.', icon: 'crown' },
];

const WATER_QUALITY_OPTIONS: { id: WaterQualityId; name: string; desc: string }[] = [
  { id: 'low', name: 'Низкое', desc: 'Лёгкие волны, отражения неба, луны и огней' },
  { id: 'medium', name: 'Среднее', desc: 'Больше слоёв ряби, дождевые круги, блики' },
  { id: 'high', name: 'Высокое', desc: 'Отражения берегов и построек, детальная пена' },
  { id: 'ultra', name: 'Ультра', desc: 'Максимум деталей поверхности и чёткие отражения' },
];

function SettingsModal({ onClose }: ModalProps) {
  const s = useSnapshot();
  return (
    <Shell title="Настройки" icon="settings" subtitle="Качество графики и производительность" onClose={onClose}>
      <div className="quality-list">
        {QUALITY_OPTIONS.map((q) => (
          <button
            key={q.id}
            className={`quality-card ${s.quality === q.id ? 'active' : ''}`}
            onClick={() => { engine.setQuality(q.id); engine.toast(`Качество графики: ${q.name.toLowerCase()}`, 'info'); }}
          >
            <span className="qc-ico"><Icon name={q.icon} size={18} /></span>
            <span className="qc-text">
              <b>{q.name}</b>
              <small>{q.desc}</small>
            </span>
            <span className="qc-radio"><i /></span>
          </button>
        ))}
      </div>
      <div className="water-q-block">
        <div className="water-q-title">
          <span><Icon name="water" size={14} /> Качество воды</span>
          <small>{WATER_QUALITY_OPTIONS.find((o) => o.id === s.waterQuality)?.desc}</small>
        </div>
        <div className="water-q-row">
          {WATER_QUALITY_OPTIONS.map((o) => (
            <button
              key={o.id}
              className={`water-q-btn ${s.waterQuality === o.id ? 'active' : ''}`}
              onClick={() => { engine.setWaterQuality(o.id); engine.toast(`Качество воды: ${o.name.toLowerCase()}`, 'info'); }}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-info">
        <div><span>Кадров в секунду</span><b>{s.fps} FPS</b></div>
        <div><span>Скорость симуляции</span><b>{s.paused ? 'пауза' : `×${s.speed}`}</b></div>
        <div><span>Сущностей в мире</span><b>{fmtNum(s.stats.pop + s.stats.animals)}</b></div>
        <div><span>Растений</span><b>{fmtNum(s.stats.trees)}</b></div>
      </div>
      <p className="settings-note">
        Если игра работает медленно, переключите качество на «Среднее» или «Низкое». Настройка сохраняется между запусками.
      </p>
    </Shell>
  );
}

// ============================================================
// WORLD INFO
// ============================================================
function InfoModal({ onClose, onOpen }: ModalProps) {
  const s = useSnapshot();
  const st = s.stats;
  const topBiomes = st.biomes.filter((b) => b.pct >= 0.4);
  return (
    <Shell title="О мире" icon="info" subtitle={`«${s.worldName}» · семя ${s.seed}`} wide onClose={onClose}>
      <div className="info-grid">
        <div className="info-card">
          <span className="ic-ico gold"><Icon name="users" size={17} /></span>
          <b>{fmtNum(st.pop)}</b>
          <small>Население</small>
        </div>
        <div className="info-card">
          <span className="ic-ico blue"><Icon name="crown" size={17} /></span>
          <b>{st.civs}</b>
          <small>Государства</small>
        </div>
        <div className="info-card">
          <span className="ic-ico green"><Icon name="users2" size={17} /></span>
          <b>{st.cities}</b>
          <small>Города</small>
        </div>
        <div className="info-card">
          <span className="ic-ico orange"><Icon name="paw" size={17} /></span>
          <b>{fmtNum(st.animals)}</b>
          <small>Животные</small>
        </div>
        <div className="info-card">
          <span className="ic-ico teal"><Icon name="tree" size={17} /></span>
          <b>{fmtNum(st.trees)}</b>
          <small>Деревья</small>
        </div>
        <div className="info-card">
          <span className="ic-ico violet"><Icon name="world" size={17} /></span>
          <b>{Math.round(st.landPct)}%</b>
          <small>Суша</small>
        </div>
      </div>

      <div className="info-columns">
        <div>
          <div className="section-title"><span>Хронология</span></div>
          <div className="kv-list">
            <div><span>Эра</span><b>Год {s.year}, день {s.day + 1}</b></div>
            <div><span>Время суток</span><b>{Math.floor(s.hour) % 24}:{String(Math.floor((s.hour % 1) * 60)).padStart(2, '0')}</b></div>
            <div><span>Погода</span><b>{s.counts.storms ? 'грозы' : s.hour > 6 && s.hour < 20 ? 'ясно' : 'ночь'}</b></div>
            <div><span>Вулканы</span><b>{s.counts.volcanoes}</b></div>
            <div><span>Пожары</span><b>{s.counts.fires}</b></div>
            <div><span>Событий в летописи</span><b>{s.events.length ? `${s.events.length}+` : 0}</b></div>
          </div>
          <div className="section-title"><span>Обитатели</span></div>
          <div className="kv-list">
            {SPECIES_ORDER.map((sp) => {
              const row = st.species.find((x) => x.species === sp);
              return (
                <div key={sp}>
                  <span><i className="kv-dot" style={{ background: RACE_CSS[sp] }} />{SPECIES[sp].plural}</span>
                  <b>{fmtNum(row?.count || 0)}</b>
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <div className="section-title"><span>Природные зоны</span></div>
          <div className="kv-list">
            {topBiomes.map((b) => (
              <div key={b.biome}>
                <span><i className="kv-dot" style={{ background: b.color }} />{BIOME_INFO[b.biome].name}</span>
                <b>{b.pct < 1 ? b.pct.toFixed(1) : Math.round(b.pct)}%</b>
              </div>
            ))}
          </div>
          <div className="section-title"><span>Государства</span></div>
          {st.civs === 0 && <p className="info-empty">В мире пока нет государств.</p>}
          <div className="kv-list">
            {s.civs.filter((c) => c.alive).sort((a, b) => b.pop - a.pop).map((c) => (
              <div key={c.id}>
                <span><i className="kv-dot" style={{ background: c.color }} />{c.name}</span>
                <b>{fmtNum(c.pop)} · {c.cities.length} гор.</b>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="modal-actions">
        <button className="btn ghost" onClick={onClose}>Закрыть</button>
        <button className="btn gold" onClick={() => onOpen('new')}>
          <Icon name="shuffle" size={15} /> Создать новый мир
        </button>
      </div>
    </Shell>
  );
}

// ============================================================
// HELP
// ============================================================
function HelpModal({ onClose }: ModalProps) {
  return (
    <Shell title="Управление" icon="help" subtitle="Камера, инструменты и горячие клавиши" wide onClose={onClose}>
      <div className="help-grid">
        <div className="help-card">
          <h3><Icon name="camera" size={16} /> Камера</h3>
          <ul>
            <li><span className="key">ЛКМ</span> — применить выбранный инструмент</li>
            <li><span className="key">ПКМ</span> / <span className="key">СКМ</span> + перетаскивание — двигать камеру</li>
            <li><span className="key">Колесо</span> — приближение и отдаление</li>
            <li><span className="key">W</span><span className="key">A</span><span className="key">S</span><span className="key">D</span> или стрелки — двигать камеру</li>
            <li><span className="key">R</span> — сбросить камеру</li>
            <li>Касания: один палец — инструмент или панорама, два пальца — зум и перемещение</li>
          </ul>
        </div>
        <div className="help-card">
          <h3><Icon name="leaf" size={16} /> Инструменты</h3>
          <ul>
            <li>Инструменты с пометкой «кисть» действуют, пока вы удерживаете кнопку мыши</li>
            <li><span className="key">Shift</span> + перетаскивание кистью — обработка прямоугольной области</li>
            <li>Точечные инструменты (молния, метеорит, расы, звери) срабатывают по клику</li>
            <li>Размер и форма кисти, сила воздействия настраиваются слева</li>
            <li>Миникарта внизу слева: клик или перетаскивание переносит камеру</li>
          </ul>
        </div>
        <div className="help-card">
          <h3><Icon name="clock" size={16} /> Время</h3>
          <ul>
            <li><span className="key">Пробел</span> — пауза</li>
            <li><span className="key">1</span><span className="key">2</span><span className="key">3</span><span className="key">4</span> — скорость ×1, ×2, ×4, ×8</li>
            <li><span className="key">+</span> / <span className="key">−</span> — шаг скорости</li>
            <li><span className="key">[</span> / <span className="key">]</span> — размер кисти</li>
            <li><span className="key">V</span> — осмотр, <span className="key">Esc</span> — снять инструмент</li>
          </ul>
        </div>
        <div className="help-card">
          <h3><Icon name="eye" size={16} /> Режимы</h3>
          <ul>
            <li><b>Бог</b> — вы управляете стихиями, расами и погодой</li>
            <li><b>Наблюдение</b> — можно только смотреть, выбирать и изучать мир</li>
            <li>Осмотр: клик по существу, городу или земле покажет сведения справа</li>
            <li>Царства развиваются сами: строят города, торгуют, воюют и заключают союзы</li>
            <li>Мир автосохраняется каждые 45 секунд и доступен в «Сохранениях»</li>
          </ul>
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn gold" onClick={onClose}>Понятно</button>
      </div>
    </Shell>
  );
}

export function Modals({ modal, onClose, onOpen }: { modal: ModalId; onClose: () => void; onOpen: (m: Exclude<ModalId, null>) => void }) {
  if (!modal) return null;
  if (modal === 'new') return <NewWorldModal onClose={onClose} onOpen={onOpen} />;
  if (modal === 'saves') return <SavesModal onClose={onClose} onOpen={onOpen} />;
  if (modal === 'settings') return <SettingsModal onClose={onClose} onOpen={onOpen} />;
  if (modal === 'info') return <InfoModal onClose={onClose} onOpen={onOpen} />;
  return <HelpModal onClose={onClose} onOpen={onOpen} />;
}
