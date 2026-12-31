import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent, type TouchEvent } from 'react';
import { ArrowLeft, Captions, Cast, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleStop, Crosshair, FastForward, Grid3x3, House, Info, Keyboard, LayoutDashboard, List, LogOut, Menu, Minus, Pause, Play, Plus, Power, Rewind, SkipBack, SkipForward, Square, SquareArrowRightEnter, Tv, Undo2, VolumeX, Wrench } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import type { Op } from '../lib/board';
import { errorText } from '../lib/brain';
import type { TvLook } from '../lib/tvScreen';
import { Page } from './PhonePages';

/** m: the pointer's way; p: its place; g: turn the project; l: the board; a: a button. */
type Order = { m: [number, number] } | { p: [number, number] } | { g: [number, number, number] } | { l: Op } | { a: string };
/** To Jarvis's page on the TV. False: another app is on the TV now. */
export const point = async (order: Order): Promise<boolean> => (await invoke<{ here: boolean }>('plugin:ultroncommand|tvpoint', { state: JSON.stringify(order) })).here;

/** Gathers small moves and sends them about 30 times a second, one at a time, so a slow Wi-Fi never piles them up. */
export function steady(order: (x: number, y: number, zoom: number) => Order, done: (here: boolean) => void, failed: (e: unknown) => void) {
  let [x, y, zoom, busy] = [0, 0, 1, false];
  const go = async () => {
    if (busy || (!x && !y && zoom === 1)) return;
    busy = true;
    const now = order(x, y, zoom);
    [x, y, zoom] = [0, 0, 1];
    await point(now).then(done, failed);
    await new Promise((ok) => setTimeout(ok, 25));
    busy = false;
    void go();
  };
  return (dx: number, dy: number, dz = 1) => { x += dx; y += dy; zoom *= dz; void go(); };
}

type Props = { onTv: boolean; tvOn: boolean; look: TvLook; playing: boolean; onPhone: string; onLook: (l: TvLook) => void; onTvMode: () => void; onHere: () => void; onTidy: () => void; onHome: () => void };
const LOOKS: [TvLook, string][] = [['painel', 'Widgets'], ['limpa', 'Limpa'], ['lousa', 'Lousa']];
const APPS = [['youtube', 'YouTube'], ['netflix', 'Netflix'], ['prime', 'Prime Video'], ['disney', 'Disney+'], ['globoplay', 'Globoplay'], ['max', 'Max'], ['spotify', 'Spotify'], ['apple tv', 'Apple TV'], ['paramount', 'Paramount+'], ['internet', 'Internet']];

