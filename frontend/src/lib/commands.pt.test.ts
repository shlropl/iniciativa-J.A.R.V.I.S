import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => ({}) }));

import { projectOnTv, lieCommand, pageCommand, tvPageCommand, tvModeCommand, parseCommand } from './commands';

const NOW = new Date(2026, 2, 1, 15, 0); // 1 March 2026, 3 pm
const said = (s: string) => parseCommand(s, false, NOW);

it.each([
  ['Jarvis, abre o YouTube na TV', { action: 'tvopen', text: 'youtube' }],
  ['coloca a Netflix na televisão', { action: 'tvopen', text: 'netflix' }],
  ['abre o Prime Video na minha TV por favor', { action: 'tvopen', text: 'prime video' }],
  ['abre o Disney+ na TV', { action: 'tvopen', text: 'disney+' }],
  ['aumenta o volume da TV', { action: 'tvkey', text: 'louder', number: 3 }],
  ['abaixa a TV', { action: 'tvkey', text: 'quieter', number: 3 }],
  ['tira o som da TV', { action: 'tvkey', text: 'mute', number: 1 }],
  ['pausa a TV', { action: 'tvkey', text: 'pause', number: 1 }],
  ['tela inicial da TV', { action: 'tvkey', text: 'home', number: 1 }],
  ['instala o Jarvis na TV', { action: 'tvinstall' }],
  ['procura Racionais no YouTube da TV', { action: 'tvvideo', text: 'Racionais' }],
  ['toca Jorge Ben no YouTube na TV', { action: 'tvvideo', text: 'Jorge Ben' }],
  ['escreve filme de ação na TV', { action: 'tvwrite', text: 'filme de ação' }],
  ['muda para HDMI 2 na TV', { action: 'tvhdmi', number: 2 }],
  ['canal 12 na TV', { action: 'tvchannel', number: 12 }],
  ['abre as entradas da TV', { action: 'tvkey', text: 'source', number: 1 }],
  ['próximo canal da TV', { action: 'tvkey', text: 'channelup', number: 1 }],
  ['para baixo na TV', { action: 'tvkey', text: 'down', number: 1 }],
  ['pra direita 3 vezes na TV', { action: 'tvkey', text: 'right', number: 3 }],
  ['aperta OK na TV', { action: 'tvkey', text: 'ok', number: 1 }],
  ['instalar o app na TV', { action: 'tvinstall' }],
  ['usar a TV Samsung QN90 50', { action: 'tvuse', text: 'Samsung QN90 50' }],
  ['essa é a minha TV', { action: 'tvuse', text: '' }],
  ['liga a TV', { action: 'tvon' }],
  ['desliga a televisão', { action: 'tvoff' }],
  ['Abre o YouTube.', { action: 'open', text: 'YouTube' }],
  ['Jarvis, abre o YouTube por favor', { action: 'open', text: 'YouTube' }],
  ['Jarvis, você pode abrir o WhatsApp?', { action: 'open', text: 'WhatsApp' }],
  ['abrir câmera', { action: 'open', text: 'câmera' }],
  ['abra as configurações do Wi-Fi', { action: 'settings', text: 'wifi' }],
  ['abre as configurações', { action: 'settings', text: 'main' }],
  ['pausa a música', { action: 'pause' }],
  ['toca música', { action: 'play' }],
  ['próxima música', { action: 'next' }],
  ['pula essa música', { action: 'next' }],
  ['música anterior', { action: 'previous' }],
  ['aumenta o volume', { action: 'louder' }],
  ['abaixa o som', { action: 'quieter' }],
  ['coloca o volume em 40%', { action: 'volume', number: 40 }],
  ['volume 30 por cento', { action: 'volume', number: 30 }],
  ['acende a lanterna', { action: 'torch', number: 1 }],
  ['ligar a lanterna', { action: 'torch', number: 1 }],
  ['desliga a lanterna', { action: 'torch', number: 0 }],
  ['apagar a lanterna', { action: 'torch', number: 0 }],
  ['coloca um alarme para as 7 e meia da manhã', { action: 'alarm', hour: 7, minute: 30, text: '' }],
  ['marca um alarme pras 7', null],
  ['marca alarme às 18h30', { action: 'alarm', hour: 18, minute: 30, text: '' }],
  ['me acorda às 7', { action: 'alarm', hour: 7, minute: 0, text: 'Acordar' }],
  ['coloca um timer de 10 minutos', { action: 'timer', number: 600 }],
  ['timer de meia hora', { action: 'timer', number: 1800 }],
  ['me lembra em 20 minutos de ver o forno', { action: 'remindin', number: 1200, text: 'ver o forno' }],
  ['me lembra de ver o forno daqui a uma hora', { action: 'remindin', number: 3600, text: 'ver o forno' }],
  ['me lembre de ligar para a mãe às 5 da tarde', { action: 'remindat', hour: 17, minute: 0, text: 'ligar para a mãe' }],
  ['me lembra amanhã às 9 de pagar o aluguel', { action: 'remindat', hour: 9, minute: 0, text: 'pagar o aluguel' }],
  ['como está a bateria', { action: 'battery' }],
  ['quanto tenho de bateria', { action: 'battery' }],
  ['toca Evidências no YouTube', { action: 'playthis', text: 'Evidências' }],
  ['liga para 11 98765-4321', { action: 'call', text: '11987654321' }],
])('%s', (text, want) => expect(said(text)).toEqual(want));

