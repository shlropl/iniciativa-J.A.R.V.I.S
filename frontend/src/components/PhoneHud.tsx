import { onBackButtonPress } from '@tauri-apps/api/app';
import '@fontsource-variable/geist';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type TouchEvent } from 'react';
import { Radar as RadarIcon, ArrowUp, Camera, ChevronDown, ChevronLeft, ChevronRight, Crosshair, FolderOpen, Gamepad2, GraduationCap, LayoutGrid, ListChecks, MessageSquareText, Mic, Monitor, PenLine, Newspaper, Orbit, Pencil, PersonStanding, Play, Plus, RotateCw, Settings2, Square, Trash2, Tv, X } from 'lucide-react';
import { MAIN, type Chats } from '../lib/chats';
import { onNativePhone } from '../lib/phone';
import { allowPilot } from '../lib/pilot';
import type { Creation } from '../lib/studio';
import type { Page } from '../lib/commands';
import { Glance, NewsPage, ToolsPage } from './PhonePages';
import { lessons, unlearn, type Lesson } from '../lib/teach';

/**
 * The phone's face: one living core, one line of large text, one glass dock in thumb
 * reach. Everything else (chat, activity, the PC's vitals) waits in a bottom sheet.
 * Only the layout lives here: UltronPage keeps the brain, voice and state for PC and phone.
 */
type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Line = { role: 'user' | 'ultron' | 'system'; text: string };
export type Sheet = 'chat' | 'activity' | 'pc';

const IDEAS = ['Desenha um dragão azul', 'Planeje meu dia', 'Quais são as notícias de hoje?', 'Me explique algo novo'];

/** Android's back button closes the top layer (settings, sheet, camera) before leaving the app. */
export function useBack(open: boolean, closeTop: () => void) {
  const close = useRef(closeTop);
  close.current = closeTop;
  useEffect(() => {
    if (!open || !onNativePhone()) return; // nothing to close: Android leaves the app as usual
    const listener = onBackButtonPress(() => close.current());
    return () => void listener.then((l) => l.unregister()).catch(() => undefined);
  }, [open]);
}

function greeting(name: string) {
  const h = new Date().getHours();
  return `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}${name ? `, ${name}` : ''}`;
}

