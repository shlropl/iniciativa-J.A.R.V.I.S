/**
 * The hologram engine every page of the Ateliê gets: the AI only says the shape, this turns, lights and labels it.
 * Holo(title, h => { h.box(...); h.label('Pistão', [0,1,0]) }). Coordinates go from about -1 to 1, y is up.
 */
export const HOLO = String.raw`
function Holo(title,build){
  var segs=[],dots=[],tags=[],nets=[],B='#59c8ff',P=Math.PI*2;
  var at=function(c){return c||[0,0,0]};
  var h={
    line:function(p,color,w){for(var i=1;i<p.length;i++)segs.push([p[i-1],p[i],color||B,w||1]);return h},
    ring:function(r,c,color,axis){c=at(c);var p=[];for(var i=0;i<=48;i++){var a=i/48*P,u=Math.cos(a)*r,v=Math.sin(a)*r;p.push(axis==='x'?[c[0],c[1]+u,c[2]+v]:axis==='z'?[c[0]+u,c[1]+v,c[2]]:[c[0]+u,c[1],c[2]+v])}return h.line(p,color)},
    box:function(w,t,d,c,color){c=at(c);var q=[];for(var i=0;i<8;i++)q.push([c[0]+(i&1?w:-w)/2,c[1]+(i&2?t:-t)/2,c[2]+(i&4?d:-d)/2]);[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]].forEach(function(e){h.line([q[e[0]],q[e[1]]],color)});return h},
    lathe:function(prof,c,color){c=at(c);for(var i=0;i<16;i++){var a=i/16*P;h.line(prof.map(function(p){return[c[0]+Math.cos(a)*p[0],c[1]+p[1],c[2]+Math.sin(a)*p[0]]}),color)}prof.forEach(function(p){if(p[0]>0)h.ring(p[0],[c[0],c[1]+p[1],c[2]],color)});return h},
    sphere:function(r,c,color){var p=[];for(var i=0;i<=12;i++){var a=(i/12-.5)*Math.PI;p.push([Math.max(0,Math.cos(a)*r),Math.sin(a)*r])}return h.lathe(p,c,color)},
    dots:function(p,color){p.forEach(function(q){dots.push([q,color||'#b9ebff'])});return h},
    mesh:function(p,f,color){nets.push([p,f,color||B]);return h},
    label:function(text,p){tags.push([String(text),p]);return h}
  };
  build(h);
  document.title=title;document.body.style.cssText='margin:0;overflow:hidden;background:#020a14;touch-action:none';
  var c=document.createElement('canvas');c.style.cssText='position:fixed;inset:0;width:100vw;height:100vh';c.setAttribute('role','img');c.setAttribute('aria-label','Holograma: '+title);document.body.appendChild(c);
  var g=c.getContext('2d'),ry=.5,rx=.35,zoom=1,touched=0,fingers={},gap=0,still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  c.onpointerdown=function(e){fingers[e.pointerId]=[e.clientX,e.clientY];gap=0};
  c.onpointermove=function(e){var f=fingers[e.pointerId];if(!f)return;touched=Date.now();var k=Object.keys(fingers);
    if(k.length===1){ry+=(e.clientX-f[0])*.009;rx=Math.max(-1.4,Math.min(1.4,rx+(e.clientY-f[1])*.009))}
    fingers[e.pointerId]=[e.clientX,e.clientY];
    if(k.length===2){var a=fingers[k[0]],b=fingers[k[1]],n=Math.hypot(a[0]-b[0],a[1]-b[1]);if(gap)zoom=Math.max(.4,Math.min(4,zoom*n/gap));gap=n}};
  c.onpointerup=c.onpointercancel=function(e){delete fingers[e.pointerId];gap=0};
  c.onwheel=function(e){zoom=Math.max(.4,Math.min(4,zoom*(e.deltaY>0?.92:1.08)))};
  // The other screen turns this one: the finger's way in pixels, and the zoom.
  addEventListener('message',function(e){var m=e.data&&e.data.gira;if(!m)return;touched=Date.now();ry+=m[0]*.009;rx=Math.max(-1.4,Math.min(1.4,rx+m[1]*.009));zoom=Math.max(.4,Math.min(4,zoom*m[2]))});
  function draw(){
    var s=Math.min(devicePixelRatio||1,2),W=innerWidth,H=innerHeight;if(c.width!==Math.round(W*s)||c.height!==Math.round(H*s)){c.width=Math.round(W*s);c.height=Math.round(H*s)}
    g.setTransform(s,0,0,s,0,0);g.globalCompositeOperation='source-over';g.globalAlpha=1;g.fillStyle='#020a14';g.fillRect(0,0,W,H);
    if(!still&&Date.now()-touched>1500)ry+=.005;
    var small=H<420,R=Math.min(W,H)*(small?.31:.34)*zoom,cx=W/2,cy=H*(small?.44:.48),sy=Math.sin(ry),cy2=Math.cos(ry),sx=Math.sin(rx),cx2=Math.cos(rx);
    var pr=function(p){var x=p[0]*cy2+p[2]*sy,z=p[2]*cy2-p[0]*sy,y=p[1]*cx2-z*sx;z=z*cx2+p[1]*sx;var k=4/(4-z);return[cx+x*k*R,cy-y*k*R,z]};
    var glow=g.createRadialGradient(cx,cy,0,cx,cy,R*1.9);glow.addColorStop(0,'rgba(43,134,184,.30)');glow.addColorStop(1,'rgba(2,10,20,0)');g.fillStyle=glow;g.fillRect(0,0,W,H);
    g.globalCompositeOperation='lighter';
    var all=segs.map(function(q){return[pr(q[0]),pr(q[1]),q[2],q[3]]});
    [1,1.12,1.3].forEach(function(r,n){var last;for(var i=0;i<=72;i++){var a=i/72*P,b=pr([Math.cos(a)*r,-1.12,Math.sin(a)*r]);if(last&&(n!==1||i%2))all.push([last,b,n===2?'#2b86b8':B,n?1:2]);last=b}});
    var groups={};all.forEach(function(q){var z=(q[0][2]+q[1][2])/2,d=Math.max(0,Math.min(4,Math.round((z+1.2)*1.7))),k=q[2]+'|'+q[3]+'|'+d;(groups[k]=groups[k]||[]).push(q)});
    Object.keys(groups).forEach(function(k){var o=k.split('|'),d=+o[2];g.beginPath();groups[k].forEach(function(q){g.moveTo(q[0][0],q[0][1]);g.lineTo(q[1][0],q[1][1])});g.strokeStyle=o[0];g.globalAlpha=.05+d*.035;g.lineWidth=+o[1]*5;g.stroke();g.globalAlpha=.22+d*.19;g.lineWidth=+o[1]*1.1;g.stroke()});
    dots.forEach(function(q){var p=pr(q[0]);g.globalAlpha=Math.max(.2,Math.min(1,.6+p[2]*.4));g.fillStyle=q[1];g.beginPath();g.arc(p[0],p[1],1.8,0,P);g.fill()});
    // Triangles, the far ones first. Those turned away are left out: you look into a room through its near walls.
    nets.forEach(function(n){var q=[],p=n[0],f=n[1],bands=[[],[],[],[],[],[]],i;for(i=0;i<p.length;i+=3)q.push(pr([p[i],p[i+1],p[i+2]]));
      for(i=0;i<f.length;i+=3){var a=q[f[i]],b=q[f[i+1]],e=q[f[i+2]];if((b[0]-a[0])*(e[1]-a[1])-(b[1]-a[1])*(e[0]-a[0])<0)bands[Math.max(0,Math.min(5,Math.floor(((a[2]+b[2]+e[2])/3+1.2)*2.5)))].push(a,b,e)}
      g.lineJoin='round';bands.forEach(function(l,d){if(!l.length)return;g.beginPath();for(var i=0;i<l.length;i+=3){g.moveTo(l[i][0],l[i][1]);g.lineTo(l[i+1][0],l[i+1][1]);g.lineTo(l[i+2][0],l[i+2][1]);g.closePath()}
        g.fillStyle=n[2];g.globalAlpha=.07+d*.02;g.fill();g.strokeStyle=n[2];g.lineWidth=1;g.globalAlpha=.3+d*.12;g.stroke()})});
    g.globalCompositeOperation='source-over';g.globalAlpha=1;g.font='500 14px system-ui,sans-serif';g.textBaseline='middle';
    var sides=[[],[]];tags.forEach(function(q){var p=pr(q[1]);sides[p[0]<cx?0:1].push([q[0],p])});
    sides.forEach(function(l,right){l.sort(function(a,b){return a[1][1]-b[1][1]});var y=0;l.forEach(function(q){y=Math.max(y+30,Math.min(H-40,q[1][1]-24));var w=g.measureText(q[0]).width+20,x=right?W-14-w:14,e=right?x:x+w;
      g.strokeStyle='#2b86b8';g.lineWidth=1;g.beginPath();g.moveTo(q[1][0],q[1][1]);g.lineTo(e,y);g.stroke();g.fillStyle='#b9ebff';g.beginPath();g.arc(q[1][0],q[1][1],3,0,P);g.fill();
      g.fillStyle='rgba(5,30,50,.88)';g.fillRect(x,y-13,w,26);g.strokeStyle='#59c8ff';g.strokeRect(x,y-13,w,26);g.fillStyle='#e6f6ff';g.fillText(q[0],x+10,y)})});
    if(!small){g.textAlign='center';g.fillStyle='#e6f6ff';g.font='300 24px system-ui,sans-serif';g.fillText(title,cx,44,W-32);g.textAlign='left'}
    requestAnimationFrame(draw)}
  draw();
}`;

