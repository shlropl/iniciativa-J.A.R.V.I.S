import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type TouchEvent } from 'react';
import { AppWindow, ArrowUp, Box, Code, Copy, Download, Image, Maximize2, Plus, Search, SlidersHorizontal, Trash2, Tv, X } from 'lucide-react';
import { errorText } from '../lib/brain';
import type { PhoneLink } from '../lib/phone';
import { SORTS, keepTalk, partsOf, peek, picture, readTalk, readThumbs, run, sortOf, talkAbout, toGallery, unpeek, type Creation, type Said, type Sort } from '../lib/studio';
import { Page } from './PhonePages';
import { steady } from './TvRemote';

const IDEAS = ['Holograma 3D de um motor a jato', 'Desenha um dragão azul na neve', 'Cria um painel de gastos com abas', 'Programa um jogo da velha'];
const ICONS: Record<Sort, typeof Box> = { '3d': Box, svg: Image, html: AppWindow, code: Code };
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const born = (c: Creation) => new Date(Number(c.id.slice(1))).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

type Props = { items: Creation[]; making: number | null; openId: string; onOpen: (id: string) => void; onHome: () => void; onAsk: (s: string) => void; onChange: (c: Creation, s: string) => void; onDelete: (id: string) => void; link: PhoneLink; onTv: boolean; tvId: string; onScreen: (c: Creation | null) => void };

/** Tudo o que o Jarvis criou, um quadradinho por projeto. */
export function Atelie(p: Props) {
  const [find, setFind] = useState('');
  const [filters, setFilters] = useState(false);
  const [sort, setSort] = useState<Sort | ''>('');
  const [byName, setByName] = useState(false);
  const [draft, setDraft] = useState('');
  const thumbs = readThumbs();
  const open = p.items.find((c) => c.id === p.openId);
  const list = p.items.filter((c) => (!sort || sortOf(c) === sort) && plain(c.title).includes(plain(find.trim())));
  if (byName) list.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const submit = (e: FormEvent) => (e.preventDefault(), draft.trim() && (p.onAsk(draft.trim()), setDraft('')));
  return (
    <Page from="left" title="Projetos" onHome={p.onHome}>
      <style>{CSS}</style>
      <div className="pg-find">
        <Search size={19} aria-hidden />
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Procurar um projeto" aria-label="Procurar um projeto" enterKeyHint="search" />
        <button onClick={() => setFilters(!filters)} aria-expanded={filters} aria-pressed={filters || !!sort || byName} aria-label="Filtros"><SlidersHorizontal size={21} /></button>
      </div>
      {filters && (
        <div className="pg-chips" role="group" aria-label="Filtros">
          {(['', '3d', 'svg', 'html', 'code'] as const).map((s) => <button key={s} aria-pressed={sort === s} onClick={() => setSort(s)}>{s ? SORTS[s] : 'Todos'}</button>)}
          <button aria-pressed={byName} onClick={() => setByName(!byName)}>De A a Z</button>
        </div>
      )}
      {p.making !== null && <p className="at-making" role="status">Criando{p.making ? `, ${p.making} letras até agora` : ''}. Pode levar um ou dois minutos.</p>}
      {list.length > 0 && (
        <div className="at-grid">
          {list.map((c) => {
            const Icon = ICONS[sortOf(c)];
            const src = c.kind === 'svg' ? picture(c) : thumbs[c.id];
            return <button key={c.id} onClick={() => p.onOpen(c.id)}><span>{src ? <img src={src} alt="" loading="lazy" /> : <Icon size={46} strokeWidth={1.1} aria-hidden />}</span><b>{c.title}</b><small>{SORTS[sortOf(c)]}</small></button>;
          })}
        </div>
      )}
      {p.items.length > 0 && !list.length && <p className="pg-said">Nenhum projeto assim. Mude a busca ou os filtros.</p>}
      {!p.items.length && p.making === null && (
        <div className="pg-edit"><p>Peça um holograma, um desenho, um app ou um código. Cada projeto fica guardado aqui.</p>
          <div className="pg-chips">{IDEAS.map((i) => <button key={i} className="pg-new" onClick={() => p.onAsk(i)}>{i}</button>)}</div></div>
      )}
      {p.making === null && (
        <form className="pg-ask at-new" onSubmit={submit}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Criar: holograma 3D de um foguete" aria-label="O que criar" enterKeyHint="send" />
          <button aria-label="Criar"><Plus size={22} /></button>
        </form>
      )}
      {open && <Mini key={open.id + open.code.length} c={open} {...p} />}
    </Page>
  );
}

