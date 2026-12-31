/**
 * A lousa: uma folha de 1600 por 900 que o celular e a TV mostram e mudam ao mesmo tempo.
 * O mesmo motor roda nos dois: a TV recebe esta função como texto (tvScreen.ts), então ela não pode usar nada de fora dela.
 */
export type Item = { id: string; c?: string; s?: number; x: number; y: number } & (
  | { t: 'traco'; p: number[] }
  | { t: 'texto'; v: string }
  | { t: 'widget'; k: 'relogio' | 'ceu' | 'musica' | 'jornal'; w: number }
  | { t: 'projeto'; a: string; n: string; w: number }
);
export type Op =
  | { o: 'todos'; itens: Item[] }
  | { o: 'poe'; i: Item }
  | { o: 'tira'; id: string }
  | { o: 'escreve'; id: string } // a TV não tem teclado: o celular escreve
  | { o: 'traz'; a: string } // um projeto escolhido na TV
  | { o: 'gira'; id: string; m: [number, number, number] };
export type BoardData = {
  song?: { state: string; title?: string; artist?: string; cover?: string };
  sky?: { now: string; words: string; day: string; city: string };
  news?: { title: string; from: string }[];
  projects?: { id: string; title: string }[];
};
export type BoardHost = {
  send: (op: Op) => void;
  /** Runs a project in the box, null: none. The phone has a locked window for one; the TV a locked frame for each. */
  live?: (id: string | null, box: DOMRect | null) => void;
  thumb?: (id: string) => string | undefined;
  write?: (id: string) => void;
};
export type Board = { apply: (op: Op) => void; data: (d: BoardData) => void; pointer: (kind: 'down' | 'move' | 'up', x: number, y: number, finger?: number) => void; busy: () => boolean; fit: () => void };

