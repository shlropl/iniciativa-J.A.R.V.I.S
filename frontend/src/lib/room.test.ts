import { expect, it } from 'vitest';
import { measuredCode } from './room';

it('the measured room becomes a hologram that fits, with its sizes', () => {
  const code = measuredCode({ size: [400, 260, 300], points: [-200, 0, -150, 200, 0, -150, 200, 260, 150], faces: [0, 1, 2] });
  const script = code.match(/<script>([\s\S]*)<\/script>/)![1];
  const seen: unknown[] = [];
  new Function('Holo', script)((_: string, build: (h: unknown) => void) => build({ mesh: (p: number[], f: number[]) => seen.push(p, f), label: (t: string) => seen.push(t) }));
  expect(seen).toEqual([[-0.95, -0.617, -0.712, 0.95, -0.617, -0.712, 0.95, 0.617, 0.712].map((v) => expect.closeTo(v, 2)), [0, 1, 2], 'Largura 4,0 m', 'Fundo 3,0 m', 'Altura 2,6 m']);
});
