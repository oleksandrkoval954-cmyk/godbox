import { fmtNum } from '../core/constants';
import { engine, useSnapshot, type ModalId } from './store';
import { Icon } from './Icons';

const SPEEDS = [1, 2, 4, 8];

function periodOf(hour: number): string {
  if (hour < 5) return 'Ночь';
  if (hour < 8) return 'Рассвет';
  if (hour < 12) return 'Утро';
  if (hour < 17) return 'День';
  if (hour < 20) return 'Закат';
  if (hour < 22.5) return 'Вечер';
  return 'Ночь';
}

export function TopBar({ onOpen }: { onOpen: (m: Exclude<ModalId, null>) => void }) {
  const s = useSnapshot();
  const h = Math.floor(s.hour) % 24;
  const m = Math.floor((s.hour % 1) * 60);
  const clock = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const fpsCls = s.fps < 24 ? 'bad' : s.fps < 45 ? 'mid' : '';

  return (
    <header className="topbar glass">
      <div className="tb-left">
        <div className="brand">
          <span className="brand-mark"><Icon name="logo" size={30} strokeWidth={0} /></span>
          <div className="brand-text">
            <span className="brand-name">GODBOX</span>
            <span className="brand-sub">симулятор мира</span>
          </div>
        </div>
        <div className="world-chip" title="Текущий мир">
          <span className="world-chip-ico"><Icon name="world" size={16} /></span>
          <div className="world-chip-col">
            <span className="wc-name">{s.worldName || 'Безымянный мир'}</span>
            <span className="wc-seed">семя · {s.seed}</span>
          </div>
        </div>
      </div>

      <div className="tb-center">
        <div className="time-readout">
          <div className="tr-day">
            День {s.day + 1}<span className="tr-year"> · {s.season} · Год {s.year}</span>
          </div>
          <div className="tr-clock">
            <Icon name="clock" size={12} />
            <span>{clock}</span>
            <span className="tr-period">{periodOf(s.hour)}</span>
          </div>
        </div>
        <div className="time-controls">
          <button
            className={`tc-btn tc-pause ${s.paused ? 'active' : ''}`}
            onClick={() => engine.togglePause()}
            title="Пауза / продолжить (Пробел)"
            aria-label="Пауза"
          >
            <Icon name={s.paused ? 'play' : 'pause'} size={15} />
          </button>
          {SPEEDS.map((v) => (
            <button
              key={v}
              className={`tc-btn tc-speed ${!s.paused && s.speed === v ? 'active' : ''}`}
              onClick={() => engine.setSpeed(v)}
              title={`Скорость ×${v}`}
            >
              ×{v}
            </button>
          ))}
        </div>
      </div>

      <div className="tb-right">
        <div className="stat-chip" title="Население мира">
          <Icon name="users" size={14} />
          <span>{fmtNum(s.stats.pop)}</span>
        </div>
        <div className="stat-chip" title="Дикие животные">
          <Icon name="paw" size={14} />
          <span>{fmtNum(s.stats.animals)}</span>
        </div>
        <div className={`stat-chip fps ${fpsCls}`} title={`Кадров в секунду · качество: ${s.quality}`}>
          <span className="fps-dot" />
          <span>{s.fps} FPS</span>
        </div>
        <div className="tb-sep" />
        <button className="tb-btn accent" onClick={() => onOpen('new')} title="Создать новый мир">
          <Icon name="shuffle" size={16} />
          <span className="tb-btn-label">Новый мир</span>
        </button>
        <button className="tb-btn" onClick={() => onOpen('saves')} title="Сохранения и загрузка">
          <Icon name="save" size={16} />
          <span className="tb-btn-label">Сохранения</span>
        </button>
        <button className="tb-btn" onClick={() => onOpen('info')} title="Сведения о мире">
          <Icon name="info" size={16} />
          <span className="tb-btn-label">О мире</span>
        </button>
        <button className="tb-btn icon-only" onClick={() => onOpen('settings')} title="Настройки графики">
          <Icon name="settings" size={17} />
        </button>
        <button className="tb-btn icon-only" onClick={() => onOpen('help')} title="Управление и справка">
          <Icon name="help" size={17} />
        </button>
      </div>
    </header>
  );
}
