import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Bell, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, FileCode2, Globe, Music2, Pause, Play, Plus, RotateCw, Search, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Smartphone, Sun, ThumbsUp, Tv, X, SquarePlay } from 'lucide-react';
import { errorText } from '../lib/brain';
import type { TvWidgets } from '../lib/tvScreen';
import { CITY, forecast, lookup, newsItems, type NewsItem } from '../lib/skills';
import type { Creation } from '../lib/studio';

/** The pages around Jarvis: what he can do (right) and the news you follow (below). Atelie.tsx is the one on the left. */
type Song = { state: 'off' | 'none' | 'ready'; key?: string; app?: string; title?: string; artist?: string; playing?: boolean; position?: number; duration?: number; cover?: string; extras?: { id: string; name: string }[] };
type Waiting = { state: string; items: { key: string; app: string; who: string }[] };
type Sky = NonNullable<Exclude<Awaited<ReturnType<typeof forecast>>, ''>>;
type Link = { name: string; url: string };

const LINKS = 'ultron.phone.links';
const readLinks = (): Link[] => JSON.parse(localStorage.getItem(LINKS) ?? '[{"name":"Claude","url":"https://claude.ai"}]') as Link[];
const allow = () => void invoke('plugin:ultronnotice|allow');
const open = (url: string) => void invoke('plugin:ultroncommand|run', { action: 'site', text: url });
const RESTRICTED = 'Se o botão do Android estiver apagado: Informações do app Jarvis, três pontinhos, Permitir configurações restritas.';

/** Runs now, then every [ms] while the app is in front. */
function useEvery(ms: number, what: () => void, always = false) {
  const latest = useRef(what);
  latest.current = what;
  useEffect(() => {
    const go = () => (always || !document.hidden) && latest.current();
    go();
    const id = setInterval(go, ms);
    document.addEventListener('visibilitychange', go);
    return () => (clearInterval(id), document.removeEventListener('visibilitychange', go));
  }, [ms, always]);
}

const Card = ({ name, className = '', children }: { name: string; className?: string; children: ReactNode }) => (
  <section className={`dk-card ${className}`} aria-label={name}>{children}</section>
);

/** The hour, the day, the battery and the sky, small, at the top of the clean screen. */
export function Glance() {
  const [now, setNow] = useState(() => new Date());
  const [battery, setBattery] = useState('');
  const [sky, setSky] = useState<Sky | null>(null);
  useEvery(1000, () => setNow(new Date()));
  useEvery(60_000, () => void invoke<{ said?: string }>('plugin:ultroncommand|run', { action: 'battery' }).then((r) => setBattery(r.said?.match(/\d+/)?.[0] ?? '')));
  useEvery(900_000, () => {
    const city = localStorage.getItem(CITY);
    if (city) void forecast(city, AbortSignal.timeout(12_000)).then((f) => f && setSky(f), () => undefined); // no internet: just no weather here
  });
  return (
    <div className="ph-id ph-now">
      <b>{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>
      <span>{[now.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, ''), sky && `${Math.round(sky.c.temperature_2m)}°`, battery && `${battery}%`].filter(Boolean).join('  ·  ')}</span>
    </div>
  );
}

/** One of the pages: the arrow leads back to Jarvis. */
export function Page(p: { from: 'left' | 'right' | 'down'; title: string; onHome: () => void; tools?: ReactNode; children: ReactNode }) {
  const Back = { left: ChevronRight, right: ChevronLeft, down: ChevronUp }[p.from];
  const back = <button className="ph-ico" onClick={p.onHome} aria-label="Voltar para o Jarvis"><Back size={26} /></button>;
  return (
    <section className={`pg pg-${p.from}`} aria-label={p.title}>
      <style>{CSS}</style>
      <header>{p.from !== 'left' && back}<h2>{p.title}</h2>{p.tools}{p.from === 'left' && back}</header>
      <div className="pg-body">{p.children}</div>
    </section>
  );
}