/** A telinha de um projeto: ele rodando, o que ele é, e o botão de ampliar. */
const QUICK = ['Explique este projeto', 'O que dá para melhorar?', 'Coloque mais detalhes'];

function Mini({ c, onOpen, onChange, onDelete, link, onTv, tvId, onScreen }: Props & { c: Creation }) {
  const stage = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [said, setSaid] = useState('');
  const [big, setBig] = useState(false);
  const act = (what: Promise<unknown>, done = '') => void what.then(() => setSaid(done), (e) => setSaid(errorText(e)));
  // The page itself runs in Android's own locked window, laid over this square.
  useLayoutEffect(() => {
    if (c.kind !== 'html') return;
    const place = () => stage.current && void peek(c, stage.current.getBoundingClientRect()).catch((e) => setSaid(errorText(e)));
    const eye = new ResizeObserver(place);
    eye.observe(stage.current!);
    window.addEventListener('resize', place);
    // The page may still be sliding in, and the little window may scroll: Android's layer has to follow.
    const page = stage.current!.closest('.pg')!;
    const follow = () => stage.current && void peek(c, stage.current.getBoundingClientRect(), true);
    page.addEventListener('animationend', follow);
    page.addEventListener('scroll', follow, true);
    return () => (eye.disconnect(), window.removeEventListener('resize', place), page.removeEventListener('animationend', follow), page.removeEventListener('scroll', follow, true), void unpeek());
  }, [c]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onOpen('');
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onOpen]);
  const parts = partsOf(c);
  const [talk, setTalk] = useState<Said[]>(() => readTalk(c.id));
  const [thinking, setThinking] = useState(false);
  const gone = useRef<AbortController | null>(null);
  useEffect(() => () => gone.current?.abort(), []);
  const lines = useRef<HTMLDivElement>(null);
  useEffect(() => void lines.current?.scrollTo({ top: lines.current.scrollHeight }), [talk, thinking]); // void: new Chromes return a promise here
  const send = async (text: string) => {
    if (!text || thinking) return;
    const add = (list: Said[]) => (keepTalk(c.id, list), setTalk(list), list);
    const now = add([...talk, { me: true, text }]);
    setDraft(''), setSaid(''), setThinking(true);
    const stop = (gone.current = new AbortController());
    try {
      const got = await talkAbout(c, now, link, stop.signal);
      if ('text' in got) return void add([...now, { me: false, text: got.text }]);
      add([...now, { me: false, text: `Mudando: ${got.change}` }]);
      onChange(c, got.change);
    } catch (e) {
      if (!stop.signal.aborted) setSaid(errorText(e));
    } finally {
      if (!stop.signal.aborted) setThinking(false);
    }
  };
  const submit = (e: FormEvent) => (e.preventDefault(), void send(draft.trim()));
  // On the TV too, the same finger turns and enlarges it there.
  const shown = tvId === c.id;
  const turn = useMemo(() => steady((x, y, zoom) => ({ g: [x, y, zoom] }), () => undefined, (e) => setSaid(errorText(e))), []);
  const last = useRef<{ x: number; y: number; gap: number } | null>(null);
  const drag = (e: TouchEvent) => {
    if (!shown) return;
    const [a, b] = [e.touches[0], e.touches[1]];
    const at = { x: a.clientX, y: a.clientY, gap: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0 };
    const o = last.current;
    last.current = at;
    if (!o) return;
    if (at.gap && o.gap) turn(0, 0, at.gap / o.gap);
    else if (!at.gap && !o.gap) turn(at.x - o.x, at.y - o.y);
  };
  const show = c.kind === 'svg' ? <img src={picture(c)} alt={c.title} /> : c.kind === 'code' ? <pre>{c.code}</pre> : <span role="status">Abrindo</span>;
  if (big)
    return <div className="at-big" role="dialog" aria-label={c.title}>{show}<button className="ph-ico" onClick={() => setBig(false)} aria-label="Diminuir"><X size={24} /></button></div>;
  return (
    <div className="at-scrim" onClick={() => onOpen('')}>
      <section className="at-mini" role="dialog" aria-label={c.title} onClick={(e) => e.stopPropagation()}>
        <header><h3>{c.title}</h3><button className="ph-ico" onClick={() => onOpen('')} aria-label="Fechar"><X size={22} /></button></header>
        <div className="at-stage" ref={stage} onTouchStart={() => (last.current = null)} onTouchMove={drag}>{show}</div>
        {!talk.length && (
          <dl>
            <dt>Tipo</dt><dd>{SORTS[sortOf(c)]}</dd>
            <dt>Criado em</dt><dd>{born(c)}</dd>
            {parts.length > 0 && <><dt>Partes</dt><dd>{parts.join(', ')}</dd></>}
          </dl>
        )}
        {said && <p className="pg-said" role="status">{said}</p>}
        <div className="at-acts">
          <button className="on" onClick={() => (c.kind === 'html' ? act(run(c)) : setBig(true))}><Maximize2 size={18} aria-hidden /> Ampliar</button>
          <button className={shown ? 'on' : 'at-tv'} onClick={() => (onTv ? onScreen(shown ? null : c) : setSaid('Abra o Jarvis na TV primeiro, em Funções, Controle da TV.'))} aria-pressed={shown}><Tv size={18} aria-hidden /> {shown ? 'Tirar da TV' : 'Na TV'}</button>
          {c.kind === 'svg' && <button onClick={() => act(toGallery(c), 'Salvo na galeria.')} aria-label="Salvar na galeria"><Download size={19} /></button>}
          <button onClick={() => act(navigator.clipboard.writeText(c.code), 'Código copiado.')} aria-label="Copiar o código"><Copy size={19} /></button>
          <button onClick={() => window.confirm(`Apagar “${c.title}”? Não dá para desfazer.`) && (onOpen(''), onDelete(c.id))} aria-label="Apagar"><Trash2 size={19} /></button>
        </div>
        {(talk.length > 0 || thinking) && (
          <div className="at-talk" ref={lines} aria-live="polite">
            {talk.map((m, i) => <p key={i} className={m.me ? 'me' : ''}>{m.text}</p>)}
            {thinking && <p>Pensando</p>}
          </div>
        )}
        {!talk.length && <div className="pg-chips pg-row">{QUICK.map((q) => <button key={q} onClick={() => void send(q)} disabled={thinking}>{q}</button>)}</div>}
        <form className="pg-ask" onSubmit={submit}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Pergunte ou peça uma mudança" aria-label="Conversar sobre este projeto" enterKeyHint="send" />
          <button aria-label="Enviar" disabled={thinking}><ArrowUp size={22} /></button>
        </form>
      </section>
    </div>
  );
}

