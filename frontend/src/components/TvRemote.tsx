import { useRef, useState, type FormEvent, type TouchEvent } from 'react';
import { ArrowLeft, Cast, House, Keyboard, LayoutDashboard, Pause, Play, SkipBack, SkipForward, Square, Volume1, Volume2, VolumeX } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { errorText } from '../lib/brain';

type Order = { m: [number, number] } | { a: string };
type Point = { x: number; y: number };
/** To Jarvis's page on the TV. False: another app is on the TV now. */
export const point = async (order: Order): Promise<boolean> => (await invoke<{ here: boolean }>('plugin:ultroncommand|tvpoint', { state: JSON.stringify(order) })).here;

type Props = { main: boolean; playing: boolean; onPhone: string; onMain: (tv: boolean) => void; onPlay: (what: string) => void; onHere: () => void; onTidy: () => void };

/** The phone as the TV's mouse, keyboard and remote. */
export function TvRemote(p: Props) {
  const [song, setSong] = useState('');
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [here, setHere] = useState(true);
  const act = (what: Promise<unknown>) => void what.catch((e) => setSaid(errorText(e)));
  const press = (key: string) => act(invoke<{ said: string }>('plugin:ultroncommand|run', { action: 'tvpress', text: key }));
  const ask = (e: FormEvent) => (e.preventDefault(), song.trim() && (p.onPlay(song.trim()), setSong(''), (document.activeElement as HTMLElement).blur()));
  const write = (e: FormEvent) => {
    e.preventDefault();
    if (text) act(invoke<{ said: string }>('plugin:ultroncommand|run', { action: 'tvwrite', text }).then((r) => (setSaid(r.said), setText(''))));
  };

  // Moves are gathered and sent about 25 times a second, one at a time, so a slow Wi-Fi never piles them up.
  const finger = useRef<(Point & { start: Point; at: number }) | null>(null);
  const rest = useRef({ x: 0, y: 0, busy: false });
  const flush = async () => {
    const r = rest.current;
    if (r.busy || (!r.x && !r.y)) return;
    r.busy = true;
    const m: [number, number] = [r.x, r.y];
    r.x = r.y = 0;
    try {
      setHere(await point({ m }));
      await new Promise((ok) => setTimeout(ok, 30));
    } catch (e) {
      setSaid(errorText(e));
    }
    r.busy = false;
    void flush();
  };
  const down = (e: TouchEvent) => {
    const { clientX: x, clientY: y } = e.touches[0];
    finger.current = { x, y, start: { x, y }, at: Date.now() };
    void point({ m: [0, 0] }).then(setHere, (err) => setSaid(errorText(err)));
  };
  const move = (e: TouchEvent) => {
    const f = finger.current;
    if (!f || e.touches.length > 1) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (here) {
      const [dx, dy] = [x - f.x, y - f.y];
      const gain = Math.min(3, 1 + Math.hypot(dx, dy) / 14) / e.currentTarget.clientWidth; // fast finger, longer way
      rest.current.x += dx * gain * 0.8;
      rest.current.y += dy * gain * 0.8;
      void flush();
      Object.assign(f, { x, y });
    } else {
      const [dx, dy] = [x - f.x, y - f.y];
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 56) return;
      press(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
      Object.assign(f, { x, y });
    }
  };
  const up = (e: TouchEvent) => {
    const f = finger.current;
    finger.current = null;
    const { clientX: x, clientY: y } = e.changedTouches[0];
    if (!f || Date.now() - f.at > 350 || Math.hypot(x - f.start.x, y - f.start.y) > 12) return;
    if (here) act(point({ a: 'click' }));
    else press('ok');
  };
  const keys = [['back', 'Voltar na TV', ArrowLeft], ['home', 'Tela inicial da TV', House], ['mute', 'Mudo', VolumeX], ['quieter', 'Abaixar a TV', Volume1], ['louder', 'Aumentar a TV', Volume2]] as const;
  const media = (a: string) => act(point({ a }));

  return (
    <section className="tr" aria-label="Controle da TV">
      <style>{CSS}</style>
      <div className="tr-main" role="group" aria-label="Tela principal">
        <span>Tela principal</span>
        <button aria-pressed={!p.main} onClick={() => p.onMain(false)}>Celular</button>
        <button aria-pressed={p.main} onClick={() => p.onMain(true)}>TV</button>
      </div>
      <form className="tr-row" onSubmit={ask}>
        <input value={song} onChange={(e) => setSong(e.target.value)} placeholder="Tocar na TV: música ou artista" aria-label="O que tocar na TV" enterKeyHint="search" />
        <button className="on" aria-label="Tocar na TV"><Play size={20} fill="currentColor" /></button>
      </form>
      {p.playing ? (
        <div className="tr-row tr-keys">
          <button onClick={() => media('previous')} aria-label="Música anterior"><SkipBack size={21} fill="currentColor" /></button>
          <button onClick={() => media('toggle')} aria-label="Pausar ou continuar"><Play size={17} fill="currentColor" /><Pause size={17} fill="currentColor" /></button>
          <button onClick={() => media('next')} aria-label="Próxima música"><SkipForward size={21} fill="currentColor" /></button>
          <button onClick={() => media('stop')} aria-label="Parar a música da TV"><Square size={18} fill="currentColor" /></button>
        </div>
      ) : p.onPhone ? (
        <button className="tr-here" onClick={p.onHere}><Cast size={18} aria-hidden /><span>Passar para a TV: {p.onPhone}</span></button>
      ) : null}
      <div className="tr-pad" onTouchStart={down} onTouchMove={move} onTouchEnd={up} role="application" aria-label="Touchpad da TV">
        <p>{here ? 'Deslize para mover, toque para clicar' : 'A TV está em outro app: deslize para as setas, toque para o OK'}</p>
      </div>
      {said && <p className="tr-said" role="status">{said}</p>}
      <div className="tr-row tr-keys">
        {keys.map(([key, name, Icon]) => <button key={key} onClick={() => press(key)} aria-label={name}><Icon size={21} /></button>)}
        <button onClick={p.onTidy} aria-label="Pôr os widgets no lugar"><LayoutDashboard size={21} /></button>
      </div>
      <form className="tr-row" onSubmit={write}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escrever na caixa aberta na TV" aria-label="Texto para a TV" autoComplete="off" enterKeyHint="send" />
        <button aria-label="Escrever na TV"><Keyboard size={21} /></button>
      </form>
    </section>
  );
}

