import { invoke } from '@tauri-apps/api/core';
import { Compass, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { brightness, cardinal, glide, metal, readField, type Reading } from '../lib/radar';

/** O Radar: bússola, campo magnético, inclinação e luz, medidos no próprio celular (Field.kt). Nada sai do aparelho. */
export function Radar({ onExit, onAsk }: { onExit: () => void; onAsk: (q: string) => void }) {
  const [now, setNow] = useState<Reading | null>(null);
  const [note, setNote] = useState('Ligando os sensores…');
  const live = useRef<Reading | null>(null);
  const shown = useRef<Reading | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let on = true;
    const field = (e: Event) => {
      try {
        live.current = readField((e as CustomEvent<string>).detail);
        setNote('');
      } catch {
        /* a reading we do not know: ignore it */
      }
    };
    window.addEventListener('jarvis-field', field);
    void invoke('plugin:ultroncommand|radar', { on: true }).catch((err) => on && setNote(String(err)));
    return () => {
      on = false;
      window.removeEventListener('jarvis-field', field);
      void invoke('plugin:ultroncommand|radar', { on: false });
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    let sweep = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const c = canvas.current;
      const r = live.current;
      if (!c || !r) return;
      shown.current = shown.current ? glide(shown.current, r) : r;
      const v = shown.current;
      setNow(v);
      const k = Math.min(devicePixelRatio, 2);
      const side = c.clientWidth;
      if (c.width !== Math.round(side * k)) (c.width = c.height = Math.round(side * k));
      const g = c.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, side, side);
      const m = side / 2;
      const rad = side * 0.42;
      const flat = v.tilt < 35 && v.deg !== null;
      sweep = (sweep + 0.02) % (Math.PI * 2);

      // The glow and rings.
      const back = g.createRadialGradient(m, m, 0, m, m, rad);
      back.addColorStop(0, 'rgba(40,120,180,.22)');
      back.addColorStop(1, 'rgba(4,10,24,0)');
      g.fillStyle = back;
      g.beginPath();
      g.arc(m, m, rad, 0, 7);
      g.fill();
      g.strokeStyle = 'rgba(89,200,255,.25)';
      g.lineWidth = 1;
      for (const f of [1, 0.7, 0.4]) (g.beginPath(), g.arc(m, m, rad * f, 0, 7), g.stroke());

      // The sweeping line, Stark style.
      const sg = g.createConicGradient(sweep - 0.5, m, m);
      sg.addColorStop(0, 'rgba(89,200,255,0)');
      sg.addColorStop(0.5, 'rgba(89,200,255,.33)');
      sg.addColorStop(0.5, 'rgba(89,200,255,0)');
      g.fillStyle = sg;
      g.beginPath();
      g.arc(m, m, rad, 0, 7);
      g.fill();

      // The compass, turned so N points to real north; a fixed triangle at top is where the phone points.
      g.save();
      g.translate(m, m);
      if (flat) g.rotate((-v.deg! * Math.PI) / 180);
      g.font = `600 ${side * 0.05}px "Geist Variable",sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      ['N', 'L', 'S', 'O'].forEach((w, i) => {
        const a = (i * Math.PI) / 2 - Math.PI / 2;
        g.fillStyle = w === 'N' ? '#ff6a6a' : 'rgba(210,235,255,.8)';
        g.fillText(w, Math.cos(a) * rad * 0.86, Math.sin(a) * rad * 0.86);
      });
      // Metal blips: the stronger the field, the more dots light up around the ring.
      const { part } = metal(v.uT);
      g.fillStyle = '#59c8ff';
      for (let i = 0; i < 24; i++) {
        if (i / 24 > part) continue;
        const a = (i / 24) * Math.PI * 2;
        g.globalAlpha = 0.4 + 0.6 * Math.max(0, Math.cos(sweep - a));
        g.beginPath();
        g.arc(Math.cos(a) * rad * 0.7, Math.sin(a) * rad * 0.7, side * 0.012, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
      g.restore();

      // The phone's own pointer, always at the top.
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(m, m - rad - side * 0.015);
      g.lineTo(m - side * 0.03, m - rad + side * 0.03);
      g.lineTo(m + side * 0.03, m - rad + side * 0.03);
      g.fill();

      // The heading in the middle.
      g.textAlign = 'center';
      g.fillStyle = '#eaf6ff';
      if (flat) {
        g.font = `300 ${side * 0.16}px "Geist Variable",sans-serif`;
        g.fillText(`${Math.round(v.deg!)}°`, m, m - side * 0.01);
        g.font = `600 ${side * 0.07}px "Geist Variable",sans-serif`;
        g.fillStyle = '#59c8ff';
        g.fillText(cardinal(v.deg!), m, m + side * 0.12);
      } else {
        g.font = `400 ${side * 0.05}px "Geist Variable",sans-serif`;
        g.fillText('deite o celular', m, m - side * 0.02);
        g.fillText('para a bússola', m, m + side * 0.05);
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  const field = now ? metal(now.uT) : null;
  return (
    <div className="rd" role="region" aria-label="Radar">
      <style>{CSS}</style>
      <header className="rd-top">
        <button className="ph-ico" onClick={onExit} aria-label="Fechar o radar"><X size={24} /></button>
        <h2><Compass size={22} aria-hidden /> Radar</h2>
      </header>
      <canvas ref={canvas} className="rd-dial" role="img" aria-label="Bússola e campo magnético" />
      {note ? (
        <p className="rd-note" role="status">{note}</p>
      ) : now && (
        <div className="rd-stats">
          <div><span>Campo</span><b>{now.uT.toFixed(0)} µT</b><small>{field!.label}</small></div>
          <div>
            <span>Inclinação</span><b>{now.tilt.toFixed(0)}°</b>
            <i className="rd-bubble"><s style={{ transform: `translate(${now.bx * 90}%,${-now.by * 90}%)` }} /></i>
          </div>
          <div><span>Luz</span><b>{now.lux === null ? '—' : `${now.lux} lx`}</b><small>{brightness(now.lux)}</small></div>
        </div>
      )}
      <p className="rd-foot">Tudo medido no celular. Wi‑Fi, Bluetooth e satélites precisam de permissão — peça e eu adiciono.</p>
      <button className="rd-ask" onClick={() => onAsk('O que o radar do meu celular capta e para que serve cada medida?')}>O que é isso?</button>
    </div>
  );
}

export const CSS = `
.rd{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;padding:max(env(safe-area-inset-top),36px) 16px max(env(safe-area-inset-bottom),20px);background:radial-gradient(120vw 70vh at 50% 40%,#0a1730,#03050f);animation:rd-in .4s ease}
@keyframes rd-in{from{opacity:0}}
.rd-top{align-self:stretch;display:flex;align-items:center;gap:8px}
.rd-top h2{margin:0;display:flex;align-items:center;gap:8px;font:400 24px "Geist Variable",sans-serif}
.rd-dial{width:min(84vw,380px);height:min(84vw,380px);margin:auto 0 0}
.rd-note{margin:24px 0 auto;color:var(--muted);font-size:15px;text-align:center}
.rd-stats{margin:8px 0 auto;display:grid;grid-template-columns:repeat(3,1fr);gap:10px;width:100%;max-width:420px}
.rd-stats>div{display:flex;flex-direction:column;align-items:center;gap:3px;padding:12px 6px;border:1px solid var(--edge);border-radius:20px;background:rgba(7,10,24,.6)}
.rd-stats span{font-size:12px;color:var(--muted)}.rd-stats b{font:300 24px "Geist Variable",sans-serif;color:#eaf6ff}.rd-stats small{font-size:11px;color:color-mix(in srgb,var(--acc) 50%,#fff);text-align:center;line-height:1.2}
.rd-bubble{position:relative;width:40px;height:40px;border:1px solid var(--edge);border-radius:50%;display:grid;place-items:center}
.rd-bubble s{width:12px;height:12px;border-radius:50%;background:#59c8ff;box-shadow:0 0 8px #59c8ff;transition:transform .12s linear}
.rd-foot{margin:14px 0 10px;max-width:420px;color:var(--muted);font-size:12.5px;line-height:1.4;text-align:center}
.rd-ask{flex:none;min-height:48px;padding:0 24px;border:1px solid var(--edge);border-radius:24px;background:rgba(7,10,24,.6);color:var(--text);font:500 15px "Geist Variable",sans-serif}
`;
