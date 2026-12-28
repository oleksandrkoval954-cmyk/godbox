import { useSnapshot } from './store';
import { Icon } from './Icons';

const KIND_ICON: Record<string, string> = {
  info: 'info',
  success: 'bless',
  warn: 'help',
  danger: 'fire',
};

export function Toasts() {
  const s = useSnapshot();
  if (s.toasts.length === 0) return null;
  return (
    <div className="toasts">
      {s.toasts.map((t) => (
        <div key={t.id} className={`toast glass ${t.kind}`}>
          <span className="toast-ico"><Icon name={KIND_ICON[t.kind] || 'info'} size={15} /></span>
          <span className="toast-text">{t.text}</span>
        </div>
      ))}
    </div>
  );
}
