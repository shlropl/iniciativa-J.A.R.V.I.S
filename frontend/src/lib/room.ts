/** A maquete do ambiente. O celular mede e devolve triângulos (RoomScan.kt); se ele não sabe medir, seis fotos em volta viram uma folha só, a IA diz o que há e onde, e o desenho é nosso. */
import { invoke } from '@tauri-apps/api/core';
import type { PhoneLink } from './phone';
import { firstGood } from './studio';

export type Room = { nome: string; largura: number; fundo: number; altura: number; itens: Thing[] };
type Thing = { nome: string; x: number; y: number; z: number; w: number; h: number; d: number; forma: 'caixa' | 'cilindro'; cor?: string };
export const SHOTS = 6;

const RULES = `The picture is a sheet with ${SHOTS} numbered photos of one room, taken by one person standing in its middle and turning to the right about 60 degrees between photos. Photo 1 looks to the back wall (z negative).
Answer with JSON only: {"nome":"Sala","largura":4.2,"fundo":3.6,"altura":2.6,"itens":[{"nome":"Sofá","x":-1.2,"y":0,"z":0.8,"w":2,"h":0.8,"d":0.9,"forma":"caixa","cor":"#59c8ff"}]}
Meters, estimated from the usual size of things. x goes right and z towards the viewer, both 0 in the middle of the room; y is the bottom of the thing above the floor. forma is "caixa" or "cilindro". Include doors, windows, furniture and larger objects you really see, 4 to 24, each once. Names in Brazilian Portuguese. Never include people.`;

const between = (v: unknown, low: number, high: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : null);
/** What the AI saw, with sizes a room can have. Null when the answer is not a room. */
export function readRoom(reply: string): Room | null {
  let r: Partial<Room>;
  try {
    r = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) as Partial<Room>;
  } catch {
    return null;
  }
  const [largura, fundo, altura] = [between(r.largura, 1, 40), between(r.fundo, 1, 40), between(r.altura, 1.8, 12)];
  if (!largura || !fundo || !altura || !Array.isArray(r.itens)) return null;
  const itens = r.itens.slice(0, 30).flatMap((t): Thing[] => {
    const w = between(t?.w, 0.05, largura), h = between(t?.h, 0.05, altura), d = between(t?.d, 0.03, fundo);
    const x = between(t?.x, -largura / 2, largura / 2), z = between(t?.z, -fundo / 2, fundo / 2), y = between(t?.y ?? 0, 0, altura);
    if (!w || !h || !d || x === null || y === null || z === null || typeof t.nome !== 'string') return [];
    return [{ nome: t.nome.slice(0, 30), x, y: Math.min(y, altura - h), z, w, h, d, forma: t.forma === 'cilindro' ? 'cilindro' : 'caixa', ...(/^#[0-9a-f]{6}$/i.test(String(t.cor)) && { cor: String(t.cor) }) }];
  });
  return itens.length ? { nome: String(r.nome || 'Ambiente').slice(0, 30), largura, fundo, altura, itens } : null;
}

/** The room as a hologram: floor, walls and one shape for each thing. */
export function roomCode(r: Room): string {
  const k = 1.9 / Math.max(r.largura, r.fundo, r.altura);
  const n = (v: number) => Math.round(v * k * 1000) / 1000;
  const floor = -r.altura / 2;
  const text = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c');
  const [w, d] = [r.largura / 2, r.fundo / 2];
  const lines: string[] = [`h.box(${n(r.largura)},${n(r.altura)},${n(r.fundo)},[0,0,0],'#2b86b8');`];
  for (let m = Math.ceil(-w); m < w; m++) lines.push(`h.line([[${n(m)},${n(floor)},${n(-d)}],[${n(m)},${n(floor)},${n(d)}]],'#123c5c');`);
  for (let m = Math.ceil(-d); m < d; m++) lines.push(`h.line([[${n(-w)},${n(floor)},${n(m)}],[${n(w)},${n(floor)},${n(m)}]],'#123c5c');`);
  // The biggest things get a name; more labels than that would cover the model.
  const named = new Set([...r.itens].sort((a, b) => b.w * b.h * b.d - a.w * a.h * a.d).slice(0, 8));
  for (const t of r.itens) {
    const c = text(t.cor ?? '#7fd6ff');
    lines.push(t.forma === 'cilindro' ? `h.lathe([[${n(t.w / 2)},0],[${n(t.w / 2)},${n(t.h)}]],[${n(t.x)},${n(floor + t.y)},${n(t.z)}],${c});` : `h.box(${n(t.w)},${n(t.h)},${n(t.d)},[${n(t.x)},${n(floor + t.y + t.h / 2)},${n(t.z)}],${c});`);
    if (named.has(t)) lines.push(`h.label(${text(t.nome)},[${n(t.x)},${n(floor + t.y + t.h)},${n(t.z)}]);`);
  }
  return `<!DOCTYPE html><html><body><script>Holo(${text(r.nome)}, h => {\n${lines.join('\n')}\n})</script></body></html>`;
}

/** Whole centimeters: the middle of the room at zero, the floor at y 0. */
export type Measured = { size: [number, number, number]; points: number[]; faces: number[] };
/** The room as the phone measured it, 'unable' when it cannot measure, null when you left. */
export async function measureRoom(): Promise<Measured | 'unable' | null> {
  const r = await invoke<{ room?: Measured; unable?: boolean }>('plugin:ultroncommand|roomscan');
  return r.unable ? 'unable' : (r.room ?? null);
}
/** The measured triangles as a hologram, with how wide, deep and high the room is. */
export function measuredCode({ size: [w, t, d], points, faces }: Measured): string {
  const k = 1.9 / Math.max(w, t, d);
  const n = (v: number) => Math.round(v * k * 1000) / 1000;
  const floor = n(-t / 2);
  const meters = (cm: number) => `${(cm / 100).toFixed(1).replace('.', ',')} m`;
  return `<!DOCTYPE html><html><body><script>Holo('Ambiente', h => {
h.mesh([${points.map((p, i) => n(i % 3 === 1 ? p - t / 2 : p))}],[${faces}],'#59c8ff');
h.label('Largura ${meters(w)}',[0,${floor},${n(d / 2)}]);
h.label('Fundo ${meters(d)}',[${n(w / 2)},${floor},0]);
h.label('Altura ${meters(t)}',[${n(-w / 2)},0,${n(-d / 2)}]);
})</script></body></html>`;
}

/** The photos side by side, numbered, as one picture. */
async function sheet(shots: string[]): Promise<string> {
  const c = document.createElement('canvas');
  const [w, h] = [480, 640];
  c.width = w * 3;
  c.height = h * 2;
  const g = c.getContext('2d')!;
  for (const [i, src] of shots.entries()) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const k = Math.min(w / img.width, h / img.height);
    const [x, y] = [(i % 3) * w, Math.floor(i / 3) * h];
    g.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
    g.fillStyle = '#000';
    g.fillRect(x, y, 54, 54);
    g.fillStyle = '#fff';
    g.font = '700 36px sans-serif';
    g.fillText(String(i + 1), x + 16, y + 40);
  }
  return c.toDataURL('image/jpeg', 0.8);
}

export async function scanRoom(shots: string[], link: PhoneLink, signal: AbortSignal): Promise<Room> {
  const messages = [{ role: 'system', content: RULES }, { role: 'user', content: 'Map this room.' }];
  return firstGood(messages, await sheet(shots), link, signal, 4_000, readRoom, 'não entendeu o ambiente. Tente com mais luz.');
}
