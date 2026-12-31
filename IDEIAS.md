# Ideias guardadas

Nada daqui foi feito. São ideias para decidir depois.

## Jarvis de bolso

Um Jarvis pequeno em cada aparelho, cada um na linguagem do aparelho, conversando entre si.

**Dá para fazer?** Dá. O difícil não é a quantidade de linguagens: é a conversa entre os aparelhos ser a mesma e ser segura.

| Aparelho | Linguagem | O que faria |
| --- | --- | --- |
| Celular Android | Kotlin (já existe) | O cérebro: voz, IA, chaves e memória |
| TV Samsung | JavaScript (já existe) | Tela, som e ponteiro |
| PC com Windows | Python (já existe no Open Ultron) | Abrir programas e arquivos |
| Relógio com Wear OS | Kotlin | Falar com o Jarvis e ver avisos |
| Plaquinha ESP32 | C++ | Botão, luz, sensor, microfone de mesa |
| Navegador | TypeScript | Um painel em qualquer computador |

**Como conversariam**

- Um idioma só entre eles: mensagens JSON curtas ("quem sou", "o que sei fazer", "faça isto", "aconteceu isto").
- O celular é o centro. Os outros não falam com a IA nem guardam chaves.
- Cada aparelho entra com um código mostrado na tela do celular, e só então recebe a chave dele.
- Só dentro da rede da casa, com as mensagens cifradas.

**O que pesa**

- Cada linguagem é um app a mais para testar e atualizar.
- iPhone, relógio da Apple e consoles pedem conta paga ou não aceitam apps assim.
- Sem rede em comum (celular como roteador, por exemplo), nem todo aparelho se enxerga.

**Por onde começar, se um dia for:** escrever o idioma comum e ligar só dois aparelhos que já existem, o celular e o PC. Se ficar bom, o próximo é a plaquinha ESP32, que é barata.