export function mountBoard(root: HTMLElement, host: BoardHost): Board {
  const W = 1600, H = 900, D = root.ownerDocument;
  const make = (tag: string, cls: string, into: HTMLElement) => { const e = D.createElement(tag); e.className = cls; into.appendChild(e); return e; };
  const PATHS: Record<string, string> = {
    mao: 'M8 11V5a1.5 1.5 0 013 0v5V4a1.5 1.5 0 013 0v6V5.5a1.5 1.5 0 013 0V11v-2a1.5 1.5 0 013 0v5a7 7 0 01-7 7h-1a7 7 0 01-5.6-2.8L4 14a1.6 1.6 0 012.5-2z',
    caneta: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', borracha: 'M4 15L14 5l6 6-9 9H8zM9 10l6 6', texto: 'M5 6V4h14v2M12 4v16M9 20h6',
    widget: 'M4 4h7v9H4zM13 4h7v5h-7zM13 12h7v8h-7zM4 16h7v4H4z', projeto: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
    volta: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3', limpa: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  };
  const NAMES: Record<string, string> = { mao: 'Mover', caneta: 'Desenhar', borracha: 'Apagar traços', texto: 'Texto', widget: 'Widgets', projeto: 'Projetos', volta: 'Desfazer', limpa: 'Limpar tudo' };
  const WIDGETS: Record<string, string> = { relogio: 'Relógio', ceu: 'Tempo', musica: 'Música', jornal: 'Notícias' };
  const COLORS = ['#ffffff', '#6fa0ff', '#1f5eff', '#4be08a', '#ffd84a', '#ff9a3c', '#ff4fa3', '#ff5a52'];
  const SIZES = [4, 9, 20];

  root.classList.add('lz');
  root.innerHTML = '';
  const bar = make('div', 'lz-bar', root), drawer = make('div', 'lz-drawer', root), area = make('div', 'lz-area', root);
  const sheet = make('div', 'lz-sheet', area), canvas = make('canvas', 'lz-ink', sheet) as HTMLCanvasElement, frame = make('div', 'lz-frame', sheet);
  frame.innerHTML = '<i data-h="tira">✕</i><i data-h="tamanho">⤡</i><i data-h="mover">✥</i>';
  canvas.width = W; canvas.height = H;
  const ink = canvas.getContext('2d')!;
  let items: Item[] = [], tool = 'mao', color = COLORS[0], size = SIZES[1], chosen = '', scale = 1, info: BoardData = {};
  const els: Record<string, HTMLElement> = {};
  const undo: Op[] = [];
  const find = (id: string) => items.filter((i) => i.id === id)[0];
  const num = (n: number) => Math.round(n * 10) / 10;

  const button = (into: HTMLElement, name: string, inside: string, label: string, cls = '') => {
    const b = make('button', cls, into) as HTMLButtonElement;
    b.type = 'button'; b.setAttribute('data-b', name); b.setAttribute('aria-label', label); b.innerHTML = inside;
    b.onclick = (e) => { if (!e.detail) press(name); }; // a keyboard; fingers and the pointer come through pointer()
    return b;
  };
  const svg = (name: string) => `<svg viewBox="0 0 24 24"><path d="${PATHS[name]}"/></svg>`;
  ['mao', 'caneta', 'borracha', 'texto', 'widget', 'projeto', 'volta', 'limpa'].forEach((n) => button(bar, n, svg(n), NAMES[n]));

  function showDrawer() {
    drawer.innerHTML = '';
    if (tool === 'caneta' || tool === 'texto') {
      COLORS.forEach((c) => { const b = button(drawer, 'cor:' + c, '', 'Cor', 'lz-color' + (c === color ? ' on' : '')); b.style.background = c; });
      SIZES.forEach((s, i) => button(drawer, 'traco:' + s, `<u style="width:${8 + i * 8}px;height:${8 + i * 8}px"></u>`, 'Grossura ' + (i + 1), s === size ? 'on' : ''));
    }
    if (tool === 'widget') Object.keys(WIDGETS).forEach((k) => { button(drawer, 'novo:' + k, '', WIDGETS[k], 'lz-word').textContent = WIDGETS[k]; });
    if (tool === 'projeto') {
      (info.projects || []).slice(0, 12).forEach((p) => { button(drawer, 'projeto:' + p.id, '', p.title, 'lz-word').textContent = p.title; });
      if (!(info.projects || []).length) make('p', '', drawer).textContent = 'Crie um projeto primeiro. Ele aparece aqui.';
    }
    drawer.style.display = drawer.childNodes.length ? 'flex' : 'none';
    for (let n = 0; n < bar.children.length; n++) bar.children[n].setAttribute('aria-pressed', String(bar.children[n].getAttribute('data-b') === tool));
  }
  function press(name: string) {
    const [what, value] = [name.split(':')[0], name.slice(name.indexOf(':') + 1)];
    if (what === 'volta') { const op = undo.pop(); if (op) (op.o === 'todos' ? op.itens.map((i): Op => ({ o: 'poe', i })) : [op]).forEach((o) => { apply(o); host.send(o); }); return; }
    if (what === 'limpa') { if (items.length) { remember({ o: 'todos', itens: items }); const op: Op = { o: 'todos', itens: [] }; apply(op); host.send(op); } return; }
    if (what === 'cor') { color = value; const i = find(chosen); if (i && i.t === 'texto') change({ ...i, c: color }); return showDrawer(); }
    if (what === 'traco') { size = Number(value); return showDrawer(); }
    if (what === 'novo') { const id = fresh(); add({ id, t: 'widget', k: value as 'relogio', x: 560, y: 300, w: 480 }); choose(id); return; }
    if (what === 'projeto' && value !== name) { tool = 'mao'; showDrawer(); host.send({ o: 'traz', a: value }); return; }
    tool = tool === name && name !== 'mao' ? 'mao' : name;
    choose('');
    showDrawer();
  }

  const fresh = () => 'i' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  function remember(op: Op) { undo.push(op); if (undo.length > 40) undo.shift(); }
  function add(i: Item) { remember({ o: 'tira', id: i.id }); change(i); }
  function change(i: Item) { apply({ o: 'poe', i }); host.send({ o: 'poe', i }); }
  function remove(id: string) { const i = find(id); if (!i) return; remember({ o: 'poe', i }); const op: Op = { o: 'tira', id }; apply(op); host.send(op); }

  function apply(op: Op) {
    if (op.o === 'todos') items = op.itens.slice();
    if (op.o === 'poe') { let had = false; items = items.map((i) => (i.id === op.i.id ? ((had = true), op.i) : i)); if (!had) items.push(op.i); if (op.i.t !== 'traco' || had) paintItem(op.i); if (op.i.t === 'traco') { if (had) repaint(); else stroke(op.i); } place(); return; }
    if (op.o === 'tira') items = items.filter((i) => i.id !== op.id);
    if (op.o === 'gira') { const f = els[op.id] && els[op.id].querySelector('iframe'); if (f && f.contentWindow) f.contentWindow.postMessage({ gira: op.m }, '*'); return; }
    Object.keys(els).forEach((id) => { if (!find(id)) { sheet.removeChild(els[id]); delete els[id]; } });
    if (!find(chosen)) choose('');
    items.forEach(paintItem);
    repaint();
    place();
  }

  function stroke(i: Item) {
    if (i.t !== 'traco' || i.p.length < 2) return;
    ink.strokeStyle = ink.fillStyle = i.c || '#fff'; ink.lineWidth = i.s || 9; ink.lineCap = ink.lineJoin = 'round';
    const p = i.p; ink.beginPath(); ink.moveTo(p[0] + i.x, p[1] + i.y);
    if (p.length === 2) ink.lineTo(p[0] + i.x + 0.1, p[1] + i.y);
    // Curves through the middle of each pair of points: a smooth hand.
    for (let n = 2; n < p.length - 2; n += 2) ink.quadraticCurveTo(p[n] + i.x, p[n + 1] + i.y, (p[n] + p[n + 2]) / 2 + i.x, (p[n + 1] + p[n + 3]) / 2 + i.y);
    if (p.length > 2) ink.lineTo(p[p.length - 2] + i.x, p[p.length - 1] + i.y);
    ink.stroke();
  }
  function repaint() { ink.clearRect(0, 0, W, H); items.forEach(stroke); }

  function paintItem(i: Item) {
    if (i.t === 'traco') return;
    let e = els[i.id];
    if (!e) { e = els[i.id] = make('div', 'lz-item lz-' + i.t, sheet); e.setAttribute('data-i', i.id); }
    e.style.transform = `translate(${i.x}px,${i.y}px)`;
    if (i.t === 'texto') { e.textContent = i.v || 'Escreva no celular'; e.style.color = i.c || '#fff'; e.style.fontSize = (i.s || 54) + 'px'; }
    if (i.t === 'widget') { e.style.width = i.w + 'px'; e.style.fontSize = i.w / 16 + 'px'; fill(e, i.k); }
    if (i.t === 'projeto') {
      e.style.width = e.style.height = i.w + 'px';
      if (e.getAttribute('data-a') === i.a) return;
      e.setAttribute('data-a', i.a);
      e.innerHTML = '';
      const t = host.thumb && host.thumb(i.a);
      if (host.live) { if (t) (make('img', '', e) as HTMLImageElement).src = t; else make('b', '', e).textContent = i.n; }
      else { const f = make('iframe', '', e) as HTMLIFrameElement; f.setAttribute('sandbox', 'allow-scripts'); f.tabIndex = -1; f.title = i.n; f.src = 'h?n=' + i.a; }
    }
  }
  function fill(e: HTMLElement, kind: string) {
    const put = (rows: [string, string][], pic?: string) => {
      const now = JSON.stringify([rows, pic ? pic.length : 0]);
      if (e.getAttribute('data-now') === now) return;
      e.setAttribute('data-now', now); e.innerHTML = '';
      if (pic && pic.indexOf('data:image/') === 0) (make('img', '', e) as HTMLImageElement).src = pic;
      rows.forEach((r) => { make(r[0], '', e).textContent = r[1]; });
    };
    if (kind === 'relogio') { const d = new Date(); put([['h2', ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2)], ['p', d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })]]); }
    if (kind === 'ceu') put(info.sky ? [['h2', info.sky.now], ['b', info.sky.words], ['p', info.sky.day + ', ' + info.sky.city]] : [['b', 'Tempo'], ['p', 'Escolha a cidade em Funções, no celular']]);
    if (kind === 'musica') { const s = info.song && info.song.state === 'ready' ? info.song : null; put(s ? [['b', s.title || 'Sem título'], ['p', s.artist || '']] : [['b', 'Nada tocando']], s ? s.cover : undefined); }
    if (kind === 'jornal') put((info.news || []).slice(0, 3).map((n) => ['p', n.title] as [string, string]).concat((info.news || []).length ? [] : [['p', 'Buscando as notícias']]));
  }
  setInterval(() => { if (root.isConnected) items.forEach((i) => { if (i.t === 'widget' && i.k === 'relogio' && els[i.id]) fill(els[i.id], 'relogio'); }); }, 5000);

  function box(i: Item): [number, number, number, number] {
    if (i.t === 'traco') { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let n = 0; n < i.p.length; n += 2) { a = Math.min(a, i.p[n]); c = Math.max(c, i.p[n]); b = Math.min(b, i.p[n + 1]); d = Math.max(d, i.p[n + 1]); } return [i.x + a, i.y + b, c - a, d - b]; }
    return [i.x, i.y, els[i.id].offsetWidth, els[i.id].offsetHeight];
  }
  /** The frame around what is chosen, and the running window over a project. */
  function place() {
    const i = find(chosen);
    frame.style.display = i ? 'block' : 'none';
    let on: string | null = null;
    if (i) {
      const b = box(i), pad = i.t === 'projeto' ? 30 : 12;
      frame.style.transform = `translate(${b[0] - pad}px,${b[1] - pad}px)`; frame.style.width = b[2] + pad * 2 + 'px'; frame.style.height = b[3] + pad * 2 + 'px';
      (frame.children[1] as HTMLElement).style.display = i.t === 'traco' ? 'none' : 'grid';
      (frame.children[2] as HTMLElement).style.display = i.t === 'projeto' ? 'grid' : 'none';
      if (i.t === 'projeto') on = i.a;
    }
    if (host.live) host.live(on, on ? els[chosen].getBoundingClientRect() : null);
  }
  function choose(id: string) { chosen = id; place(); }
  function fit() {
    const w = area.clientWidth, h = area.clientHeight;
    scale = Math.min(w / W, h / H);
    sheet.style.transform = `translate(${(w - W * scale) / 2}px,${(h - H * scale) / 2}px) scale(${scale})`;
    sheet.style.setProperty('--u', String(1 / scale));
    place();
  }

  type Hold = { x: number; y: number; far: boolean; do: 'move' | 'size' | 'draw' | 'erase' | 'turn' | 'none'; item?: Item; last?: [number, number]; at: number };
  let hold: Hold | null = null, gap = 0;
  const fingers: Record<number, [number, number]> = {};
  const at = (x: number, y: number): [number, number] => { const r = sheet.getBoundingClientRect(); return [(x - r.left) / scale, (y - r.top) / scale]; };
  function near(x: number, y: number, far: number): Item | undefined {
    for (let n = items.length - 1; n >= 0; n--) { const i = items[n]; if (i.t !== 'traco') continue; for (let k = 0; k < i.p.length; k += 2) if (Math.abs(i.p[k] + i.x - x) < far && Math.abs(i.p[k + 1] + i.y - y) < far) return i; }
  }
  function erase(x: number, y: number) { const i = near(x, y, 26); if (i) remove(i.id); }

  function pointer(kind: 'down' | 'move' | 'up', cx: number, cy: number, finger = 0) {
    const p = at(cx, cy);
    if (kind === 'down') {
      fingers[finger] = [cx, cy]; gap = 0;
      if (Object.keys(fingers).length > 1) return;
      const over = D.elementFromPoint(cx, cy) as HTMLElement | null, b = over && over.closest('[data-b]');
      hold = { x: p[0], y: p[1], far: false, do: 'none', at: 0 };
      if (b) return press(b.getAttribute('data-b')!);
      if (!over || !root.contains(over)) return;
      const grip = over.getAttribute('data-h'), i = find(chosen);
      if (grip === 'tira' && i) return remove(i.id);
      if (grip === 'tamanho' && i) { hold.do = 'size'; hold.item = i; return; }
      if (grip === 'mover' && i) { hold.do = 'move'; hold.item = i; return; }
      if (tool === 'caneta') { const s: Item = { id: fresh(), t: 'traco', x: 0, y: 0, p: [num(p[0]), num(p[1])], c: color, s: size }; add(s); hold.do = 'draw'; hold.item = s; return; }
      if (tool === 'borracha') { hold.do = 'erase'; return erase(p[0], p[1]); }
      const e = over.closest('[data-i]');
      const hit = (e && find(e.getAttribute('data-i')!)) || near(p[0], p[1], 22);
      if (tool === 'texto') {
        if (hit && hit.t === 'texto') { choose(hit.id); return write(hit.id); }
        const id = fresh(); add({ id, t: 'texto', v: '', x: num(p[0]), y: num(p[1] - 30), c: color, s: size * 6 }); tool = 'mao'; showDrawer(); choose(id); return write(id);
      }
      if (!hit) return choose('');
      // A project already chosen turns under the finger; the handle on its corner moves it.
      hold.do = hit.t === 'projeto' && hit.id === chosen ? 'turn' : 'move';
      hold.item = hit; hold.last = [cx, cy];
      choose(hit.id);
      return;
    }
    if (kind === 'move') {
      if (fingers[finger]) fingers[finger] = [cx, cy];
      const k = Object.keys(fingers), i = find(chosen);
      if (k.length === 2 && i) {
        const a = fingers[Number(k[0])], b = fingers[Number(k[1])], d = Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
        if (gap && d) { if (i.t === 'projeto') host.send({ o: 'gira', id: i.id, m: [0, 0, num((d / gap) * 1000) / 1000] }); else resize(i, d / gap); }
        gap = d; hold = null; return;
      }
      if (!hold) return;
      if (!hold.far && Math.abs(p[0] - hold.x) + Math.abs(p[1] - hold.y) < 6) return;
      hold.far = true;
      if (hold.do === 'erase') return erase(p[0], p[1]);
      const o = hold.item;
      if (!o) return;
      if (hold.do === 'draw' && o.t === 'traco') {
        if (o.p.length > 360) { const s: Item = { ...o, id: fresh(), p: o.p.slice(-2) }; flush(); add(s); hold.item = s; return; } // a long line goes in pieces
        o.p = o.p.concat([num(p[0]), num(p[1])]);
        items = items.map((x) => (x.id === o.id ? o : x)); stroke({ ...o, p: o.p.slice(-6) }); flush(110);
      }
      if (hold.do === 'move') { const m = { ...o, x: num(o.x + p[0] - hold.x), y: num(o.y + p[1] - hold.y) }; apply({ o: 'poe', i: m }); flush(45, m); }
      if (hold.do === 'size') resize({ ...o }, Math.max(0.2, (p[0] - o.x) / Math.max(40, hold.x - o.x)), 45);
      if (hold.do === 'turn' && hold.last) { const op: Op = { o: 'gira', id: o.id, m: [cx - hold.last[0], cy - hold.last[1], 1] }; hold.last = [cx, cy]; apply(op); host.send(op); }
      return;
    }
    delete fingers[finger]; gap = 0;
    if (hold && hold.far && (hold.do === 'move' || hold.do === 'size') && hold.item) { remember({ o: 'poe', i: hold.item }); const now = find(hold.item.id); if (now) host.send({ o: 'poe', i: now }); }
    if (hold && hold.do === 'draw') { flush(); repaint(); }
    hold = null;
  }
  /** Tells the other screen, at most every [ms]. */
  function flush(ms = 0, i?: Item) { const o = i || (hold && hold.item); if (!hold || !o || Date.now() - hold.at < ms) return; hold.at = Date.now(); host.send({ o: 'poe', i: o }); }
  function resize(i: Item, by: number, ms = 45) {
    if (i.t === 'traco') return;
    const m: Item = i.t === 'texto' ? { ...i, s: num(Math.max(18, Math.min(240, (i.s || 54) * by))) } : { ...i, w: num(Math.max(160, Math.min(1500, i.w * by))) };
    apply({ o: 'poe', i: m });
    if (hold) flush(ms, m); else host.send({ o: 'poe', i: m });
  }
  function write(id: string) { if (host.write) host.write(id); else host.send({ o: 'escreve', id }); }

  showDrawer();
  fit();
  return { apply, pointer, fit, busy: () => !!hold && hold.do !== 'none', data: (d) => { info = { ...info, ...d }; items.forEach((i) => { if (i.t === 'widget' && els[i.id]) fill(els[i.id], i.k); }); if (tool === 'projeto') showDrawer(); } };
}