const TOPICS = 'ultron.phone.topics';
const readTopics = (): string[] => JSON.parse(localStorage.getItem(TOPICS) ?? '[]') as string[];
const ago = (at: number) => {
  const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
  return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`;
};
type Story = NewsItem & { topic: string };

async function fetchNews(list: string[]): Promise<{ stories: Story[]; missing: string[] }> {
  const got = await Promise.allSettled((list.length ? list : ['']).map(async (topic) => newsItems(await lookup('news', topic)).map((n) => ({ ...n, topic }))));
  const all = got.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const missing = got.flatMap((r, i) => (r.status === 'rejected' ? [list[i] || 'as principais'] : []));
  return { stories: all.filter((n, i) => all.findIndex((o) => o.title === n.title) === i).sort((a, b) => (list.length ? b.at - a.at : 0)), missing };
}

/** The widgets on the TV's first screen. Also while the phone's own screen is off. */
export function TvFeed({ onChange }: { onChange: (w: TvWidgets) => void }) {
  const [w, setW] = useState<TvWidgets>({});
  const song = useRef<Song | null>(null);
  const cover = useRef({ key: '', src: '', color: '' });
  const sent = useRef('');
  const music = useCallback(async (act = '') => {
    const s = await invoke<Song>('plugin:ultronnotice|media', { act, to: 0, have: cover.current.key });
    song.current = s;
    if (s.cover && s.key) {
      const src = `data:image/jpeg;base64,${s.cover}`;
      cover.current = { key: s.key, src, color: await colorOf(src) };
    }
    const mine = !!s.key && cover.current.key === s.key;
    // The TV counts the seconds itself: only a new song, a pause or a jump is news.
    const zero = s.playing ? Math.round((Date.now() - (s.position ?? 0)) / 4000) : s.position;
    const now = JSON.stringify([s.state, s.key, s.title, s.playing, zero, mine]);
    if (now === sent.current) return;
    sent.current = now;
    setW((o) => ({ ...o, song: { state: s.state, app: s.app, title: s.title, artist: s.artist, playing: s.playing, position: s.position, duration: s.duration, ...(mine && { cover: cover.current.src, color: cover.current.color }) } }));
  }, []);
  useEvery(2000, () => void music().catch(() => undefined), true);
  useEvery(900_000, () => {
    const city = localStorage.getItem(CITY);
    // No internet: the TV keeps what it had.
    if (city) void forecast(city, AbortSignal.timeout(12_000)).then((f) => f && setW((o) => ({ ...o, sky: { now: `${Math.round(f.c.temperature_2m)}°`, words: (SKIES.find(([top]) => f.c.weather_code <= top) ?? SKIES[2])[1], day: `${Math.round(f.d.temperature_2m_min[0])}° a ${Math.round(f.d.temperature_2m_max[0])}°, chuva ${f.d.precipitation_probability_max[0]}%`, city } })), () => undefined);
    void fetchNews(readTopics()).then(({ stories }) => stories.length && setW((o) => ({ ...o, news: stories.slice(0, 8).map(({ title, from }) => ({ title, from })) })));
  }, true);
  useEffect(() => {
    const press = (e: Event) => {
      const act = (e as CustomEvent<string>).detail;
      if (['here', 'stop', 'board', 'close'].includes(act)) return; // about the TV's own player: UltronPage
      void music(act === 'toggle' ? (song.current?.playing ? 'pause' : 'play') : act).then(() => setTimeout(() => void music(), 400)).catch(() => undefined);
    };
    window.addEventListener('jarvis-media', press);
    return () => window.removeEventListener('jarvis-media', press);
  }, [music]);
  useEffect(() => onChange(w), [onChange, w]);
  return null;
}

/** Only the subjects you follow. With none yet, today's main news. */
export function NewsPage({ onHome }: { onHome: () => void }) {
  const [topics, setTopics] = useState(readTopics);
  const [only, setOnly] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [items, setItems] = useState<Story[] | null>(null);
  const [said, setSaid] = useState('');
  const change = editing || !topics.length;
  const load = useCallback(async (list: string[]) => {
    setItems(null), setSaid('');
    const { stories, missing } = await fetchNews(list);
    setItems(stories);
    setSaid(missing.length ? `Não consegui buscar ${missing.join(', ')}. Veja a internet e toque em atualizar.` : '');
  }, []);
  useEffect(() => void load(topics), [load, topics]);
  const save = (list: string[]) => (localStorage.setItem(TOPICS, JSON.stringify(list)), setOnly(''), setTopics(list));
  const add = (name: string) => {
    const topic = name.trim().slice(0, 60);
    if (topic && !topics.some((o) => o.toLowerCase() === topic.toLowerCase())) save([...topics, topic]);
    setEditing(true); // there may be more to follow
    setDraft('');
  };
  const list = items?.filter((n) => !only || n.topic === only).slice(0, 60);
  return (
    <Page from="down" title="Notícias" onHome={onHome} tools={<>
      <button className="ph-ico" onClick={() => void load(topics)} aria-label="Atualizar"><RotateCw size={21} /></button>
      <button className={`ph-ico ${editing ? 'on' : ''}`} onClick={() => setEditing(!editing)} aria-expanded={change} aria-label="Escolher assuntos"><SlidersHorizontal size={21} /></button>
    </>}>
      {change && (
        <div className="pg-edit">
          <p>{topics.length ? 'Toque num assunto para deixar de seguir.' : 'Siga só o que você quer. Por enquanto, estas são as principais de hoje.'}</p>
          <div className="pg-chips">{topics.map((s) => <button key={s} onClick={() => save(topics.filter((o) => o !== s))} aria-label={`Deixar de seguir ${s}`}>{s}<X size={15} aria-hidden /></button>)}
            {['Tecnologia', 'Futebol', 'Jogos', 'Música', 'Cinema'].filter((s) => !topics.includes(s)).map((s) => <button key={s} className="pg-new" onClick={() => add(s)} aria-label={`Seguir ${s}`}><Plus size={15} aria-hidden />{s}</button>)}</div>
          <form className="pg-ask" onSubmit={(e) => (e.preventDefault(), add(draft))}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Outro assunto, time ou cidade" aria-label="Assunto para seguir" enterKeyHint="done" />
            <button aria-label="Seguir"><Plus size={20} /></button>
          </form>
        </div>
      )}
      {!change && topics.length > 1 && (
        <div className="pg-chips pg-row">{['', ...topics].map((s) => <button key={s} aria-pressed={only === s} onClick={() => setOnly(s)}>{s || 'Tudo'}</button>)}</div>
      )}
      {said && <p className="pg-said" role="alert">{said}</p>}
      {!list ? <p className="pg-said" role="status">Buscando as notícias</p> : (
        <ol className="pg-news">
          {list.map((n) => (
            <li key={n.url}><button onClick={() => open(n.url)}>
              <b>{n.title}</b><span>{[n.from, n.at && ago(n.at), topics.length > 1 && !only && n.topic].filter(Boolean).join(', ')}</span>
            </button></li>
          ))}
          {!list.length && !said && <li className="pg-said">Nada sobre isso agora.</li>}
        </ol>
      )}
    </Page>
  );
}

const SKIES: [number, string, typeof Sun][] = [[0, 'Céu limpo', Sun], [2, 'Sol e nuvens', CloudSun], [3, 'Nublado', Cloud], [48, 'Neblina', CloudFog], [67, 'Chuva', CloudRain], [77, 'Neve', Cloud], [86, 'Pancadas de chuva', CloudRain], [99, 'Tempestade', CloudLightning]];
function Weather() {
  const [city, setCity] = useState(() => localStorage.getItem(CITY) ?? '');
  const [asking, setAsking] = useState(!city);
  const [draft, setDraft] = useState('');
  const [sky, setSky] = useState<Sky | null>(null);
  const [said, setSaid] = useState('');
  const look = (place: string) =>
    void forecast(place, AbortSignal.timeout(12_000)).then(
      (f) => {
        if (!f) return setSaid(`Não achei ${place}.`);
        setSaid(''), setCity(place), setAsking(false), setSky(f);
      },
      () => setSaid('Sem resposta da previsão. Veja a internet.'),
    );
  useEvery(900_000, () => city && look(city));
  const submit = (e: FormEvent) => (e.preventDefault(), draft.trim() && look(draft.trim()));
  if (asking)
    return (
      <Card name="Previsão do tempo">
        <form className="dk-ask" onSubmit={submit}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Sua cidade" aria-label="Sua cidade" enterKeyHint="search" />
          <button aria-label="Ver o tempo"><Search size={18} /></button>
        </form>
        <span role="status">{said || 'Previsão do tempo'}</span>
      </Card>
    );
  const [, words, Icon] = SKIES.find(([top]) => (sky?.c.weather_code ?? 0) <= top) ?? SKIES[2];
  return (
    <Card name="Previsão do tempo" className="dk-sky">
      {sky ? (
        <>
          <div><Icon size={24} strokeWidth={1.4} aria-label={words} /><b>{Math.round(sky.c.temperature_2m)}°</b><button className="dk-city" onClick={() => setAsking(true)} aria-label={`Trocar a cidade, agora ${city}`}>{city}</button></div>
          <span>{Math.round(sky.d.temperature_2m_min[0])}° a {Math.round(sky.d.temperature_2m_max[0])}°, chuva {sky.d.precipitation_probability_max[0]}%</span>
        </>
      ) : <span role="status">{said || 'Vendo o tempo'}</span>}
    </Card>
  );
}

const minutes = (ms: number) => `${String(Math.floor(ms / 60_000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** The song's own colour: the strongest one on its cover, made light enough to see. */
async function colorOf(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data;
  const bins = Array.from({ length: 12 }, () => ({ w: 0, sat: 0, h: 0 }));
  for (let i = 0; i < d.length; i += 4) {
    const [r, gr, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
    const max = Math.max(r, gr, b);
    const gap = max - Math.min(r, gr, b);
    if (max < 0.2 || gap < 0.12) continue; // black, white and grey have no colour
    const hue = (60 * (max === r ? (gr - b) / gap : max === gr ? 2 + (b - r) / gap : 4 + (r - gr) / gap) + 360) % 360;
    const bin = bins[Math.floor(hue / 30) % 12];
    const w = gap * max;
    bin.w += w;
    bin.h += hue * w;
    bin.sat += (gap / max) * w;
  }
  const top = bins.reduce((a, b) => (b.w > a.w ? b : a));
  return top.w < 2 ? 'hsl(200 30% 72%)' : `hsl(${Math.round(top.h / top.w)} ${Math.round(45 + (50 * top.sat) / top.w)}% 64%)`;
}

const EXTRAS: [RegExp, string, typeof Sun][] = [
  [/dislike|n[aã]o gostei/i, '', X],
  [/like|gostei|curtir|favorit|salvar|\bsave|thumb|heart/i, 'Gostei', ThumbsUp],
  [/shuffle|aleat[oó]ri|embaralh/i, 'Ordem aleatória', Shuffle],
];

function Music() {
  const [song, setSong] = useState<Song | null>(null);
  const [cover, setCover] = useState({ key: '', src: '', color: '' });
  const [big, setBig] = useState(false);
  const have = useRef('');
  const ask = useCallback(async (act = '', to = 0) => {
    const s = await invoke<Song>('plugin:ultronnotice|media', { act, to, have: have.current });
    setSong(s);
    if (!s.cover || !s.key) return;
    have.current = s.key;
    const src = `data:image/jpeg;base64,${s.cover}`;
    setCover({ key: s.key, src, color: await colorOf(src) });
  }, []);
  useEvery(1000, () => void ask());
  const press = (act: string, to = 0) => void ask(act, to).then(() => setTimeout(() => void ask(), 350));
  if (!song || song.state === 'none')
    return (
      <Card name="Música" className="dk-music dk-quiet">
        <span>Nada tocando</span>
        <button onClick={() => void invoke('plugin:ultroncommand|run', { action: 'play' })}><Play size={16} aria-hidden /> Continuar a última</button>
      </Card>
    );
  if (song.state === 'off')
    return (
      <Card name="Música" className="dk-music dk-quiet">
        <span>Para mostrar a música, o Android pede o acesso às notificações. {RESTRICTED}</span>
        <button onClick={allow}>Permitir</button>
      </Card>
    );
  const long = song.duration ?? 0;
  const at = Math.min(song.position ?? 0, long || Infinity);
  const mine = cover.key === song.key;
  const title = song.title || 'Sem título';
  const extra = (n: number) => {
    const found = song.extras?.find((x) => EXTRAS.find(([r]) => r.test(`${x.name} ${x.id}`)) === EXTRAS[n]);
    const [, name, Icon] = EXTRAS[n];
    return found ? <button onClick={() => press(found.id)} aria-label={name}><Icon size={20} /></button> : <i aria-hidden />;
  };
  const line = <b className={title.length > (big ? 34 : 20) ? 'dk-run' : ''}><span>{title}</span>{title.length > (big ? 34 : 20) && <span aria-hidden>{title}</span>}</b>;
  const main = (
    <>
      <button onClick={() => press('previous')} aria-label="Anterior"><SkipBack size={20} fill="currentColor" /></button>
      <button onClick={() => press(song.playing ? 'pause' : 'play')} aria-label={song.playing ? 'Pausar' : 'Tocar'}>{song.playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
      <button onClick={() => press('next')} aria-label="Próxima"><SkipForward size={20} fill="currentColor" /></button>
    </>
  );
  return (
    <section className={`dk-song ${big ? 'dk-big' : ''} ${song.playing ? 'dk-on' : ''}`} aria-label="Música" style={{ '--song': mine ? cover.color : '#8fdcff' } as React.CSSProperties}>
      {big ? (
        <>
          {mine && <img src={cover.src} alt="" />}
          <button className="dk-less" onClick={() => setBig(false)} aria-label="Diminuir o player"><span>{song.app}</span><ChevronDown size={20} aria-hidden /></button>
          {line}
          <span className="dk-who">{song.artist}</span>
          {long > 0 && (
            <>
              <input type="range" min={0} max={long} value={at} aria-label="Posição da música" style={{ '--at': `${(100 * at) / long}%` } as React.CSSProperties} onChange={(e) => press('seek', Number(e.target.value))} />
              <div className="dk-time"><span>{minutes(at)}</span><span>{minutes(long)}</span></div>
            </>
          )}
          <div className="dk-keys">{extra(1)}{main}{extra(2)}</div>
        </>
      ) : (
        <>
          <button className="dk-disc" onClick={() => setBig(true)} aria-label={`Abrir o player, ${title}`}>{mine ? <img src={cover.src} alt="" /> : <Music2 size={20} />}</button>
          <div className="dk-mid">{line}<div className="dk-keys">{main}</div></div>
          <svg className="dk-wave" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden>
            <path d="M0 40Q50 8 100 30T200 24T300 32T400 40Z" /><path d="M0 40Q70 22 130 28T240 10T330 30T400 40Z" /><path d="M0 40Q90 34 160 20T280 26T400 40Z" />
          </svg>
        </>
      )}
    </section>
  );
}

function YouTube({ onAsk }: { onAsk: (s: string) => void }) {
  const [draft, setDraft] = useState('');
  const go = (where: string) => {
    if (!draft.trim()) return;
    onAsk(`toca ${draft.trim()} no YouTube${where}`);
    setDraft('');
  };
  return (
    <Card name="YouTube" className="dk-tube">
      <form className="dk-ask" onSubmit={(e) => (e.preventDefault(), go(''))}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="YouTube" aria-label="O que tocar no YouTube" enterKeyHint="search" />
        <button type="button" onClick={() => go('')} aria-label="Tocar no celular"><Smartphone size={18} /></button>
        <button type="button" onClick={() => go(' na TV')} aria-label="Tocar na TV"><Tv size={18} /></button>
      </form>
    </Card>
  );
}

function Notices({ onAsk }: { onAsk: (s: string) => void }) {
  const [n, setN] = useState<Waiting | null>(null);
  useEvery(15_000, () => void invoke<Waiting>('plugin:ultronnotice|list').then(setN));
  if (n?.state === 'off') return <Card name="Avisos"><span>Para eu ver seus avisos, o Android pede uma permissão. {RESTRICTED}</span><button onClick={allow}>Permitir</button></Card>;
  const items = n?.items ?? [];
  return (
    <Card name="Avisos">
      <button className="dk-bell" onClick={() => onAsk('read my notifications')} aria-label={`${items.length} avisos, ler em voz alta`}><Bell size={18} aria-hidden /><b>{items.length}</b>{items.length === 1 ? 'aviso' : 'avisos'}</button>
      {items[0] && <span className="dk-cut">{items[0].who || items[0].app}</span>}
    </Card>
  );
}

type Tool = { name: string; icon: typeof Sun; act: () => void; on?: boolean; dot?: boolean };

/** Everything Jarvis does, one square each. */
export function ToolsPage(p: { onHome: () => void; onAsk: (s: string) => void; onFile: (c: Creation) => void; tools: Tool[] }) {
  const [panel, setPanel] = useState<'' | 'youtube' | 'weather' | 'notices'>('');
  const [links, setLinks] = useState(readLinks);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [said, setSaid] = useState('');
  const save = (all: Link[]) => (localStorage.setItem(LINKS, JSON.stringify(all)), setLinks(all));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    try {
      const url = new URL(/^https?:/i.test(draft.trim()) ? draft.trim() : `https://${draft.trim()}`);
      if (url.protocol !== 'https:' || !url.hostname.includes('.')) throw new Error();
      const word = url.hostname.replace(/^www\./, '').split('.')[0];
      save([...links, { name: word.charAt(0).toUpperCase() + word.slice(1), url: url.href }]);
      setDraft(''), setSaid(''), setEditing(false);
    } catch {
      setSaid('Use um endereço https, como claude.ai');
    }
  };
  const file = (f?: File) =>
    f && void f.text().then((code) => p.onFile({ id: `a${Date.now()}`, title: f.name.replace(/\.html?$/i, ''), kind: 'html', code })).catch((e) => setSaid(errorText(e)));
  const flip = (name: typeof panel) => () => setPanel(panel === name ? '' : name);
  const more: Tool[] = [
    { name: 'YouTube', icon: SquarePlay, act: flip('youtube'), on: panel === 'youtube' },
    { name: 'Tempo', icon: CloudSun, act: flip('weather'), on: panel === 'weather' },
    { name: 'Avisos', icon: Bell, act: flip('notices'), on: panel === 'notices' },
  ];
  const tile = (x: Tool) => (
    <button key={x.name} className={x.dot ? 'pg-dot' : ''} aria-pressed={x.on} onClick={x.act}><x.icon size={26} strokeWidth={1.6} aria-hidden /><span>{x.name}</span></button>
  );
  return (
    <Page from="right" title="Funções" onHome={p.onHome}>
      <Music />
      <div className="pg-tiles">{more.map(tile)}</div>
      {panel === 'youtube' && <YouTube onAsk={p.onAsk} />}
      {panel === 'weather' && <Weather />}
      {panel === 'notices' && <Notices onAsk={p.onAsk} />}
      <div className="pg-tiles">{p.tools.map(tile)}</div>
      <h3>Meus atalhos <button className="ph-ico" onClick={() => (setEditing(!editing), setSaid(''))} aria-expanded={editing} aria-label={editing ? 'Terminar de mudar os atalhos' : 'Mudar os atalhos'}>{editing ? <X size={20} /> : <Plus size={20} />}</button></h3>
      {editing && (
        <div className="pg-edit">
          <p>Cole um link para criar um atalho, ou toque num atalho para tirar.</p>
          <form className="pg-ask" onSubmit={submit}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="claude.ai" aria-label="Link do atalho" inputMode="url" enterKeyHint="done" />
            <button aria-label="Adicionar"><Plus size={20} /></button>
          </form>
          <label className="pg-file"><FileCode2 size={18} aria-hidden /> Abrir um arquivo HTML<input type="file" accept=".html,.htm,text/html" onChange={(e) => file(e.target.files?.[0])} /></label>
          {said && <p role="alert">{said}</p>}
        </div>
      )}
      <div className="pg-tiles pg-links">
        {links.map((l) => (
          <button key={l.url} onClick={() => (editing ? save(links.filter((o) => o !== l)) : open(l.url))} aria-label={editing ? `Tirar ${l.name}` : `Abrir ${l.name}`}>{editing ? <X size={26} aria-hidden /> : <Globe size={26} strokeWidth={1.6} aria-hidden />}<span>{l.name}</span></button>
        ))}
      </div>
    </Page>
  );
}

const CSS = `
.pg{position:absolute!important;inset:0;z-index:4;display:flex;flex-direction:column;padding:max(env(safe-area-inset-top),36px) 0 0;background:radial-gradient(120vw 60vh at 50% 108%,color-mix(in srgb,var(--acc) 30%,#03050f),#03050f);animation:pg-left .38s cubic-bezier(.16,1,.3,1);will-change:transform;contain:layout paint}
.pg-body>*{animation:pg-in .5s cubic-bezier(.16,1,.3,1) backwards}.pg-body>:nth-child(2){animation-delay:.04s}.pg-body>:nth-child(3){animation-delay:.08s}.pg-body>:nth-child(n+4){animation-delay:.12s}@keyframes pg-in{from{opacity:0;transform:translate3d(0,16px,0)}}
@media (prefers-reduced-motion:reduce){.pg,.pg-body>*{animation:none}}
.pg-right{animation-name:pg-right}.pg-down{animation-name:pg-down}
@keyframes pg-left{from{transform:translateX(-100%)}}@keyframes pg-right{from{transform:translateX(100%)}}@keyframes pg-down{from{transform:translateY(100%)}}
.pg>header{flex:none;display:flex;align-items:center;gap:4px;min-height:56px;padding:4px 12px}.pg>header h2{flex:1;margin:0;padding-left:8px;font:400 26px/1.1 "Geist Variable",sans-serif;letter-spacing:-.02em}
.pg-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:14px;padding:6px 16px max(env(safe-area-inset-bottom),28px)}.pg-body>*{flex:none}
.pg h3{display:flex;align-items:center;justify-content:space-between;margin:6px 0 -6px;font:500 17px "Geist Variable",sans-serif}
.pg-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:10px}.pg-tiles:empty{display:none}
.pg-tiles button{position:relative;aspect-ratio:1;max-height:128px;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:8px;border:1px solid var(--edge);border-radius:24px;background:color-mix(in srgb,var(--acc) 15%,#070a18);color:var(--text);font:500 14px/1.25 "Geist Variable",sans-serif;text-align:center}
.pg-tiles svg{color:color-mix(in srgb,var(--acc) 45%,#fff)}.pg-tiles span{max-width:100%;overflow:hidden;text-overflow:ellipsis}
.pg-tiles button[aria-pressed=true]{background:var(--acc)}.pg-tiles button[aria-pressed=true] svg{color:#fff}
.pg-dot::after{content:"";position:absolute;top:14px;right:14px;width:10px;height:10px;border-radius:50%;background:#fff}
.pg-edit{display:flex;flex-direction:column;gap:12px}.pg-edit p,.pg-said{margin:0;font-size:15px;line-height:1.45;color:var(--muted)}
.pg-chips{display:flex;flex-wrap:wrap;gap:8px}.pg-row{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px}
.pg-chips button{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 16px;border:1px solid transparent;border-radius:22px;background:color-mix(in srgb,var(--acc) 34%,#070a18);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.pg-chips .pg-new,.pg-row button{border-color:var(--edge);background:none}.pg-chips button[aria-pressed=true]{background:var(--acc);border-color:transparent}
.pg-ask{display:flex;gap:8px}.pg-ask input,.pg-find input{flex:1;min-width:0;height:50px;padding:0 18px;border:1px solid var(--edge);border-radius:25px;background:#070a18;color:var(--text);font:400 16px "Geist Variable",sans-serif}.pg-ask input::placeholder,.pg-find input::placeholder{color:var(--muted);opacity:1}
.pg-ask button{flex:none;display:grid;place-items:center;width:50px;height:50px;padding:0;border:0;border-radius:25px;background:var(--acc);color:#fff}
.pg-file{position:relative;display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border:1px solid var(--edge);border-radius:24px;font:500 15px "Geist Variable",sans-serif}.pg-file input{position:absolute;inset:0;opacity:0}
.pg-news{margin:0;padding:0;list-style:none}.pg-news button{display:block;width:100%;padding:15px 0;border:0;border-top:1px solid var(--edge);background:none;color:var(--text);text-align:left}
.pg-news li:first-child button{border-top:0}.pg-news b{display:block;font:500 17px/1.35 "Geist Variable",sans-serif}.pg-news span{display:block;margin-top:6px;font:400 14px "Geist Variable",sans-serif;color:var(--muted)}
.dk-card{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:14px 16px;border:1px solid var(--edge);border-radius:24px;background:color-mix(in srgb,var(--acc) 15%,#070a18);color:var(--muted);font-size:15px;line-height:1.4}
.dk-card b{font-weight:500;color:var(--text)}
.dk-card button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border:0;border-radius:22px;background:var(--acc);color:#fff;font:500 15px "Geist Variable",sans-serif}
.dk-sky div{display:flex;align-items:center;gap:10px;color:var(--text)}.dk-sky b{font-size:28px;line-height:1;font-weight:300}
.dk-card .dk-city{background:none;padding:0 6px;color:color-mix(in srgb,var(--acc) 45%,#fff)}
.dk-ask{display:flex;gap:8px;width:100%}.dk-ask input{flex:1;min-width:0;height:44px;padding:0 16px;border:1px solid var(--edge);border-radius:22px;background:#070a18;color:#fff;font:400 16px "Geist Variable",sans-serif}.dk-ask input::placeholder{color:var(--muted);opacity:1}.dk-ask button{flex:none;padding:0;width:44px}
.dk-card .dk-bell{align-self:flex-start;padding:0;background:none}.dk-bell b{font-size:22px}
.dk-cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dk-song{position:relative;overflow:hidden;color:#fff;font-size:13px;background:linear-gradient(color-mix(in srgb,var(--song) 34%,#0b0d14),#0b0d14);border:1px solid color-mix(in srgb,var(--song) 45%,transparent)}
.dk-song button{display:grid;place-items:center;padding:0;border:0;background:none;color:#fff}
.dk-song b{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:600;font-size:15px}
.dk-song .dk-run{display:flex;text-overflow:clip;-webkit-mask:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent);mask:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}
.dk-run span{flex:none;padding-right:48px;animation:dk-run 14s linear infinite}@keyframes dk-run{to{transform:translateX(-100%)}}
.dk-song:not(.dk-big){display:flex;align-items:center;gap:10px;align-self:center;width:min(100%,330px);height:76px;padding:0 24px 0 12px;border-radius:38px}
.dk-song .dk-disc{flex:none;width:52px;height:52px;border-radius:50%;overflow:hidden;background:rgba(255,255,255,.12)}.dk-disc img{width:100%;height:100%;object-fit:cover}.dk-on .dk-disc img{animation:jv-rot 16s linear infinite}
.dk-mid{flex:1;min-width:0;z-index:1}.dk-mid .dk-keys{margin-top:-1px}
.dk-wave{position:absolute;left:18%;right:10%;bottom:0;width:72%;height:17px}.dk-wave path{fill:var(--song);opacity:.55;transform-origin:50% 100%;transform:scaleY(.25);transition:transform .5s}.dk-wave path:nth-child(2){opacity:.75}.dk-wave path:nth-child(3){fill:color-mix(in srgb,var(--song) 45%,#fff);opacity:.6}
.dk-on .dk-wave path{animation:dk-wave 1.3s ease-in-out infinite alternate}.dk-on .dk-wave path:nth-child(2){animation-duration:1.7s}.dk-on .dk-wave path:nth-child(3){animation-duration:.95s}@keyframes dk-wave{from{transform:scaleY(.3)}to{transform:scaleY(1)}}
.dk-keys{display:flex;justify-content:space-between;align-items:center}.dk-keys button,.dk-keys>i{width:42px;height:40px}
.dk-big{display:flex;flex-direction:column;padding:8px 18px 10px;border-radius:26px;text-shadow:0 1px 4px #000}.dk-big>*{position:relative}
.dk-big>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(.42)}
.dk-song .dk-less{display:flex;justify-content:space-between;align-items:center;min-height:34px;font:500 13px "Geist Variable",sans-serif;text-shadow:inherit}
.dk-who{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e4e6ee}
.dk-big input{width:100%;height:28px;margin:2px 0 0;appearance:none;background:linear-gradient(90deg,var(--song) var(--at),rgba(255,255,255,.4) var(--at)) center/100% 5px no-repeat}
.dk-big input::-webkit-slider-thumb{appearance:none;width:18px;height:18px;border:3px solid #fff;border-radius:50%;background:var(--song);box-shadow:0 0 12px var(--song)}
.dk-time{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
.dk-big .dk-keys{margin-top:4px}.dk-big .dk-keys button{width:46px;height:46px;border-radius:50%}.dk-big .dk-keys button:not(:first-child):not(:last-child){background:rgba(255,255,255,.16)}
@media (prefers-reduced-motion:reduce){.pg,.dk-song *{animation:none!important}}
`;
