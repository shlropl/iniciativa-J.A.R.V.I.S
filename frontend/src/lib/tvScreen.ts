import { BOARD_CSS, inOrder, mountBoard } from './board';

/** A tela do Jarvis para o navegador da própria TV (TvScreen.kt a entrega). Mostra e fala; a TV só conta se o som dela funciona e que botão você apertou e onde deixou os widgets. */
export type OnTv = { phase: 'idle' | 'listening' | 'thinking' | 'speaking'; text: string; look: TvLook; layout: string; widgets?: TvWidgets; music?: TvMusic; project?: { id: string; title: string; solid: boolean; n: number }; camera?: boolean; projects?: { id: string; title: string }[] };
/** painel: the widgets; limpa: only Jarvis and the words; lousa: the shared board. A project or the camera covers any of them. */
export type TvLook = 'painel' | 'limpa' | 'lousa';
/** What the TV plays by itself, in YouTube's own player. A new n: start over. */
export type TvMusic = { n: number; songs: { id: string; title: string }[] };
export type TvWidgets = {
  song?: { state: 'off' | 'none' | 'ready'; app?: string; title?: string; artist?: string; playing?: boolean; position?: number; duration?: number; cover?: string; color?: string };
  sky?: { now: string; words: string; day: string; city: string };
  news?: { title: string; from: string }[];
};

