import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const { answer, routes } = vi.hoisted(() => ({ answer: vi.fn(), routes: vi.fn() }));
vi.mock('./brain', () => ({ answer, routes, pcKeys: () => ({}), errorText: (e: Error) => e.message }));
import { create, drop, extract, keep, locked, parseWish, readStudio } from './studio';
import type { PhoneLink } from './phone';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

test.each([
  ['Jarvis, desenha um dragão azul', 'svg', 'Dragão azul'],
  ['faz um desenho de uma praia', 'svg', 'Desenho de uma praia'],
  ['crie uma ilustração de robô', 'svg', 'Ilustração de robô'],
  ['você pode criar um logo pra minha loja?', 'svg', 'Logo pra minha loja'],
  ['desenha um motor em 3D', 'html', 'Motor em 3D'],
  ['cria um holograma da torre Eiffel', 'html', 'Holograma da torre Eiffel'],
  ['Holograma 3D de um motor a jato', 'html', 'Holograma 3D de um motor a jato'],
  ['cria um painel de gastos com abas', 'html', 'Painel de gastos com abas'],
  ['programa um jogo da velha', 'html', 'Jogo da velha'],
  ['faça uma calculadora', 'html', 'Calculadora'],
  ['escreve um código em python que soma dois números', 'code', 'Código em python que soma dois números'],
  ['faz um programa em Python', 'code', 'Programa em Python'],
])('%s', (said, kind, title) => expect(parseWish(said)).toMatchObject({ kind, title }));

test.each(['cria um lembrete para beber água', 'faz um alarme para as 7', 'abre o YouTube', 'me explica o que é programação', 'liga a TV', 'faz uma ligação para a Ana', 'escreve uma mensagem para a Ana'])(
  'não é do Ateliê: %s', (said) => expect(parseWish(said)).toBeNull());

test('tira a criação de dentro da resposta', () => {
  expect(extract('svg', 'Aqui:\n```svg\n<svg viewBox="0 0 1 1"><g/></svg>\n```')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g/></svg>');
  expect(extract('html', '```html\n<!DOCTYPE html>\n<html><body>a</body></html>\n```')).toBe('<!DOCTYPE html>\n<html><body>a</body></html>');
  expect(extract('code', '```python\nprint(1)\n```')).toBe('print(1)');
  expect(extract('html', '<html><body>cort')).toBeNull();
});

test('passa para a próxima IA e pede espaço de sobra', async () => {
  routes.mockReturnValue([{ name: 'A', url: 'a', key: '', body: { max_tokens: 2000 } }, { name: 'B', url: 'b', key: '', body: { max_completion_tokens: 2000 } }]);
  answer.mockImplementationOnce(async function* () { yield '<svg>cortado'; }).mockImplementationOnce(async function* () { yield '<svg xmlns="x">'; yield '</svg>'; });
  const made = await create(parseWish('desenha um gato')!, {} as PhoneLink, new AbortController().signal, () => undefined);
  expect(made).toMatchObject({ title: 'Gato', code: '<svg xmlns="x"></svg>' });
  expect(answer.mock.calls.map((c) => c[0].body)).toEqual([{ max_tokens: 16000 }, { max_completion_tokens: 16000 }]);
});

test('diz o motivo quando ninguém consegue', async () => {
  routes.mockReturnValue([{ name: 'Google', url: 'a', key: '', body: {} }]);
  answer.mockImplementationOnce(async function* () { throw new Error('429'); });
  await expect(create(parseWish('desenha um gato')!, {} as PhoneLink, new AbortController().signal, () => undefined)).rejects.toThrow('Google: o limite de uso acabou');
});

test('guarda, troca e apaga', () => {
  const c = { id: 'a1', title: 'Gato', kind: 'svg' as const, code: '1' };
  keep(c);
  keep({ ...c, id: 'a2' });
  expect(keep({ ...c, code: '2' }).map((o) => o.id + o.code)).toEqual(['a21', 'a12']);
  drop('a2');
  expect(readStudio()).toHaveLength(1);
});

test('a página roda trancada', () => expect(locked('<!DOCTYPE html><html></html>')).toMatch(/^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'.*<html><\/html>$/));

test('começa em holograma, e uma mudança mantém o estilo que já tem', async () => {
  const asked: string[] = [];
  routes.mockImplementation((_l, _k, messages) => (asked.push(messages[0].content), [{ url: 'x', name: 'IA', body: {} }]));
  answer.mockImplementation(async function* () { yield '<svg></svg>'; });
  const first = await create({ kind: 'svg', title: 'Motor', ask: 'desenha um motor' }, {} as PhoneLink, new AbortController().signal, () => {});
  await create({ kind: 'svg', title: 'Motor', ask: 'deixa vermelho', from: first }, {} as PhoneLink, new AbortController().signal, () => {});
  expect(asked.map((a) => a.includes('hologram'))).toEqual([true, false]);
});

test('um pedido em 3D usa o motor de hologramas, e a mudança dele também', async () => {
  const asked: string[] = [];
  const page = "<html><body><script>Holo('Motor', h => h.box(1,1,1))</script></body></html>";
  routes.mockImplementation((_l, _k, messages) => (asked.push(messages[0].content), [{ url: 'x', name: 'IA', body: {} }]));
  answer.mockImplementation(async function* () { yield page; });
  const go = (w: Parameters<typeof create>[0]) => create(w, {} as PhoneLink, new AbortController().signal, () => {});
  const made = await go(parseWish('desenha um motor em 3D')!);
  await go({ kind: 'html', title: 'Motor', ask: 'deixa vermelho', from: made });
  await go(parseWish('cria um jogo 3D')!);
  expect(asked.map((a) => a.includes('Holo is already loaded'))).toEqual([true, true, false]);
  expect(locked(made.code)).toContain('function Holo(');
});
