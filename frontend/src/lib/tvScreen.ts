/** A tela do Jarvis para o navegador da própria TV (TvScreen.kt a entrega). Mostra e fala; a TV só conta se o som dela funciona e que você apertou OK. */
export type OnTv = { phase: 'idle' | 'listening' | 'thinking' | 'speaking'; text: string; picture?: string; title?: string };

export const TV_PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Jarvis</title><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'">
<style>
*{box-sizing:border-box}html{background:#020105}html,body{margin:0;height:100%;overflow:hidden;color:#f0f3ff;font-family:Roboto,"Samsung One",sans-serif;cursor:none}
body::after{content:"";position:fixed;z-index:-1;left:20vw;right:-20vw;bottom:-70vh;height:110vh;border-radius:50%;background:radial-gradient(closest-side,rgba(47,155,255,.5),transparent)}
header{position:fixed;top:4vh;left:4vw;right:4vw;display:flex;justify-content:space-between;font-size:3vh;letter-spacing:.26em}
#hora{letter-spacing:0;color:#a9aecd}
main{height:100%;display:grid;grid-template-columns:40% 1fr;align-items:center;padding:10vh 4vw 5vh}
canvas{justify-self:center;width:70vh;height:70vh;max-width:36vw;object-fit:contain}
#fase{font-size:3.6vh;color:#9cd0ff;margin:0 0 2.5vh}
#texto{margin:0;font-weight:300;line-height:1.18;letter-spacing:-.01em;overflow:hidden;max-height:70vh;overflow-wrap:anywhere}
.g{font-size:10.5vh}.m{font-size:7vh}.p{font-size:4.8vh;line-height:1.35!important}
#desenho{display:none;max-width:100%;max-height:74vh;border-radius:3vh}
.arte #desenho{display:block}.arte #texto{display:none}
.longe main{opacity:.35}
#som{display:none;position:fixed;left:50%;bottom:5vh;transform:translateX(-50%);padding:2.2vh 4vh;border-radius:9vh;background:#2f9bff;color:#020105;font-size:3.8vh;font-weight:500;white-space:nowrap}
</style></head><body><header><b>JARVIS</b><span id="hora"></span></header>
<main><canvas id="nucleo" width="640" height="640"></canvas><section><p id="fase"></p><p id="texto"></p><img id="desenho" alt=""></section></main><div id="som"></div>
<script>
var D=document,el=function(i){return D.getElementById(i)},fase='idle',v=0,falhas=0,antes='',voz=0,fala=null,A=new (window.AudioContext||window.webkitAudioContext)();
var NOME={idle:'Pronto',listening:'Ouvindo',thinking:'Pensando',speaking:'Falando'};
function mostra(s){
  fase=NOME[s.phase]?s.phase:'idle';
  var arte=typeof s.picture==='string'&&s.picture.indexOf('data:image/svg+xml')===0;
  el('fase').textContent=arte?(s.title||''):NOME[fase];
  var t=String(s.text||'');el('texto').textContent=t;el('texto').className=t.length<70?'g':t.length<190?'m':'p';
  D.body.className=arte?'arte':'';if(arte)el('desenho').src=s.picture;
}
var nasc=0;
function pede(){
  fetch(estado(),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){falhas=0;D.body.classList.remove('longe');if(nasc&&nasc!==j.nasc)return location.reload();nasc=j.nasc;v=j.v;var n=JSON.stringify(j.now);if(n!==antes){antes=n;mostra(j.now)}if(j.voz!==voz){cala();voz=j.voz;if(voz)diz(voz)}pede()},
  function(){if(++falhas>2){D.body.classList.add('longe');el('fase').textContent='Sem contato com o celular'}setTimeout(pede,1500)});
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
  if(e.keyCode===10009&&parent!==window)return parent.postMessage('voltar','*');
  if(e.type==='keydown'&&e.keyCode!==13)return;
  if(A.state!=='running'){ultimo=Date.now();A.resume();return}
  if(Date.now()-ultimo<800)return;ultimo=Date.now();
  fetch('ok',{cache:'no-store',headers:{'X-Jarvis':'1'}}).then(function(r){if(!r.ok)throw 0;aviso('Pode falar, estou ouvindo pelo celular');setTimeout(function(){aviso('')},5000)}).catch(function(){aviso('O celular não respondeu')});
}
A.onstatechange=som;D.addEventListener('visibilitychange',som);D.addEventListener('click',ok);D.addEventListener('keydown',ok);setTimeout(som,1000);
function hora(){var d=new Date();el('hora').textContent=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)}
hora();setInterval(hora,5000);
var c=el('nucleo').getContext('2d'),P=[],i;
for(i=0;i<900;i++){var y=1-2*(i+.5)/900,r=Math.sqrt(1-y*y),a=i*2.39996;P.push([Math.cos(a)*r,y,Math.sin(a)*r])}
var forca=.2;
function quadro(ms){
  var t=ms/1000,alvo={idle:.2,listening:.45,thinking:.7,speaking:1}[fase];forca+=(alvo-forca)*.05;
  c.clearRect(0,0,640,640);c.strokeStyle='rgba(47,155,255,.35)';c.lineWidth=6;c.setLineDash([2,14]);c.lineDashOffset=-t*8;c.beginPath();c.arc(320,320,300,0,7);c.stroke();
  var g=c.createRadialGradient(320,320,0,320,320,230);g.addColorStop(0,'rgba(47,155,255,'+(.28+forca*.3)+')');g.addColorStop(1,'rgba(47,155,255,0)');c.fillStyle=g;c.fillRect(0,0,640,640);
  var s=Math.sin(t*.4),k=Math.cos(t*.4);
  for(var n=0;n<P.length;n++){var p=P[n],w=1+forca*.16*Math.sin(p[0]*4+t*(1.5+forca*3))*Math.cos(p[1]*3-t*1.2),x=(p[0]*k-p[2]*s)*w,z=(p[0]*s+p[2]*k)*w,q=.72+z*.28;
    c.fillStyle='rgba('+Math.round(70+z*60)+','+Math.round(165+z*45)+',255,'+(.35+z*.35+forca*.2)+')';c.fillRect(320+x*185*q,320+p[1]*w*185*q,3.4*q,3.4*q)}
  requestAnimationFrame(quadro);
}
requestAnimationFrame(quadro);pede();
</script></body></html>`;
