import { useEffect, useState } from 'react';
import { post, useBoard } from '../live/store';
import { ENTITY_TYPES, RELATIONS } from '../types';

const field = 'w-full rounded border border-line bg-board px-2.5 py-2 text-[13px] text-paper placeholder:text-dim/60 focus:border-red focus:outline-none';
const Label = ({ t, children }: { t: string; children: React.ReactNode }) => <label className="block"><span className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-dim">{t}</span>{children}</label>;

/** Manual capture by typing. The honest fallback: it proves the board does not depend on VoiceOS to hold data. */
export function CommandPalette() {
  const open = useBoard((s) => s.paletteOpen), set = useBoard((s) => s.set), notify = useBoard((s) => s.notify), entities = useBoard((s) => s.entities);
  const names = Object.values(entities).map((e) => e.name);
  const [mode, setMode] = useState<'edge' | 'entity'>('edge');
  const [f, setF] = useState({ from: '', to: '', relation: 'paid', relation_label: '', amount: '', date: '', confidence: 'confirmed', name: '', type: 'person', quote: '', source_title: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); set({ paletteOpen: !useBoard.getState().paletteOpen }); }
      if (e.key === 'Escape') set({ paletteOpen: false });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [set]);
  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    const turn = { frontmostApp: 'RedString', transcript: undefined };
    try {
      const r = mode === 'edge'
        ? await post<{ summary: string }>('/edges', { turn, from: f.from, to: f.to, relation: f.relation, relation_label: f.relation_label, amount: f.amount, date: f.date, confidence: f.confidence, quote: f.quote, source_title: f.source_title, source_app: f.source_title ? 'Typed' : '' })
        : await post<{ summary: string }>('/entities', { turn, name: f.name, type: f.type, quote: f.quote, source_title: f.source_title, source_app: f.source_title ? 'Typed' : '' });
      notify(r.summary.split(' ALERT')[0]);
      set({ paletteOpen: false });
      setF({ ...f, from: '', to: '', name: '', quote: '', amount: '', date: '', relation_label: '' });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="absolute inset-0 z-40 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm" onClick={() => set({ paletteOpen: false })}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-[560px] rounded-lg border border-line bg-panel p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="inline-flex overflow-hidden rounded border border-line">
            {(['edge', 'entity'] as const).map((m) => <button type="button" key={m} onClick={() => setMode(m)} className={`px-3 py-1.5 font-mono text-[11px] ${mode === m ? 'bg-paper text-ink' : 'text-dim hover:text-paper'}`}>{m === 'edge' ? 'Add string' : 'Pin entity'}</button>)}
          </div>
          <span className="font-mono text-[10.5px] text-dim">manual capture · typed, not spoken</span>
        </div>
        <datalist id="names">{names.map((n) => <option key={n} value={n} />)}</datalist>
        {mode === 'edge' ? (
          <div className="grid grid-cols-2 gap-3">
            <Label t="From (actor)"><input autoFocus required list="names" className={field} value={f.from} onChange={up('from')} placeholder="Marcus Hale" /></Label>
            <Label t="To (target)"><input required list="names" className={field} value={f.to} onChange={up('to')} placeholder="Larkspur Holdings Ltd" /></Label>
            <Label t="Relation"><select className={field} value={f.relation} onChange={up('relation')}>{RELATIONS.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}</select></Label>
            <Label t="Label"><input className={field} value={f.relation_label} onChange={up('relation_label')} placeholder="sole director" /></Label>
            {f.relation === 'paid' && <><Label t="Amount"><input className={field} inputMode="decimal" value={f.amount} onChange={up('amount')} placeholder="240000" /></Label><Label t="Date"><input type="date" className={field} value={f.date} onChange={up('date')} /></Label></>}
            <Label t="Confidence"><select className={field} value={f.confidence} onChange={up('confidence')}><option value="confirmed">confirmed</option><option value="suspected">suspected</option></select></Label>
            <Label t="Source document"><input className={field} value={f.source_title} onChange={up('source_title')} placeholder="optional" /></Label>
            <div className="col-span-2"><Label t="Quote"><input className={field} value={f.quote} onChange={up('quote')} placeholder="optional — text from the source" /></Label></div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Label t="Name"><input autoFocus required className={field} value={f.name} onChange={up('name')} /></Label>
            <Label t="Type"><select className={field} value={f.type} onChange={up('type')}>{ENTITY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Label>
            <Label t="Source document"><input className={field} value={f.source_title} onChange={up('source_title')} placeholder="optional" /></Label>
            <Label t="Quote"><input className={field} value={f.quote} onChange={up('quote')} placeholder="optional" /></Label>
          </div>
        )}
        {error && <p className="mt-3 text-[12.5px] text-red">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => set({ paletteOpen: false })} className="rounded px-3 py-2 text-[12.5px] text-dim hover:text-paper">Cancel</button>
          <button disabled={busy} className="rounded bg-red px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50">{busy ? 'Adding…' : mode === 'edge' ? 'Add string' : 'Pin it'}</button>
        </div>
      </form>
    </div>
  );
}
