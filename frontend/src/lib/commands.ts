/**
 * Instant phone commands, understood here without an AI: they work at once, offline and with no key.
 * Each pattern must cover the whole sentence; anything longer goes to the AI or to Pilot.
 * Adapted from Vikas Kashyap's Ultron phone app (mobile/src/phone/commands.ts). CommandPlugin.kt does them.
 */
import type { TvLook } from './tvScreen';
import { invoke } from '@tauri-apps/api/core';
import { brief } from './brief';

export type Command = { action: string; text?: string; number?: number; hour?: number; minute?: number; extra?: string; subject?: string; begin?: number; end?: number };

/** "7", "7:30 am", "19:05", "noon": the next time the clock shows that. */
export function nextClock(text: string, now: Date, morning = false): Date | null {
  const t = text.trim().toLowerCase().replace(/(\d)\.(\d)/g, '$1:$2').replace(/\./g, '').replace(/\s*o'?clock/, '');
  let h: number, mi = 0, half = '';
  if (t === 'noon' || t === 'midnight') h = t === 'noon' ? 12 : 0;
  else {
    const m = t.match(/^(\d{1,2})(?:[: ](\d{2}))?\s*(am|pm)?$/);
    if (!m) return null;
    h = Number(m[1]);
    mi = Number(m[2] ?? 0);
    half = m[3] ?? '';
    if (h > 23 || mi > 59 || (half && (h < 1 || h > 12))) return null;
    if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
  }
  // A bare "7" may mean the evening, whichever comes first; "wake me at 7" never does.
  const vague = !half && h >= 1 && h <= 12 && t !== 'noon' && !morning;
  // Step by calendar day, never by 24 real hours: across a clock change that moves the time by an hour.
  // Each candidate is built fresh from h:mi, so a skipped spring-forward hour does not drift.
  for (let day = 0; day < 3; day++)
    for (const hh of vague ? [h, h + 12] : [h]) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hh, mi, 0, 0);
      if (at > now) return at;
    }
  return null;
}

const UNIT: Record<string, number> = { s: 1, m: 60, h: 3600 };
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const SPAN = String.raw`(\d{1,4}|an?|one|two|three|five|ten|fifteen|twenty|thirty)\s*-?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)`;
const seconds = (n: string, unit: string) => (WORDS[n.toLowerCase()] ?? Number(n)) * UNIT[unit[0].toLowerCase()];
const CLOCK = String.raw`([\d:. ]+(?:[ap]\.?m\.?)?|noon|midnight)`;
const NAME = String.raw`([\p{L}\p{M}\p{N} .'&+-]{1,40}?)(?: app)?`;
const PIECE = String.raw`(?:(?:the|this|my) )?(?:song|track|music|video|playback|audio)`;

const alarm = (at: Date | null, text = ''): Command | null =>
  at && { action: 'alarm', hour: at.getHours(), minute: at.getMinutes(), text: text.trim() };
// A reminder is an alarm or timer with your words on it: the clock app rings on time, also after a restart.
// ponytail: so it reaches 24 hours ahead; later days need the calendar.
const DAY = 24 * 3600_000;
const remindIn = (what: string, s: number): Command => (s >= 1 && s * 1000 <= DAY ? { action: 'remindin', number: s, text: what.trim() } : { action: 'toofar' });
function remindAt(what: string, clock: string, tomorrow: boolean, now: Date): Command | null {
  // "tomorrow at 9" is its morning; read it from midnight.
  const from = tomorrow ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1) : now;
  const at = nextClock(clock, from, tomorrow);
  if (!at) return null;
  return at.getTime() - now.getTime() > DAY ? { action: 'toofar' } : { action: 'remindat', hour: at.getHours(), minute: at.getMinutes(), text: what.trim() };
}
const torch = (how: string): Command => ({ action: 'torch', number: /on|enable/i.test(how) ? 1 : 0 });
const LIGHT = String.raw`(?:the |my )?(?:flash ?light|torch(?: ?light)?)`;

