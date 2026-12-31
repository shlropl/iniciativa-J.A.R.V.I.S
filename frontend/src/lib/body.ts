/** Mãos e rosto na câmera, dentro do celular: nenhuma imagem sai dele. Descreve o que se vê, nunca quem é. */
import type { FaceLandmarker, GestureRecognizer } from '@mediapipe/tasks-vision';
import { ENGINE } from './eyes';

export type Dot = { x: number; y: number; z?: number };
type Line = [number, number];
/** What is drawn: dots in parts of the picture (0 to 1), the lines between them and what to say. */
export type Mark = { kind: 'hand' | 'face'; dots: Dot[]; lines: Line[]; text: string[] };

const once = <T>(make: () => Promise<T>) => {
  let ready: Promise<T> | null = null;
  return () => {
    ready ??= make();
    ready.catch(() => (ready = null)); // the next tap tries again
    return ready;
  };
};
export const openHands = once(async (): Promise<GestureRecognizer> => {
  const m = await import('@mediapipe/tasks-vision');
  return m.GestureRecognizer.createFromOptions(ENGINE, { baseOptions: { modelAssetPath: '/olho/maos.task', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2 });
});
export const openFaces = once(async (): Promise<{ eye: FaceLandmarker; lines: Line[] }> => {
  const m = await import('@mediapipe/tasks-vision');
  const eye = await m.FaceLandmarker.createFromOptions(ENGINE, { baseOptions: { modelAssetPath: '/olho/rosto.task', delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 2, outputFaceBlendshapes: true });
  const F = m.FaceLandmarker;
  return { eye, lines: [...F.FACE_LANDMARKS_CONTOURS, ...F.FACE_LANDMARKS_LEFT_IRIS, ...F.FACE_LANDMARKS_RIGHT_IRIS].map((c): Line => [c.start, c.end]) };
});

const HAND: Line[] = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const GESTURES: Record<string, string> = { Closed_Fist: 'punho fechado', Open_Palm: 'mão aberta', Pointing_Up: 'apontando para cima', Thumb_Up: 'joinha', Thumb_Down: 'negativo', Victory: 'paz e amor', ILoveYou: 'te amo, em sinais' };

/** How many fingers are straight. From the hand's own 3D points, so turning it does not matter. */
export function fingers(p: Dot[]): number {
  const far = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y, (p[a].z ?? 0) - (p[b].z ?? 0));
  const long = [[8, 6], [12, 10], [16, 14], [20, 18]].filter(([tip, joint]) => far(tip, 0) > far(joint, 0) * 1.12).length;
  return long + (far(4, 17) > far(3, 17) * 1.12 && far(4, 5) > far(5, 17) * 0.6 ? 1 : 0);
}
export function handText(side: string, gesture: string, p: Dot[]): string[] {
  const n = fingers(p);
  const pinch = Math.hypot(p[4].x - p[8].x, p[4].y - p[8].y, (p[4].z ?? 0) - (p[8].z ?? 0)) < 0.025; // meters
  const what = GESTURES[gesture] ?? (pinch ? 'pinça' : '');
  return [`Mão ${side}`, [what, n === 0 ? 'nenhum dedo levantado' : n === 1 ? '1 dedo' : `${n} dedos`].filter(Boolean).join(', ')];
}
export function hands(eye: GestureRecognizer, v: HTMLVideoElement): Mark[] {
  const r = eye.recognizeForVideo(v, performance.now());
  return r.landmarks.map((dots, i) => ({
    kind: 'hand', dots, lines: HAND,
    text: handText(r.handedness[i][0].categoryName === 'Left' ? 'esquerda' : 'direita', r.gestures[i]?.[0]?.categoryName ?? '', r.worldLandmarks[i]),
  }));
}

/** What the face is doing. Left and right are the person's own. `wide` is the picture's width over its height. */
export function faceText(shape: Record<string, number>, p: Dot[], wide: number): string[] {
  const s = (k: string) => shape[k] ?? 0;
  const both = (k: string) => (s(`${k}Left`) + s(`${k}Right`)) / 2;
  const doing: string[] = [];
  if (both('mouthSmile') > 0.4) doing.push('sorrindo');
  if (s('jawOpen') > 0.35) doing.push('boca aberta');
  else if (s('mouthPucker') > 0.7) doing.push('fazendo bico');
  const [left, right] = [s('eyeBlinkLeft') > 0.5, s('eyeBlinkRight') > 0.5];
  if (left && right) doing.push('olhos fechados');
  else if (Math.abs(s('eyeBlinkLeft') - s('eyeBlinkRight')) > 0.3 && (left || right)) doing.push(`piscando o olho ${left ? 'esquerdo' : 'direito'}`);
  if (s('browInnerUp') > 0.5) doing.push('sobrancelhas levantadas');
  else if (both('browDown') > 0.5) doing.push('testa franzida');
  // Where the nose is between the two sides of the face, and between forehead and chin.
  const across = (p[1].x - p[234].x) / (p[454].x - p[234].x);
  const down = (p[1].y - p[10].y) / (p[152].y - p[10].y);
  const tilt = (Math.atan2(p[263].y - p[33].y, (p[263].x - p[33].x) * wide) * 180) / Math.PI;
  const way = [across > 0.66 ? 'à esquerda' : across < 0.34 ? 'à direita' : '', down < 0.4 ? 'para cima' : down > 0.68 ? 'para baixo' : ''].filter(Boolean).join(' e ');
  const words = doing.join(', ') || 'expressão neutra';
  return [words.charAt(0).toUpperCase() + words.slice(1), way ? `Rosto virado ${way}` : Math.abs(tilt) > 14 ? 'Cabeça inclinada' : 'De frente'];
}
export function faces({ eye, lines }: Awaited<ReturnType<typeof openFaces>>, v: HTMLVideoElement): Mark[] {
  const r = eye.detectForVideo(v, performance.now());
  return r.faceLandmarks.map((dots, i) => ({ kind: 'face', dots, lines, text: faceText(Object.fromEntries((r.faceBlendshapes[i]?.categories ?? []).map((c) => [c.categoryName, c.score])), dots, v.videoWidth / v.videoHeight) }));
}

const near = (a: Mark, b: Mark) => a.kind === b.kind && Math.hypot(a.dots[0].x - b.dots[0].x, a.dots[0].y - b.dots[0].y) < 0.3;
/** The words only change once the new ones lasted, so they can be read. */
export function calmWords(ms = 260) {
  let kept: { mark: Mark; next: string; since: number }[] = [];
  return (now: Mark[], at: number): Mark[] => {
    const free = [...kept];
    kept = now.map((mark) => {
      const i = free.findIndex((o) => near(o.mark, mark));
      if (i < 0) return { mark, next: mark.text.join('|'), since: at };
      const [o] = free.splice(i, 1);
      const next = mark.text.join('|');
      const since = next === o.next ? o.since : at;
      return { mark: next !== o.mark.text.join('|') && at - since < ms ? { ...mark, text: o.mark.text } : mark, next, since };
    });
    return kept.map((k) => k.mark);
  };
}

/** Each drawing goes part of the way to the newest one: smooth between two readings. */
export const glide = (shown: Mark[], now: Mark[], part = 0.45): Mark[] =>
  now.map((m) => {
    const o = shown.find((x) => near(x, m));
    return o ? { ...m, dots: m.dots.map((d, i) => ({ x: o.dots[i].x + (d.x - o.dots[i].x) * part, y: o.dots[i].y + (d.y - o.dots[i].y) * part })) } : m;
  });

/** Draws them, on the phone and on the TV's picture. `at` turns a dot into pixels; the words stay between `top` and `bottom`. */
export function paint(g: CanvasRenderingContext2D, marks: Mark[], at: (d: Dot) => [number, number], size: number, area: { left: number; right: number; top: number; bottom: number }): void {
  g.lineJoin = g.lineCap = 'round';
  for (const m of marks) {
    const p = m.dots.map(at);
    const color = m.kind === 'hand' ? '#6fd0ff' : '#8fb4ff';
    g.beginPath();
    for (const [a, b] of m.lines) (g.moveTo(...p[a]), g.lineTo(...p[b]));
    g.strokeStyle = color;
    g.globalAlpha = 0.22;
    g.lineWidth = size * (m.kind === 'hand' ? 0.5 : 0.25);
    g.stroke();
    g.globalAlpha = 1;
    g.lineWidth = size * (m.kind === 'hand' ? 0.16 : 0.09);
    g.stroke();
    g.fillStyle = m.kind === 'hand' ? '#fff' : color;
    g.globalAlpha = m.kind === 'hand' ? 1 : 0.5;
    g.beginPath();
    const r = size * (m.kind === 'hand' ? 0.26 : 0.045);
    for (const [x, y] of p) (g.moveTo(x + r, y), g.arc(x, y, r, 0, 7));
    g.fill();
    g.globalAlpha = 1;
  }
  // The words last: no line crosses them.
  for (const m of marks) {
    const p = m.dots.map(at);
    const xs = p.map((q) => q[0]);
    const low = Math.max(...p.map((q) => q[1]));
    g.textBaseline = 'middle';
    const font = (i: number) => `${i ? 400 : 600} ${size}px "Geist Variable",sans-serif`;
    const w = Math.max(...m.text.map((t, i) => ((g.font = font(i)), g.measureText(t).width))) + size * 1.5;
    const h = m.text.length * size * 1.4 + size * 0.8;
    const x = Math.max(area.left, Math.min(area.right - w, (Math.min(...xs) + Math.max(...xs) - w) / 2));
    const y = Math.max(area.top, Math.min(area.bottom - h, low + size));
    g.fillStyle = 'rgba(6,14,46,.86)';
    g.beginPath();
    g.roundRect(x, y, w, h, size * 0.8);
    g.fill();
    m.text.forEach((t, i) => ((g.font = font(i)), (g.fillStyle = i ? '#b9cdf5' : '#fff'), g.fillText(t, x + size * 0.75, y + size * (1.1 + i * 1.4))));
  }
}
