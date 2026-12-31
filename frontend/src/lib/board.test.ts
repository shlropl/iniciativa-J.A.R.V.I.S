import { beforeEach, expect, it, vi } from 'vitest';
import { checkOp, inOrder, keepBoard, mountBoard, readBoard, type Item, type Op } from './board';

const text: Item = { id: 'i1', t: 'texto', v: 'oi', x: 1, y: 2 };
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
});

it('keeps what each op leaves', () => {
  keepBoard({ o: 'poe', i: text });
  keepBoard({ o: 'poe', i: { ...text, v: 'olá' } as Item });
  expect(readBoard()).toEqual([{ ...text, v: 'olá' }]);
  keepBoard({ o: 'gira', id: 'i1', m: [1, 1, 1] });
  keepBoard({ o: 'tira', id: 'i1' });
  expect(readBoard()).toEqual([]);
});
it('refuses from the TV what is not a board op', () => {
  expect(checkOp({ o: 'poe', i: text })).toBeTruthy();
  const bad = [{ o: 'poe', i: { ...text, x: 'a' } }, { o: 'poe', i: { ...text, c: 'url(x)' } }, { o: 'traz', a: '../x' }, { o: 'poe', i: { id: 'i2', t: 'projeto', a: 'b1', n: '', x: 0, y: 0, w: 1 } }, { o: 'x' }, { o: 'gira', id: 'i1', m: [1] }];
  for (const op of bad) expect(checkOp(op as unknown as Op)).toBeNull();
});
it('never lets an old op land after a new one', async () => {
  const got: Op[] = [];
  const send = inOrder(async (op) => void got.push(op));
  for (const x of [1, 2, 3]) send({ o: 'poe', i: { ...text, x } });
  send({ o: 'gira', id: 'i1', m: [1, 2, 2] });
  send({ o: 'gira', id: 'i1', m: [1, 2, 2] });
  await new Promise((r) => setTimeout(r, 5));
  expect(got).toEqual([{ o: 'poe', i: { ...text, x: 1 } }, { o: 'poe', i: { ...text, x: 3 } }, { o: 'gira', id: 'i1', m: [2, 4, 4] }]);
});
it('goes to the TV as text, so it uses nothing from outside', () => {
  const alone = new Function(`return (${mountBoard.toString()})`)() as typeof mountBoard;
  expect(typeof alone).toBe('function');
  expect(mountBoard.toString()).not.toMatch(/__vite|import_|<\/script/);
});
