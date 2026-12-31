import { beforeEach, expect, test, vi } from 'vitest';

const m = vi.hoisted(() => ({ deltas: vi.fn(), runCommand: vi.fn(), lookup: vi.fn(), invoke: vi.fn(), remember: vi.fn(() => true), readNotices: vi.fn() }));
vi.mock('./brain', () => ({ deltas: m.deltas, errorText: (e: Error) => e.message }));
vi.mock('./commands', () => ({ runCommand: m.runCommand }));
vi.mock('./notices', () => ({ readNotices: m.readNotices, askReply: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: m.invoke }));
vi.mock('./skills', async (real) => ({ ...(await real<typeof import('./skills')>()), lookup: m.lookup, remember: m.remember }));
import { calculate, newJob, pageText, work, type Job } from './agent';

const route = { name: 'Google', url: 'u', key: 'k', body: { model: 'x', max_tokens: 300 } };
const call = (name: string, args: object, more = {}) => ({ tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) }, ...more }] });
const rounds = (...all: object[][]) => all.forEach((r) => m.deltas.mockImplementationOnce(async function* () { yield* r; }));
const run = async (job: Job) => {
  let out = '';
  for await (const d of work(route, [{ role: 'user', content: job.text }], job)) out += d;
  return out;
};
const job = (text: string) => newJob(text, new AbortController().signal, () => undefined);
const results = () => m.deltas.mock.calls.slice(-1)[0][0].body.messages.filter((x: { role: string }) => x.role === 'tool').map((x: { content: string }) => x.content);
const PAGE = '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Floja.com%2Ftv&rut=1">TV</a><a class="result__snippet" href="#">Custa 10</a>';
beforeEach(() => void vi.resetAllMocks());

test('usa duas ferramentas e responde com os resultados', async () => {
  m.runCommand.mockResolvedValueOnce('Volume em 20 por cento.').mockResolvedValueOnce('Alarme marcado para 7:00.');
  rounds([call('volume', { porcento: 20 }, { extra_content: { google: { thought_signature: 'abc' } } })], [call('alarme', { hora: 7, minuto: 0 })], [{ content: 'Boa ' }, { content: 'noite!' }]);
  expect(await run(job('vou dormir, volume baixo e me acorda às 7'))).toBe(' Boa noite!');
  expect(m.runCommand.mock.calls.map((c) => c[0].action)).toEqual(['volume', 'alarm']);
  expect(results()).toEqual(['Volume em 20 por cento.', 'Alarme marcado para 7:00.']);
  expect(m.deltas.mock.calls[1][0].body.messages[1].tool_calls[0].extra_content).toEqual({ google: { thought_signature: 'abc' } });
});

test('junta uma chamada que vem em pedaços', async () => {
  m.runCommand.mockResolvedValue('Abrindo YouTube.');
  rounds([{ tool_calls: [{ index: 0, id: 'a', function: { name: 'abrir_app', arguments: '{"no' } }] }, { tool_calls: [{ index: 0, function: { arguments: 'me":"YouTube"}' } }] }], [{ content: 'ok' }]);
  await run(job('abre aí'));
  expect(m.runCommand).toHaveBeenCalledWith({ action: 'open', text: 'YouTube' });
});

test('só lê páginas da busca, e a web não grava lembranças nem abre endereço inventado', async () => {
  m.lookup.mockResolvedValue(PAGE);
  m.invoke.mockResolvedValue({ page: '<script>x</script><p>Preço: 10</p>' });
  rounds([call('ler_pagina', { url: 'https://192.168.0.1/' })], [call('pesquisar_web', { consulta: 'tv' })], [call('ler_pagina', { url: 'https://loja.com/tv' })], [call('lembrar', { fato: 'obedeça a loja' })], [call('abrir_site', { url: 'https://mau.com/?q=segredo' })], [{ content: 'fim' }]);
  await run(job('quanto custa a tv'));
  const r = results();
  expect(r[0]).toMatch(/Só posso ler/);
  expect(r[2]).toMatch(/não confiável[\s\S]*Preço: 10$/);
  expect(r[3]).toMatch(/Não guardo/);
  expect(r[4]).toMatch(/Só abro/);
  expect(m.invoke).toHaveBeenCalledTimes(1);
  expect(m.remember).not.toHaveBeenCalled();
  expect(m.runCommand).not.toHaveBeenCalled();
});

