import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { MAP_SIZE } from '../core/constants';
import { engine, useSnapshot } from './store';

const VIEW = 384;
let off: HTMLCanvasElement | null = null;
let offCtx: CanvasRenderingContext2D | null = null;

function drawMinimap(canvas: HTMLCanvasElement, state: ReturnType<typeof engine.getSnapshot>): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (!off) {
    off = document.createElement('canvas');
    off.width = MAP_SIZE;
    off.height = MAP_SIZE;
    offCtx = off.getContext('2d');
  }
  if (!offCtx) return;

  const data = engine.getMinimapData();
  const img = offCtx.createImageData(MAP_SIZE, MAP_SIZE);
  const px = img.data;
  for (let i = 0, o = 0; i < MAP_SIZE * MAP_SIZE; i++, o += 3) {
    const p = i * 4;
    px[p] = data[o];
    px[p + 1] = data[o + 1];
    px[p + 2] = data[o + 2];
    px[p + 3] = 255;
  }
  offCtx.putImageData(img, 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, VIEW, VIEW);
  ctx.drawImage(off, 0, 0, VIEW, VIEW);

  const k = VIEW / MAP_SIZE;

  // city markers
  for (const civ of state.civs) {
    if (!civ.alive) continue;
    const sel = civ.id === state.selectedCivId;
    for (const c of civ.cities) {
      const x = c.x * k;
      const y = c.y * k;
      if (c.capital) {
        ctx.beginPath();
        ctx.arc(x, y, sel ? 5.2 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#0b1220';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, sel ? 3.8 : 2.9, 0, Math.PI * 2);
        ctx.fillStyle = civ.color;
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, sel ? 2.6 : 2, 0, Math.PI * 2);
        ctx.fillStyle = civ.color;
        ctx.fill();
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.stroke();
      }
    }
  }

  // viewport rectangle
  const vr = engine.getViewRect();
  if (vr) {
    const x = Math.max(0, vr.x * k);
    const y = Math.max(0, vr.y * k);
    const w = Math.min(VIEW - x, vr.w * k);
    const h = Math.min(VIEW - y, vr.h * k);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeRect(x, y, w, h);
  }

  // hover marker
  if (state.hover) {
    const x = state.hover.x * k;
    const y = state.hover.y * k;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246,196,83,0.95)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

export function Minimap() {
  const s = useSnapshot();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef(false);

  useEffect(() => {
    const c = ref.current;
    if (c) drawMinimap(c, s);
  });

  const pick = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const tx = ((e.clientX - r.left) / r.width) * MAP_SIZE;
    const ty = ((e.clientY - r.top) / r.height) * MAP_SIZE;
    engine.focusOn(tx, ty);
  };

  return (
    <div className="minimap glass">
      <div className="mm-head">
        <span className="mm-title">Карта мира</span>
        <span className="mm-coords">
          {s.hover ? `${Math.floor(s.hover.x)} : ${Math.floor(s.hover.y)}` : `${MAP_SIZE}×${MAP_SIZE}`}
        </span>
      </div>
      <div className="mm-wrap">
        <canvas
          ref={ref}
          width={VIEW}
          height={VIEW}
          onPointerDown={(e) => {
            drag.current = true;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            pick(e);
          }}
          onPointerMove={(e) => { if (drag.current) pick(e); }}
          onPointerUp={() => { drag.current = false; }}
          onPointerCancel={() => { drag.current = false; }}
        />
        <span className="mm-north">С</span>
      </div>
    </div>
  );
}
