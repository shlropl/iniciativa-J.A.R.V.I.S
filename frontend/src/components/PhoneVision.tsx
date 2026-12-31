import { useEffect, useRef, useState, type RefObject } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Box, Hand, ScanFace, ScanSearch, Tv, X } from 'lucide-react';
import { errorText } from '../lib/brain';
import { calmWords, faces, glide, hands, openFaces, openHands, paint, type Mark } from '../lib/body';
import { look, openEyes, track, type Tracked } from '../lib/eyes';
import { measureRoom, SHOTS, type Measured } from '../lib/room';
import { ALLOW_CAMERA, isBlack, type Cam } from '../lib/phone';
import { visionFrame } from './VisionMode';

/**
 * The phone's camera screen: back, front, or both at once (one in a corner; tap it to
 * swap). A question sends that moment's picture, never a video, and nothing is saved.
 * Objects (eyes.ts), hands and faces (body.ts) are read inside the phone. "Na TV" sends what you see to your own TV, nowhere else.
 */
type Side = 'back' | 'front';
type Sense = 'things' | 'hands' | 'faces';
const ASKS: [string, string][] = [
  ['O que é isso?', 'O que é isso?'],
  ['Descrever', 'Descreva em detalhes o que a câmera mostra: o lugar, os objetos, e, se houver alguém, a expressão, os gestos e a roupa, sem dizer quem é.'],
  ['Traduzir', 'Traduza para português o texto que você vê e diga em que língua estava.'],
  ['Calorias', 'Estime as calorias desta comida, item por item, com o total.'],
  ['Minha planta', 'Olhe esta planta. Que praga, doença ou problema você vê, e como eu resolvo?'],
];
const BOTH_FAILED = 'Este celular não abre as duas câmeras juntas. Fiquei com a de trás.';