/** Sends one op at a time, so an older one never lands after a newer one. While it waits, only the newest of each item stays. */
export function inOrder(deliver: (op: Op) => Promise<unknown>): (op: Op) => void {
  const line: Op[] = [];
  let busy = false;
  const go = () => {
    if (busy || !line.length) return;
    busy = true;
    const next = () => { busy = false; go(); };
    deliver(line.shift()!).then(next, next);
  };
  return (op) => {
    for (let n = 0; n < line.length; n++) {
      const w = line[n];
      if (op.o === 'poe' && w.o === 'poe' && w.i.id === op.i.id) { line[n] = op; return; }
      if (op.o === 'gira' && w.o === 'gira' && w.id === op.id) { line[n] = { o: 'gira', id: op.id, m: [w.m[0] + op.m[0], w.m[1] + op.m[1], w.m[2] * op.m[2]] }; return; }
    }
    line.push(op);
    go();
  };
}

export const BOARD_CSS = `
.lz{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;overflow:hidden;background:#04060f;touch-action:none;user-select:none;-webkit-user-select:none}
.lz button{flex:none;display:grid;place-items:center;border:0;padding:0;color:#dfe8ff;background:transparent;font:500 1em "Geist Variable",Roboto,"Samsung One",sans-serif}
.lz-bar{flex:none;z-index:4;width:var(--bar,56px);display:flex;flex-direction:column;justify-content:center;gap:2px;padding:4px;background:#0a1026;border-right:1px solid rgba(255,255,255,.13);overflow:hidden}
.lz-bar button{width:100%;height:calc((100% - 22px)/8);max-height:var(--bar,56px);border-radius:14px;transition:background .18s}
.lz-bar svg{width:52%;height:52%;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.lz button[aria-pressed=true]{background:#1f5eff;color:#fff}.lz button.sobre{outline:3px solid #fff}
.lz-drawer{position:absolute;z-index:4;left:calc(var(--bar,56px) + 10px);top:50%;transform:translateY(-50%);max-height:94%;flex-direction:column;flex-wrap:wrap;gap:6px;padding:8px;border-radius:20px;background:#0a1026;border:1px solid rgba(255,255,255,.13)}
.lz-drawer button{min-width:calc(var(--bar,56px)*.72);height:calc(var(--bar,56px)*.72);border-radius:14px}.lz-drawer p{margin:6px 10px;color:#b3bbdd}
.lz-drawer .lz-color{border-radius:50%;width:calc(var(--bar,56px)*.6);min-width:0;height:calc(var(--bar,56px)*.6);margin:0 auto;border:3px solid #0a1026}.lz-drawer .lz-color.on{box-shadow:0 0 0 3px #fff}
.lz-drawer .on{background:rgba(255,255,255,.18)}.lz-drawer u{display:block;border-radius:50%;background:currentColor}.lz-drawer .lz-word{padding:0 16px;max-width:15em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block;line-height:calc(var(--bar,56px)*.72);text-align:left}
.lz-area{position:relative;flex:1;min-width:0;overflow:hidden}
.lz-sheet{position:absolute;left:0;top:0;width:1600px;height:900px;transform-origin:0 0;background:#070b1c;background-image:radial-gradient(rgba(111,160,255,.2) 2px,transparent 2px);background-size:50px 50px;overflow:hidden}
.lz-ink{position:absolute;left:0;top:0;z-index:2;width:1600px!important;height:900px!important;max-width:none!important;pointer-events:none}
.lz-item{position:absolute;left:0;top:0;will-change:transform}
.lz-texto{font-weight:500;line-height:1.2;white-space:pre-wrap;max-width:1200px;font-family:"Geist Variable",Roboto,"Samsung One",sans-serif}
.lz-widget{padding:1.2em;border-radius:1.4em;background:#0f1c4a;border:1px solid rgba(255,255,255,.16);color:#f0f3ff;line-height:1.35;overflow:hidden}.lz-widget h2{margin:0;font-size:4.6em;font-weight:300;line-height:1.05}.lz-widget p{margin:.3em 0 0;color:#b3bbdd}.lz-widget b{font-size:1.25em;font-weight:500}.lz-widget img{float:left;width:5em;height:5em;margin-right:1em;border-radius:.8em;object-fit:cover}
.lz-projeto{border-radius:28px;overflow:hidden;background:#020a14;display:grid;place-items:center;color:#9cd0ff;font-size:36px;text-align:center}.lz-projeto iframe,.lz-projeto img{width:100%;height:100%;border:0;object-fit:cover;pointer-events:none}
.lz-frame{display:none;position:absolute;left:0;top:0;z-index:3;border:calc(2px*var(--u,1)) dashed #6fa0ff;border-radius:28px;pointer-events:none}
.lz-frame i{pointer-events:auto;position:absolute;right:calc(-18px*var(--u,1));display:grid;place-items:center;width:calc(36px*var(--u,1));height:calc(36px*var(--u,1));border-radius:50%;background:#1f5eff;color:#fff;font:600 calc(17px*var(--u,1)) sans-serif}.lz-frame i:first-child{top:calc(-18px*var(--u,1));background:#c22f4c}.lz-frame i:nth-child(2){bottom:calc(-18px*var(--u,1))}.lz-frame i:last-child{top:calc(-18px*var(--u,1));right:auto;left:calc(-18px*var(--u,1))}
`;