function useLying(): boolean {
  const [lying, setLying] = useState(() => matchMedia('(orientation:landscape)').matches);
  useEffect(() => {
    const m = matchMedia('(orientation:landscape)');
    const change = () => setLying(m.matches);
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, []);
  return lying;
}

const TEACH = 'Let me teach you to ';

/** What you taught Ultron, with every step it will do. Nothing to show: nothing on the screen. */
/** Can Pilot run on this phone: too old, not allowed yet, or ready. */
export type PilotCard = 'old' | 'off' | 'ready';

function Lessons({ onRun }: { onRun: (name: string) => void }) {
  const [list, setList] = useState<Lesson[]>([]);
  const load = () => void lessons().then(setList);
  useEffect(load, []);
  if (!list.length) return null;
  return (
    <div className="ph-lessons">
      <h3>Tasks you taught me</h3>
      {list.map((l) => (
        <details key={l.name}>
          <summary>{l.name}</summary>
          <ol>{l.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="ph-give">
            <button onClick={() => onRun(l.name)}><Play size={16} aria-hidden /> Do it</button>
            <button onClick={() => window.confirm(`Forget “${l.name}”?`) && void unlearn(l.name).then(load)}><Trash2 size={16} aria-hidden /> Forget</button>
          </div>
        </details>
      ))}
    </div>
  );
}

/** Pick, start, rename and delete a saved chat. */
export function ChatBar(p: {
  linked: boolean;
  chats: Chats;
  onChat: (id: string) => void;
  onNewChat: () => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
}) {
  const { open, list } = p.chats;
  const title = list.find((c) => c.id === open)?.title || 'New chat';
  const rename = () => {
    const name = window.prompt('Name of this chat', title);
    if (name?.trim()) p.onRenameChat(open, name);
  };
  const remove = () => {
    const pc = open === MAIN && p.linked ? ' Your PC keeps its copy.' : '';
    if (window.confirm(`Delete “${title}”? This can’t be undone.${pc}`)) p.onDeleteChat(open);
  };
  return (
    <div className="ph-chats">
      <select value={open} onChange={(e) => p.onChat(e.target.value)} aria-label="Saved chats">
        {list.map((c) => <option key={c.id} value={c.id}>{c.id === MAIN && c.title === 'Main chat' ? 'Conversa principal' : c.title || 'Conversa nova'}</option>)}
      </select>
      <button className="ph-ico" onClick={rename} aria-label="Rename this chat"><Pencil size={20} /></button>
      <button className="ph-ico" onClick={remove} aria-label="Delete this chat"><Trash2 size={20} /></button>
      <button className="ph-ico" onClick={p.onNewChat} aria-label="New chat"><Plus size={22} /></button>
    </div>
  );
}

export function PhoneHud(p: Parameters<typeof ChatBar>[0] & {
  phase: Phase;
  local: boolean; // Gemma, on this phone, is answering
  log: Line[];
  heard: string;
  callMe: string;
  look: 'orb' | 'humanoid';
  waking: boolean; // the humanoid is loading
  update: boolean; // a new version is out: a dot on Settings
  vision: boolean;
  pilot: boolean;
  confirm: boolean; // a reply waits for your yes
  onPilot: () => void;
  draft: string;
  orb: ReactNode;
  activity: ReactNode;
  tv: boolean; // big and lying down, for the TV through Smart View
  onTv: () => void;
  tvOn: boolean; // the TV has its own page, or is being looked for
  remote: ReactNode; // the page with the TV's controller
  board: ReactNode; // the page with the board
  onLie: (on: boolean) => void;
  using: string; // the tool at work
  pc: ReactNode;
  projects: ReactNode;
  page: Page; // projects on the left, tools on the right, news below
  onPage: (page: Page) => void;
  sheet: Sheet | null;
  onSheet: (s: Sheet | null) => void;
  onLook: () => void;
  onFile: (c: Creation) => void;
  onVision: () => void;
  onRadar: () => void;
  onSettings: () => void;
  onCore: () => void;
  onDraft: (s: string) => void;
  onAsk: (s: string) => void;
}) {
  const { phase, log } = p;
  const native = onNativePhone(); // Pilot, lessons and the humanoid need the Android app
  const chatRef = useRef<HTMLDivElement>(null);
  const lying = useLying();
  const wide = native && lying && !p.tv && !p.vision;
  const icons = wide;
  const tab = p.sheet ?? (wide ? 'chat' : null);
  const [talked, setTalked] = useState(false); // since opening: old history isn't a headline
  useEffect(() => {
    if (phase === 'thinking' || phase === 'speaking') setTalked(true); // an instant answer never thinks
  }, [phase]);
  useEffect(() => {
    if (tab === 'chat') chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [tab, log]);

  const last = log[log.length - 1];
  const reply = [...log].reverse().find((l) => l.role === 'ultron' && l.text)?.text ?? '';
  const asked = [...log].reverse().find((l) => l.role === 'user')?.text ?? '';
  const waiting = phase === 'thinking' && !(last?.role === 'ultron' && last.text);
  const head = p.heard || (waiting ? asked : talked && reply ? reply : p.vision ? '' : greeting(p.callMe));
  const size = head.length < 70 ? 'l' : head.length < 190 ? 'm' : 's';
  const state = { idle: 'Toque no núcleo para falar', listening: 'Ouvindo', thinking: p.local ? 'Pensando neste celular. A primeira resposta demora mais.' : p.using || 'Pensando', speaking: 'Falando' }[phase];
  const busy = phase === 'thinking' || phase === 'speaking';
  const typed = !!p.draft.trim();
  const note = last?.role === 'system' ? last.text : p.waking ? 'O visual humanoide está carregando. Ele precisa de internet.' : '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!typed) return;
    p.onAsk(p.draft.trim());
    p.onDraft('');
    (document.activeElement as HTMLElement | null)?.blur(); // keyboard away: the answer needs the room
  };

  // The chat, the Ateliê and the rest: a sheet upright, always open beside the core when the phone lies down.
  const panel = (
          <>
            <header>
              <div className="ph-tabs" role="tablist">
                {(['chat', 'activity', 'pc'] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} onClick={() => p.onSheet(t)}>
                    {{ chat: 'Conversa', activity: 'Ações', pc: 'PC' }[t]}
                  </button>
                ))}
              </div>
              {!wide && <button className="ph-ico" onClick={() => p.onSheet(null)} aria-label="Close"><X size={22} /></button>}
            </header>
            {tab === 'chat' && <ChatBar {...p} />}
            <div className="ph-body" ref={chatRef} role="tabpanel">
              {tab === 'chat' &&
                (log.length ? (
                  log.map((l, i) => <p key={i} className={`ph-msg ph-${l.role}`}>{l.text || '···'}</p>)
                ) : (
                  <p className="ph-empty">Suas conversas com o Jarvis aparecem aqui.</p>
                ))}
              {tab === 'activity' && p.activity}
              {tab === 'pc' && p.pc}
            </div>
          </>
  );

  // Swipes: sideways for the pages, up for the news. A page goes away the way it came.
  const from = useRef<{ x: number; y: number; top: boolean } | null>(null);
  const down = (e: TouchEvent) => {
    const el = e.target as HTMLElement;
    const { clientX: x, clientY: y } = e.touches[0];
    from.current = !native || p.tv || p.vision || p.sheet || e.touches.length > 1 || el.closest('input,textarea,select,pre,.pg-row,.at-scrim,.at-big,.ph-side,.tr-stage,.tr-pair,.lz-page') ? null : { x, y, top: (el.closest('.pg-body,.ph-head')?.scrollTop ?? 0) <= 0 };
  };
  const up = (e: TouchEvent) => {
    if (!from.current) return;
    const [dx, dy] = [e.changedTouches[0].clientX - from.current.x, e.changedTouches[0].clientY - from.current.y];
    const way = Math.abs(dx) > 70 && Math.abs(dx) > 1.6 * Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : Math.abs(dy) > 90 && Math.abs(dy) > 1.6 * Math.abs(dx) ? (dy > 0 ? 'down' : 'up') : '';
    const to = { home: { right: 'projects', left: 'tools', up: 'news' }, projects: { left: 'home' }, tools: { right: 'home' }, remote: { right: 'tools' }, board: {}, news: { down: from.current.top ? 'home' : '' } }[p.page] as Record<string, Page | ''>;
    from.current = null;
    if (to[way]) p.onPage(to[way] as Page);
  };
  const leave = (act: () => void) => () => (p.onPage('home'), act());
  const nav = native && !p.tv && !p.vision && (
    <nav className="ph-nav" aria-label="Páginas">
      <button className="ph-to-left" onClick={() => p.onPage('projects')} aria-label="Projetos">{icons ? <FolderOpen size={22} /> : <ChevronLeft size={34} strokeWidth={1.5} />}</button>
      <button className="ph-to-down" onClick={() => p.onPage('news')} aria-label="Notícias">{icons ? <Newspaper size={22} /> : <ChevronDown size={34} strokeWidth={1.5} />}</button>
      <button className="ph-to-right" onClick={() => p.onPage('tools')} aria-label="Funções">{icons ? <LayoutGrid size={22} /> : <ChevronRight size={34} strokeWidth={1.5} />}</button>
    </nav>
  );

  return (
    <div className={`ph ${p.vision ? 'ph-seeing' : p.tv ? 'ph-tv' : wide ? 'ph-wide' : native ? 'ph-clean' : ''}`} onTouchStart={down} onTouchEnd={up}>
      <style>{CSS}</style>
      <div className="ph-aura" aria-hidden />

      <header className="ph-top">
        {native && !p.tv ? <Glance /> : (
          <div className="ph-id">
            <b>JARVIS</b>
            <span className={p.linked ? 'on' : ''}>{p.linked ? 'Ligado ao seu PC' : native ? 'Só no celular' : 'Não ligado'}</span>
          </div>
        )}
        {icons && nav}
        {p.tvOn && !p.tv && !p.vision && <button className="ph-ico on" onClick={() => p.onPage('remote')} aria-label="Controle da TV"><Tv size={22} /></button>}
        {p.tv && <button className="ph-ico on" onClick={p.onTv} aria-pressed aria-label="Sair do Modo TV"><Tv size={22} /></button>}
        {!icons && (
          <button className="ph-ico" onClick={() => p.onSheet('chat')} aria-label="Chat and activity">
            <MessageSquareText size={22} />
          </button>
        )}
        <button className={`ph-ico ${p.update ? 'ph-dot' : ''}`} onClick={p.onSettings} aria-label={p.update ? 'Settings, an update is ready' : 'Settings'}>
          <Settings2 size={22} />
        </button>
      </header>

      {native && !p.tv && !icons && !p.vision && <h1 className="ph-name">J.A.R.V.I.S.</h1>}

      <button className="ph-core" onClick={p.onCore} aria-label={phase === 'idle' ? 'Start talking' : phase === 'listening' ? 'Stop listening' : 'Interrupt'}>
        <svg viewBox="0 0 400 400" aria-hidden>
          <circle cx="200" cy="200" r="190" strokeWidth="6" strokeDasharray="1 8.95" />
          <circle cx="200" cy="200" r="176" strokeWidth="1.5" strokeDasharray="120 1000" className="arc" />
        </svg>
        {p.orb}
      </button>

      {(head || note) && (
        <section className="ph-say" aria-live="polite">
          <p className="ph-state">{state}</p>
          {head && <p className={`ph-head ph-${size} ${waiting ? 'ph-wait' : ''}`}>{head}</p>}
          {p.tv && !talked && !p.heard && <p className="ph-tip">Diga “Jarvis, quais são as notícias?”, “desenha um dragão” ou “sai do Modo TV”</p>}
          {note && <p className="ph-note" role="status">{note}</p>}
        </section>
      )}

      {p.confirm && !p.vision && (
        <div className="ph-confirm">
          <button className="on" onClick={() => p.onAsk('Sim')}>Enviar</button>
          <button onClick={() => p.onAsk('Não')}>Não enviar</button>
        </div>
      )}

      {!talked && !p.vision && !native && (
        <div className="ph-ideas">
          <button onClick={p.onVision}><Camera size={16} aria-hidden /> Pergunte sobre o que você vê</button>
          {IDEAS.map((i) => <button key={i} onClick={() => p.onAsk(i)}>{i}</button>)}
        </div>
      )}

      {!icons && nav}

      <form className={`ph-dock ph-dock-${phase}`} onSubmit={submit}>
        <button type="button" className={`ph-ico ${p.vision ? 'on' : ''}`} onClick={p.onVision} aria-pressed={p.vision} aria-label={p.vision ? 'Close the camera' : 'Open the camera'}>
          <Camera size={22} />
        </button>
        {native && (
          <button type="button" className={`ph-ico ${p.pilot ? 'on' : ''}`} onClick={p.onPilot} aria-pressed={p.pilot} aria-label={p.pilot ? 'Switch Pilot off' : 'Switch Pilot on'}>
            <Crosshair size={22} />
          </button>
        )}
        <label className="sr-only" htmlFor="ph-input">Message Jarvis</label>
        <input id="ph-input" value={p.draft} onChange={(e) => p.onDraft(e.target.value)} placeholder={p.pilot ? 'O que eu faço?' : p.vision ? 'Pergunte sobre isto' : 'Fale com o Jarvis'} autoComplete="off" enterKeyHint="send" />
        {typed ? (
          <button type="submit" className="ph-go" aria-label="Send"><ArrowUp size={24} /></button>
        ) : (
          <button type="button" className="ph-go" onClick={p.onCore} aria-label={busy ? 'Stop' : phase === 'listening' ? 'Stop listening' : 'Talk'}>
            {busy ? <Square size={18} fill="currentColor" /> : phase === 'listening' ? <span className="ph-bars" aria-hidden><i /><i /><i /><i /></span> : <Mic size={24} />}
          </button>
        )}
      </form>

      {wide && <section className="ph-side" aria-label="Conversa">{panel}</section>}
      {native && !p.vision && p.page === 'projects' && p.projects}
      {native && !p.vision && p.page === 'remote' && p.remote}
      {native && !p.vision && p.page === 'board' && p.board}
      {native && !p.vision && p.page === 'news' && <NewsPage onHome={() => p.onPage('home')} />}
      {native && !p.vision && p.page === 'tools' && (
        <ToolsPage onHome={() => p.onPage('home')} onFile={p.onFile} onAsk={(s) => (p.onPage('home'), p.onAsk(s))} tools={[
          { name: 'Controle da TV', icon: Gamepad2, act: () => p.onPage('remote') },
          { name: 'Lousa', icon: PenLine, act: () => p.onPage('board') },
          { name: 'Câmera', icon: Camera, act: leave(p.onVision) },
          { name: 'Radar', icon: RadarIcon, act: leave(p.onRadar) },
          { name: 'Conversa', icon: MessageSquareText, act: leave(() => p.onSheet('chat')) },
          { name: 'Pilot, usa o celular', icon: Crosshair, act: leave(p.onPilot), on: p.pilot },
          { name: 'Ensinar uma tarefa', icon: GraduationCap, act: leave(() => (p.onDraft(TEACH), document.getElementById('ph-input')?.focus())) },
          { name: p.tvOn ? 'Sair do Modo TV' : 'Modo TV', icon: Tv, act: leave(p.onTv), on: p.tvOn },
          { name: lying ? 'Deixar em pé' : 'Deitar a tela', icon: RotateCw, act: leave(() => p.onLie(!lying)) },
          { name: p.look === 'orb' ? 'Visual humanoide' : 'Visual do núcleo', icon: p.look === 'orb' ? PersonStanding : Orbit, act: leave(p.onLook) },
          { name: 'O que eu fiz', icon: ListChecks, act: leave(() => p.onSheet('activity')) },
          { name: 'Meu PC', icon: Monitor, act: leave(() => p.onSheet('pc')) },
          { name: 'Configurações', icon: Settings2, act: p.onSettings, dot: p.update },
        ]} />
      )}
      {p.sheet && !wide && (
        <div className="ph-scrim" onClick={() => p.onSheet(null)}>
          <section className="ph-sheet" role="dialog" aria-label="Chat and activity" onClick={(e) => e.stopPropagation()}>
            {panel}
          </section>
        </div>
      )}

    </div>
  );
}

