import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUp, Code, Copy, Download, Play, Trash2 } from 'lucide-react';
import { errorText } from '../lib/brain';
import { picture, run, toGallery, type Creation } from '../lib/studio';

const IDEAS = ['Desenha um dragão azul na neve', 'Holograma 3D de um motor a jato', 'Cria um painel de gastos com abas', 'Programa um jogo da velha'];

/** As criações do Jarvis, uma por aba. */
export function Atelie(p: { items: Creation[]; making: number | null; onAsk: (s: string) => void; onChange: (c: Creation, s: string) => void; onDelete: (id: string) => void }) {
  const [openId, setOpenId] = useState('');
  const [code, setCode] = useState(false);
  const [draft, setDraft] = useState('');
  const [said, setSaid] = useState('');
  const newest = p.items[0]?.id;
  useEffect(() => setOpenId(newest ?? ''), [newest]);
  const c = p.items.find((i) => i.id === openId) ?? p.items[0];
  useEffect(() => (setSaid(''), setCode(false)), [c?.id]);

  const act = (what: Promise<void>, done = '') => void what.then(() => setSaid(done), (e) => setSaid(errorText(e)));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    if (c) p.onChange(c, draft.trim());
    else p.onAsk(draft.trim());
    setDraft('');
  };
  if (p.making !== null) return <p className="ph-empty" role="status">Criando{p.making ? `, ${p.making} letras até agora` : ''}. Pode levar um ou dois minutos.</p>;
  if (!c)
    return (
      <div className="at-start">
        <p>Peça um desenho, um app, um painel ou um código. Cada criação fica aqui, na sua aba.</p>
        {IDEAS.map((i) => <button key={i} onClick={() => p.onAsk(i)}>{i}</button>)}
      </div>
    );
  return (
    <div className="at">
      <style>{CSS}</style>
      <div className="at-tabs" role="tablist" aria-label="Criações">
        {p.items.map((i) => <button key={i.id} role="tab" aria-selected={i.id === c.id} onClick={() => setOpenId(i.id)}>{i.title}</button>)}
      </div>
      {code || c.kind === 'code' ? <pre className="at-code">{c.code}</pre>
        : c.kind === 'svg' ? <img className="at-pic" src={picture(c)} alt={c.title} />
        : <button className="at-run" onClick={() => act(run(c))}><Play size={34} aria-hidden /> Abrir {c.title}</button>}
      {said && <p className="at-said" role="status">{said}</p>}
      <div className="at-acts">
        {c.kind === 'svg' && <button onClick={() => act(toGallery(c), 'Salvo na galeria.')}><Download size={18} aria-hidden /> Salvar</button>}
        {c.kind !== 'code' && <button aria-pressed={code} onClick={() => setCode(!code)}><Code size={18} aria-hidden /> Código</button>}
        <button onClick={() => act(navigator.clipboard.writeText(c.code), 'Código copiado.')}><Copy size={18} aria-hidden /> Copiar</button>
        <button onClick={() => window.confirm(`Apagar “${c.title}”? Não dá para desfazer.`) && p.onDelete(c.id)} aria-label="Apagar"><Trash2 size={18} /></button>
      </div>
      <form className="at-ask" onSubmit={submit}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="O que eu mudo aqui?" aria-label="O que mudar nesta criação" enterKeyHint="send" />
        <button aria-label="Mudar"><ArrowUp size={22} /></button>
      </form>
    </div>
  );
}

const CSS = `
.at{display:flex;flex-direction:column;gap:12px;flex:1;min-height:0}
.at-tabs{flex:none;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}
.at-tabs button{flex:none;max-width:200px;min-height:44px;padding:0 16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:1px solid var(--edge);border-radius:22px;background:none;color:var(--muted);font:500 15px "Geist Variable",sans-serif}
.at-tabs button[aria-selected=true]{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 30%,#08081c);color:var(--text)}
.at-pic{flex:1;min-height:0;width:100%;object-fit:contain;border-radius:20px;background:#0b0b1d}
.at-code{flex:1;min-height:0;margin:0;padding:14px;overflow:auto;border-radius:20px;background:#0b0b1d;color:var(--text);font-size:13px;line-height:1.5}
.at-run{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:20px;border:1px solid var(--edge);border-radius:20px;background:color-mix(in srgb,var(--acc) 16%,#08081c);color:var(--text);font:600 20px "Geist Variable",sans-serif}
.at-said{flex:none;margin:0;text-align:center;font-size:15px;color:var(--muted)}
.at-acts,.at-ask{flex:none;display:flex;gap:8px}
.at-acts button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:46px;border:1px solid var(--edge);border-radius:23px;background:var(--glass);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.at-acts button[aria-pressed=true]{background:var(--text);color:#05051a}
.at-acts button:last-child{flex:0 0 50px}
.at-ask input{flex:1;min-width:0;height:50px;padding:0 18px;border:1px solid var(--edge);border-radius:25px;background:#0b0b1d;color:var(--text);font:400 16px "Geist Variable",sans-serif}
.at-ask button{width:50px;height:50px;display:grid;place-items:center;border:0;border-radius:25px;background:var(--acc);color:#fff}
`;
