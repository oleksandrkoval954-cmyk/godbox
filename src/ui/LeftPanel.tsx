import type { CSSProperties } from 'react';
import { CATEGORY_NAMES, CATEGORY_ORDER, TOOL_MAP, toolsByCategory } from '../engine/tools';
import type { ToolCategory, ToolDef } from '../core/types';
import { engine, useSnapshot } from './store';
import { Icon } from './Icons';

const CAT_ICONS: Record<ToolCategory, string> = {
  nature: 'leaf',
  animals: 'paw',
  races: 'users',
  weather: 'rain',
  forces: 'lightning',
  world: 'climate',
};

const TIME_PRESETS: { label: string; t: number; icon: string }[] = [
  { label: 'Рассвет', t: 0.265, icon: 'star' },
  { label: 'Полдень', t: 0.5, icon: 'circle' },
  { label: 'Закат', t: 0.74, icon: 'star' },
  { label: 'Ночь', t: 0.0, icon: 'eye' },
];

function BrushControls({ tool }: { tool: ToolDef }) {
  const s = useSnapshot();
  const isWind = tool.id === 'wind';
  return (
    <div className="ctl-group">
      <div className="ctl-row">
        <span className="ctl-label">Размер кисти</span>
        <span className="ctl-value">{s.brushSize}</span>
      </div>
      <input
        className="slider"
        type="range"
        min={1}
        max={10}
        step={1}
        value={s.brushSize}
        onChange={(e) => engine.setBrushSize(Number(e.target.value))}
        aria-label="Размер кисти"
      />
      {tool.brush && (
        <>
          <div className="ctl-row">
            <span className="ctl-label">Сила воздействия</span>
            <span className="ctl-value">{Math.round(s.strength * 100)}%</span>
          </div>
          <input
            className="slider"
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={s.strength}
            onChange={(e) => engine.setStrength(Number(e.target.value))}
            aria-label="Сила воздействия"
          />
        </>
      )}
      {!tool.click && !isWind && (
        <>
          <div className="ctl-row">
            <span className="ctl-label">Форма кисти</span>
            <div className="seg">
              <button
                className={s.brushShape === 'circle' ? 'active' : ''}
                onClick={() => engine.setBrushShape('circle')}
                title="Круглая кисть"
              >
                <Icon name="circle" size={15} />
              </button>
              <button
                className={s.brushShape === 'square' ? 'active' : ''}
                onClick={() => engine.setBrushShape('square')}
                title="Квадратная кисть"
              >
                <Icon name="square" size={15} />
              </button>
            </div>
          </div>
          <div className="hint-line">
            <span className="key">Shift</span> + перетаскивание — обработка прямоугольной области
          </div>
        </>
      )}
      {tool.click && (
        <div className="hint-line">
          Клик по карте — применить силу. Удерживайте кнопку, чтобы повторять.
        </div>
      )}
      {isWind && (
        <div className="hint-line">
          Проведите по карте — ветер разгонится в направлении движения.
        </div>
      )}
    </div>
  );
}