/** What the tip banner says under it when you tap Pilot, and its button. */
export function PilotAbout({ state, onRun }: { state: PilotCard; onRun: (task: string) => void }) {
  if (state === 'old') return <p>Pilot needs Android 11 or newer.</p>;
  if (state === 'off')
    return (
      <div className="ph-about">
        <p>To use Pilot, allow it once: in Android’s Accessibility settings, open <b>Jarvis Pilot</b> and switch it on. Then come back here.</p>
        <p>Already on, or does Android say it’s malfunctioning? Switch it off and on again.</p>
        <p>Is it greyed out? Open Jarvis’s App info in Android settings, tap the three dots, then “Allow restricted settings”.</p>
      </div>
    );
  return (
    <div className="ph-about">
      <p>Pilot sends the words on your screen to the AI you chose. It asks before it sends, buys or deletes, never types passwords, and stays out of banking apps. Stop it with STOP.</p>
      <Lessons onRun={onRun} />
    </div>
  );
}
export function PilotButton({ state, onStart }: { state: PilotCard; onStart: () => void }) {
  if (state === 'old') return null;
  return state === 'off' ? (
    <button className="ph-start" onClick={() => void allowPilot()}>Open Android settings</button>
  ) : (
    <button className="ph-start" onClick={onStart}>Start Pilot</button>
  );
}

