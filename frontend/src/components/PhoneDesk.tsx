import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BatteryMedium, Bell, ChevronDown, Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, ExternalLink, FileCode2, Music2, Pause, Play, Plus, Search, Shuffle, SkipBack, SkipForward, Smartphone, Sun, ThumbsUp, Tv, X } from 'lucide-react';
import { errorText } from '../lib/brain';
import { CITY, forecast } from '../lib/skills';
import type { Creation } from '../lib/studio';

/** The panel: J.A.R.V.I.S. in the middle (PhoneHud) and these widgets on both sides. */
type Song = { state: 'off' | 'none' | 'ready'; key?: string; app?: string; title?: string; artist?: string; playing?: boolean; position?: number; duration?: number; cover?: string; extras?: { id: string; name: string }[] };
type Waiting = { state: string; items: { key: string; app: string; who: string }[] };
type Sky = NonNullable<Exclude<Awaited<ReturnType<typeof forecast>>, ''>>;
type Link = { name: string; url: string };

const LINKS = 'ultron.phone.links';
const readLinks = (): Link[] => JSON.parse(localStorage.getItem(LINKS) ?? '[{"name":"Claude","url":"https://claude.ai"}]') as Link[];
const allow = () => void invoke('plugin:ultronnotice|allow');

/** Runs now, then every [ms] while the app is in front. */
function useEvery(ms: number, what: () => void) {
  const latest = useRef(what);
  latest.current = what;
  useEffect(() => {
    const go = () => !document.hidden && latest.current();
    go();
    const id = setInterval(go, ms);
    document.addEventListener('visibilitychange', go);
    return () => (clearInterval(id), document.removeEventListener('visibilitychange', go));
  }, [ms]);
}

const Card = ({ name, className = '', children }: { name: string; className?: string; children: ReactNode }) => (
  <section className={`dk-card ${className}`} aria-label={name}>{children}</section>
);

function Clock() {
  const [now, setNow] = useState(() => new Date());
  const [battery, setBattery] = useState('');
  useEvery(1000, () => setNow(new Date()));
  useEvery(60_000, () => void invoke<{ said?: string }>('plugin:ultroncommand|run', { action: 'battery' }).then((r) => setBattery(r.said?.match(/\d+/)?.[0] ?? '')));
  return (
    <Card name="Relógio" className="dk-clock">
      <b>{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>
      <span>{now.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })}{battery && <>, <BatteryMedium size={15} aria-label="bateria" /> {battery}%</>}</span>
    </Card>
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
        <span>Para mostrar a música, o Android pede o acesso às notificações.</span>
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
  if (n?.state === 'off') return <Card name="Avisos"><span>Ver meus avisos</span><div className="dk-two"><button onClick={allow}>Permitir</button></div></Card>;
  const items = n?.items ?? [];
  return (
    <Card name="Avisos">
      <button className="dk-bell" onClick={() => onAsk('read my notifications')} aria-label={`${items.length} avisos, ler em voz alta`}><Bell size={18} aria-hidden /><b>{items.length}</b>{items.length === 1 ? 'aviso' : 'avisos'}</button>
      {items[0] && <span className="dk-cut">{items[0].who || items[0].app}</span>}
    </Card>
  );
}

function Links({ onFile }: { onFile: (c: Creation) => void }) {
  const [links, setLinks] = useState(readLinks);
  const [adding, setAdding] = useState(false);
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
      setDraft(''), setSaid(''), setAdding(false);
    } catch {
      setSaid('Use um endereço https, como claude.ai');
    }
  };
  const file = (f?: File) =>
    f && void f.text().then((code) => onFile({ id: `a${Date.now()}`, title: f.name.replace(/\.html?$/i, ''), kind: 'html', code })).then(() => setAdding(false)).catch((e) => setSaid(errorText(e)));
  return (
    <Card name="Atalhos" className="dk-links">
      {links.map((l) => (
        <button key={l.url} onClick={() => (adding ? save(links.filter((o) => o !== l)) : void invoke('plugin:ultroncommand|run', { action: 'site', text: l.url }))} aria-label={adding ? `Tirar ${l.name}` : `Abrir ${l.name}`}>
          {adding ? <X size={15} aria-hidden /> : <ExternalLink size={15} aria-hidden />}{l.name}
        </button>
      ))}
      <button onClick={() => (setAdding(!adding), setSaid(''))} aria-expanded={adding} aria-label={adding ? 'Fechar' : 'Mudar os atalhos'}>{adding ? 'Pronto' : <Plus size={18} />}</button>
      {adding && (
        <>
          <form className="dk-ask" onSubmit={submit}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Cole um link https" aria-label="Link do atalho" inputMode="url" enterKeyHint="done" />
            <button aria-label="Adicionar"><Plus size={18} /></button>
          </form>
          <label className="dk-file"><FileCode2 size={16} aria-hidden /> Abrir um arquivo HTML<input type="file" accept=".html,.htm,text/html" onChange={(e) => file(e.target.files?.[0])} /></label>
        </>
      )}
      {said && <span role="status">{said}</span>}
    </Card>
  );
}

