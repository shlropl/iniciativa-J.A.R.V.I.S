import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Check, X } from 'lucide-react';
import { BOARD_CSS, checkOp, inOrder, keepBoard, mountBoard, readBoard, type Board, type BoardData, type Item, type Op } from '../lib/board';
import { errorText } from '../lib/brain';
import { pageOf, peek, readThumbs, unpeek, type Creation } from '../lib/studio';
import { point } from './TvRemote';

/** Gives the TV a project's page, which it runs in a locked frame. */
export const fileOnTv = (c: Creation): Promise<unknown> => invoke('plugin:ultroncommand|tvfile', { id: c.id, title: c.title, html: pageOf(c) });

/** The board itself: kept on this phone, and the same on the TV while it shows it. */
export function useBoard({ onTv, studio, failed }: { onTv: boolean; studio: Creation[]; failed: (why: string) => void }) {
  const [writing, setWriting] = useState(''); // the text you are writing
  const here = useRef<Board | null>(null); // the board open on this phone
  const now = useRef({ onTv, studio, failed });
  now.current = { onTv, studio, failed };
  const filed = useRef(new Set<string>());
  const send = useMemo(
    () =>
      inOrder(async (op) => {
        try {
          const items = op.o === 'poe' ? [op.i] : op.o === 'todos' ? op.itens : [];
          for (const i of items) {
            const c = i.t === 'projeto' && !filed.current.has(i.a) && now.current.studio.find((x) => x.id === i.a);
            if (c) await fileOnTv(c), filed.current.add(c.id);
          }
          await point({ l: op });
        } catch (e) {
          now.current.failed(errorText(e));
        }
      }),
    [],
  );
  const keep = (op: Op) => {
    try {
      keepBoard(op);
    } catch {
      now.current.failed('A memória da lousa encheu. Apague alguma coisa dela.');
    }
  };
  const put = useCallback((op: Op) => {
    if (op.o === 'traz') {
      const { a } = op;
      const c = now.current.studio.find((x) => x.id === a);
      if (!c) return;
      op = { o: 'poe', i: { id: `i${Date.now().toString(36)}`, t: 'projeto', a: c.id, n: c.title.slice(0, 80), x: 580, y: 230, w: 440 } };
      here.current?.apply(op);
    }
    if (op.o !== 'gira') keep(op);
    if (now.current.onTv) send(op);
  }, [send]);
  useEffect(() => {
    const board = (e: Event) => {
      const op = checkOp(JSON.parse((e as CustomEvent<string>).detail) as Op);
      if (!op) return;
      if (op.o === 'escreve') return setWriting(op.id);
      if (op.o === 'traz') return put(op);
      if (op.o === 'gira') return;
      keep(op);
      here.current?.apply(op);
    };
    const asked = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== 'board') return;
      filed.current.clear();
      send({ o: 'todos', itens: readBoard() });
    };
    window.addEventListener('jarvis-board', board);
    window.addEventListener('jarvis-media', asked);
    return () => (window.removeEventListener('jarvis-board', board), window.removeEventListener('jarvis-media', asked));
  }, [put, send]);
  const text = writing && readBoard().find((i): i is Extract<Item, { t: 'texto' }> => i.id === writing && i.t === 'texto');
  const card = text ? <Write key={writing} start={text.v} onDone={(v) => {
    const op: Op = v.trim() ? { o: 'poe', i: { ...text, v } } : { o: 'tira', id: text.id };
    here.current?.apply(op);
    put(op);
    setWriting('');
  }} /> : null;
  return { here, put, setWriting, card };
}

function Write({ start, onDone }: { start: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(start);
  const done = (e: FormEvent) => (e.preventDefault(), onDone(v));
  return (
    <form className="lz-write" onSubmit={done}>
      <style>{CSS}</style>
      <textarea autoFocus value={v} maxLength={2000} onChange={(e) => setV(e.target.value)} placeholder="Escreva na lousa" aria-label="Texto da lousa" rows={2} />
      <button aria-label="Pronto"><Check size={24} /></button>
    </form>
  );
}

/** The board on the phone, lying down. */
export function PhoneBoard({ board, data, studio, onLie, onClose }: { board: ReturnType<typeof useBoard>; data: BoardData; studio: Creation[]; onLie: (on: boolean) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const all = useRef(studio);
  all.current = studio;
  const { here, put, setWriting } = board;
  const lie = useRef(onLie);
  useEffect(() => {
    const turn = lie.current;
    turn(true);
    return () => turn(false);
  }, []);
  useEffect(() => {
    const root = box.current!;
    let shown = '';
    let place: DOMRect | null = null;
    let frame = 0;
    // One project runs at a time, in Android's own locked window over its square.
    const live = (id: string | null, at: DOMRect | null) => {
      const c = id && all.current.find((x) => x.id === id);
      if (!c || !at) {
        if (shown) void unpeek();
        shown = '';
        return;
      }
      if (shown !== c.id) return (shown = c.id), void peek(c, at);
      place = at;
      frame ||= requestAnimationFrame(() => ((frame = 0), shown === c.id && place && void peek(c, place, true)));
    };
    const b = mountBoard(root, { send: put, live, thumb: (id) => readThumbs()[id], write: setWriting });
    here.current = b;
    b.apply({ o: 'todos', itens: readBoard() });
    const touch = (kind: 'down' | 'move' | 'up') => (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) b.pointer(kind, t.clientX, t.clientY, t.identifier);
    };
    const on: [keyof HTMLElementEventMap, (e: TouchEvent) => void][] = [['touchstart', touch('down')], ['touchmove', touch('move')], ['touchend', touch('up')], ['touchcancel', touch('up')]];
    on.forEach(([n, f]) => root.addEventListener(n, f as EventListener, { passive: false }));
    const eye = new ResizeObserver(() => b.fit());
    eye.observe(root);
    return () => {
      on.forEach(([n, f]) => root.removeEventListener(n, f as EventListener));
      eye.disconnect();
      cancelAnimationFrame(frame);
      if (shown) void unpeek();
      here.current = null;
    };
  }, [here, put, setWriting]);
  useEffect(() => here.current?.data(data), [here, data]);
  return (
    <section className="lz-page" aria-label="Lousa">
      <style>{BOARD_CSS + CSS}</style>
      <div className="lz-room"><div ref={box} /></div>
      <button className="ph-ico lz-close" onClick={onClose} aria-label="Sair da lousa"><X size={24} /></button>
    </section>
  );
}

const CSS = `
.lz-page{position:fixed!important;inset:0;z-index:6;padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left);background:#04060f;animation:jv-fade .25s}
.lz-room{position:relative;width:100%;height:100%}
.lz-page .lz-close{position:absolute;top:10px;right:calc(env(safe-area-inset-right) + 10px);z-index:5;background:#0a1026}
.lz-write{position:fixed;left:12px;right:12px;top:max(env(safe-area-inset-top),36px);z-index:9;display:flex;gap:8px;padding:8px;border-radius:28px;background:#0a1026;box-shadow:0 0 0 1px rgba(255,255,255,.2),0 20px 60px #000}
.lz-write textarea{flex:1;min-width:0;padding:12px 16px;border:0;border-radius:20px;background:#04060f;color:#f0f3ff;font:400 18px/1.35 "Geist Variable",sans-serif;resize:none}.lz-write button{flex:none;display:grid;place-items:center;width:56px;border:0;border-radius:20px;background:var(--acc);color:#fff}
@media (orientation:landscape){.lz-write{top:10px;left:80px;right:80px}}
`;