const CSS = `
.jv-phone{--text:#f0f3ff;--muted:#a9aecd;--glass:rgba(9,13,34,.62);--edge:rgba(255,255,255,.13);--warm:#4a83ff;--spring:cubic-bezier(.2,.9,.25,1.15);
  background:#020105;font-family:"Geist Variable",Roboto,system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.jv-phone .jv-splash .jv-brand{font:300 30px/1 "Geist Variable",sans-serif;letter-spacing:.34em;margin-right:-.34em}
.jv-phone .jv-splash .jv-sub{font-family:"Geist Variable",sans-serif}
.jv-phone button:active{opacity:.65}
.jv-phone .jv-grid{display:none}
.ph{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;
  padding:max(env(safe-area-inset-top),36px) 0 max(env(safe-area-inset-bottom),20px)}
.ph>*{position:relative}
.ph-aura{position:absolute!important;inset:0;z-index:-1;pointer-events:none;overflow:hidden;transition:opacity .8s;opacity:.55}
.ph-aura::before,.ph-aura::after{content:"";position:absolute;width:130vw;height:62vh;left:-15vw;bottom:-34vh;border-radius:50%;will-change:transform;
  background:radial-gradient(closest-side,color-mix(in srgb,var(--acc) 62%,transparent),transparent);animation:ph-drift 13s ease-in-out infinite alternate}
.ph-aura::after{width:90vw;height:44vh;left:35vw;bottom:-26vh;background:radial-gradient(closest-side,color-mix(in srgb,var(--warm) 42%,transparent),transparent);animation:ph-drift 9s ease-in-out infinite alternate-reverse}
.jv-listening .ph-aura,.jv-speaking .ph-aura{opacity:1}
.jv-thinking .ph-aura{opacity:.85}
.jv-thinking .ph-aura::before,.jv-thinking .ph-aura::after{animation-duration:2.4s}
@keyframes ph-drift{from{transform:translate3d(-7%,4%,0) scale(1)}to{transform:translate3d(9%,-7%,0) scale(1.12)}}
.jv-look-humanoid .ph-aura{opacity:.35}
.ph-top{display:flex;align-items:center;gap:8px;padding:8px 12px 8px 22px}
.ph-id{flex:1;min-width:0}
.ph-id b{display:block;font-weight:500;font-size:15px;letter-spacing:.26em}
.ph-id span{display:flex;align-items:center;gap:7px;margin-top:3px;font-size:13px;color:var(--muted)}
.ph-id span::before{content:"";width:7px;height:7px;border-radius:50%;border:1.5px solid var(--muted)}
.ph-id span.on::before{border-color:#4be08a;background:#4be08a}
.ph-ico{flex:none;display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;background:none;color:var(--text);transition:background .2s,opacity .12s}
.ph-ico.on{background:var(--text);color:#05051a}
.ph-dot{position:relative}.ph-dot::after{content:"";position:absolute;top:10px;right:10px;width:9px;height:9px;border-radius:50%;background:color-mix(in srgb,var(--acc) 60%,var(--warm));box-shadow:0 0 0 2px #020105}
.ph-core{align-self:center;flex:0 1 auto;display:block;width:min(100vw,50dvh);aspect-ratio:1;min-height:0;margin:auto 0 0;padding:0;border:0;background:none;border-radius:50%}
.ph-core .jv-canvas{position:absolute;inset:0;width:100%;height:100%}
/* no taps: as it turns, the ring's square corners reach over the top buttons */
.ph-core svg{pointer-events:none;position:absolute;inset:3%;width:94%;height:94%;fill:none;stroke:var(--acc);opacity:.34;animation:jv-rot 90s linear infinite;transition:opacity .5s}
.ph-core svg .arc{opacity:0;transition:opacity .4s;transform-origin:center;stroke:var(--warm);stroke-linecap:round}
.jv-thinking .ph-core svg{opacity:.8}
.jv-thinking .ph-core svg .arc{opacity:1;animation:jv-rot 1.3s linear infinite}
.jv-look-humanoid .ph-core{opacity:0;flex:1 1 auto;height:0}
.jv-look-humanoid .ph::after{content:"";position:absolute;inset:auto 0 0;height:52%;z-index:-1;background:linear-gradient(transparent,rgba(2,1,5,.92) 62%);pointer-events:none}
.ph-say{flex:0 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;padding:4px 26px 18px;margin-bottom:auto;text-align:center}
.jv-look-humanoid .ph-say{margin-bottom:0}
.ph-state{margin:0 0 10px;font-size:14px;color:var(--muted)}
.jv-listening .ph-state,.jv-speaking .ph-state{color:color-mix(in srgb,var(--acc) 45%,#fff)}
.ph-head{margin:0;max-width:34ch;min-height:0;overflow-y:auto;overflow-wrap:anywhere;text-wrap:balance;font-weight:300;letter-spacing:-.02em;color:var(--text);scrollbar-width:none;animation:ph-up .5s var(--spring)}
.ph-l{font-size:33px;line-height:1.16}.ph-m{font-size:23px;line-height:1.32;letter-spacing:-.01em}.ph-s{max-height:30dvh;font-size:18px;line-height:1.45;font-weight:400;letter-spacing:0;text-wrap:pretty}
.ph-wait{background:linear-gradient(100deg,rgba(240,243,255,.62) 35%,#fff 50%,rgba(240,243,255,.62) 65%) 0/260% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:ph-shine 1.7s linear infinite}
@keyframes ph-shine{from{background-position:130% 0}to{background-position:-30% 0}}
@keyframes ph-up{from{opacity:0;transform:translateY(14px)}}
.ph-note{margin:14px 0 0;padding:10px 16px;border-radius:16px;background:var(--glass);font-size:14px;line-height:1.45;color:var(--text)}
.ph-core:has(~.ph-confirm){width:min(100vw,34dvh)}
@media (max-height:700px){.ph-core:has(~.ph-confirm){width:20dvh}}
.ph-confirm{flex:none;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:0 14px 14px}
.ph-confirm button{height:56px;border:1px solid var(--edge);border-radius:28px;background:var(--glass);color:var(--text);font:500 16px "Geist Variable",sans-serif}
.ph-confirm .on{border:0;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--acc) 78%,var(--warm)),color-mix(in srgb,var(--acc) 72%,#000))}
.ph-ideas{flex:none;display:flex;gap:8px;overflow-x:auto;padding:0 16px 14px;scrollbar-width:none;scroll-snap-type:x proximity;scroll-padding:16px}
.ph-ideas button,.pv-asks button{flex:none;display:inline-flex;align-items:center;gap:8px;height:48px;padding:0 18px;border:1px solid var(--edge);border-radius:24px;background:var(--glass);color:var(--text);font:400 15px "Geist Variable",sans-serif;scroll-snap-align:start}
.ph-dock{flex:none;display:flex;align-items:center;gap:4px;margin:0 14px 6px;padding:7px;border-radius:36px;background:#0b1130;box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 0 0 1px var(--edge),0 12px 40px rgba(0,0,0,.5)}
.ph-dock::before{content:"";position:absolute;inset:-22px 2%;z-index:-1;border-radius:50px;background:radial-gradient(closest-side,var(--warm),transparent);opacity:.16;transition:opacity .5s;pointer-events:none}
.ph-dock-listening::before,.ph-dock-speaking::before{opacity:.45}
.ph-dock-thinking::before{opacity:.5}
.ph-dock input{flex:1;min-width:0;height:56px;padding:0 6px;border:0;background:none;color:var(--text);font:400 17px "Geist Variable",sans-serif}
.ph-dock input:focus-visible{outline:none!important}
.ph-dock:focus-within{box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--acc) 70%,#fff),0 12px 40px rgba(0,0,0,.5)}
.ph-dock input::placeholder{color:var(--muted);opacity:1}
.ph-go{flex:none;display:grid;place-items:center;width:56px;height:56px;padding:0;border:0;border-radius:50%;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--acc) 78%,var(--warm)),color-mix(in srgb,var(--acc) 72%,#000));box-shadow:inset 0 1px 1px rgba(255,255,255,.4);transition:border-radius .35s var(--spring)}
.ph-dock-thinking .ph-go,.ph-dock-speaking .ph-go{border-radius:19px}
.ph-bars{display:flex;align-items:center;gap:4px;height:24px}
.ph-bars i{width:4px;height:100%;border-radius:2px;background:#fff;transform:scaleY(.3);animation:ph-bar .8s ease-in-out infinite alternate}
.ph-bars i:nth-child(2){animation-delay:-.5s}.ph-bars i:nth-child(3){animation-delay:-.2s}.ph-bars i:nth-child(4){animation-delay:-.7s}
@keyframes ph-bar{to{transform:scaleY(1)}}
.ph-scrim{position:absolute!important;inset:0;z-index:5;display:flex;align-items:flex-end;background:rgba(0,0,0,.6);animation:jv-fade .2s}
.ph-sheet{display:flex;flex-direction:column;width:100%;height:78dvh;border-radius:32px 32px 0 0;background:#080817;box-shadow:inset 0 1px 0 rgba(255,255,255,.14);animation:ph-rise .42s cubic-bezier(.2,.9,.25,1)}
@keyframes ph-rise{from{transform:translateY(100%)}}
.ph-sheet>header{display:flex;align-items:center;justify-content:space-between;padding:14px 12px 10px 16px}
.ph-tabs{display:flex;padding:4px;border-radius:28px;background:rgba(255,255,255,.07)}
.ph-tabs button{min-height:48px;padding:0 14px;border:0;border-radius:24px;background:none;color:var(--muted);font:500 15px "Geist Variable",sans-serif;transition:background .25s,color .25s}
.ph-tabs button[aria-selected=true],.ph-tabs button[aria-pressed=true]{background:var(--text);color:#05051a}
.ph-chats{flex:none;display:flex;align-items:center;gap:4px;padding:0 12px 8px 18px}
.ph-chats select{flex:1;min-width:0;height:48px;padding:0 14px;border:1px solid var(--edge);border-radius:16px;background:#0b0b1d;color:var(--text);font:400 16px "Geist Variable",sans-serif;text-overflow:ellipsis}
.ph-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:8px 18px max(env(safe-area-inset-bottom),24px)}
.ph-msg{flex:none;margin:0;max-width:86%;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.ph-msg.ph-user{align-self:flex-end;padding:11px 16px;border-radius:22px 22px 6px 22px;background:color-mix(in srgb,var(--acc) 34%,#08081c)}
.ph-msg.ph-ultron{align-self:flex-start;padding:4px 0}
.ph-msg.ph-system{align-self:center;text-align:center;font-size:14px;color:var(--muted)}
.ph-about{display:flex;flex-direction:column;gap:8px;width:100%}
.ph-give{display:flex;gap:8px;padding:0 16px}
.ph-give button{flex:1;height:48px;border:1px solid var(--edge);border-radius:24px;background:var(--glass);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.ph-start{flex:none;height:54px;margin:0 16px;border:0;border-radius:27px;background:var(--text);color:#05051a;font:600 17px "Geist Variable",sans-serif}
.ph-lessons{padding:0 16px}.ph-lessons h3{margin:6px 0;font:500 17px "Geist Variable",sans-serif}
.ph-lessons summary{min-height:48px;display:flex;align-items:center;font-size:16px;overflow-wrap:anywhere}.ph-lessons summary::after{content:"+";margin-left:auto;padding-left:12px;font-size:22px;color:var(--muted)}.ph-lessons details[open]>summary::after{content:"–"}
.ph-lessons ol{list-style:decimal;margin:0 0 12px;padding-left:22px;font-size:15px;line-height:1.6;color:var(--muted)}.ph-lessons .ph-give{padding:0 0 12px}.ph-lessons .ph-give button{display:inline-flex;align-items:center;justify-content:center;gap:8px}
.ph-empty{margin:auto;max-width:28ch;text-align:center;font-size:16px;line-height:1.5;color:var(--muted)}
.ph-body .jv-feed{max-height:none;gap:16px}
.ph-body .jv-feed b,.ph-body .jv-feed time,.ph-body .jv-meter span,.ph-body .jv-meter b,.ph-body dt{font-family:"Geist Variable",sans-serif;font-size:14px;letter-spacing:0;text-transform:none}
.ph-body .jv-feed b{color:var(--text)}.ph-body .jv-feed span{font-size:14px}
.ph-body .jv-meters{grid-template-columns:1fr;gap:18px}
.ph-body dl{display:grid;grid-template-columns:auto 1fr;gap:12px;margin:10px 0 0;font-size:15px}
.ph-body dt{color:var(--muted)}.ph-body dd{margin:0;text-align:right;overflow-wrap:anywhere}
.ph-seeing .ph-core,.ph-seeing .ph-aura,.ph-seeing .ph-top{display:none}
.ph-seeing{pointer-events:none;justify-content:flex-end}.ph-seeing>*{pointer-events:auto}
.ph-seeing .ph-say{margin:0 14px 78px;padding:16px 20px;border-radius:26px;background:rgba(4,4,14,.78);text-align:left;align-items:flex-start}
.ph-seeing .ph-head{max-width:none;font-size:18px;line-height:1.42;font-weight:400;letter-spacing:0;max-height:30dvh;text-wrap:pretty}
.ph-seeing .ph-note{margin:0;padding:0;background:none}
.jv-phone .jv-drawer{width:100%;border:0;background:#04040d;gap:22px;padding:max(env(safe-area-inset-top),36px) 20px max(env(safe-area-inset-bottom),28px)}
.jv-phone .jv-drawer h2{font:400 28px/1 "Geist Variable",sans-serif;letter-spacing:-.02em;text-transform:none;color:var(--text)}
.jv-phone .jv-drawer label,.jv-phone .jv-drawer fieldset{font-size:15px}
.jv-phone .jv-drawer legend{font-size:18px;font-weight:500;color:var(--text);margin-bottom:12px}
.jv-phone .jv-drawer select,.jv-phone .jv-drawer label>input:not([type]),.jv-phone .jv-drawer label>input[type=password]{width:100%;min-width:0;height:52px;padding:0 14px;border:1px solid var(--edge);border-radius:16px;background:#0b0b1d;color:var(--text);font:400 16px "Geist Variable",sans-serif}
.jv-phone .jv-drawer .jv-icon{width:48px;height:48px;border-radius:50%;border:0;background:rgba(255,255,255,.08)}
.jv-phone .jv-drawer .jv-reset{height:52px;border-radius:26px;border-color:var(--edge);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.jv-phone .pl-mode button{flex:1}
.jv-phone [role=switch]{appearance:none;flex:none;position:relative;width:56px;height:32px;margin:0;border-radius:16px;background:rgba(255,255,255,.16);transition:background .2s}
.jv-phone [role=switch]::before{content:"";position:absolute;inset:-8px}
.jv-phone [role=switch]::after{content:"";position:absolute;left:4px;top:4px;width:24px;height:24px;border-radius:50%;background:var(--text);transition:transform .2s}
.jv-phone [role=switch]:checked{background:var(--acc)}.jv-phone [role=switch]:checked::after{transform:translateX(24px)}
.jv-phone .jv-drawer .jv-go{display:flex;align-items:center;justify-content:center;gap:10px}
.jv-phone .jv-drawer details{display:flex;flex-direction:column;gap:14px;border-top:1px solid var(--edge)}
.jv-phone .jv-drawer details>*{margin-bottom:14px}.jv-phone .jv-drawer details .jv-reset{width:100%}
.jv-phone .jv-drawer summary{min-height:48px;display:flex;align-items:center;margin:0;color:var(--text)}
.jv-phone .jv-drawer summary::after{content:"+";margin-left:auto;font-size:24px;font-weight:300;color:var(--muted)}.jv-phone .jv-drawer details[open]>summary::after{content:"–"}
.jv-phone .jv-drawer .jv-hint{font-size:15px;line-height:1.45}
.jv-phone .jv-swatches{justify-content:space-between;gap:4px}
.ph-ideas::-webkit-scrollbar,.ph-head::-webkit-scrollbar,.pv-asks::-webkit-scrollbar{display:none}
@media (max-height:640px){.ph-ideas{display:none}.ph-l{font-size:24px}} /* the keyboard is open */
@media (orientation:landscape) and (max-height:520px){.ph-core{width:min(38vw,42dvh)}.ph-ideas{display:none}.ph-l{font-size:24px}}
/* A tela limpa: o núcleo no meio e três setas transparentes que levam às páginas. */
.ph-now b{font-size:27px!important;font-weight:300!important;letter-spacing:-.01em!important;font-variant-numeric:tabular-nums}.ph-now span::before{display:none}.ph-now span{white-space:pre}
.ph-name{margin:4vh 0 0;text-align:center;font:300 26px/1 "Geist Variable",sans-serif;letter-spacing:.24em;text-indent:.24em;color:#eaf1ff;text-shadow:0 0 22px var(--acc)}
.ph-nav button{display:grid;place-items:center;width:52px;height:72px;padding:0;border:0;background:none;color:var(--text);opacity:.42}
.ph-clean .ph-nav{align-self:center;flex:none}
.ph-clean .ph-to-left,.ph-clean .ph-to-right{position:fixed;top:calc(50% - 64px);z-index:1}.ph-clean .ph-to-left{left:0}.ph-clean .ph-to-right{right:0}
.ph-clean .ph-nav .ph-to-down{width:96px;height:48px;margin-bottom:4px}
.ph-clean:has(#ph-input:focus) .ph-name,.ph-clean:has(#ph-input:focus) .ph-nav{display:none}
.ph-wide .ph-nav{display:flex}.ph-wide .ph-nav button{width:44px;height:48px;opacity:1}
/* Deitado na mão: o núcleo de um lado, a conversa e a caixa de texto do outro. */
.jv-phone .ph.ph-wide{display:grid;grid-template:auto minmax(0,1fr) auto auto/38% minmax(0,1fr);padding:10px max(env(safe-area-inset-right),14px) 8px max(env(safe-area-inset-left),14px)}
.ph-wide .ph-top{grid-area:1/1;padding:0;gap:0}.ph-wide .ph-top .ph-ico{width:44px}
.ph-wide .ph-core{grid-area:2/1/4/2;align-self:center;justify-self:center;width:min(32vw,58vh);margin:0}
.ph-wide .ph-say{grid-area:4/1;margin:0;padding:0 8px 6px;align-self:end}.ph-wide .ph-head{display:none}.ph-wide .ph-state{margin:0}
.ph-wide .ph-note{margin:6px 0 0;padding:6px 12px;font-size:13px;max-height:24vh;overflow-y:auto}
.ph-side{grid-area:1/2/3/3;display:flex;flex-direction:column;min-height:0;margin-left:12px;border-radius:24px;background:rgba(8,8,23,.72);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}
.ph-side>header{flex:none;padding:8px 10px 6px}.ph-side .ph-tabs button{min-height:38px}.ph-side .ph-chats{padding:0 8px 4px 12px}.ph-side .ph-chats select{height:40px}
.ph-side .ph-body{padding:6px 14px 12px}
.ph-wide .ph-ideas{display:none}
.ph-wide .ph-confirm{grid-area:3/2;padding:8px 0 0 12px}.ph-wide .ph-confirm button{height:44px}
.ph-wide .ph-dock{grid-area:4/2;margin:8px 0 0 12px;padding:4px}.ph-wide .ph-dock input,.ph-wide .ph-go{height:46px}.ph-wide .ph-go{width:46px}
@media (max-height:240px){.ph-wide .ph-side,.ph-wide .ph-core{display:none}} /* the keyboard took the room */
/* O Modo TV: medidas pela altura da tela, para ler do sofá. */
.jv-phone .ph.ph-tv{display:grid;grid-template:auto 1fr auto/40% 1fr;align-items:center;padding:3vh max(env(safe-area-inset-right),3vw) 3vh max(env(safe-area-inset-left),3vw)}
.ph-tv .ph-top{grid-column:1/3;padding:0}
.ph-tv .ph-core{grid-row:2/4;grid-column:1;justify-self:center;width:min(38vw,74vh);margin:0}
.ph-tv .ph-say{grid-row:2;grid-column:2;align-items:flex-start;align-self:center;max-height:74vh;margin:0;padding:0 0 0 3vw;text-align:left}
.ph-tv .ph-state{font-size:4.6vh;margin-bottom:2.5vh}.ph-tv .ph-tip{margin:4vh 0 0;font-size:4.8vh;line-height:1.4;color:var(--muted)}
.ph-tv .ph-head{max-width:none;max-height:58vh;text-wrap:pretty}
.ph-tv .ph-l{font-size:12vh}.ph-tv .ph-m{font-size:8vh}.ph-tv .ph-s{font-size:5.8vh}
.ph-tv .ph-note{font-size:4.4vh}
.ph-tv .ph-dock,.ph-tv .ph-ideas{display:none}
.ph-tv .ph-confirm{grid-row:3;grid-column:2;width:auto;padding:0 0 0 3vw}
.ph-tv .ph-sheet{height:100dvh;border-radius:0}
@media (prefers-reduced-motion:reduce){.ph *,.ph *::before,.ph *::after{animation:none!important}.ph-wait{background:none;color:var(--text)}}
`;
