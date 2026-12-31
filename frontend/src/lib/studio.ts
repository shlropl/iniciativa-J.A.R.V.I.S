/**
 * O Ateliê: a IA cria um desenho (SVG), um app ou painel (uma página HTML) ou um código, e ele fica guardado no celular.
 * Um desenho aparece como imagem, que nunca roda scripts. Uma página só roda na janela separada do Atelie.kt.
 */
import { invoke } from '@tauri-apps/api/core';
import { answer, errorText, pcKeys, routes } from './brain';
import { HOLO, HOLO_RULES } from './holo';
import type { PhoneLink } from './phone';

export type Kind = 'svg' | 'html' | 'code';
export type Creation = { id: string; title: string; kind: Kind; code: string };
export type Wish = { kind: Kind; title: string; ask: string; from?: Creation };

const KEY = 'ultron.phone.studio';
const POLITE = /^(?:(?:ei|oi|ok|jarvis|por favor|voc[eê] (?:pode|consegue)|(?:eu )?(?:quero|queria|gostaria) que voc[eê]|pode)[\s,!.]+)+/iu;
const BARE = /^(?:um |uma )?((?:holograma|maquete) .{2,})$/iu;
const DRAW = /^(?:me )?(?:desenh[ae]r?|ilustr[ae]r?)(?: pra mim| para mim)? (.{2,})$/iu;
const MAKE = /^(?:me )?(?:fa[zç]a?|fazer|crie?a?|criar|mont[ae]r?|ger[ae]r?|program[ae]r?|desenvolv[ae]r?|escrev[ae]r?)(?: pra mim| para mim)? (?:(?:um|uma|o|a|meu|minha) )?(.{2,})$/iu;
const starts = (words: string) => new RegExp(`^(?:${words})(?!\\p{L})`, 'iu');
const PICTURE = starts('desenho|ilustraç[aã]o|imagem|logo|logotipo|ícone|icone|p[oô]ster|cartaz');
const PAGE = starts('app|aplicativo|apps?inho|jogo|joguinho|programa|programinha|site|p[aá]gina|painel|dashboard|calculadora|cron[oô]metro|quadro|gr[aá]fico');
const CODE = starts('c[oó]digo|script|funç[aã]o|programa|programinha');
const SOLID = /(?:^|\s)(?:3d|hologramas?|hologr[aá]fic[oa]|maquete)(?!\p{L})/iu; // turns on the 3D engine (holo.ts)
const LANGUAGE = /(?:^|\s)(?:python|kotlin|java|c#|c\+\+|sql|php|lua|rust|bash|powershell|typescript)(?!\p{L})/iu;

const name = (s: string) => {
  const t = s.replace(/[.!?]+$/, '').slice(0, 40).trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** O que criar, ou null quando a frase pede outra coisa. */
export function parseWish(said: string): Wish | null {
  const text = said.trim().replace(POLITE, '');
  const drawn = text.match(DRAW);
  if (drawn) return { kind: SOLID.test(drawn[1]) ? 'html' : 'svg', title: name(drawn[1].replace(/^(?:um|uma|o|a) /iu, '')), ask: text };
  const what = (text.match(MAKE) ?? text.match(BARE))?.[1];
  if (!what) return null;
  const kind = SOLID.test(what) && (PICTURE.test(what) || starts('holograma|maquete|modelo|objeto').test(what)) ? 'html' : PICTURE.test(what) ? 'svg' : CODE.test(what) && (LANGUAGE.test(what) || !PAGE.test(what)) ? 'code' : PAGE.test(what) ? 'html' : null;
  return kind && { kind, title: name(what), ask: text };
}

const RULES: Record<Kind, string> = {
  svg: 'You are a skilled illustrator. Answer with one complete SVG and nothing else. Use xmlns and a viewBox, layered shapes, gradients, light and shadow, and a full background. No scripts, no foreignObject, no external files.',
  html: 'You are a skilled app developer. Answer with one complete HTML page and nothing else, with all CSS and JavaScript inside it. It runs offline on a phone: no external files, libraries, fonts or network. Touch targets of at least 44px, texts in Brazilian Portuguese. Every button must work. Keep what the user enters in localStorage. When asked for a panel, use tabs that switch. Never invent real-world data: let the user enter it, or label it as an example.',
  code: 'You are a skilled programmer. Answer with one code block and nothing else. Short comments in Brazilian Portuguese.',
};

/** O estilo de partida. Um pedido com outro estilo ganha dele, e uma mudança mantém o que a criação já tem. */
const HOLOGRAM: Record<Kind, string> = {
  svg: ' Default style, unless the user asks for another: a blue engineering hologram floating in the dark. Background #020a14; the subject as a see-through wireframe skeleton in thin glowing lines (#7fd6ff, #59c8ff, #2b86b8), with contour lines, visible inner structure and faint translucent fills. Compose it like a science fiction holographic workshop, whichever fits the subject: an object standing on a round projector disc with small glass panels floating around it; a city or place as a glowing map on a round table with pink pins; a globe with orbits; an exploded machine; or a round control display with rings, ticks and small charts. Small accents in #ff4fa3 or #ff9a3c only. A few short callout lines name its real parts in Brazilian Portuguese. A slow CSS animation is welcome.',
  html: ' Default style, unless the user asks for another: a blue hologram interface. Background #020a14, thin glowing cyan lines (#7fd6ff, #59c8ff), translucent glass panels with cut corners, a round glowing core or ring gauge as the centerpiece when it fits, wireframe drawings in inline SVG or canvas, light text that is easy to read. Keep motion slow, and off under prefers-reduced-motion.',
  code: '',
};

/** A criação dentro da resposta da IA, ou null quando veio cortada. */
export function extract(kind: Kind, reply: string): string | null {
  if (kind === 'svg') return reply.match(/<svg[\s\S]*<\/svg>/i)?.[0].replace(/^<svg(?![^>]*\sxmlns=)/i, '<svg xmlns="http://www.w3.org/2000/svg"') ?? null;
  if (kind === 'html') return reply.match(/(?:<!doctype html[^>]*>\s*)?<html[\s\S]*<\/html>/i)?.[0] ?? null;
  return reply.match(/```[^\n]*\n([\s\S]*?)\n?```/)?.[1] ?? null;
}

function why(service: string, e: unknown): string {
  const m = errorText(e);
  if (m === '429') return `${service}: o limite de uso acabou por enquanto.`;
  if (/^40[0123]$/.test(m)) return `${service} recusou o pedido (${m}). Confira a chave e o saldo.`;
  return `${service} não respondeu (${m}).`;
}

/** Pede à primeira IA que conseguir. `progress` recebe quantas letras já vieram. */
export async function create(wish: Wish, link: PhoneLink, signal: AbortSignal, progress: (letters: number) => void): Promise<Creation> {
  const before = wish.from ? `\n\nChange this, keep everything else and answer with the whole new version:\n${wish.from.code}` : '';
  const solid = wish.kind === 'html' && (wish.from ? /\bHolo\(/.test(wish.from.code) : SOLID.test(wish.ask) && !PAGE.test(wish.ask.replace(MAKE, '$1')));
  const messages = [{ role: 'system', content: solid ? HOLO_RULES : RULES[wish.kind] + (wish.from ? '' : HOLOGRAM[wish.kind]) }, { role: 'user', content: wish.ask + before }];
  const ways = routes(link, pcKeys(), messages, null, false, {}, true);
  if (!ways.length) throw new Error('O Ateliê precisa de uma chave de IA. Coloque uma nas configurações.');
  const reasons = new Set<string>();
  for (const way of ways) {
    if (!('url' in way)) continue;
    // A creation is far longer than a spoken answer.
    const limit = 'max_completion_tokens' in way.body ? 'max_completion_tokens' : 'max_tokens';
    let reply = '';
    try {
      for await (const part of answer({ ...way, body: { ...way.body, [limit]: 16_000 } }, messages, null, signal)) progress((reply += part).length);
    } catch (e) {
      signal.throwIfAborted();
      reasons.add(why(way.name, e));
      continue;
    }
    const code = extract(wish.kind, reply);
    if (code) return { id: wish.from?.id ?? `a${Date.now()}`, title: wish.title, kind: wish.kind, code };
    reasons.add(`${way.name}: a criação veio incompleta. Tente um pedido mais simples.`);
  }
  throw new Error([...reasons].join(' '));
}

export const readStudio = (): Creation[] => JSON.parse(localStorage.getItem(KEY) || '[]') as Creation[];
function write(all: Creation[]): Creation[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    throw new Error('A memória do Ateliê encheu. Apague uma criação e peça de novo.');
  }
  return all;
}
/** A mais nova primeiro; uma mudança fica no lugar da antiga. */
export const keep = (c: Creation): Creation[] => {
  const all = readStudio();
  return write(all.some((o) => o.id === c.id) ? all.map((o) => (o.id === c.id ? c : o)) : [c, ...all]);
};
export const drop = (id: string): Creation[] => {
  const { [id]: _, ...rest } = readThumbs();
  localStorage.setItem(THUMBS, JSON.stringify(rest));
  return write(readStudio().filter((c) => c.id !== id));
};

const THUMBS = 'ultron.phone.thumbs';
/** A small picture of each page, taken while it runs in its little window. */
export const readThumbs = (): Record<string, string> => JSON.parse(localStorage.getItem(THUMBS) || '{}') as Record<string, string>;

export type Sort = '3d' | 'svg' | 'html' | 'code';
export const SORTS: Record<Sort, string> = { '3d': 'Holograma 3D', svg: 'Desenho', html: 'App ou painel', code: 'Código' };
export const sortOf = (c: Creation): Sort => (c.kind === 'html' && /\bHolo\(/.test(c.code) ? '3d' : c.kind);
/** The parts a hologram names with h.label('...'). */
export const partsOf = (c: Creation): string[] => [...new Set([...c.code.matchAll(/\.label\(\s*(['"`])(.{1,40}?)\1/g)].map((m) => m[2]))];

/** Runs a page in a small window over [box], and keeps a picture of it. */
export async function peek(c: Creation, box: DOMRect): Promise<void> {
  const k = devicePixelRatio;
  const { thumb } = await invoke<{ thumb: string }>('plugin:ultroncommand|peek', { id: c.id, html: locked(c.code), x: Math.round(box.x * k), y: Math.round(box.y * k), w: Math.round(box.width * k), h: Math.round(box.height * k) });
  if (thumb) localStorage.setItem(THUMBS, JSON.stringify({ ...readThumbs(), [c.id]: `data:image/jpeg;base64,${thumb}` }));
}
export const unpeek = (): Promise<unknown> => invoke('plugin:ultroncommand|peek', { html: '' });

const LOCK = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";
/** A página com a tranca: nada entra da internet e nada sai para ela. */
export const locked = (html: string): string =>
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="${LOCK}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${/\bHolo\(/.test(html) ? `<script>${HOLO}</script>` : ''}${html.replace(/^\s*<!doctype[^>]*>/i, '')}`;

export const run = (c: Creation): Promise<void> => invoke('plugin:ultroncommand|show', { id: c.id, title: c.title, html: locked(c.code) });

export const picture = (c: Creation): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(c.code)}`;
export async function toGallery(c: Creation): Promise<void> {
  const img = new Image();
  img.src = picture(c);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = Math.round((1600 * (img.naturalHeight || 1)) / (img.naturalWidth || 1));
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  await invoke('plugin:ultroncommand|gallery', { png: canvas.toDataURL('image/png').split(',')[1] });
}