const KEY = 'ultron.phone.board';
export const readBoard = (): Item[] => JSON.parse(localStorage.getItem(KEY) || '[]') as Item[];
/** What an op leaves on the board, kept on the phone. */
export function keepBoard(op: Op): Item[] {
  let all = readBoard();
  if (op.o === 'todos') all = op.itens;
  else if (op.o === 'poe') all = all.some((i) => i.id === op.i.id) ? all.map((i) => (i.id === op.i.id ? op.i : i)) : [...all, op.i];
  else if (op.o === 'tira') all = all.filter((i) => i.id !== op.id);
  else return all;
  localStorage.setItem(KEY, JSON.stringify(all));
  return all;
}

const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5;
const word = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
function item(i: Item | undefined): i is Item {
  if (!i || !word(i.id, 20) || !/^i\w+$/.test(i.id) || !n(i.x) || !n(i.y) || (i.s !== undefined && !n(i.s)) || (i.c !== undefined && !/^#[0-9a-f]{6}$/.test(String(i.c)))) return false;
  if (i.t === 'traco') return Array.isArray(i.p) && i.p.length <= 400 && i.p.every(n);
  if (i.t === 'texto') return word(i.v, 2000);
  if (i.t === 'widget') return ['relogio', 'ceu', 'musica', 'jornal'].includes(i.k) && n(i.w);
  return i.t === 'projeto' && /^a\d{1,16}$/.test(i.a) && word(i.n, 80) && n(i.w);
}
/** What came from the TV, only when it is really something the board can do. */
export function checkOp(op: Op): Op | null {
  if (op.o === 'poe') return item(op.i) ? op : null;
  if (op.o === 'todos') return Array.isArray(op.itens) && op.itens.every(item) ? op : null;
  if (op.o === 'tira' || op.o === 'escreve') return word(op.id, 20) ? op : null;
  if (op.o === 'traz') return /^a\d{1,16}$/.test(op.a) ? op : null;
  return op.o === 'gira' && word(op.id, 20) && Array.isArray(op.m) && op.m.length === 3 && op.m.every(n) ? op : null;
}