const CSS = `
.tr{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;padding:6px 14px 12px}
.tr button{border:0;color:var(--text);background:color-mix(in srgb,var(--acc) 22%,#070a18);font:500 15px "Geist Variable",sans-serif}
.tr-main{display:flex;align-items:center;gap:6px;font-size:15px;color:var(--muted)}.tr-main span{flex:1;padding-left:6px}
.tr-main button{height:44px;padding:0 18px;border-radius:22px}.tr-main button[aria-pressed=true]{background:var(--acc);color:#fff}
.tr-row{display:flex;gap:8px;flex:none}.tr-row input{flex:1;min-width:0;height:48px;padding:0 18px;border:1px solid var(--edge);border-radius:24px;background:#070a18;color:var(--text);font:400 16px "Geist Variable",sans-serif}.tr-row input::placeholder{color:var(--muted);opacity:1}
.tr-row button{flex:none;display:grid;place-items:center;width:48px;height:48px;padding:0;border-radius:24px}.tr-row .on{background:var(--acc);color:#fff}
.tr-keys button{flex:1;width:auto;display:flex;align-items:center;justify-content:center;gap:2px}
.tr-here{flex:none;display:flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:0 18px;border-radius:24px}.tr-here span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tr-pad{flex:1;min-height:120px;display:grid;place-items:end center;padding:16px;border:1px solid var(--edge);border-radius:28px;background:radial-gradient(circle at 50% 40%,color-mix(in srgb,var(--acc) 26%,#050816),#050816 80%);touch-action:none;user-select:none}
.tr-pad p,.tr-said{margin:0;font-size:14px;line-height:1.4;color:var(--muted);text-align:center}
.ph-remote .ph-core,.ph-remote .ph-name{display:none}.ph-remote .ph-say{flex:none;margin:0;padding:2px 22px 8px}.ph-remote .ph-state{margin:0}.ph-remote .ph-head{display:none}.ph-remote .ph-note{margin:6px 0 0;padding:8px 14px}
.ph-remote .ph-nav{display:flex}.ph-remote .ph-nav button{width:44px;height:48px;opacity:1}
.ph-remote:has(input:focus) .tr-pad{min-height:0}.ph-remote:has(#ph-input:focus) .tr{display:none}
`;