/** Android settings pages, by what people call them. CommandPlugin.kt has the same names. */
const PAGES: Record<string, string> = {
  '': 'main', phone: 'main', wifi: 'wifi', 'wi-fi': 'wifi', bluetooth: 'bluetooth', display: 'display', screen: 'display', sound: 'sound',
  volume: 'sound', battery: 'battery', storage: 'storage', apps: 'apps', app: 'apps', location: 'location', notification: 'notifications', notifications: 'notifications',
};

type Rule = [string, (m: RegExpMatchArray, now: Date) => Command | null];
const RULES: Rule[] = [
  [`(?:pause|stop|halt)(?: playing)? ${PIECE}|pause|stop playing`, () => ({ action: 'pause' })],
  [`(?:resume|continue|unpause)(?: playing)? ${PIECE}|play (?:some |the |my )?music`, () => ({ action: 'play' })],
  ['(?:(?:play|skip to|go to) )?(?:the )?next (?:song|track|video)|skip (?:this |the )?(?:song|track|video)', () => ({ action: 'next' })],
  ['(?:(?:play|go (?:back )?to) )?(?:the )?(?:previous|last) (?:song|track|video)', () => ({ action: 'previous' })],
  ['(?:turn )?(?:the )?volume (up|down)|turn (up|down) (?:the )?volume|(?:make it |play it )?(louder|quieter)', (m) => ({ action: /up|louder/i.test(m[1] ?? m[2] ?? m[3]) ? 'louder' : 'quieter' })],
  ['(?:set (?:the |my )?|turn (?:the |my )?)?volume (?:to |at )?(\\d{1,3})\\s*(?:%|percent)?', (m) => (Number(m[1]) <= 100 ? { action: 'volume', number: Number(m[1]) } : null)],
  ['mute(?: (?:the )?(?:sound|volume|music|phone))?', () => ({ action: 'volume', number: 0 })],
  [`(?:turn|switch) (on|off) ${LIGHT}|(enable|disable) ${LIGHT}|(?:turn |switch )?${LIGHT} (on|off)`, (m) => torch(m[1] ?? m[2] ?? m[3])],
  [`(?:set|create|make) (?:an |my )?alarm (?:for |at )?${CLOCK}(?: (?:called|named|for|to) (.{1,60}))?`, (m, now) => alarm(nextClock(m[1], now), m[2])],
  [`wake me(?: up)? at ${CLOCK}`, (m, now) => alarm(nextClock(m[1], now, true), 'Wake up')],
  [
    `(?:(?:set|start) (?:a |an )?)?(?:timer (?:for |of )?${SPAN}|${SPAN} timer)`,
    (m) => {
      const s = seconds(m[1] ?? m[3], m[2] ?? m[4]);
      return s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
    },
  ],
  [`remind me (?:in|after) ${SPAN} (?:to|about|that) (.{2,100})`, (m) => remindIn(m[3], seconds(m[1], m[2]))],
  [`remind me (?:to|about|that) (.{2,100}?) (?:in|after) ${SPAN}`, (m) => remindIn(m[1], seconds(m[2], m[3]))],
  [`remind me (tomorrow )?at ${CLOCK}( tomorrow)? (?:to|about|that) (.{2,100})`, (m, now) => remindAt(m[4], m[2], !!(m[1] || m[3]), now)],
  [`remind me (tomorrow )?(?:to|about|that) (.{2,100}?)( tomorrow)? at ${CLOCK}( tomorrow)?`, (m, now) => remindAt(m[2], m[4], !!(m[1] || m[3] || m[5]), now)],
  ["what(?:'?s| is) (?:my |the )?battery(?: level| status| percentage)?|how much battery (?:do i have|is left)(?: left)?|(?:my )?battery (?:level|status|percentage)", () => ({ action: 'battery' })],
  ['(?:open|show|go to) (?:the |my )?(?:([\\p{L}-]+) )?settings', (m) => {
    const page = PAGES[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  // "for Pune" is a city; "in Hindi" and "in two sentences" say how, and that is for the AI.
  [`(?:(?:give|read|tell) me |what(?:'?s| is) |start |read )?(?:(?:my|the|a|today'?s) )?(?:morning|daily) brief(?:ing)?(?: (?:for|in) (?!(?:english|hindi|hinglish|spanish|portuguese|german|french|russian|korean|chinese)$)(?!.*\\b(?:sentences?|words?|minutes?|seconds?|short|detail|my|me|the|today|tomorrow)\\b)([\\p{L}\\p{M} .'-]{2,50}))?|brief me`, (m) => ({ action: 'brief', text: (m[1] ?? '').trim() })],
  // A number only: names need the contacts permission, which comes later.
  ['(?:call|dial|phone) (\\+?[\\d ()-]{3,20})', (m) => ({ action: 'call', text: m[1].replace(/[^\d+]/g, '') })],
  ['play (?!(?:me |a |an |the |some |any |my )*(?:games?|quiz|chess|cards|trivia|music|songs?|videos?|something|anything|along|with|it|that|this|them|one|store)$)(?!.*\\b(?:game|quiz|chess|with me|and then)\\b)(.{2,80})', (m) => {
    const what = m[1].replace(/^(?:me )?(?:(?:a|the|this|some) )?(?:(?:song|track|video)s? (?:called|named|of|by) )?/i, '').trim();
    const on = what.match(/^(.{2,}) (?:on|in|with) (youtube|spotify)$/i);
    return what.split(/\s+/).length > 10 ? null : { action: 'playthis', text: on ? on[1] : what };
  }],
  // Last, and only when the phone really has such an app: "open the door" goes to the AI.
  [`(?:open|launch|start) (?:the |my )?${NAME}`, (m) => ({ action: 'open', text: m[1].trim() })],
];

// ---- Português ----
const NUM_PT: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, três: 3, quatro: 4, cinco: 5, dez: 10, quinze: 15, vinte: 20, trinta: 30, meia: 0.5 };
const SPAN_PT = String.raw`(\d{1,4}|uma?|dois|duas|três|quatro|cinco|dez|quinze|vinte|trinta|meia) (segundos?|minutos?|horas?)`;
const HORA_PT = String.raw`(?:(?:às|as|a|ao|à|para|pra|o) )*(\d{1,2}(?:(?::| e |h ?)(?:\d{2}|meia))?(?:h| horas?)?(?: da (?:manhã|tarde|noite|madrugada))?|meio[- ]dia|meia[- ]noite)`;
const FAZ_PT = '(?:coloca|coloque|põe|ponha|bota|bote|cria|crie|marca|marque|programa|programe|inicia|inicie)';
const LEMBRA_PT = '(?:me lembr[ae]r?|lembre-me|me avis[ae])';
const PAGINAS_PT: Record<string, string> = {
  '': 'main', celular: 'main', 'wi-fi': 'wifi', wifi: 'wifi', bluetooth: 'bluetooth', tela: 'display', som: 'sound', volume: 'sound', bateria: 'battery',
  armazenamento: 'storage', aplicativos: 'apps', apps: 'apps', localização: 'location', notificação: 'notifications', notificações: 'notifications',
};
const segundosPt = (n: string, unidade: string) => (NUM_PT[n.toLowerCase()] ?? Number(n)) * UNIT[unidade[0].toLowerCase()];
/** "7 e meia da noite" -> "7:30 pm", which nextClock reads. */
function horaPt(dita: string): string {
  const t = dita.toLowerCase();
  if (/^meio/.test(t)) return 'noon';
  if (/^meia/.test(t)) return 'midnight';
  const [, h, min = '00'] = t.match(/^(\d{1,2})(?:(?::| e |h ?)(\d{2}|meia))?/)!;
  const hora = `${h}:${min === 'meia' ? '30' : min}`;
  if (Number(h) > 12 || Number(h) === 0) return hora;
  if (/manhã|madrugada/.test(t) || (/noite/.test(t) && h === '12')) return `${hora} am`;
  return /tarde|noite/.test(t) ? `${hora} pm` : hora;
}
/** "Modo TV", "sai do modo TV": a tela deitada, para o Smart View. Null quando é outra coisa. */
export function tvModeCommand(said: string): boolean | null {
  const m = said.trim().replace(FILLER, '').match(/^(?:(sair?|saia|fech[ae]r?|deslig(?:a|ar|ue)|encerr[ae]r?|tir[ae]r?)\s+)?(?:(?:entr[ae]r?|abr[aei]r?|abrir|lig(?:a|ar|ue)|ativ[ae]r?|coloc(?:a|ar|que))\s+)?(?:(?:d?o|no|em)\s+)?modo (?:tv|tevê|televisão)[.!]*$/iu);
  return m && !m[1];
}
/** "Modo deitado", "deita a tela", "modo em pé". Null quando é outra coisa. */
export function lieCommand(said: string): boolean | null {
  const s = said.trim().replace(FILLER, '').replace(/[.!]+$/, '');
  if (/^(?:(?:sair?|saia|fecha|desliga) d?o modo deitado|(?:coloca |põe )?(?:no )?modo em pé|(?:levanta|desvira) a tela|fica em pé)$/iu.test(s)) return false;
  return /^(?:(?:abre|liga|entra|coloca|põe|ativa) )?(?:o |no |em )?modo deitado$|^(?:deita|vira) a tela$|^fica deitado$/iu.test(s) || null;
}
export type Page = 'home' | 'projects' | 'news' | 'tools' | 'remote' | 'board';
const PAGE_WORDS: [Page, RegExp][] = [
  ['remote', /^(?:(?:abr[ae]|mostr[ae]) )?(?:o )?controle(?: remoto)?(?: da (?:tv|tevê|televisão))?$/iu],
  ['board', /^(?:abr[ae]|mostr[ae]) (?:a |o )?(?:lousa|quadro branco)$/iu],
  ['home', /^(?:(?:volt[ae]|vai) (?:para |pra )(?:a )?)?(?:tela|interface) (?:inicial|limpa|principal)$|^fech[ae] (?:o painel|as notícias|os projetos|as funções)$/iu],
  ['projects', /^(?:(?:abr[ae]|mostr[ae]) )(?:(?:o|os|as|meus|minhas|os meus|as minhas) )?(?:projetos|criações|ilustrações|hologramas|maquetes|ateliê)$/iu],
  ['news', /^(?:(?:abr[ae]|mostr[ae]) )(?:o |a )?(?:(?:feed|página|tela) de notícias|minhas notícias)$/iu],
  ['tools', /^(?:(?:abr[ae]|mostr[ae]) )(?:o |as |suas |todas as )?(?:painel|funções|ferramentas)$/iu],
];
/** "Abre os projetos", "tela inicial": as páginas em volta do Jarvis. Null quando é outra coisa. */
export function pageCommand(said: string): Page | null {
  const s = said.trim().replace(FILLER, '').replace(/[.!]+$/, '');
  return PAGE_WORDS.find(([, r]) => r.test(s))?.[0] ?? null;
}
/** With Jarvis on the TV: "toca Djavan na TV", "pausa a música", "modo limpo na TV", "tira o projeto da TV". Null quando é outra coisa. */
export function tvPageCommand(said: string, playing: boolean): { play: string } | { act: string } | { look: TvLook } | null {
  const s = said.trim().replace(FILLER, '').replace(/[.!]+$/, '');
  const look = s.match(new RegExp(`^(?:(?:coloca|põe|bota|abre|mostra|liga|volta(?: para)?|volta pr[ao]) )?(?:a |o |os )?(?:modo |tela )?(limp[ao]|lousa|widgets|painel)( ${NA_TV})?$`, 'iu'));
  if (look && (look[2] || /^\S*\s?(?:a |o )?(?:modo|tela) /iu.test(s))) return { look: /^limp/i.test(look[1]) ? 'limpa' : /^lousa/i.test(look[1]) ? 'lousa' : 'painel' };
  if (new RegExp(`^(?:tira|tire|fecha|feche) (?:o projeto|o holograma|o desenho|a câmera|isso) ${NA_TV}$`, 'iu').test(s)) return { act: 'close' };
  if (playing) {
    const acts: [string, RegExp][] = [
      ['pause', /^paus[ae](?: (?:a |o )?(?:música|vídeo|som))?$/iu],
      ['play', /^continu[ae](?: (?:a |o )?(?:música|vídeo))?$/iu],
      ['next', /^(?:toca |passa |pula |vai (?:para|pra) )?(?:a |essa |de )?(?:próxima(?: música)?|música)$/iu],
      ['previous', /^(?:toca |volta (?:para |pra )?)?(?:a )?música anterior$/iu],
      ['stop', /^(?:para|pare|tira|desliga) (?:a |essa )?música$/iu],
    ];
    const bare = s.replace(new RegExp(` ${NA_TV}$`, 'iu'), '');
    const act = acts.find(([, r]) => r.test(bare))?.[0];
    if (act) return { act };
  }
  const m = s.match(new RegExp(`^(?:toca|toque|tocar|coloca|coloque|põe|bota) (?:a música |o som |uma música )?(?:d[aeo] )?(.{2,80}?)( ${NA_TV})?$`, 'iu'));
  if (!m || /\b(?:youtube|spotify|netflix|celular|hdmi|canal|volume|alarme|timer|modo|lanterna)\b/iu.test(m[1])) return null;
  // Without "na TV", only "toca": "coloca" can be about anything.
  return (m[2] || /^to[cq]/iu.test(s)) && !/^(?:uma |a )?(?:música|próxima.*)$/iu.test(m[1]) ? { play: m[1].trim() } : null;
}
const NA_TV = '(?:na|da|a|nessa|essa) (?:minha )?(?:tv|tevê|televisão|televisor)';
const tv = (text: string, number = 1) => (): Command => ({ action: 'tvkey', text, number });
/** A Samsung TV on the same Wi-Fi (Tv.kt). */
const RULES_TV: Rule[] = [
  [`(?:toca|toque|tocar|procur[ae]r?|pesquis[ae]r?|coloca|coloque|põe|bota) (?:o |a |um vídeo d[aeo] )?(.{2,80}?) no youtube (?:d?${NA_TV})`, (m) => ({ action: 'tvvideo', text: m[1].trim() })],
  [`(?:escrev[ae]r?|digit[ae]r?) (.{1,100}?) ${NA_TV}`, (m) => ({ action: 'tvwrite', text: m[1].trim() })],
  [`(?:(?:muda|mude|troca|troque|coloca|coloque|põe|bota|vai) )?(?:para |pra |pro |no |na |o |a )?(?:entrada )?hdmi ([1-4]) ${NA_TV}`, (m) => ({ action: 'tvhdmi', number: Number(m[1]) })],
  [`(?:(?:muda|mude|troca|troque|coloca|coloque|põe|bota|vai) )?(?:para |pra |pro |no |o )?canal (\\d{1,4}) ${NA_TV}`, (m) => ({ action: 'tvchannel', number: Number(m[1]) })],
  [`(?:abr[ae]|mostr[ae]|troca|muda) (?:as |a |de )?(?:entradas?|fontes?) ${NA_TV}`, tv('source')],
  [`(?:próximo canal|(?:aumenta|sobe|passa) (?:o |de )?canal) ${NA_TV}`, tv('channelup')],
  [`(?:canal anterior|(?:abaixa|desce|volta) (?:o )?canal) ${NA_TV}`, tv('channeldown')],
  [`(?:(?:seta|vai|anda|aperta) )?(?:para |pra |pro )?(cima|baixo|esquerda|direita)(?: (\\d) vezes)? ${NA_TV}`, (m) => ({ action: 'tvkey', text: { cima: 'up', baixo: 'down', esquerda: 'left', direita: 'right' }[m[1].toLowerCase()]!, number: Number(m[2] ?? 1) })],
  [`(?:(?:aperta|dá|clica) )?(?:o |no )?(?:ok|enter|confirm[ae]r?|selecion[ae]r?) ${NA_TV}`, tv('ok')],
  [`instal[ae]r? (?:o |a )?(?:app|aplicativo|jarvis)(?: do jarvis)? ${NA_TV}`, () => ({ action: 'tvinstall' })],
  [`(?:usar?|use) (?:a )?(?:minha )?(?:tv|tevê|televisão)(?: (.{1,40}))?`, (m) => ({ action: 'tvuse', text: (m[1] ?? '').trim() })],
  [`ess[ae] é a minha (?:tv|tevê|televisão)`, () => ({ action: 'tvuse', text: '' })],
  [`(?:abr[ae]|abrir|coloca|coloque|põe|bota|inici[ae]r?) (?:o |a )?(?:app |aplicativo )?(?:d[oae] )?([\\p{L}\\p{N} +]{2,30}?) ${NA_TV}`, (m) => ({ action: 'tvopen', text: m[1].trim().toLowerCase() })],
  [`(?:aument[ae]r?|sobe|suba) (?:o )?(?:volume |som )?${NA_TV}`, tv('louder', 3)],
  [`(?:abaix[ae]r?|baix[ae]r?|diminu[ai]r?) (?:o )?(?:volume |som )?${NA_TV}`, tv('quieter', 3)],
  [`(?:silenci[ae]r?|mut[ae]r?|tira|tire) (?:o )?(?:som |volume )?${NA_TV}`, tv('mute')],
  [`paus[ae]r? (?:o vídeo |o filme )?${NA_TV}`, tv('pause')],
  [`continu[ae]r? (?:o vídeo |o filme )?${NA_TV}`, tv('play')],
  [`(?:volt[ae]r?) ${NA_TV}`, tv('back')],
  [`(?:(?:vai|volta) para (?:a )?|abre (?:a )?)?tela inicial ${NA_TV}`, tv('home')],
  [`(?:ligar?|ligue) ${NA_TV}`, () => ({ action: 'tvon' })],
  [`(?:desligar?|desligue) ${NA_TV}`, () => ({ action: 'tvoff' })],
];
const RULES_PT: Rule[] = [
  ['paus[ae]r?(?: (?:a |o )?(?:música|vídeo|som))?|(?:para|pare|parar) (?:a |o )?(?:música|vídeo|som)', () => ({ action: 'pause' })],
  ['continu[ae]r? (?:a |o )?(?:música|vídeo)|(?:toca|toque|tocar) (?:uma |a )?música', () => ({ action: 'play' })],
  ['(?:(?:toca|toque|vai para|vai pra) )?(?:a |o )?próxim[ao] (?:música|vídeo|faixa)|(?:passa|passe|pula|pule) (?:a |o |de |essa |esse )?(?:música|vídeo|faixa)', () => ({ action: 'next' })],
  ['(?:(?:toca|toque|volta para|volta pra) )?(?:a |o )?(?:música|vídeo|faixa) anterior', () => ({ action: 'previous' })],
  ['(?:aument[ae]r?|sobe|suba) (?:o )?(?:volume|som)|mais alto', () => ({ action: 'louder' })],
  ['(?:abaix[ae]r?|baix[ae]r?|diminu[ai]r?) (?:o )?(?:volume|som)|mais baixo', () => ({ action: 'quieter' })],
  ['(?:(?:coloca|coloque|põe|bota|deixa|deixe) )?(?:o )?volume (?:em |para |pra |no )?(\\d{1,3}) ?(?:%|por cento)?', (m) => (Number(m[1]) <= 100 ? { action: 'volume', number: Number(m[1]) } : null)],
  ['(?:silenci[ae]r?|mut[ae]r?|tira|tire) (?:o )?(?:som|volume|celular)', () => ({ action: 'volume', number: 0 })],
  ['(ligar?|ligue|acend[ea]r?|desligar?|desligue|apagar?|apague) (?:a )?lanterna', (m) => ({ action: 'torch', number: /^(?:des|apag)/i.test(m[1]) ? 0 : 1 })],
  [`${FAZ_PT} (?:um |o )?(?:alarme|despertador) ${HORA_PT}`, (m, now) => alarm(nextClock(horaPt(m[1]), now))],
  [`me acord[ae]r? ${HORA_PT}`, (m, now) => alarm(nextClock(horaPt(m[1]), now, true), 'Acordar')],
  [`(?:${FAZ_PT} )?(?:um )?(?:timer|temporizador) (?:de |para |pra )?${SPAN_PT}`, (m) => {
    const s = segundosPt(m[1], m[2]);
    return s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
  }],
  [`${LEMBRA_PT} (?:em|daqui a|daqui) ${SPAN_PT} (?:de|que|para|pra) (.{2,100})`, (m) => remindIn(m[3], segundosPt(m[1], m[2]))],
  [`${LEMBRA_PT} (?:de |que |para |pra )?(.{2,100}?) (?:em|daqui a|daqui) ${SPAN_PT}`, (m) => remindIn(m[1], segundosPt(m[2], m[3]))],
  [`${LEMBRA_PT} (amanhã )?(?:às|as|ao|à) ${HORA_PT} (?:de|que|para|pra) (.{2,100})`, (m, now) => remindAt(m[3], horaPt(m[2]), !!m[1], now)],
  [`${LEMBRA_PT} (amanhã )?(?:de |que |para |pra )?(.{2,100}?)( amanhã)? (?:às|as|ao|à) ${HORA_PT}`, (m, now) => remindAt(m[2], horaPt(m[4]), !!(m[1] || m[3]), now)],
  ['(?:como|quanto) (?:está|tá) (?:a )?(?:minha )?bateria|quanto (?:tem|tenho|resta) de bateria|(?:qual (?:é )?)?(?:o )?nível da (?:minha )?bateria', () => ({ action: 'battery' })],
  ['(?:abr[ae]|abrir|mostr[ae]) (?:as )?configurações(?: d[eoa] ([\\p{L}-]+))?', (m) => {
    const page = PAGINAS_PT[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  ['(?:ligar?|ligue|disc[ae]r?|disque)(?: para| pra)?(?: o)? (\\+?[\\d ()-]{3,20})', (m) => ({ action: 'call', text: m[1].replace(/[^\d+]/g, '') })],
  ['(?:toca|toque|tocar) (?!.*\\b(?:comigo|alguma coisa|algo)\\b)(.{2,80})', (m) => {
    const what = m[1].replace(/^(?:a |uma )?música (?:d[aoe] )?/i, '').trim();
    const on = what.match(/^(.{2,}) (?:no|na) (youtube|spotify)$/i);
    return what.split(/\s+/).length > 10 ? null : { action: 'playthis', text: on ? on[1] : what };
  }],
  [`(?:abr[ae]|abrir|inici[ae]r?) (?:o |a |os |as |meu |minha )?(?:app |aplicativo )?(?:d[oae] )?${NAME}`, (m) => ({ action: 'open', text: m[1].trim() })],
];

// Not \W: that also strips Hindi letters and vowel signs.
const FILLER = /^[^\p{L}\p{M}\p{N}+]*((hey|ok|okay)\s+)?((?:ultron|j[aá]rvis)[\s,.!]+)?((please|can you|could you|por favor|(?:voc[eê] )?pode(?:ria)?)[\s,]+)*|([\s,]+(por favor|para mim|pra mim|please|ultron|j[aá]rvis|sir))*[^\p{L}\p{M}\p{N}%]*$/giu;
const ON_PHONE = /\s+(on|in) (my |the |this )?(phone|mobile)$/i;

/** The command *said* is, or null when it is for the AI. *linked*: the PC does these, unless you say "on my phone". */
export function parseCommand(said: string, linked = false, now = new Date()): Command | null {
  const words = said.trim().replace(FILLER, '');
  if (linked && !ON_PHONE.test(words)) return null;
  const text = words.replace(ON_PHONE, '').trim();
  for (const [pattern, act] of [...RULES_TV, ...RULES, ...RULES_PT]) {
    const m = text.match(new RegExp(`^(?:${pattern})$`, 'iu'));
    const command = m && act(m, now);
    if (command) return command;
  }
  return null;
}

/** Does it. What Ultron says, or null when the phone can't (no such app): then the AI gets the sentence. */
export const runCommand = (c: Command): Promise<string | null> =>
  c.action === 'brief' ? brief(c.text ?? '') :
  c.action === 'toofar' ? Promise.resolve('Por enquanto só consigo lembretes para as próximas 24 horas.') :
  invoke<{ said?: string }>('plugin:ultroncommand|run', c).then((r) => r.said || null, () => null);
/** "Mostra o foguete na TV": the project meant, by its title. Null when none has that name. */
export function projectOnTv<T extends { title: string }>(said: string, all: T[]): T | null {
  const plain = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const m = said.trim().replace(FILLER, '').replace(/[.!]+$/, '').match(new RegExp(`^(?:mostr[ae]|ampli[ae]|abr[ae]|coloca|põe|bota) (?:o |a |meu |minha )?(?:projeto |holograma |desenho )?(?:d[aeo] )?(.{2,60}?) ${NA_TV}$`, 'iu'));
  return (m && all.find((c) => plain(c.title).includes(plain(m[1])))) || null;
}