function WorldControls({ tool }: { tool: ToolDef }) {
  const s = useSnapshot();
  if (tool.id === 'temp') {
    return (
      <div className="ctl-group">
        <div className="ctl-label">Режим температуры</div>
        <div className="seg seg-wide">
          <button className={s.tempMode === 1 ? 'active warm' : ''} onClick={() => engine.setTempMode(1)}>
            <Icon name="fire" size={15} /> Нагреть
          </button>
          <button className={s.tempMode === -1 ? 'active cool' : ''} onClick={() => engine.setTempMode(-1)}>
            <Icon name="snow" size={15} /> Охладить
          </button>
        </div>
        <div className="hint-line">
          Зажмите ЛКМ на карте, чтобы изменить температуру области: тёплые земли цветут, холодные покрываются снегом.
        </div>
      </div>
    );
  }
  if (tool.id === 'time') {
    const t = s.timeOfDay;
    return (
      <div className="ctl-group">
        <div className="ctl-row">
          <span className="ctl-label">Время суток</span>
          <span className="ctl-value">{Math.floor(s.hour) % 24}:{String(Math.floor((s.hour % 1) * 60)).padStart(2, '0')}</span>
        </div>
        <input
          className="slider"
          type="range"
          min={0}
          max={1}
          step={0.005}
          value={t}
          onChange={(e) => engine.setTimeOfDay(Number(e.target.value))}
          aria-label="Время суток"
        />
        <div className="time-presets">
          {TIME_PRESETS.map((p) => (
            <button key={p.label} onClick={() => engine.setTimeOfDay(p.t)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="hint-line">Свет, тени, вода и небо меняются вместе со временем суток.</div>
      </div>
    );
  }
  if (tool.id === 'speed') {
    return (
      <div className="ctl-group">
        <div className="ctl-label">Течение времени</div>
        <div className="speed-grid">
          <button className={`sp-btn ${s.paused ? 'active' : ''}`} onClick={() => engine.setPaused(true)}>
            <Icon name="pause" size={15} /> Пауза
          </button>
          <button className={`sp-btn ${!s.paused ? 'active' : ''}`} onClick={() => engine.setPaused(false)}>
            <Icon name="play" size={15} /> Идёт
          </button>
          {[1, 2, 4, 8].map((v) => (
            <button
              key={v}
              className={`sp-btn ${!s.paused && s.speed === v ? 'active' : ''}`}
              onClick={() => engine.setSpeed(v)}
            >
              ×{v}
            </button>
          ))}
        </div>
        <div className="hint-line">
          Скорость симуляции: {s.paused ? 'пауза' : `×${s.speed}`}. Горячие клавиши: Пробел, 1–4.
        </div>
      </div>
    );
  }
  if (tool.id === 'climate') {
    const dirDeg = Math.round(((s.windDir * 180) / Math.PI + 360) % 360);
    const dirs = ['В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ', 'С', 'СВ'];
    const dirName = dirs[Math.round(dirDeg / 45) % 8];
    return (
      <div className="ctl-group">
        <div className="ctl-row">
          <span className="ctl-label">Глобальная температура</span>
          <span className="ctl-value">{s.globalTemp > 0 ? '+' : ''}{s.globalTemp}°C</span>
        </div>
        <input
          className="slider"
          type="range"
          min={-25}
          max={25}
          step={1}
          value={s.globalTemp}
          onChange={(e) => engine.setGlobalTemp(Number(e.target.value))}
          aria-label="Глобальная температура"
        />
        <div className="ctl-row">
          <span className="ctl-label">Осадки</span>
          <span className="ctl-value">{s.rainfall > 0 ? '+' : ''}{Math.round(s.rainfall * 100)}%</span>
        </div>
        <input
          className="slider"
          type="range"
          min={-0.4}
          max={0.5}
          step={0.02}
          value={s.rainfall}
          onChange={(e) => engine.setRainfall(Number(e.target.value))}
          aria-label="Осадки"
        />
        <div className="ctl-row">
          <span className="ctl-label">Ветер</span>
          <span className="ctl-value">
            <span
              className="wind-arrow"
              style={{ transform: `rotate(${dirDeg}deg)` }}
            >
              <Icon name="up" size={12} />
            </span>
            {dirName} · {s.windStrength.toFixed(1)}
          </span>
        </div>
        <input
          className="slider"
          type="range"
          min={0}
          max={6.283}
          step={0.05}
          value={((s.windDir % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)}
          onChange={(e) => engine.setWind(Number(e.target.value), s.windStrength)}
          aria-label="Направление ветра"
        />
        <input
          className="slider"
          type="range"
          min={0}
          max={2.6}
          step={0.1}
          value={s.windStrength}
          onChange={(e) => engine.setWind(s.windDir, Number(e.target.value))}
          aria-label="Сила ветра"
        />
        <div className="hint-line">Климат меняет биомы по всему миру: жара расширяет пустыни, холод — снега.</div>
      </div>
    );
  }
  return null;
}

function ToolDetail() {
  const s = useSnapshot();
  const tool = TOOL_MAP[s.tool] || TOOL_MAP['inspect'];
  const style = tool.accent ? ({ '--tool-accent': tool.accent } as CSSProperties) : undefined;
  return (
    <div className="tool-detail" style={style}>
      <div className="td-head">
        <span className="td-icon"><Icon name={tool.icon} size={22} /></span>
        <div className="td-titles">
          <span className="td-name">{tool.name}</span>
          <span className="td-kind">
            {tool.id === 'inspect' ? 'режим осмотра' : tool.brush ? 'кисть · удерживайте ЛКМ' : 'точечное применение'}
          </span>
        </div>
      </div>
      <p className="td-desc">{tool.desc}</p>
      {tool.panel && <WorldControls tool={tool} />}
      {tool.brush && <BrushControls tool={tool} />}
      {tool.id === 'inspect' && (
        <div className="hint-line">
          Кликните по существу, городу или земле, чтобы открыть сведения справа. ПКМ или СКМ — перемещение камеры.
        </div>
      )}
    </div>
  );
}

export function LeftPanel() {
  const s = useSnapshot();
  const tools = toolsByCategory(s.category);
  return (
    <aside className="left-panel glass">
      <div className="panel-head">
        <span className="panel-title">Силы творца</span>
        <span className={`mode-badge ${s.mode}`}>
          <Icon name={s.mode === 'god' ? 'bless' : 'eye'} size={12} />
          {s.mode === 'god' ? 'Бог' : 'Наблюдатель'}
        </span>
      </div>

      <button
        className={`inspect-btn ${s.tool === 'inspect' ? 'active' : ''}`}
        onClick={() => engine.setTool('inspect')}
        title="Осмотр (V)"
      >
        <span className="ib-icon"><Icon name="inspect" size={19} /></span>
        <span className="ib-text">
          <b>Осмотр</b>
          <small>Существа, города, земли</small>
        </span>
        <span className="key">V</span>
      </button>

      <div className="cat-tabs" role="tablist">
        {CATEGORY_ORDER.map((cat) => (
          <button
            key={cat}
            role="tab"
            aria-selected={s.category === cat}
            className={`cat-tab ${s.category === cat ? 'active' : ''}`}
            onClick={() => engine.setCategory(cat)}
            title={CATEGORY_NAMES[cat]}
          >
            <Icon name={CAT_ICONS[cat]} size={17} />
            <span>{CATEGORY_NAMES[cat]}</span>
          </button>
        ))}
      </div>

      <div className="tool-grid" key={s.category}>
        {tools.map((t, i) => {
          const active = s.tool === t.id;
          const style = {
            '--tool-accent': t.accent || '#f6c453',
            animationDelay: `${i * 22}ms`,
          } as CSSProperties;
          return (
            <button
              key={t.id}
              className={`tool-btn ${active ? 'active' : ''} ${t.panel ? 'is-panel' : ''}`}
              style={style}
              onClick={() => engine.setTool(t.id)}
              title={t.desc}
            >
              <span className="tool-ico"><Icon name={t.icon} size={24} /></span>
              <span className="tool-name">{t.name}</span>
              {t.click && <span className="tool-tag">клик</span>}
            </button>
          );
        })}
      </div>

      <ToolDetail />
    </aside>
  );
}