/** What the AI is told about it, with an example it can follow. */
export const HOLO_RULES = `You design 3D holograms. Answer with one complete HTML page and nothing else: a <script> that calls Holo once. Holo is already loaded: never define it, and add no other library, style or markup.
Holo('Título', h => { ... }) draws a glowing blue wireframe the user turns with a finger. Coordinates run from -1 to 1, y is up. Points are [x,y,z].
h.line([points], color?, width?) - a path. h.ring(radius, center, color?, axis?) - axis 'x', 'y' (default) or 'z'. h.box(width, height, depth, center, color?). h.sphere(radius, center, color?). h.lathe([[radius,y], ...], center, color?) - a turned shape: bottles, wheels, columns, limbs, helmets. h.dots([points], color?). h.label('nome', point).
Build a recognizable, detailed model: 15 to 60 parts with the right proportions, using loops for repeated parts, and the inner structure too. For a place or city, make a table map: streets as lines and buildings as boxes near y=-0.9, the landmark tall in the middle, pins in #ff4fa3. For the world or data, make a globe with orbits. For a machine, spread the parts a little apart, as in an exploded view. For a character or armor, use lathes and boxes for head, chest, arms and legs. Default blue; #ff9a3c or #ff4fa3 only on one or two important parts, or the colors the user asks for. Add 3 to 6 short labels in Brazilian Portuguese that name real parts. Never invent measurements.
Example: <!DOCTYPE html><html><body><script>Holo('Foguete', h => { h.lathe([[0,1],[.18,.7],[.22,.3],[.22,-.6],[.3,-.8]]); for (let i=0;i<4;i++){const a=i*Math.PI/2,c=Math.cos(a),s=Math.sin(a);h.line([[c*.22,-.3,s*.22],[c*.5,-.85,s*.5],[c*.22,-.7,s*.22]],'#ff9a3c')} h.label('Ogiva',[0,1,0]); h.label('Aleta',[.5,-.85,0]); })</script></body></html>`;
