import { TOOL_MAP } from '../engine/tools';
import { engine, useSnapshot, type ModalId } from './store';
import { Icon } from './Icons';

export function BottomBar({ onOpen }: { onOpen: (m: Exclude<ModalId, null>) => void }) {
  const s = useSnapshot();
  const tool = TOOL_MAP[s.tool] || TOOL_MAP['inspect'];
  const recent = s.recentTools.map((id) => TOOL_MAP[id]).filter(Boolean).slice(0, 7);

  return (
    <footer className="bottombar glass">
      <div className="bb-section bb-recent">
        <span className="bb-label">Недавние</span>
        <div className="bb-recent-list">
          {recent.length === 0 && <span className="bb-empty">—</span>}
          {recent.map((t) => (
            <button
              key={t.id}
              className={`bb-recent-btn ${s.tool === t.id ? 'active' : ''}`}
              style={{ color: s.tool === t.id ? (t.accent || '#f6c453') : undefined }}
              onClick={() => engine.setTool(t.id)}
              title={t.name}
            >
              <Icon name={t.icon} size={17} />
            </button>
          ))}
        </div>
      </div>

      <div className="bb-sep" />

      <div className="bb-section bb-tool">
        <span className="bb-tool-ico" style={{ color: tool.accent || '#f6c453' }}>
          <Icon name={tool.icon} size={17} />
        </span>
        <div className="bb-tool-text">
          <span className="bb-tool-name">{tool.name}</span>
          <span className="bb-tool-hint">
            {s.mode === 'observe'
              ? 'Режим наблюдения · выберите инструмент, чтобы вмешаться'
              : tool.brush
                ? `Кисть ${s.brushSize} · сила ${Math.round(s.strength * 100)}% · Shift — область`
                : tool.click
                  ? 'Клик по карте — применить'
                  : 'Настройки в левой панели'}
          </span>
        </div>
      </div>

      <div className="bb-sep" />

      <div className="bb-section bb-actions">
        <div className="mode-toggle" role="group" aria-label="Режим игры">
          <button
            className={s.mode === 'god' ? 'active' : ''}
            onClick={() => engine.setMode('god')}
            title="Режим бога — вмешательство в мир"
          >
            <Icon name="bless" size={14} /> Бог
          </button>
          <button
            className={s.mode === 'observe' ? 'active' : ''}
            onClick={() => engine.setMode('observe')}
            title="Режим наблюдения — только смотреть и изучать"
          >
            <Icon name="eye" size={14} /> Наблюдение
          </button>
        </div>
        <button className="bb-icon-btn" onClick={() => engine.renderer?.resetCamera()} title="Сбросить камеру (R)">
          <Icon name="camera" size={17} />
        </button>
        <button
          className={`bb-icon-btn ${s.showTerritories ? 'active' : ''}`}
          onClick={() => engine.toggleTerritories()}
          title="Границы поселений и государств (T)"
        >
          <Icon name="flag" size={17} />
        </button>
        <button className="bb-icon-btn" onClick={() => onOpen('help')} title="Управление и справка">
          <Icon name="help" size={17} />
        </button>
      </div>
    </footer>
  );
}