export function PhoneDesk({ onAsk, onFile }: { onAsk: (s: string) => void; onFile: (c: Creation) => void }) {
  return (
    <>
      <style>{CSS}</style>
      <h1 className="dk-name">J.A.R.V.I.S.</h1>
      <div className="dk dk-l"><Clock /><Weather /><Links onFile={onFile} /></div>
      <div className="dk dk-r"><Music /><YouTube onAsk={onAsk} /><Notices onAsk={onAsk} /></div>
    </>
  );
}

const CSS = `
.jv-phone .ph.ph-desk{--ice:#8fdcff;--rim:#2b86b8;display:grid;grid-template:auto auto auto minmax(120px,1fr) auto auto auto/minmax(0,1fr);background:radial-gradient(circle at 50% 46%,#082a47,#020a14 62%)}
.ph-desk .ph-id span,.ph-desk .ph-id b{visibility:hidden}.ph-desk .ph-aura,.ph-desk .ph-ideas,.ph-desk .ph-tip{display:none}
.ph-desk .ph-top{grid-row:1;padding-top:0}
.dk-name{grid-row:2;margin:0 0 6px;text-align:center;font:300 27px/1 "Geist Variable",sans-serif;letter-spacing:.2em;text-indent:.2em;color:#e6f6ff;text-shadow:0 0 18px #59c8ff}
.dk{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;padding:0 12px;align-content:start}
.dk-l{grid-row:3}.dk-r{grid-row:6}.dk-card{grid-column:span 6}.dk .dk-tube{grid-column:span 8}.dk-tube+.dk-card{grid-column:span 4}
.ph-desk .ph-core{grid-row:4;justify-self:center;align-self:center;width:auto;height:min(100%,64vw);margin:0}
.ph-desk .ph-core::before,.ph-desk .ph-core::after{content:"";position:absolute;pointer-events:none;border-radius:50%;inset:-7%;border:1px dashed var(--rim)}
.ph-desk .ph-core::after{inset:-3%;border:2px solid transparent;border-top-color:#59c8ff;border-bottom-color:#59c8ff;animation:jv-rot 22s linear infinite}
.ph-desk .ph-say{grid-row:5;margin:0;padding:6px 22px 8px;max-height:19dvh}.ph-desk .ph-state{margin:0 0 2px}.ph-desk .ph-head{font-size:18px;line-height:1.35}
.ph-desk .ph-note{margin-top:4px;padding:6px 12px;font-size:13px;max-height:72px;overflow-y:auto}
.ph-desk .ph-confirm{grid-row:6;z-index:2;align-self:start;background:#020a14;padding-bottom:0}
.ph-desk .ph-dock{grid-row:7;margin-top:10px;padding:4px}.ph-desk .ph-dock input,.ph-desk .ph-go{height:48px}.ph-desk .ph-go{width:48px}
.dk-card{position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:2px;padding:7px 11px;border:1px solid var(--rim);background:rgba(8,42,71,.55);color:#c4e4f5;font-size:13px;line-height:1.35;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,12px 100%,0 calc(100% - 12px))}
.dk-card::before{content:"";position:absolute;top:0;left:0;width:34px;height:2px;background:var(--ice)}
.dk-card b{font-weight:500;color:#fff}
.dk-card button,.dk-file{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 10px;border:1px solid var(--rim);border-radius:4px;background:rgba(43,134,184,.22);color:#e6f6ff;font:500 14px "Geist Variable",sans-serif}
.dk-clock svg{display:inline;vertical-align:-3px}.dk-clock b{font-size:24px;line-height:1;font-weight:300;font-variant-numeric:tabular-nums}
.dk-sky div{display:flex;align-items:center;gap:8px;color:var(--ice)}.dk-sky b{font-size:24px;line-height:1;font-weight:300}
.dk-card .dk-city{display:block;min-height:30px;margin:-4px 0;padding:0;border:0;background:none;color:var(--ice);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dk-ask{display:flex;gap:6px;width:100%}.dk-ask input{flex:1;min-width:0;height:40px;padding:0 10px;border:1px solid var(--rim);border-radius:4px;background:#04182a;color:#fff;font:400 16px "Geist Variable",sans-serif}.dk-ask input::placeholder{color:#9cc4dc}.dk-ask button{flex:none;padding:0;width:40px}
.dk-two{display:flex;gap:6px;margin-top:4px}.dk-two button{flex:1;padding:0 4px;white-space:nowrap}
.dk-links{grid-column:1/-1;flex-flow:row wrap;justify-content:flex-start;align-items:center;gap:6px;padding:0;border:0;background:none;clip-path:none}.dk-links::before{display:none}
.dk-file{position:relative}.dk-file input{position:absolute;inset:0;opacity:0}
.dk-card .dk-bell{align-self:flex-start;padding:0;border:0;background:none}.dk-bell b{font-size:20px}
.dk-cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dk .dk-music{grid-column:1/-1}.dk-quiet{flex-direction:row;align-items:center;justify-content:space-between;gap:10px}
.dk-song{grid-column:1/-1;position:relative;overflow:hidden;color:#fff;font-size:13px;background:linear-gradient(color-mix(in srgb,var(--song) 34%,#0b0d14),#0b0d14);border:1px solid color-mix(in srgb,var(--song) 45%,transparent)}
.dk-song button{display:grid;place-items:center;padding:0;border:0;background:none;color:#fff}
.dk-song b{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:600;font-size:15px}
.dk-song .dk-run{display:flex;text-overflow:clip;-webkit-mask:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent);mask:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}
.dk-run span{flex:none;padding-right:48px;animation:dk-run 14s linear infinite}@keyframes dk-run{to{transform:translateX(-100%)}}
.dk-song:not(.dk-big){display:flex;align-items:center;gap:10px;justify-self:center;width:min(100%,310px);height:76px;padding:0 24px 0 12px;border-radius:38px}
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
.ph-desk:has(.ph-dock input:focus) .dk,.ph-desk:has(.dk input:not([type=range]):focus) :is(.ph-core,.dk-name,.ph-say){display:none}
@media (orientation:landscape){
.jv-phone .ph.ph-desk{grid-template:auto auto minmax(0,1fr) auto auto/minmax(0,27fr) minmax(0,46fr) minmax(0,27fr);padding:8px max(env(safe-area-inset-right),14px) 8px max(env(safe-area-inset-left),14px)}
.ph-desk>*{grid-column:2}.ph-desk .ph-top{grid-row:1;padding:0;gap:0;justify-content:center}.ph-desk .ph-id{display:none}.ph-desk .ph-top .ph-ico{height:40px}
.dk-name{grid-row:2;font-size:24px;margin:2px 0 8px}
.ph-desk .dk .dk-card,.ph-desk .dk .dk-song{grid-column:1}.ph-desk .dk{grid-row:1/6;grid-template-columns:minmax(0,1fr);align-content:center;gap:9px;padding:0;overflow-y:auto;scrollbar-width:none}
.ph-desk .dk-l{grid-column:1;transform:perspective(900px) rotateY(9deg);transform-origin:0 50%}.ph-desk .dk-r{grid-column:3;transform:perspective(900px) rotateY(-9deg);transform-origin:100% 50%}
.ph-desk .ph-core{grid-row:3;height:min(100%,34vw)}.ph-desk .ph-say{grid-row:4;max-height:22vh;padding:6px 12px}.ph-desk .ph-head{font-size:16px}
.ph-desk .ph-confirm{grid-row:4}.ph-desk .ph-dock{grid-row:5;margin:4px 8px 0}
}
@media (prefers-reduced-motion:reduce){.ph-desk .ph-core::after,.dk-song *{animation:none!important}}
`;