export const TV_PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Jarvis</title><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: 'self'; connect-src 'self'; frame-src https://www.youtube.com 'self'">
<style>
*{box-sizing:border-box}html{background:#020105}html,body{margin:0;height:100%;overflow:hidden;color:#f0f3ff;font-family:Roboto,"Samsung One",sans-serif;cursor:none}
body::after{content:"";position:fixed;z-index:-1;left:20vw;right:-20vw;bottom:-70vh;height:110vh;border-radius:50%;background:radial-gradient(closest-side,rgba(31,94,255,.5),transparent)}
header{position:fixed;top:4vh;left:4vw;right:4vw;display:flex;justify-content:space-between;font-size:3vh;letter-spacing:.26em}
#hora{letter-spacing:0;color:#a9aecd}
main{height:100%;display:grid;grid-template-columns:40% 1fr;align-items:center;padding:10vh 4vw 5vh}
canvas{justify-self:center;width:70vh;height:70vh;max-width:36vw;object-fit:contain}
#fase{font-size:3.6vh;color:#9cd0ff;margin:0 0 2.5vh}
#texto{margin:0;font-weight:300;line-height:1.18;letter-spacing:-.01em;overflow:hidden;max-height:70vh;overflow-wrap:anywhere}
.g{font-size:10.5vh}.m{font-size:7vh}.p{font-size:4.8vh;line-height:1.35!important}
.longe main{opacity:.35}
#som{display:none;position:fixed;left:50%;bottom:5vh;transform:translateX(-50%);padding:2.2vh 4vh;border-radius:9vh;background:#1f5eff;color:#fff;font-size:3.8vh;font-weight:500;white-space:nowrap}
/* A tela inicial: o núcleo no meio e os widgets dos lados. Numa conversa, o texto toma o lugar deles. */
.w{position:fixed;width:27vw;visibility:hidden;opacity:0;padding:2.6vh;border:1px solid rgba(255,255,255,.13);border-radius:4vh;background:#0a1335;overflow:hidden;will-change:transform,opacity;transform:perspective(80vw) rotateX(var(--x,0deg)) rotateY(var(--g,0deg)) scale(.94);transition:opacity .5s,transform .45s cubic-bezier(.2,.8,.25,1),border-color .3s,background .3s,visibility 0s .5s}
/* Inclinados para o centro; sob o ponteiro, o widget vem para a frente e acompanha. */
.casa .w{transform:perspective(80vw) rotateX(var(--x,0deg)) rotateY(var(--g,0deg)) scale(1);transition-delay:0s}.casa .w.olha{transform:perspective(80vw) rotateX(var(--x,0deg)) rotateY(var(--g,0deg)) scale(1.05);border-color:#8db4ff;background:#12225c;z-index:4}.w p{margin:0}.f{color:#b3bbdd;font-size:2.9vh;line-height:1.35}
#nome{display:none;margin:0;text-align:center;font-weight:300;font-size:5vh;letter-spacing:.24em;text-indent:.24em;text-shadow:0 0 3vh #1f5eff}
.casa .w{visibility:visible;opacity:1}.casa header{display:none}.casa #nome{display:block}
.casa main{position:fixed;transition:transform .45s cubic-bezier(.2,.8,.25,1);width:32vw;height:auto;display:flex;flex-direction:column;align-items:center;gap:1vh;padding:0}.casa main.olha{transform:scale(1.03)}.casa canvas{width:52vh;height:52vh;max-width:32vw}.casa section{text-align:center}.casa #fase{margin:0;font-size:3.2vh}.casa #texto{display:none}
#relogio{font-size:13vh;line-height:1;font-weight:300;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
#ceu p:first-child{font-size:4.4vh}#ceu,#jornal{display:none}
#musica{--cor:#9db8ff;background:#0b0d14}#musica::before{content:"";position:absolute;inset:0;top:0;left:0;right:0;bottom:0;background:linear-gradient(var(--cor),transparent);opacity:.32}#musica>*{position:relative}
#disco{display:flex;align-items:center;gap:2.2vh;min-height:12vh}#disco div{flex:1;min-width:0}#capa{display:none;flex:none;width:12vh;height:12vh;object-fit:cover;border-radius:2.2vh}#quem{margin-top:.5vh!important;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#musica>#ondas{position:absolute;right:0;bottom:0;width:62%;height:58%;overflow:hidden;opacity:.25;transition:opacity .6s;-webkit-mask-image:linear-gradient(90deg,transparent,#000 75%)}.toca>#ondas{opacity:.75!important}
#ondas svg{position:absolute;left:0;bottom:0;width:200%;height:100%;fill:var(--cor);opacity:.3;will-change:transform;animation:onda 9s linear infinite paused}#ondas svg:nth-child(2){animation-duration:6s;animation-direction:reverse;height:78%}#ondas svg:nth-child(3){animation-duration:13s;height:55%;opacity:.5}.toca #ondas svg{animation-play-state:running}
@keyframes onda{to{transform:translate3d(-50%,0,0)}}
#video{display:none;width:100%;margin-bottom:1.8vh}#video iframe{display:block;width:100%;height:14vw;border:0;border-radius:2vh}
#faixa{font-size:3.6vh;font-weight:500;line-height:1.25;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
#trilho{height:.9vh;margin:2vh 0 1vh;border-radius:1vh;background:rgba(255,255,255,.25)}#trilho i{display:block;height:100%;width:0;border-radius:1vh;background:var(--cor)}
#tempo{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
#teclas{display:none;padding-top:2vh;gap:1.4vh;align-items:center}#teclas button{display:grid;place-items:center;width:7vh;height:7vh;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#fff}#teclas svg{width:3.4vh;height:3.4vh;fill:currentColor}
#teclas .aqui{width:auto;flex:1;border-radius:3.5vh;background:#1f5eff;font:500 2.7vh Roboto,"Samsung One",sans-serif}
button.sobre{outline:.5vh solid #fff}.preso{outline:.5vh solid #6fa0ff;opacity:.85!important;z-index:5}
#ponta{position:fixed;left:0;top:0;z-index:9;width:4.6vh;height:4.6vh;opacity:0;pointer-events:none;transition:opacity .3s;will-change:transform}
#manchete{font-size:3.3vh;line-height:1.32;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3}
#lousa,#palco{display:none;position:fixed;left:0;top:0;right:0;bottom:0;z-index:2;background:#04060f}.lousa #lousa{display:flex}.projeto #palco,.camera #palco{display:block}.lousa #lousa,.projeto #palco,.camera #palco{animation:chega .5s cubic-bezier(.2,.8,.25,1)}
.lousa main,.projeto main,.camera main,.lousa header,.projeto header,.camera header{display:none}#palco iframe,#palco img{width:100%;height:100%;border:0;display:block;object-fit:contain}
@keyframes chega{from{opacity:0;transform:scale(1.04)}}.fala #texto{animation:sobe .45s cubic-bezier(.2,.8,.25,1)}@keyframes sobe{from{opacity:0;transform:translate3d(0,3vh,0)}}
#legenda{position:fixed;z-index:6;left:50%;bottom:4vh;max-width:74vw;max-height:18vh;overflow:hidden;padding:1.8vh 3.4vh;border-radius:3vh;background:#0a1335;font-size:3.6vh;line-height:1.35;opacity:0;visibility:hidden;transform:translate3d(-50%,4vh,0);transition:opacity .4s,transform .4s,visibility 0s .4s}.legenda #legenda{opacity:1;visibility:visible;transform:translate3d(-50%,0,0);transition-delay:0s}
#som{z-index:7}.lz{--bar:6.4vw;font-size:2.6vh}
${BOARD_CSS}
.casa #som{white-space:normal;width:30vw;text-align:center;font-size:3vh;padding:1.8vh 3vh}
</style></head><body class="casa"><header><b>JARVIS</b><span id="hora"></span></header>
<div class="w" data-w="rel"><p id="relogio"></p><p id="dia" class="f"></p></div>
<div class="w" id="ceu" data-w="ceu"><p></p><p class="f"></p><p class="f"></p></div>
<div class="w" id="musica" data-w="mus"><div id="ondas"><svg viewBox="0 0 800 100" preserveAspectRatio="none"><path d="M0 60Q50 10 100 60T200 60T300 60T400 60T500 60T600 60T700 60T800 60V100H0z"/></svg><svg viewBox="0 0 800 100" preserveAspectRatio="none"><path d="M0 50Q100 0 200 50T400 50T600 50T800 50V100H0z"/></svg><svg viewBox="0 0 800 100" preserveAspectRatio="none"><path d="M0 50Q50 20 100 50T200 50T300 50T400 50T500 50T600 50T700 50T800 50V100H0z"/></svg></div><div id="video"></div><div id="disco"><img id="capa" alt=""><div><p id="faixa">Nada tocando</p><p id="quem" class="f"></p></div></div><div id="barra"><div id="trilho"><i></i></div><p id="tempo" class="f"><span></span><span></span></p></div><div id="teclas"><button data-a="previous" aria-label="Anterior"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button><button data-a="toggle" id="bater" aria-label="Pausar ou continuar"></button><button data-a="next" aria-label="Próxima"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg></button><button data-a="here" class="aqui">Tocar aqui</button><button data-a="stop" aria-label="Parar"><svg viewBox="0 0 24 24"><path d="M6 6h12v12H6z"/></svg></button></div></div>
<div class="w" id="jornal" data-w="jor"><p id="manchete"></p><p class="f" id="fonte"></p></div>
<main data-w="jar"><h1 id="nome">J.A.R.V.I.S.</h1><canvas id="nucleo" width="480" height="480"></canvas><section><p id="fase"></p><p id="texto"></p></section></main><div id="lousa"></div><div id="palco"></div><p id="legenda" class="w0"></p><div id="som"></div><svg id="ponta" viewBox="0 0 24 24"><path d="M3 2l7 19 3-8 8-3z" fill="#fff" stroke="#0b2a8a" stroke-width="1.4"/></svg>
<script>
var inOrder=${inOrder.toString()},mountBoard=${mountBoard.toString()};
var D=document,el=function(i){return D.getElementById(i)},fase='idle',v=0,falhas=0,antes='',voz=0,fala=null,A=new (window.AudioContext||window.webkitAudioContext)();
var NOME={idle:'Pronto',listening:'Ouvindo',thinking:'Pensando',speaking:'Falando'};
function mostra(s){
  fase=NOME[s.phase]?s.phase:'idle';
  el('fase').textContent=NOME[fase];
  var t=String(s.text||''),e=el('texto');
  if(e.textContent!==t){e.textContent=t;e.className=t.length<70?'g':t.length<190?'m':'p';e.style.animation='none';e.offsetWidth;e.style.animation=''}
  el('legenda').textContent=t;agora=s;arruma(s.layout||'');recebe(s.music);volume();conversa(fase,t);widgets(s.widgets||{});tela();
}
var dito=null,espera=0,conversando=false,agora={},modo='casa';
// O que ocupa a tela: a câmera, um projeto, a lousa, só o Jarvis, ou os widgets.
function tela(){
  var antes=modo,s=agora;modo=s.camera?'camera':s.project?'projeto':s.look==='lousa'?'lousa':s.look==='limpa'||conversando?'fala':'casa';
  D.body.className=modo+(conversando&&modo!=='casa'&&modo!=='fala'?' legenda':'')+(falhas>2?' longe':'');
  palco(modo==='camera'?'camera':modo==='projeto'?s.project.id+'.'+s.project.n:'');
  if(modo==='lousa')quadroBranco(antes!=='lousa');
  if(antes!==modo){solta();acorda()}
}
var noPalco='';
function palco(q){
  if(q===noPalco)return;noPalco=q;var p=el('palco');p.innerHTML='';if(!q)return;
  var e=D.createElement(q==='camera'?'img':'iframe');
  if(q==='camera'){e.alt='Câmera do celular';e.src='v?n='+Date.now()}
  else{e.setAttribute('sandbox','allow-scripts');e.tabIndex=-1;e.title=agora.project.title;e.src='h?n='+agora.project.id}
  p.appendChild(e);
}
function noProjeto(m){var f=el('palco').querySelector('iframe');if(f)f.contentWindow.postMessage(m,'*')}
var lousa=null,naFila=null;
function quadroBranco(nova){
  if(!lousa){
    naFila=inOrder(function(op){return fetch('l?d='+encodeURIComponent(JSON.stringify(op)),{cache:'no-store',headers:{'X-Jarvis':'1'}}).then(function(r){if(!r.ok)throw 0},function(){aviso('O celular não respondeu');setTimeout(function(){aviso('')},4000)})});
    lousa=mountBoard(el('lousa'),{send:naFila});addEventListener('resize',lousa.fit);
  }
  if(nova){lousa.fit();avisa('board')}
  lousa.data({song:agora.widgets&&agora.widgets.song,sky:agora.widgets&&agora.widgets.sky,news:agora.widgets&&agora.widgets.news,projects:agora.projects});
}
// Uma frase nova abre a conversa. Oito segundos depois do fim, a tela de antes volta.
function conversa(f,t){
  var nova=dito!==null&&t!==dito;dito=t;
  if(f==='thinking'||f==='speaking'||nova){clearTimeout(espera);espera=0;conversando=true}
  if((f==='idle'||f==='listening')&&conversando&&!espera)espera=setTimeout(function(){espera=0;conversando=false;tela()},8000);
}
var musica=null,desde=0,jornal=[],vez=0;
function filho(i,n){return el(i).children[n]}
function widgets(w){
  if(w.sky){el('ceu').style.display='block';filho('ceu',0).textContent=w.sky.now+'  '+w.sky.words;filho('ceu',1).textContent=w.sky.day;filho('ceu',2).textContent=w.sky.city}
  if(w.news&&JSON.stringify(w.news)!==JSON.stringify(jornal)){jornal=w.news;vez=0;noticia()}
  var m=w.song;if(!m||JSON.stringify(m)===JSON.stringify(musica))return;
  musica=m;desde=Date.now();cartao();
}
var PAUSA="<svg viewBox='0 0 24 24'><path d='M6 5h4v14H6zM14 5h4v14h-4z'/></svg>",TOCA="<svg viewBox='0 0 24 24'><path d='M7 4v16l13-8z'/></svg>";
// O cartão da música: o que toca nesta TV, ou o que toca no celular.
function cartao(){
  var m=musica||{},aqui=fila.length>0,tem=aqui||m.state==='ready',capa=!aqui&&tem&&typeof m.cover==='string'&&m.cover.indexOf('data:image/jpeg;base64,')===0;
  el('faixa').textContent=aqui?fila[faixa].title:tem?(m.title||'Sem título'):'Nada tocando';
  el('quem').textContent=aqui?'Tocando nesta TV':tem?[m.artist,'no celular'].filter(Boolean).join(', '):'Diga: Jarvis, toca Djavan na TV';
  el('capa').style.display=capa?'block':'none';if(capa)el('capa').src=m.cover;
  el('video').style.display=aqui?'block':'none';
  el('musica').style.setProperty('--cor',!aqui&&m.color||'#9db8ff');el('barra').style.display=!aqui&&tem&&m.duration?'block':'none';
  el('musica').classList.toggle('toca',!!(aqui?toca1:tem&&m.playing));el('musica').dataset.reto=aqui?1:'';inclina();
  el('teclas').style.display=tem?'flex':'none';el('bater').innerHTML=(aqui?toca1:m.playing)?PAUSA:TOCA;
  D.querySelector('[data-a=here]').style.display=aqui?'none':'block';D.querySelector('[data-a=stop]').style.display=aqui?'grid':'none';toca();
}
// O player do próprio YouTube, rodando nesta TV. Conversa com ele por mensagens, sem carregar código dele nesta página.
var YT='https://www.youtube.com',fila=[],faixa=0,tocador=null,toca1=false,vivo=false,erros=0,rodou=false,nfila=0,falta=false,chama=0;
function manda(f,a){if(tocador)tocador.contentWindow.postMessage(JSON.stringify({event:'command',func:f,args:a||[],id:1,channel:'widget'}),YT)}
function comeca(){
  falta=false;rodou=false;toca1=true;var id=fila[faixa].id;
  if(tocador&&vivo)manda('loadVideoById',[id]);
  else{
    encerra();tocador=D.createElement('iframe');tocador.allow='autoplay; encrypted-media';tocador.referrerPolicy='strict-origin-when-cross-origin';tocador.tabIndex=-1;tocador.title='YouTube';
    tocador.src=YT+'/embed/'+id+'?enablejsapi=1&autoplay=1&playsinline=1&rel=0&origin='+encodeURIComponent(location.origin);
    el('video').appendChild(tocador);
    var vezes=0;chama=setInterval(function(){
      if(vivo)return clearInterval(chama);
      if(++vezes>30){aviso('O YouTube não abriu nesta TV. Veja a internet dela.');return para()}
      tocador.contentWindow.postMessage(JSON.stringify({event:'listening',id:1,channel:'widget'}),YT)},500);
  }
  cartao();
}
function encerra(){clearInterval(chama);if(tocador)tocador.remove();tocador=null;vivo=false}
function para(){encerra();fila=[];toca1=false;cartao();avisa('stop')}
function pula(n){faixa=(faixa+n+fila.length)%fila.length;comeca()}
addEventListener('message',function(e){
  if(!tocador||e.source!==tocador.contentWindow||e.origin!==YT)return;
  var j;try{j=JSON.parse(e.data)}catch(x){return}
  if(!vivo){vivo=true;manda('addEventListener',['onStateChange']);manda('addEventListener',['onError']);volume()}
  if(j.event==='onError'){
    // O dono do vídeo pode proibir que ele toque fora do YouTube: tenta o próximo.
    if(++erros>=Math.min(6,fila.length)){erros=0;aviso('O YouTube não deixou tocar estes vídeos aqui (erro '+j.info+').');setTimeout(function(){aviso('')},8000);return para()}
    return pula(1);
  }
  var s=j.event==='onStateChange'?j.info:j.info&&j.info.playerState;
  if(typeof s!=='number')return;
  if(s===0){if(rodou)pula(1);return} // o fim é avisado duas vezes
  if(s===1){erros=0;rodou=true}
  var t=s===1||s===3;if(s!==-1&&s!==5&&t!==toca1){toca1=t;cartao()}
});
function volume(){manda('setVolume',[fase==='speaking'||fase==='thinking'?18:100])}
function avisa(a){fetch('m?a='+a,{cache:'no-store',headers:{'X-Jarvis':'1'}}).catch(function(){})}
function acao(a){
  if(!fila.length)return avisa(a==='pause'||a==='play'?'toggle':a);
  if(a==='stop')para();else if(a==='next')pula(1);else if(a==='previous')pula(-1);
  else if(a==='pause'||a==='toggle'&&toca1){manda('pauseVideo');toca1=false;cartao()}
  else if(a==='play'||a==='toggle'){manda('playVideo');toca1=true;cartao()}
}
function recebe(m){
  if(!m){nfila=0;if(fila.length){encerra();fila=[];cartao()}return}
  if(m.n===nfila)return;nfila=m.n;
  fila=m.songs.filter(function(x){return /^[A-Za-z0-9_-]{11}$/.test(x.id)});faixa=0;erros=0;
  if(!fila.length)return;
  if(A.state==='running')comeca();else{falta=true;cartao()} // o som ainda espera o OK
}
// O ponteiro: as setas do controle, o dedo no celular ou um mouse de verdade movem o mesmo.
var px=innerWidth/2,py=innerHeight/2,visto=false,some=0,preso=null,LUGAR={rel:[4,27],ceu:[4,55],jar:[34,11],mus:[69,8],jor:[69,70]},lugar={},ordem='';
function arruma(t){
  if(t===ordem||preso)return;ordem=t;lugar={};
  String(t).split(';').forEach(function(p){var m=/^([a-z]{3}):([0-9]+),([0-9]+)$/.exec(p);if(m&&LUGAR[m[1]])lugar[m[1]]=[+m[2],+m[3]]});poe();
}
function poe(){D.querySelectorAll('[data-w]').forEach(function(e){var i=e.dataset.w,l=lugar[i]||LUGAR[i];e.style.left=l[0]+'vw';e.style.top=l[1]+'vh'});inclina()}
// Um vídeo inclinado pode sumir na TV: com ele, o cartão fica reto.
function inclina(){D.querySelectorAll('.w').forEach(function(e){if(e.classList.contains('olha'))return;var m=e.offsetLeft+e.offsetWidth/2-innerWidth/2;e.style.setProperty('--x','0deg');e.style.setProperty('--g',e.dataset.reto||Math.abs(m)<innerWidth*.12?'0deg':m<0?'16deg':'-16deg')})}
var tx=px,ty=py,solto=0; // para onde ele vai; px e py, onde ele está: o caminho entre os dois é suave
function ponto(x,y){
  tx=Math.max(0,Math.min(innerWidth-4,x));ty=Math.max(0,Math.min(innerHeight-4,y));
  if(!visto){visto=true;el('ponta').style.opacity=1}
  clearTimeout(some);if(!preso&&!segura)some=setTimeout(esconde,7000);
  if(!solto)solto=requestAnimationFrame(desliza);
}
function desliza(){
  var ax=px,ay=py;px+=(tx-px)*.42;py+=(ty-py)*.42;
  if(Math.abs(tx-px)+Math.abs(ty-py)<.6){px=tx;py=ty;solto=0}else solto=requestAnimationFrame(desliza);
  el('ponta').style.transform='translate3d('+px+'px,'+py+'px,0)';
  if(segura==='lousa')return lousa.pointer('move',px,py);
  if(segura==='projeto')return noProjeto({gira:[px-ax,py-ay,1]});
  marca('sobre',embaixo('button'));
  if(preso){
    lugar[preso.i]=[Math.round(Math.max(0,Math.min(innerWidth-preso.e.offsetWidth,px-preso.x))/innerWidth*1000)/10,Math.round(Math.max(0,Math.min(innerHeight-preso.e.offsetHeight,py-preso.y))/innerHeight*1000)/10];
    preso.e.style.left=lugar[preso.i][0]+'vw';preso.e.style.top=lugar[preso.i][1]+'vh';return}
  var w=modo==='casa'?embaixo('[data-w]'):null;if(marca('olha',w))inclina();
  if(w&&!w.dataset.reto){w.style.setProperty('--g',((px-w.offsetLeft)/w.offsetWidth-.5)*9+'deg');w.style.setProperty('--x',(.5-(py-w.offsetTop)/w.offsetHeight)*7+'deg')}
}
// Verdadeiro quando mudou quem está marcado.
function marca(c,e){var a=D.querySelector('.'+c);if(a===e)return false;if(a)a.classList.remove(c);if(e)e.classList.add(c);return true}
function esconde(){visto=false;el('ponta').style.opacity=0;marca('sobre',null);marca('olha',null);inclina()}
function embaixo(q){var e=D.elementFromPoint(px,py);return e&&e.closest(q)}
var segura='';
function solta(){if(segura==='lousa')lousa.pointer('up',px,py);segura=''}
// Verdadeiro quando o clique acertou alguma coisa. Um clique pega, o outro solta.
function clica(){
  px=tx;py=ty;
  if(segura){solta();aviso('');return true}
  if(preso){preso.e.classList.remove('preso');preso=null;aviso('');ponto(px,py);poe();
    ordem=Object.keys(lugar).map(function(i){return i+':'+Math.round(lugar[i][0])+','+Math.round(lugar[i][1])+';'}).join('');
    fetch('w?l='+ordem,{cache:'no-store',headers:{'X-Jarvis':'1'}}).catch(function(){});return true}
  if(!visto)return false;
  if(modo==='lousa'){lousa.pointer('down',px,py);if(lousa.busy())segura='lousa';else lousa.pointer('up',px,py);return true}
  if(modo==='projeto'){if(agora.project.solid){segura='projeto';aviso('Mova para girar e aperte OK para soltar')}else noProjeto({toca:[px/innerWidth,py/innerHeight]});return true}
  var b=embaixo('button'),w=embaixo('[data-w]');
  if(b){acao(b.dataset.a);return true}
  if(w&&modo==='casa'){preso={e:w,i:w.dataset.w,x:px-w.offsetLeft,y:py-w.offsetTop};w.classList.add('preso');clearTimeout(some);aviso('Leve para onde quiser e aperte OK');return true}
  return false;
}
var DIR={37:[-1,0],38:[0,-1],39:[1,0],40:[0,1]},dir=0,desdeSeta=0,ultSeta=0,vel=0,anda=0;
function seta(k){ultSeta=Date.now();if(dir!==k){dir=k;desdeSeta=ultSeta;vel=.002;ponto(tx+DIR[k][0]*innerWidth*.018,ty+DIR[k][1]*innerWidth*.018)}if(!anda)anda=requestAnimationFrame(corre)}
function corre(){
  if(!dir||Date.now()-ultSeta>900){dir=0;anda=0;return}
  if(Date.now()-desdeSeta>180){vel=Math.min(.012,vel+.0003);ponto(tx+DIR[dir][0]*innerWidth*vel,ty+DIR[dir][1]*innerWidth*vel)}
  anda=requestAnimationFrame(corre);
}
D.addEventListener('keyup',function(e){if(e.keyCode===dir)dir=0});
D.addEventListener('mousemove',function(e){if(e.movementX||e.movementY)ponto(e.clientX,e.clientY)});
// O que o dedo faz no celular chega por aqui.
var laco=0;
function escuta(n,eu){
  if(eu!==laco||D.hidden)return;
  fetch('c?n='+n,{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){
    if(eu!==laco)return;
    j.c.forEach(function(o){if(o.m)ponto(tx+o.m[0]*innerWidth,ty+o.m[1]*innerWidth);else if(o.p)ponto(o.p[0]*innerWidth,o.p[1]*innerHeight);else if(o.g)noProjeto({gira:o.g});else if(o.l){if(lousa&&modo==='lousa')lousa.apply(o.l)}else if(o.a==='click')clica();else if(o.a)acao(o.a)});
    escuta(j.n,eu)},function(){setTimeout(function(){escuta(-1,eu)},1500)});
}
function vigia(){laco++;if(D.hidden)fetch('c?n=-2',{cache:'no-store'}).catch(function(){});else escuta(-1,laco)}
D.addEventListener('visibilitychange',vigia);
// O player não pode ficar com as teclas do controle.
setInterval(function(){if(tocador&&D.activeElement===tocador){tocador.blur();focus()}},400);
function doisDig(ms){var s=Math.floor(ms/1000);return ('0'+Math.floor(s/60)).slice(-2)+':'+('0'+s%60).slice(-2)}
function toca(){
  if(fila.length||!musica||!musica.duration)return;
  var p=Math.min(musica.duration,(musica.position||0)+(musica.playing?Date.now()-desde:0));
  el('trilho').firstChild.style.width=100*p/musica.duration+'%';filho('tempo',0).textContent=doisDig(p);filho('tempo',1).textContent=musica.playing?doisDig(musica.duration):'em pausa';
}
function noticia(){if(!jornal.length)return;var n=jornal[vez++%jornal.length];el('jornal').style.display='block';el('manchete').textContent=n.title;el('fonte').textContent=n.from}
setInterval(toca,1000);setInterval(noticia,12000);
var nasc=0;
function pede(){
  fetch(estado(),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){if(falhas>2){falhas=0;tela()}falhas=0;if(nasc&&nasc!==j.nasc)return location.reload();nasc=j.nasc;v=j.v;var n=JSON.stringify(j.now);if(n!==antes){antes=n;mostra(j.now)}if(j.voz!==voz){cala();voz=j.voz;if(voz)diz(voz)}pede()},
  function(){if(++falhas===3){tela();el('fase').textContent='Sem contato com o celular'}setTimeout(pede,1500)});
}
function estado(){return 's?v='+v+'&som='+(A.state==='running'&&!D.hidden?1:0)}
function cala(){if(fala){fala.onended=null;try{fala.stop()}catch(e){}fala=null}}
function fim(n,ok){fetch('fim?n='+n+'&ok='+ok,{cache:'no-store'}).catch(function(){})}
function diz(n){
  fetch('f?n='+n,{cache:'no-store'}).then(function(r){if(!r.ok)throw Error('sem áudio');return r.arrayBuffer()}).then(function(b){return A.decodeAudioData(b)}).then(function(b){
    if(n!==voz)return;
    fala=A.createBufferSource();fala.buffer=b;fala.connect(A.destination);fala.onended=function(){fala=null;fim(n,1)};fala.start();
  }).catch(function(e){fim(n,0);aviso('A TV não tocou a voz: '+(e.name||'')+' '+(e.message||''))});
}
function aviso(t){el('som').textContent=t;el('som').style.display=t?'block':'none'}
function som(){aviso(A.state==='running'?'':'Aperte OK no controle para ouvir por aqui');fetch(estado(),{cache:'no-store'}).catch(function(){})}
var ultimo=0;
function ok(e){
  if((e.keyCode===10009||e.keyCode===27)&&e.type==='keydown'&&(agora.camera||agora.project)){e.preventDefault();return avisa('close')}
  if(e.keyCode===10009&&parent!==window)return parent.postMessage('voltar','*');
  if(e.type==='keydown'&&DIR[e.keyCode]){e.preventDefault();return seta(e.keyCode)}
  if(e.type==='keydown'&&e.keyCode!==13)return;
  if(A.state!=='running'){ultimo=Date.now();A.resume();return}
  if(e.repeat)return;if(Date.now()-ultimo>250&&clica()){ultimo=Date.now();return}
  if(Date.now()-ultimo<800)return;ultimo=Date.now();
  fetch('ok',{cache:'no-store',headers:{'X-Jarvis':'1'}}).then(function(r){if(!r.ok)throw 0;aviso('Pode falar, estou ouvindo pelo celular');setTimeout(function(){aviso('')},5000)}).catch(function(){aviso('O celular não respondeu')});
}
A.onstatechange=function(){som();if(A.state==='running'&&falta&&fila.length)comeca()};D.addEventListener('visibilitychange',som);D.addEventListener('click',ok);D.addEventListener('keydown',ok);setTimeout(som,1000);
function hora(){var d=new Date();el('hora').textContent=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);el('relogio').textContent=el('hora').textContent;el('dia').textContent=d.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'})}
hora();setInterval(hora,5000);
var c=el('nucleo').getContext('2d'),P=[],i;
for(i=0;i<560;i++){var y=1-2*(i+.5)/560,r=Math.sqrt(1-y*y),a=i*2.39996;P.push([Math.cos(a)*r,y,Math.sin(a)*r])}
// Seis tons do fundo para a frente: uma pintura para cada, e não uma para cada ponto.
var TONS=[0,1,2,3,4,5].map(function(n){var z=n/2.5-1;return 'rgb('+Math.round(70+z*60)+','+Math.round(165+z*45)+',255)'}),forca=.2,par=0,rodando=false;
function acorda(){if(!rodando&&!D.hidden&&(modo==='casa'||modo==='fala')){rodando=true;requestAnimationFrame(quadro)}}
D.addEventListener('visibilitychange',acorda);
function quadro(ms){
  if(D.hidden||modo!=='casa'&&modo!=='fala'){rodando=false;return}
  requestAnimationFrame(quadro);if(par^=1)return;
  var t=ms/1000,alvo={idle:.2,listening:.45,thinking:.7,speaking:1}[fase];forca+=(alvo-forca)*.07;
  c.setTransform(.75,0,0,.75,0,0);c.globalAlpha=1;c.clearRect(0,0,640,640);c.strokeStyle='rgba(31,94,255,.35)';c.lineWidth=6;c.setLineDash([2,14]);c.lineDashOffset=-t*8;c.beginPath();c.arc(320,320,300,0,7);c.stroke();
  var g=c.createRadialGradient(320,320,0,320,320,230);g.addColorStop(0,'rgba(31,94,255,'+(.28+forca*.3)+')');g.addColorStop(1,'rgba(31,94,255,0)');c.fillStyle=g;c.fillRect(0,0,640,640);
  var s=Math.sin(t*.4),k=Math.cos(t*.4),montes=[[],[],[],[],[],[]];
  for(var n=0;n<P.length;n++){var p=P[n],w=1+forca*.16*Math.sin(p[0]*4+t*(1.5+forca*3))*Math.cos(p[1]*3-t*1.2),x=(p[0]*k-p[2]*s)*w,z=(p[0]*s+p[2]*k)*w;montes[Math.max(0,Math.min(5,Math.round((z+1)*2.5)))].push(x,p[1]*w,.72+z*.28)}
  montes.forEach(function(l,n){c.fillStyle=TONS[n];c.globalAlpha=Math.min(1,.1+n*.14+forca*.2);c.beginPath();for(var j=0;j<l.length;j+=3){var q=l[j+2];c.rect(320+l[j]*185*q,320+l[j+1]*185*q,4*q,4*q)}c.fill()});
}
acorda();poe();cartao();vigia();pede();
</script></body></html>`;