const CSS = `
.pg-find{position:sticky;top:0;z-index:1;display:flex;gap:8px}.pg-find>svg{position:absolute;left:17px;top:15px;color:var(--muted);pointer-events:none}.pg-find input{padding-left:46px}
.pg-find button{flex:none;display:grid;place-items:center;width:50px;height:50px;padding:0;border:1px solid var(--edge);border-radius:16px;background:#070a18;color:var(--text)}.pg-find button[aria-pressed=true]{background:var(--acc);border-color:transparent}
.at-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.at-grid button{min-width:0;padding:0;border:0;background:none;color:var(--text);text-align:left}
.at-grid span{display:grid;place-items:center;width:100%;aspect-ratio:1;overflow:hidden;border:1px solid var(--edge);border-radius:24px;background:radial-gradient(circle at 50% 60%,color-mix(in srgb,var(--acc) 34%,#050816),#050816 75%);color:color-mix(in srgb,var(--acc) 45%,#fff)}
.at-grid img{width:100%;height:100%;object-fit:cover}
.at-grid b{display:block;margin:9px 4px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 15px "Geist Variable",sans-serif}.at-grid small{display:block;margin:2px 4px 0;font-size:13px;color:var(--muted)}
.at-making{margin:0;padding:14px 16px;border-radius:20px;background:color-mix(in srgb,var(--acc) 30%,#070a18);font-size:15px;line-height:1.45}
.at-new{position:sticky;bottom:0;margin-top:auto;padding-top:8px}
.at-scrim{position:absolute;inset:0;z-index:3;display:grid;place-items:center;padding:16px;background:rgba(1,2,8,.78);animation:jv-fade .2s}
.at-mini{display:flex;flex-direction:column;gap:12px;width:min(100%,430px);max-height:100%;overflow-y:auto;padding:10px 16px 16px;border:1px solid var(--edge);border-radius:32px;background:#060918}
.at-mini header{display:flex;align-items:center;margin-right:-8px}.pg .at-mini h3{flex:1;display:block;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:19px}
.at-stage{flex:none;display:grid;place-items:center;width:100%;height:min(100vw - 66px,364px,42dvh);overflow:hidden;border-radius:20px;background:#020a14;color:var(--muted)}
.at-stage img{width:100%;height:100%;object-fit:contain}.at-stage pre{width:100%;height:100%;margin:0;padding:14px;overflow:auto;color:var(--text);font-size:12px;line-height:1.5}
.at-mini dl{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:0;font-size:15px;line-height:1.4}.at-mini dt{color:var(--muted)}.at-mini dd{margin:0;overflow-wrap:anywhere}
.at-acts{display:flex;gap:8px}.at-acts button{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;width:50px;height:50px;padding:0;border:1px solid var(--edge);border-radius:25px;background:none;color:var(--text);font:600 16px "Geist Variable",sans-serif}.at-acts .on,.at-acts .at-tv{flex:1;width:auto}.at-acts .on{border:0;background:var(--acc);color:#fff}
.at-talk{flex:0 1 auto;display:flex;flex-direction:column;gap:8px;min-height:88px;max-height:32dvh;overflow-y:auto}.at-talk p{align-self:flex-start;max-width:88%;margin:0;padding:10px 14px;border-radius:18px;background:#0f1a3d;font-size:15px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}.at-talk .me{align-self:flex-end;background:var(--acc);color:#fff}
.at-mini .pg-row{margin:0 -16px}
.at-big{position:fixed;inset:0;z-index:4;display:grid;place-items:center;overflow:auto;background:#02040c}.at-big img{width:100%;height:100%;object-fit:contain}.at-big pre{align-self:start;justify-self:start;margin:0;padding:max(env(safe-area-inset-top),36px) 60px 40px 16px;font-size:13px;line-height:1.5}
.at-big .ph-ico{position:fixed;top:max(env(safe-area-inset-top),36px);right:12px;background:#0a1026}
@media (orientation:landscape) and (max-height:520px){.at-mini{display:grid;grid-template-columns:44vw 1fr;width:100%;column-gap:18px;align-content:center}.at-mini header{grid-column:2}.at-stage{grid-column:1;grid-row:1/9;height:calc(100dvh - 64px)}}
`;
