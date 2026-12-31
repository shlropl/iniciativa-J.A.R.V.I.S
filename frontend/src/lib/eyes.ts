/** Reconhece objetos na câmera, dentro do celular: nenhuma imagem sai dele. O modelo e o motor vêm no app. */
import type { ObjectDetector } from '@mediapipe/tasks-vision';
import loader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import binary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';

/** MediaPipe's own engine, from inside the app. */
export const ENGINE = { wasmLoaderPath: loader, wasmBinaryPath: binary };

export type Found = { name: string; score: number; x: number; y: number; w: number; h: number }; // parts of the picture, 0 to 1
export type Tracked = Found & { id: number; seen: number };

const NAMES: Record<string, string> = {
  person: 'pessoa', bicycle: 'bicicleta', car: 'carro', motorcycle: 'moto', airplane: 'avião', bus: 'ônibus', train: 'trem', truck: 'caminhão', boat: 'barco', 'traffic light': 'semáforo', 'fire hydrant': 'hidrante', 'stop sign': 'placa de pare', 'parking meter': 'parquímetro', bench: 'banco',
  bird: 'pássaro', cat: 'gato', dog: 'cachorro', horse: 'cavalo', sheep: 'ovelha', cow: 'vaca', elephant: 'elefante', bear: 'urso', zebra: 'zebra', giraffe: 'girafa', backpack: 'mochila', umbrella: 'guarda-chuva', handbag: 'bolsa', tie: 'gravata', suitcase: 'mala', frisbee: 'frisbee', skis: 'esquis', snowboard: 'snowboard',
  'sports ball': 'bola', kite: 'pipa', 'baseball bat': 'taco', 'baseball glove': 'luva', skateboard: 'skate', surfboard: 'prancha', 'tennis racket': 'raquete', bottle: 'garrafa', 'wine glass': 'taça', cup: 'copo', fork: 'garfo', knife: 'faca', spoon: 'colher', bowl: 'tigela',
  banana: 'banana', apple: 'maçã', sandwich: 'sanduíche', orange: 'laranja', broccoli: 'brócolis', carrot: 'cenoura', 'hot dog': 'cachorro-quente', pizza: 'pizza', donut: 'rosquinha', cake: 'bolo', chair: 'cadeira', couch: 'sofá', 'potted plant': 'planta', bed: 'cama', 'dining table': 'mesa', toilet: 'vaso sanitário',
  tv: 'televisão', laptop: 'notebook', mouse: 'mouse', remote: 'controle remoto', keyboard: 'teclado', 'cell phone': 'celular', microwave: 'micro-ondas', oven: 'forno', toaster: 'torradeira', sink: 'pia', refrigerator: 'geladeira', book: 'livro', clock: 'relógio', vase: 'vaso', scissors: 'tesoura', 'teddy bear': 'urso de pelúcia', 'hair drier': 'secador', toothbrush: 'escova de dentes',
};

let ready: Promise<ObjectDetector> | null = null;
export function openEyes(): Promise<ObjectDetector> {
  ready ??= import('@mediapipe/tasks-vision').then((m) =>
    m.ObjectDetector.createFromOptions(ENGINE, { baseOptions: { modelAssetPath: '/olho/objetos.tflite', delegate: 'CPU' }, runningMode: 'VIDEO', scoreThreshold: 0.42, maxResults: 12 }),
  );
  ready.catch(() => (ready = null)); // the next tap tries again
  return ready;
}

export function look(eyes: ObjectDetector, v: HTMLVideoElement): Found[] {
  return eyes.detectForVideo(v, performance.now()).detections.flatMap(({ boundingBox: b, categories: [c] }) =>
    b && c ? [{ name: NAMES[c.categoryName] ?? c.categoryName, score: c.score, x: b.originX / v.videoWidth, y: b.originY / v.videoHeight, w: b.width / v.videoWidth, h: b.height / v.videoHeight }] : [],
  );
}

const overlap = (a: Found, b: Found): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
};
const HIDDEN = 700; // ms something may go unseen and still be the same one

/** The same thing keeps its number while it moves. */
export function track(before: Tracked[], found: Found[], now: number, next: () => number): Tracked[] {
  const free = [...before];
  const seen = [...found].sort((a, b) => b.score - a.score).map((f): Tracked => {
    const best = free.filter((o) => o.name === f.name).map((o) => ({ o, k: overlap(o, f) })).sort((a, b) => b.k - a.k)[0];
    if (!best || best.k < 0.15) return { ...f, id: next(), seen: now };
    free.splice(free.indexOf(best.o), 1);
    const mix = (a: number, b: number) => a + (b - a) * 0.6; // the model's boxes shake a little
    return { ...f, x: mix(best.o.x, f.x), y: mix(best.o.y, f.y), w: mix(best.o.w, f.w), h: mix(best.o.h, f.h), id: best.o.id, seen: now };
  });
  return [...seen, ...free.filter((o) => now - o.seen < HIDDEN)].sort((a, b) => a.id - b.id);
}