it.each(['para', 'como funciona uma bateria', 'que horas são', 'me lembra da reunião', 'liga para minha mãe', 'volume 400', 'coloca um alarme às 25', 'joga comigo'])(
  'leaves "%s" to the AI', (text) => expect(said(text)).toBeNull());

it.each([['Jarvis, modo TV', true], ['abre o modo TV', true], ['entra no modo TV.', true], ['sai do modo TV', false], ['desliga o modo televisão', false], ['abre o YouTube na TV', null], ['desliga a TV', null]])('%s', (said, on) =>
  expect(tvModeCommand(said)).toBe(on));

it.each([['Jarvis, modo deitado', true], ['deita a tela.', true], ['sai do modo deitado', false], ['modo em pé', false], ['abre o modo TV', null], ['modo', null]])('%s', (said, on) => expect(lieCommand(said)).toBe(on));

it.each([['Jarvis, abre o painel', 'tools'], ['abre os meus projetos', 'projects'], ['mostra os hologramas', 'projects'], ['abre o feed de notícias', 'news'], ['volta pra tela inicial', 'home'], ['tela limpa', 'home'], ['cria um painel de gastos', null], ['quais são as notícias', null], ['abre o YouTube', null]])('página: %s', (said, page) => expect(pageCommand(said)).toBe(page));

it.each([
  ['Jarvis, toca Djavan na TV', false, { play: 'Djavan' }], ['toca Racionais', false, { play: 'Racionais' }], ['coloca Love and War na televisão', false, { play: 'Love and War' }],
  ['pausa a música', true, { act: 'pause' }], ['próxima música', true, { act: 'next' }], ['pausa a música na TV', true, { act: 'pause' }], ['para a música', true, { act: 'stop' }],
  ['modo limpo na TV', false, { look: 'limpa' }], ['coloca a lousa na TV', false, { look: 'lousa' }], ['tela limpa', false, { look: 'limpa' }], ['volta para os widgets na TV', false, { look: 'painel' }], ['tira o projeto da TV', false, { act: 'close' }], ['abre a lousa', false, null],
  ['pausa a música', false, null], ['toca Djavan no YouTube na TV', false, null], ['toca música', false, null], ['coloca um alarme às 7', false, null], ['toca a próxima música', false, null], ['coloca o HDMI 2 na TV', false, null], ['quem é Djavan', true, null],
])('com o Jarvis na TV: %s', (said, playing, want) => expect(tvPageCommand(said, playing)).toEqual(want));
it('acha o projeto pelo nome para pôr na TV', () => {
  const all = [{ title: 'Holograma 3D de um foguete' }, { title: 'Dragão azul' }];
  expect(projectOnTv('Jarvis, mostra o foguete na TV', all)).toBe(all[0]);
  expect(projectOnTv('amplia o projeto dragao azul na televisão', all)).toBe(all[1]);
  expect(projectOnTv('coloca a Netflix na TV', all)).toBeNull();
  expect(pageCommand('abre o controle da TV')).toBe('remote');
  expect(pageCommand('abre a lousa')).toBe('board');
});