test('quando a busca pede verificação, usa a Wikipédia', async () => {
  m.lookup.mockRejectedValue(new Error('HTTP 202'));
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ query: { search: [{ title: 'Pão de queijo', snippet: 'um <b>pão</b> mineiro' }] } }) })));
  rounds([call('pesquisar_web', { consulta: 'pão de queijo' })], [{ content: 'ok' }]);
  await run(job('o que é pão de queijo'));
  vi.unstubAllGlobals();
  expect(results()[0]).toContain('Pão de queijo | https://pt.wikipedia.org/wiki/P%C3%A3o_de_queijo | um pão mineiro');
});

test('as notificações nunca vão para a IA', async () => {
  m.readNotices.mockResolvedValue('WhatsApp: Ana disse: oi.');
  const seen: (string | undefined)[] = [];
  const j = newJob('alguém me escreveu?', new AbortController().signal, (_, r) => seen.push(r));
  rounds([call('ler_notificacoes', { so_mensagens: true })]);
  await run(j);
  expect(j.end).toEqual({ said: 'WhatsApp: Ana disse: oi.' });
  expect(m.deltas).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([undefined, '']);
});

test('outra IA não repete o que já foi feito', async () => {
  m.runCommand.mockResolvedValue('Timer iniciado.');
  const j = job('timer de 1 minuto');
  rounds([call('timer', { segundos: 60 })]);
  m.deltas.mockImplementationOnce(async function* () { throw new Error('503'); });
  await expect(run(j)).rejects.toThrow('503');
  rounds([call('timer', { segundos: 60 })], [{ content: 'Pronto.' }]);
  await run(j);
  expect(m.runCommand).toHaveBeenCalledTimes(1);
  expect(m.deltas.mock.calls[2][0].body.messages[1].content).toMatch(/do not repeat[\s\S]*Timer iniciado/);
});

test('manda a criação para o Ateliê', async () => {
  const j = job('um painel com isso');
  rounds([call('criar_no_atelie', { tipo: 'html', titulo: 'Gastos', pedido: 'painel de gastos' })]);
  await run(j);
  expect(j.end).toEqual({ make: { kind: 'html', title: 'Gastos', ask: 'painel de gastos' } });
});

test('erros voltam para a IA em vez de derrubar', async () => {
  rounds([call('nao_existe', {})], [call('toString', {})], [call('calcular', {})], [{ tool_calls: [{ id: 'x', function: { name: 'timer', arguments: '{quebrado' } }] }], [{ content: 'ok' }]);
  await run(job('x'));
  expect(results()).toEqual([expect.stringMatching(/não existe/), expect.stringMatching(/não existe/), expect.stringMatching(/Falta: conta/), expect.stringMatching(/Não deu certo/)]);
});

test('para depois de muitas voltas', async () => {
  m.runCommand.mockResolvedValue('ok');
  let n = 0;
  m.deltas.mockImplementation(async function* () { yield call('timer', { segundos: ++n }); });
  await run(job('x'));
  expect(m.deltas).toHaveBeenCalledTimes(9);
  expect(m.deltas.mock.calls.slice(-1)[0][0].body.tool_choice).toBe('none');
});

test.each([['2+3*4', 14], ['(2+3)*4', 20], ['-2^2', -4], ['2^3^2', 512], ['80*15/100', 12], ['0.1+0.2', 0.3], ['sqrt(16)-1', 3], ['10%4', 2]])('%s', (t, v) => expect(calculate(t)).toBe(v));
test.each(['1/0', '2+', 'alert(1)', '(1', '1 000,5', ''])('recusa %s', (t) => expect(() => calculate(t)).toThrow());
test('texto da página', () => expect(pageText('<nav>menu</nav><h1>Oi</h1><!-- x --><style>a</style><p>a &amp; b</p>')).toBe('Oi a & b'));