/** The phone as the TV's remote: its keys, or the phone itself as the pointer. Works in every app of the TV. */
export function TvRemote(p: Props) {
  const [aiming, setAiming] = useState(false);
  const [more, setMore] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [here, setHere] = useState(true);
  const act = (what: Promise<unknown>) => void what.then(() => setSaid(''), (e) => setSaid(errorText(e)));
  const run = (action: string, words = '') => act(invoke<{ said: string }>('plugin:ultroncommand|run', { action, text: words }).then((r) => { if (action !== 'tvpress') setTimeout(() => setSaid(r.said)); }));
  const press = (key: string) => (navigator.vibrate?.(10), run('tvpress', key));
  const media = (a: string) => act(point({ a }));

  // Aiming: the phone's own motion moves the pointer (Air.kt), only while this page is in front.
  const pointing = aiming && p.onTv;
  useEffect(() => {
    if (!pointing) return;
    const aim = (on: boolean) => invoke<{ ok: boolean }>('plugin:ultroncommand|tvaim', { on });
    const start = () => void aim(!document.hidden).then(({ ok }) => !ok && setSaid('Este celular não tem o sensor de giro. Deslize o dedo aqui para mover.'), (e) => setSaid(errorText(e)));
    start();
    void point({ p: [0.5, 0.5] }).then(setHere, (e) => setSaid(errorText(e)));
    document.addEventListener('visibilitychange', start);
    return () => (document.removeEventListener('visibilitychange', start), void aim(false));
  }, [pointing]);

  // The finger moves it too, for the last little bit.
  const push = useMemo(() => steady((x, y) => ({ m: [x, y] }), setHere, (e) => setSaid(errorText(e))), []);
  const finger = useRef<{ x: number; y: number; from: [number, number]; at: number } | null>(null);
  const down = (e: TouchEvent) => {
    const { clientX: x, clientY: y } = e.touches[0];
    finger.current = { x, y, from: [x, y], at: Date.now() };
  };
  const move = (e: TouchEvent) => {
    const f = finger.current;
    if (!f || e.touches.length > 1) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const [dx, dy] = [x - f.x, y - f.y];
    const gain = Math.min(3, 1 + Math.hypot(dx, dy) / 14) / e.currentTarget.clientWidth; // fast finger, longer way
    push(dx * gain * 0.6, dy * gain * 0.6);
    Object.assign(f, { x, y });
  };
  const up = (e: TouchEvent) => {
    const f = finger.current;
    finger.current = null;
    const { clientX: x, clientY: y } = e.changedTouches[0];
    if (!f || Date.now() - f.at > 350 || Math.hypot(x - f.from[0], y - f.from[1]) > 12) return;
    navigator.vibrate?.(10);
    act(point({ a: 'click' }).then(setHere));
  };

  // A held key repeats, as on a real remote.
  const again = useRef(0);
  const stop = () => clearTimeout(again.current);
  useEffect(() => stop, []);
  const hold = (key: string) => ({
    onPointerDown: (e: PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const go = (wait: number) => (press(key), (again.current = window.setTimeout(() => go(150), wait)));
      stop();
      go(450);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onClick: (e: React.MouseEvent) => !e.detail && press(key), // a screen reader or a keyboard
  });
  const key = (name: string, label: string, Icon: typeof Tv) => <button key={name} onClick={() => press(name)} aria-label={label}><Icon size={22} strokeWidth={1.8} /><span>{label}</span></button>;
  const write = (e: FormEvent) => {
    e.preventDefault();
    if (text) act(invoke('plugin:ultroncommand|run', { action: 'tvwrite', text }).then(() => (setText(''), setWriting(false))));
  };

  return (
    <Page from="right" title="Controle da TV" onHome={p.onHome} tools={<>
      <button className={`ph-ico ${writing ? 'on' : ''}`} onClick={() => setWriting(!writing)} aria-expanded={writing} aria-label="Escrever na TV"><Keyboard size={22} /></button>
      <button className="ph-ico" onClick={() => press('power')} aria-label="Desligar a TV"><Power size={22} /></button>
    </>}>
      <style>{CSS}</style>
      {writing && (
        <form className="pg-ask" onSubmit={write}>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Abra a busca na TV e escreva aqui" aria-label="Texto para a TV" autoComplete="off" enterKeyHint="send" />
          <button aria-label="Enviar para a TV"><SquareArrowRightEnter size={20} /></button>
        </form>
      )}
      {said && <p className="pg-said" role="status">{said}</p>}
      <div className="tr-seg" role="group" aria-label="Como controlar">
        <button aria-pressed={!aiming} onClick={() => setAiming(false)}>Setas</button>
        <button aria-pressed={aiming} onClick={() => setAiming(true)}>Apontar</button>
      </div>
      {!aiming ? (
        <div className="tr-stage"><div className="tr-ring">
          <button className="u" aria-label="Para cima" {...hold('up')}><ChevronUp size={30} /></button>
          <button className="l" aria-label="Para a esquerda" {...hold('left')}><ChevronLeft size={30} /></button>
          <button className="r" aria-label="Para a direita" {...hold('right')}><ChevronRight size={30} /></button>
          <button className="d" aria-label="Para baixo" {...hold('down')}><ChevronDown size={30} /></button>
          <button className="ok" onClick={() => press('ok')}>OK</button>
        </div></div>
      ) : !p.onTv ? (
        <div className="tr-stage tr-off"><p>O ponteiro aparece na tela do Jarvis. Abra o Jarvis na TV para apontar.</p>{!p.tvOn && <button className="on" onClick={p.onTvMode}>Abrir na TV</button>}</div>
      ) : (
        <div className="tr-stage tr-pad" onTouchStart={down} onTouchMove={move} onTouchEnd={up} role="application" aria-label="Ponteiro da TV">
          <Crosshair size={58} strokeWidth={1} aria-hidden />
          <p>{here ? 'Aponte o celular para a TV e mexa a mão. Toque aqui para clicar.' : 'A TV está em outro aplicativo. Lá, use as setas.'}</p>
        </div>
      )}
      <div className="tr-row">
        {key('back', 'Voltar', ArrowLeft)}{key('home', 'Início', House)}{key('menu', 'Menu', Menu)}
        {pointing ? <button onClick={() => act(point({ p: [0.5, 0.5] }).then(setHere))} aria-label="Centralizar"><Crosshair size={22} strokeWidth={1.8} /><span>Centro</span></button> : key('source', 'Entradas', SquareArrowRightEnter)}
      </div>
      <div className="tr-pair">
        <div><button aria-label="Abaixar o volume" {...hold('quieter')}><Minus size={22} /></button><b>Volume</b><button aria-label="Aumentar o volume" {...hold('louder')}><Plus size={22} /></button></div>
        <button onClick={() => press('mute')} aria-label="Mudo"><VolumeX size={22} /></button>
        <div><button aria-label="Canal anterior" {...hold('channeldown')}><ChevronDown size={22} /></button><b>Canal</b><button aria-label="Próximo canal" {...hold('channelup')}><ChevronUp size={22} /></button></div>
      </div>
      {p.playing && (
        <div className="tr-row tr-media" role="group" aria-label="Música na TV">
          <button onClick={() => media('previous')} aria-label="Música anterior"><SkipBack size={21} fill="currentColor" /></button>
          <button onClick={() => media('toggle')} aria-label="Pausar ou continuar"><Play size={17} fill="currentColor" /><Pause size={17} fill="currentColor" /></button>
          <button onClick={() => media('next')} aria-label="Próxima música"><SkipForward size={21} fill="currentColor" /></button>
          <button onClick={() => media('stop')} aria-label="Parar a música da TV"><Square size={18} fill="currentColor" /></button>
        </div>
      )}
      <h3>Aplicativos</h3>
      <div className="pg-chips tr-apps">{APPS.map(([id, name]) => <button key={id} onClick={() => run('tvopen', id)}>{name}</button>)}</div>
      <h3>Jarvis na TV</h3>
      {p.onTv ? (
        <div className="pg-chips">
          {LOOKS.map(([id, name]) => <button key={id} aria-pressed={p.look === id} onClick={() => p.onLook(id)}>{name}</button>)}
          {p.look === 'painel' && <button onClick={p.onTidy}><LayoutDashboard size={17} aria-hidden /> Arrumar widgets</button>}
          {!p.playing && p.onPhone && <button onClick={p.onHere}><Cast size={17} aria-hidden /> Tocar lá: {p.onPhone.slice(0, 24)}</button>}
          <button onClick={p.onTvMode}><LogOut size={17} aria-hidden /> Sair da TV</button>
        </div>
      ) : <div className="pg-chips"><button onClick={p.onTvMode}><Tv size={17} aria-hidden /> {p.tvOn ? 'Parar de procurar' : 'Abrir o Jarvis na TV'}</button></div>}
      <button className="tr-more" onClick={() => setMore(!more)} aria-expanded={more}><Grid3x3 size={19} aria-hidden /> {more ? 'Menos botões' : 'Números e mais botões'}</button>
      {more && <>
        <div className="tr-nums">{['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => <button key={n} onClick={() => press(n)}>{n}</button>)}{key('lastchannel', 'Canal de antes', Undo2)}<button onClick={() => press('0')}>0</button>{key('channels', 'Lista', List)}</div>
        <div className="tr-row">{key('rewind', 'Voltar', Rewind)}{key('play', 'Tocar', Play)}{key('pause', 'Pausar', Pause)}{key('stop', 'Parar', CircleStop)}{key('forward', 'Avançar', FastForward)}</div>
        <div className="tr-row">{key('guide', 'Guia', Grid3x3)}{key('info', 'Info', Info)}{key('caption', 'Legenda', Captions)}{key('tools', 'Ajustes', Wrench)}{key('exit', 'Sair', LogOut)}</div>
        <div className="tr-row tr-colors">{[['red', 'Vermelho', '#d8344a'], ['green', 'Verde', '#1f9d58'], ['yellow', 'Amarelo', '#e0b020'], ['blue', 'Azul', '#1f5eff']].map(([id, name, c]) => <button key={id} style={{ background: c }} onClick={() => press(id)} aria-label={name} />)}</div>
      </>}
    </Page>
  );
}

const CSS = `
.tr-seg{display:flex;gap:4px;padding:4px;border-radius:26px;background:#0a1026}.tr-seg button{flex:1;height:44px;border:0;border-radius:22px;background:none;color:var(--muted);font:500 16px "Geist Variable",sans-serif;transition:background .2s,color .2s}.tr-seg button[aria-pressed=true]{background:var(--acc);color:#fff}
.tr-stage{flex:none;display:grid;place-items:center;height:min(68vw,272px)}
.tr-ring{position:relative;height:100%;aspect-ratio:1;border-radius:50%;background:#0c1638;border:1px solid var(--edge)}
.tr-ring button{position:absolute;display:grid;place-items:center;border:0;padding:0;background:none;color:var(--text);touch-action:none}
.tr-ring .u,.tr-ring .d{left:25%;width:50%;height:29%}.tr-ring .l,.tr-ring .r{top:25%;height:50%;width:29%}.tr-ring .u{top:0}.tr-ring .d{bottom:0}.tr-ring .l{left:0}.tr-ring .r{right:0}
.tr-ring .ok{inset:30%;border-radius:50%;background:var(--acc);color:#fff;font:600 22px "Geist Variable",sans-serif;transition:transform .12s}.tr-ring .ok:active{transform:scale(.94)}
.tr-pad,.tr-off{align-content:center;gap:14px;padding:24px;border-radius:32px;border:1px solid var(--edge);background:radial-gradient(circle at 50% 38%,#14307f,#060a1c 78%);color:#cfe0ff;text-align:center;touch-action:none;user-select:none}
.tr-stage p{margin:0;max-width:26ch;font-size:16px;line-height:1.4}.tr-off .on{height:48px;padding:0 24px;border:0;border-radius:24px;background:var(--acc);color:#fff;font:600 16px "Geist Variable",sans-serif}
.tr-row{display:flex;gap:8px}.tr-row button,.tr-nums button{flex:1;min-width:0;min-height:58px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:0 2px;border:0;border-radius:20px;background:#0c1638;color:var(--text);font:400 13px "Geist Variable",sans-serif}
.tr-row .on{background:var(--acc)}.tr-media button{flex-direction:row}
.tr-pair{display:flex;gap:8px}.tr-pair>div{flex:1;display:flex;align-items:center;border-radius:29px;background:#0c1638}.tr-pair b{flex:1;text-align:center;font:400 14px "Geist Variable",sans-serif;color:var(--muted)}
.tr-pair button{flex:none;display:grid;place-items:center;width:52px;height:58px;padding:0;border:0;border-radius:29px;background:#0c1638;color:var(--text);touch-action:none}.tr-pair>div button{background:none}
.tr-more{display:flex;align-items:center;justify-content:center;gap:10px;min-height:50px;border:1px solid var(--edge);border-radius:25px;background:none;color:var(--text);font:500 15px "Geist Variable",sans-serif}
.tr-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.tr-nums>button:not([aria-label]){font-size:23px}.tr-colors button{min-height:40px}
`;
