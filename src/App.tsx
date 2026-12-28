import { useEffect, useRef, useState } from 'react';
import { TopBar } from './ui/TopBar';
import { LeftPanel } from './ui/LeftPanel';
import { RightPanel } from './ui/RightPanel';
import { BottomBar } from './ui/BottomBar';
import { Minimap } from './ui/Minimap';
import { Toasts } from './ui/Toasts';
import { Modals } from './ui/Modals';
import { Icon } from './ui/Icons';
import { engine, useSnapshot, type ModalId } from './ui/store';

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [modal, setModal] = useState<ModalId>(null);
  const s = useSnapshot();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    engine.mount(el);
    return () => {
      engine.dispose();
    };
  }, []);

  return (
    <div className="app">
      <div className="viewport" ref={containerRef} />
      <div className="vignette" />

      {s.booted ? (
        <>
          <TopBar onOpen={setModal} />
          <LeftPanel />
          <RightPanel />
          <Minimap />
          <BottomBar onOpen={setModal} />
          {s.hover && (
            <div className="hover-chip glass">
              <Icon name="inspect" size={12} />
              <span>{s.hover.text}</span>
            </div>
          )}
        </>
      ) : (
        <div className="boot-screen">
          <div className="boot-logo">
            <span className="boot-mark"><Icon name="logo" size={72} strokeWidth={0} /></span>
            <div className="boot-name">GODBOX</div>
            <div className="boot-sub">Создаём мир…</div>
            <div className="boot-bar"><i /></div>
          </div>
        </div>
      )}

      <Toasts />
      <Modals modal={modal} onClose={() => setModal(null)} onOpen={(m) => setModal(m)} />
    </div>
  );
}