const halt = (s: MediaStream) => s.getTracks().forEach((t) => t.stop());
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function openCam(side: Side): Promise<MediaStream> {
  const get = () =>
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { exact: side === 'back' ? 'environment' : 'user' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  try {
    return await get();
  } catch (e) {
    // The camera we just closed can take a moment to let go.
    if ((e as Error).name !== 'NotReadableError') throw e;
    await wait(500);
    return get();
  }
}

const WARM_UP = 8000;

function stillBlack(v: HTMLVideoElement): boolean {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d');
  if (!g) return false;
  g.drawImage(v, 0, 0, 16, 16);
  return isBlack(g.getImageData(0, 0, 16, 16).data);
}

/** One JPEG of what is on screen. Both cameras go side by side with a label, so the brain needs no change. */
function snapshot(shots: [Side, HTMLVideoElement][]): string | null {
  const live = shots.filter(([, v]) => v.videoWidth);
  if (!live.length) return null;
  const h = Math.min(1280, ...live.map(([, v]) => v.videoHeight));
  const w = live.map(([, v]) => Math.round((v.videoWidth * h) / v.videoHeight));
  const c = document.createElement('canvas');
  c.height = h;
  c.width = w.reduce((a, b) => a + b, 0);
  const g = c.getContext('2d');
  if (!g) return null;
  let x = 0;
  live.forEach(([side, v], i) => {
    g.drawImage(v, x, 0, w[i], h); // never mirrored, so text reads right
    if (live.length > 1) {
      g.font = '600 26px sans-serif';
      g.fillStyle = '#000';
      g.fillRect(x, 0, 200, 40);
      g.fillStyle = '#fff';
      g.fillText(side === 'back' ? 'Câmera de trás' : 'Câmera da frente', x + 10, 29);
    }
    x += w[i];
  });
  return c.toDataURL('image/jpeg', 0.8);
}

const TURN = ['Fique no meio do cômodo e aponte para a parede do fundo.', ...Array.from({ length: SHOTS - 1 }, () => 'Gire um pouco para a direita, até quase sair do que já fotografou.')];

type Props = { cam: Cam; onCam: (c: Cam) => void; onExit: () => void; onAsk: (q: string) => void; onTv: boolean; mirror: boolean; onMirror: (on: boolean) => void; onRoom: (shots: string[], signal: AbortSignal) => Promise<void>; onMeasured: (room: Measured) => void };

export function PhoneVision({ cam, onCam, onExit, onAsk, onTv, mirror, onMirror, onRoom, onMeasured }: Props) {
  const back = useRef<HTMLVideoElement>(null);
  const front = useRef<HTMLVideoElement>(null);
  const [big, setBig] = useState<Side>('back');
  const [note, setNote] = useState('');
  const [shown, setShown] = useState(!document.hidden);
  const opened = useRef(0);
  const camRef = useRef(onCam);
  camRef.current = onCam;

  // Leaving the app turns the cameras off; coming back turns them on again.
  useEffect(() => {
    const f = () => setShown(!document.hidden);
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  useEffect(() => {
    if (!shown) return;
    let dead = false;
    opened.current = Date.now();
    const mine: MediaStream[] = [];
    const noBoth = () => {
      if (dead) return;
      setNote(BOTH_FAILED);
      camRef.current('back');
    };
    const start = async (side: Side, ref: RefObject<HTMLVideoElement | null>) => {
      const s = await openCam(side);
      if (dead) return halt(s);
      mine.push(s);
      if (cam === 'both') s.getVideoTracks()[0].addEventListener('ended', noBoth);
      if (ref.current) {
        ref.current.srcObject = s;
        await ref.current.play().catch(() => undefined);
      }
    };
    void (async () => {
      try {
        if (cam !== 'front') await start('back', back);
        if (cam !== 'back' && !dead) await start('front', front);
        if (cam !== 'both') return;
        await wait(3000); // some phones accept the second camera, then never send a picture
        if (!back.current?.videoWidth || !front.current?.videoWidth) noBoth();
      } catch (e) {
        if (dead) return;
        if (cam === 'both' && mine.length) return noBoth();
        const name = (e as Error).name;
        setNote(
          name === 'NotAllowedError'
            ? `O Jarvis precisa da câmera. ${ALLOW_CAMERA()}`
            : name === 'OverconstrainedError' || name === 'NotFoundError'
              ? `Este celular não tem a câmera ${cam === 'front' ? 'da frente' : 'de trás'}.`
              : 'A câmera não abriu. Feche outros apps que usam a câmera e tente de novo.',
        );
      }
    })();
    return () => {
      dead = true;
      mine.forEach(halt);
      // Drop the last picture too, so a camera that is off can never be sent.
      for (const v of [back.current, front.current]) if (v) v.srcObject = null;
    };
  }, [cam, shown]);

  useEffect(() => {
    visionFrame.grab = () => {
      const shots: [Side, HTMLVideoElement][] = [];
      if (cam !== 'front' && back.current) shots.push(['back', back.current]);
      if (cam !== 'back' && front.current) shots.push(['front', front.current]);
      // Not yet, rather than a black picture. A dark room gets its answer after the warm-up.
      if (Date.now() - opened.current < WARM_UP && shots.some(([, v]) => !v.videoWidth || stillBlack(v))) return null;
      return snapshot(shots);
    };
    return () => {
      visionFrame.grab = () => null;
    };
  }, [cam]);

  const main = cam === 'front' || (cam === 'both' && big === 'front') ? front : back;
  const flipped = main === front;

  // What the camera sees, named and followed: objects, hands and faces, each when you ask for it.
  const [on, setOn] = useState<Record<Sense, boolean>>({ things: false, hands: false, faces: false });
  const finding = on.things || on.hands || on.faces;
  const [things, setThings] = useState<Tracked[]>([]);
  const thingsRef = useRef(things);
  thingsRef.current = things;
  const marks = useRef<Mark[]>([]);
  const ink = useRef<HTMLCanvasElement>(null);
  const flip = (which: Sense) => (setNote(''), setOn({ ...on, [which]: !on[which] }));
  useEffect(() => {
    if (!finding || !shown) return;
    let dead = false;
    let ids = 0;
    setNote('Abrindo o reconhecimento');
    void (async () => {
      // One after the other: they share the same engine.
      const objects = on.things ? await openEyes() : null;
      const hand = on.hands ? await openHands() : null;
      const face = on.faces ? await openFaces() : null;
      if (!dead) setNote('');
      const calm = calmWords();
      let list: Tracked[] = [];
      let last = 0;
      while (!dead) {
        const v = main.current;
        if (v && v.readyState >= 2 && v.videoWidth) {
          marks.current = calm([...(face ? faces(face, v) : []), ...(hand ? hands(hand, v) : [])], Date.now());
          if (objects && Date.now() - last > 110) (last = Date.now()), setThings((list = track(list, look(objects, v), Date.now(), () => ++ids)));
        }
        await wait(30); // room for the screen between two looks
      }
    })().catch((e) => !dead && (setNote(`O reconhecimento não abriu: ${errorText(e)}`), setOn({ things: false, hands: false, faces: false })));
    return () => ((dead = true), (marks.current = []), setThings([]));
  }, [on, finding, shown, main]);
  // The hands and faces are drawn on every frame of the screen, gliding from one reading to the next.
  const body = on.hands || on.faces;
  useEffect(() => {
    if (!body || !shown) return;
    let now: Mark[] = [];
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const [c, v] = [ink.current, main.current];
      if (!c || !v?.videoWidth) return;
      const k = Math.min(devicePixelRatio, 2);
      const [W, H] = [c.clientWidth, c.clientHeight];
      if (c.width !== Math.round(W * k) || c.height !== Math.round(H * k)) [c.width, c.height] = [Math.round(W * k), Math.round(H * k)];
      const g = c.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, W, H);
      now = glide(now, marks.current);
      const s = Math.max(W / v.videoWidth, H / v.videoHeight); // object-fit: cover
      const [w, h] = [v.videoWidth * s, v.videoHeight * s];
      paint(g, now, (d) => [(W - w) / 2 + (flipped ? 1 - d.x : d.x) * w, (H - h) / 2 + d.y * h], 15, { left: 12, right: W - 88, top: 112, bottom: H - 176 });
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [body, shown, main, flipped]);
  const seat = (t: Tracked) => {
    const v = main.current!;
    const [W, H] = [v.clientWidth, v.clientHeight];
    const k = Math.max(W / v.videoWidth, H / v.videoHeight); // object-fit: cover
    const [w, h] = [t.w * v.videoWidth * k, t.h * v.videoHeight * k];
    const x = (W - v.videoWidth * k) / 2 + t.x * v.videoWidth * k;
    const y = (H - v.videoHeight * k) / 2 + t.y * v.videoHeight * k;
    const left = flipped ? W - x - w : x;
    // The name stays on the screen, below the buttons at the top.
    return { width: w, height: h, transform: `translate3d(${left}px,${y}px,0)`, '--nx': `${Math.max(-2, 14 - left)}px`, '--ny': `${Math.max(-2, 112 - y)}px` } as React.CSSProperties;
  };

  // The camera on the TV: the newest picture each time, with the names drawn in.
  const mirrorRef = useRef(onMirror);
  mirrorRef.current = onMirror;
  useEffect(() => {
    if (!mirror || !shown) return;
    let dead = false;
    const c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    void (async () => {
      while (!dead) {
        const v = main.current;
        if (v?.videoWidth) {
          const k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
          const [w, h] = [Math.round(v.videoWidth * k), Math.round(v.videoHeight * k)];
          if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
          g.drawImage(v, 0, 0, w, h);
          g.font = '600 20px sans-serif';
          for (const t of thingsRef.current) {
            g.strokeStyle = '#59c8ff';
            g.lineWidth = 3;
            g.strokeRect(t.x * w, t.y * h, t.w * w, t.h * h);
            g.fillStyle = '#0b2a8a';
            g.fillRect(t.x * w, t.y * h, g.measureText(t.name).width + 16, 28);
            g.fillStyle = '#fff';
            g.fillText(t.name, t.x * w + 8, t.y * h + 21);
          }
          paint(g, marks.current, (d) => [d.x * w, d.y * h], 20, { left: 8, right: w - 8, top: 8, bottom: h - 8 });
          await invoke('plugin:ultroncommand|tvframe', { png: c.toDataURL('image/jpeg', 0.6).slice(23) });
        }
        await wait(50);
      }
    })().catch((e) => !dead && (setNote(errorText(e)), mirrorRef.current(false)));
    return () => ((dead = true), void invoke('plugin:ultroncommand|tvframe', { png: '' }));
  }, [mirror, shown, main]);
  useEffect(() => () => mirrorRef.current(false), []);

  // The room scan: one photo at a time, then the model.
  const [shots, setShots] = useState<string[] | null>(null);
  const [building, setBuilding] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const build = async (all: string[]) => {
    const mine = (stop.current = new AbortController());
    setBuilding(true), setNote('');
    try {
      await onRoom(all, mine.signal);
    } catch (e) {
      if (!mine.signal.aborted) setNote(errorText(e)), setBuilding(false);
    }
  };
  // The phone measures the room itself; the page lets go of the camera first. Six photos are for phones that cannot.
  const scan = async () => {
    setNote('');
    setOn({ things: false, hands: false, faces: false });
    setShown(false);
    try {
      const room = await measureRoom();
      if (room === 'unable') setNote('Este celular não mede profundidade. Vamos por fotos.'), setShots([]);
      else if (room) return onMeasured(room);
    } catch (e) {
      setNote(errorText(e));
    }
    setShown(true);
  };
  const shoot = () => {
    const one = main.current && snapshot([[flipped ? 'front' : 'back', main.current]]);
    if (!one || !shots) return setNote('A câmera ainda está abrindo.');
    navigator.vibrate?.(20);
    const all = [...shots, one];
    setShots(all);
    if (all.length === SHOTS) void build(all);
  };
  const cancel = () => (stop.current?.abort(), setBuilding(false), setShots(null), setNote(''));

  const pick = (c: Cam) => {
    setNote('');
    setBig('back');
    onCam(c);
  };
  const cls = (s: Side) => `pv-cam pv-${s} ${cam === 'both' ? (big === s ? '' : 'pv-small') : cam === s ? '' : 'pv-off'}`;

  return (
    <div className="pv" role="region" aria-label="Câmera">
      <style>{CAM_CSS}</style>
      {(['back', 'front'] as const).map((s) => (
        <video
          key={s}
          ref={s === 'back' ? back : front}
          className={cls(s)}
          onClick={() => cam === 'both' && big !== s && setBig(s)}
          aria-label={s === 'back' ? 'Câmera de trás' : 'Câmera da frente'}
          muted
          playsInline
        />
      ))}
      {body && <canvas ref={ink} className="pv-ink" aria-hidden />}
      {finding ? (
        <div className="pv-things">{things.map((t) => (
          <button key={t.id} style={seat(t)} onClick={() => onAsk(`Fale sobre este objeto que a câmera mostra: ${t.name}.`)}><span>{t.name}</span></button>
        ))}</div>
      ) : !shots && <div className="pv-frame" aria-hidden><i /><i /><i /><i /></div>}
      <header className="pv-top">
        <button className="ph-ico" onClick={onExit} aria-label="Fechar a câmera"><X size={24} /></button>
        <div className="ph-tabs" role="group" aria-label="Qual câmera">
          {(['back', 'front', 'both'] as const).map((c) => (
            <button key={c} aria-pressed={cam === c} onClick={() => pick(c)}>{{ back: 'Trás', front: 'Frente', both: 'As duas' }[c]}</button>
          ))}
        </div>
      </header>
      {!shots && (
        <div className="pv-tools" role="group" aria-label="Ferramentas da câmera">
          <button aria-pressed={on.things} onClick={() => flip('things')}><ScanSearch size={22} aria-hidden />Objetos</button>
          <button aria-pressed={on.hands} onClick={() => flip('hands')}><Hand size={22} aria-hidden />Mãos</button>
          <button aria-pressed={on.faces} onClick={() => flip('faces')}><ScanFace size={22} aria-hidden />Rosto</button>
          <button aria-pressed={mirror} onClick={() => (onTv ? onMirror(!mirror) : setNote('Abra o Jarvis na TV primeiro, em Funções, Controle da TV.'))}><Tv size={22} aria-hidden />Na TV</button>
          <button onClick={() => void scan()}><Box size={22} aria-hidden />Maquete</button>
        </div>
      )}
      {note && <p className="pv-note" role="status">{note}</p>}
      {shots ? (
        <div className="pv-scan" role="group" aria-label="Escanear o ambiente">
          <p role="status">{building ? 'Montando a maquete. Pode levar um minuto.' : shots.length < SHOTS ? <><b>Foto {shots.length + 1} de {SHOTS}</b> {TURN[shots.length]}</> : 'As seis fotos estão prontas.'}</p>
          <div>
            <button onClick={cancel}>Cancelar</button>
            {!building && (shots.length < SHOTS ? <button className="on" onClick={shoot}>Fotografar</button> : <button className="on" onClick={() => void build(shots)}>Tentar de novo</button>)}
          </div>
          {!shots.length && <small>As fotos vão para a sua IA montar a maquete. Nenhuma fica guardada.</small>}
        </div>
      ) : <div className="pv-asks">
        {ASKS.map(([label, q]) => <button key={label} onClick={() => onAsk(q)}>{label}</button>)}
      </div>}
    </div>
  );
}

export const CAM_CSS = `
.pv{position:absolute;inset:0;z-index:0;overflow:hidden;background:#000}
.pv::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(rgba(0,0,0,.55),transparent 18%,transparent 68%,rgba(0,0,0,.7))}
.pv-cam{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#04060f}
.pv-front{transform:scaleX(-1)}
.pv-off{display:none}
.pv-small{inset:calc(max(env(safe-area-inset-top),36px) + 72px) 16px auto auto;z-index:2;width:31vw;max-width:170px;height:auto;aspect-ratio:3/4;border-radius:24px;box-shadow:0 0 0 1.5px rgba(255,255,255,.55),0 10px 30px rgba(0,0,0,.5)}
.pv-top{position:absolute;inset:max(env(safe-area-inset-top),36px) 0 auto;z-index:3;display:flex;align-items:center;justify-content:center;padding:4px 12px}
.pv-top>.ph-ico{position:absolute;left:12px;background:rgba(4,8,26,.6)}
.pv-top .ph-tabs{background:rgba(4,8,26,.66)}
.pv-top .ph-tabs button{color:#fff}.pv-top .ph-tabs button[aria-pressed=true]{color:#05051a}
.pv-note{position:absolute;top:calc(max(env(safe-area-inset-top),36px) + 72px);left:16px;z-index:3;max-width:min(300px,calc(100% - 32px));margin:0;padding:12px 16px;border-radius:18px;background:rgba(4,8,26,.82);font-size:15px;line-height:1.4}
.pv-frame{position:absolute;inset:27% 13% 33%;z-index:1;pointer-events:none;transition:inset .5s cubic-bezier(.2,.9,.25,1.15)}
.pv-frame i{position:absolute;width:30px;height:30px;border:solid rgba(255,255,255,.85);border-width:3px 0 0 3px;border-radius:14px 0 0 0}
.pv-frame i:nth-child(2){right:0;transform:rotate(90deg)}.pv-frame i:nth-child(3){right:0;bottom:0;transform:rotate(180deg)}.pv-frame i:nth-child(4){bottom:0;transform:rotate(-90deg)}
.jv-thinking .pv-frame{inset:31% 20% 37%}
.jv-thinking .pv-frame::after{content:"";position:absolute;inset:0 4px;border-top:2px solid var(--acc);background:linear-gradient(color-mix(in srgb,var(--acc) 32%,transparent),transparent 40%);animation:pv-scan 1.5s ease-in-out infinite alternate}
@keyframes pv-scan{from{transform:translateY(0)}to{transform:translateY(96%)}}
.pv-asks{position:absolute;left:0;right:0;bottom:calc(max(env(safe-area-inset-bottom),20px) + 88px);z-index:3;display:flex;gap:8px;overflow-x:auto;padding:0 14px;scrollbar-width:none}
.pv-asks button{background:rgba(4,8,26,.78)}.pv-asks button[aria-pressed=true]{background:var(--acc);color:#fff}
.pv-things{position:absolute;inset:0;z-index:1;overflow:hidden}.pv-things button{position:absolute;left:0;top:0;padding:0;border:2px solid #6fd0ff;border-radius:14px;background:none;transition:transform .12s linear,width .12s linear,height .12s linear;animation:jv-fade .2s;will-change:transform}
.pv-things span{position:absolute;left:var(--nx);top:var(--ny);padding:4px 10px;border-radius:14px 0 14px 0;background:#0b2a8a;color:#fff;font:500 14px "Geist Variable",sans-serif;white-space:nowrap}
.pv-scan{position:absolute;left:14px;right:14px;bottom:calc(max(env(safe-area-inset-bottom),20px) + 88px);z-index:3;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:26px;background:rgba(4,8,26,.92);font-size:16px;line-height:1.4}.pv-scan p{margin:0}.pv-scan b{display:block;font-weight:600}.pv-scan small{color:var(--muted);font-size:13px}
.pv-ink{position:absolute;inset:0;z-index:1;width:100%;height:100%;pointer-events:none}
.pv-tools{position:absolute;right:10px;top:46%;z-index:3;transform:translateY(-50%);display:flex;flex-direction:column;gap:4px;padding:5px;border-radius:26px;background:rgba(4,8,26,.78)}
.pv-tools button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:60px;height:58px;padding:0;border:0;border-radius:21px;background:none;color:#fff;font:500 12px "Geist Variable",sans-serif;transition:background .2s}.pv-tools button[aria-pressed=true]{background:var(--acc)}
.ph-seeing .ph-say{margin-right:90px!important}
@media (orientation:landscape) and (max-height:520px){.pv-tools{flex-direction:row;top:calc(max(env(safe-area-inset-top),36px) + 28px)}.ph-seeing .ph-say{margin-right:14px!important}}
/* the photo's buttons, not the last answer */
.jv-phone:has(.pv-scan) .ph-say{display:none}
.pv-scan div{display:flex;gap:8px}.pv-scan button{flex:1;height:50px;border:1px solid var(--edge);border-radius:25px;background:none;color:var(--text);font:600 16px "Geist Variable",sans-serif}.pv-scan .on{border:0;background:var(--acc);color:#fff}
@media (prefers-reduced-motion:reduce){.pv *,.pv *::after{animation:none!important;transition:none!important}}
`;
