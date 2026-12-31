import { expect, it, vi } from 'vitest';
vi.mock('./brain', () => ({}));
import { track, type Found } from './eyes';
import { readRoom, roomCode } from './room';

const cup = (x: number, name = 'copo'): Found => ({ name, score: 0.9, x, y: 0.2, w: 0.2, h: 0.2 });
it('a thing keeps its number while it moves, and for a moment while hidden', () => {
  let n = 0;
  const next = () => ++n;
  let now = track([], [cup(0.1), cup(0.6)], 0, next);
  now = track(now, [cup(0.65), cup(0.15)], 100, next);
  expect(now.map((t) => [t.id, t.x > 0.4])).toEqual([[1, false], [2, true]]);
  now = track(now, [cup(0.65)], 300, next);
  expect(now.map((t) => t.id)).toEqual([1, 2]);
  expect(track(now, [cup(0.65)], 1200, next).map((t) => t.id)).toEqual([2]);
  expect(track(now, [cup(0.15, 'taça')], 400, next).map((t) => t.id)).toContain(3);
});
it('a room is only drawn from numbers and names that fit in it', () => {
  const room = readRoom('```json\n{"nome":"</script>","largura":4,"fundo":3,"altura":2.5,"itens":[{"nome":"Sofá","x":99,"z":0,"w":2,"h":0.8,"d":0.9,"cor":"x"},{"nome":"Erro","x":"a"}]}\n```')!;
  expect(room.itens).toEqual([{ nome: 'Sofá', x: 2, y: 0, z: 0, w: 2, h: 0.8, d: 0.9, forma: 'caixa' }]);
  const code = roomCode(room);
  expect(code.match(/<\/script>/g)).toHaveLength(1);
  const calls: string[] = [];
  const h = new Proxy({}, { get: (_, k) => (...a: unknown[]) => { calls.push(String(k)); expect(JSON.stringify(a)).not.toContain('null'); } });
  new Function('Holo', code.match(/<script>([\s\S]*)<\/script>/)![1])((_: string, build: (h: unknown) => void) => build(h));
  expect(calls).toContain('label');
  expect(readRoom('não sei')).toBeNull();
});
