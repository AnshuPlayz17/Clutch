import { AppBadge, TypeGlyph } from '../board/glyphs';
import { post, useBoard } from '../live/store';
import { clock, money, relationText, type Alert, type Edge, type Entity, type Evidence } from '../types';

function Quote({ ev }: { ev: Evidence }) {
  return (
    <div className="mb-3">
      {ev.quote
        ? <blockquote className="ev">“{ev.quote}”</blockquote>
        : <div className="border-l-[3px] border-dashed border-amber/70 bg-amber/5 px-2.5 py-2 text-[12.5px] text-amber"><span className="mr-1.5 rounded-sm bg-amber px-1 py-px font-mono text-[9.5px] font-semibold text-ink">SPOKEN</span>No on-screen quote was captured.</div>}
      {ev.transcript && <div className="mt-1.5 text-[12px] leading-snug text-dim">Analyst said: <span className="text-paper/90">“{ev.transcript}”</span></div>}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-dim">
        {ev.sourceApp && <AppBadge app={ev.sourceApp} />}<span className="break-all text-paper/80">{ev.sourceTitle ?? 'no source document'}</span><span>· {clock(ev.capturedAt)}</span>
      </div>
    </div>
  );
}
const H = ({ children }: { children: React.ReactNode }) => <div className="mb-2 mt-5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-dim">{children}</div>;

function EntityView({ e }: { e: Entity }) {
  const s = useBoard();
  const edges = Object.values(s.edges).filter((x) => x.from === e.id || x.to === e.id);
  const flags = s.flags.filter((f) => f.targetId === e.id);
  return (
    <>
      <div className="flex items-start gap-2.5"><span className="mt-1 text-red"><TypeGlyph type={e.type} size={20} /></span>
        <div><h2 className="text-[19px] font-semibold leading-tight text-paper">{e.name}</h2><div className="mt-0.5 font-mono text-[11px] text-dim">{e.type}{e.role ? ` · ${e.role}` : ''}{e.seeded ? ' · case file' : ''}</div></div></div>
      {e.details && <p className="mt-2 text-[12.5px] text-paper/80">{e.details}</p>}
      {e.aliases.length > 0 && <><H>Also seen as</H><div className="flex flex-wrap gap-1.5">{e.aliases.map((a) => <span key={a} className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-[11px] text-paper/85">{a}</span>)}</div></>}
      {flags.length > 0 && <><H>Hunches</H>{flags.map((f) => <div key={f.id} className="mb-2 bg-sticky px-2.5 py-2 font-hand text-[18px] leading-tight text-ink">{f.note}</div>)}</>}
      <H>Strings ({edges.length})</H>
      {edges.length === 0 && <p className="text-[12.5px] text-dim">Nothing tied to this card yet.</p>}
      {edges.map((x) => { const other = s.entities[x.from === e.id ? x.to : x.from]; return (
        <button key={x.id} onClick={() => s.select({ kind: 'edge', id: x.id })} className="mb-1 flex w-full items-center justify-between gap-2 rounded border border-line px-2.5 py-1.5 text-left text-[12.5px] hover:border-red/60">
          <span><span className="text-dim">{relationText(x, e.id)}</span> <span className="font-medium text-paper">{other?.name}</span>{x.amount != null && <span className="text-dim"> · {money(x.amount, x.currency)}</span>}</span>
          {x.confidence === 'suspected' && <span className="shrink-0 rounded-sm border border-dashed border-red/70 px-1 font-mono text-[9.5px] text-red">SUSPECTED</span>}
        </button>); })}
      {e.evidence.length > 0 && <><H>Evidence on this card</H>{e.evidence.map((ev, i) => <Quote key={i} ev={ev} />)}</>}
    </>
  );
}

function EdgeView({ e }: { e: Edge }) {
  const s = useBoard();
  const a = s.entities[e.from], b = s.entities[e.to];
  const setConf = (confidence: Edge['confidence']) => post(`/edges/${e.id}`, { confidence }, 'PATCH').catch((err) => s.notify(err.message, 'bad'));
  return (
    <>
      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-red">String</div>
      <h2 className="mt-1 text-[17px] font-semibold leading-snug text-paper">
        <button className="hover:text-red" onClick={() => s.select({ kind: 'entity', id: e.from })}>{a?.name}</button> <span className="font-normal text-dim">{relationText(e, e.from)}</span> <button className="hover:text-red" onClick={() => s.select({ kind: 'entity', id: e.to })}>{b?.name}</button>
      </h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
        {e.amount != null && <><dt className="text-dim">Amount</dt><dd className="font-mono text-paper">{money(e.amount, e.currency)}</dd></>}
        {e.date && <><dt className="text-dim">Date</dt><dd className="font-mono text-paper">{e.date}</dd></>}
        <dt className="text-dim">Relation</dt><dd className="text-paper">{e.label} <span className="font-mono text-[10.5px] text-dim">({e.relation})</span></dd>
      </dl>
      <H>Confidence</H>
      <div className="inline-flex overflow-hidden rounded border border-line">
        {(['confirmed', 'suspected'] as const).map((c) => <button key={c} onClick={() => setConf(c)} className={`px-3 py-1.5 font-mono text-[11px] capitalize ${e.confidence === c ? (c === 'suspected' ? 'bg-red text-white' : 'bg-paper text-ink') : 'text-dim hover:text-paper'}`}>{c}</button>)}
      </div>
      <H>Evidence ({e.evidence.length})</H>
      {e.evidence.map((ev, i) => <Quote key={i} ev={ev} />)}
    </>
  );
}

function AlertView({ a }: { a: Alert }) {
  const s = useBoard();
  const loop = a.kind !== 'shared_footprint';
  const hops = a.edgeIds.map((id, i) => { const e = s.edges[id]; if (!e) return null; const fromId = loop ? a.entityIds[i] : e.from; return { e, from: s.entities[fromId], to: s.entities[e.from === fromId ? e.to : e.from], text: relationText(e, fromId) }; }).filter(Boolean) as { e: Edge; from: Entity; to: Entity; text: string }[];
  const apps = new Set(hops.map((h) => h.e.evidence[h.e.evidence.length - 1]?.sourceApp).filter(Boolean));
  return (
    <>
      <div className="font-type text-[17px] font-bold tracking-[0.12em] text-red">{a.title}</div>
      {a.unconfirmed && <div className="mt-1.5 inline-block rounded-sm border border-dashed border-red/70 px-1.5 py-0.5 font-mono text-[10px] text-red">UNCONFIRMED — includes a suspected string</div>}
      <p className="mt-2 text-[13.5px] leading-snug text-paper">{a.summary}</p>
      <div className="mt-2 font-mono text-[11px] text-dim">{[a.totalAmount != null ? money(a.totalAmount, a.currency) : null, `${hops.length} hop${hops.length === 1 ? '' : 's'}`, `${apps.size} app${apps.size === 1 ? '' : 's'}`, a.spanDays != null ? `${a.spanDays} days` : null].filter(Boolean).join(' · ')}</div>
      <H>Evidence chain</H>
      <ol>
        {hops.map((h, i) => { const ev = h.e.evidence[h.e.evidence.length - 1]; return (
          <li key={h.e.id} className="mb-3 border-l-2 border-red/70 pl-3">
            <button onClick={() => s.select({ kind: 'edge', id: h.e.id })} className="text-left text-[13px] leading-snug hover:text-white">
              <span className="mr-1.5 inline-block h-[18px] w-[18px] rounded-full bg-red text-center font-mono text-[10.5px] font-bold leading-[18px] text-white">{i + 1}</span>
              <span className="font-medium text-paper">{h.from?.name}</span> <span className="text-dim">{h.text}</span> <span className="font-medium text-paper">{h.to?.name}</span>
              {h.e.confidence === 'suspected' && <span className="ml-1.5 rounded-sm border border-dashed border-red/70 px-1 font-mono text-[9.5px] text-red">SUSPECTED</span>}
            </button>
            {ev && <div className="mt-1.5"><Quote ev={ev} /></div>}
          </li>); })}
      </ol>
      {!a.acknowledged && <button onClick={() => post(`/alerts/${a.id}/ack`).catch(() => {})} className="mt-1 rounded border border-line px-3 py-1.5 text-[12px] text-dim hover:text-paper">Mark as reviewed</button>}
    </>
  );
}

export function EvidenceDrawer() {
  const s = useBoard();
  const sel = s.selection;
  const body = !sel ? null : sel.kind === 'entity' ? (s.entities[sel.id] && <EntityView e={s.entities[sel.id]} />) : sel.kind === 'edge' ? (s.edges[sel.id] && <EdgeView e={s.edges[sel.id]} />) : (() => { const a = s.alerts.find((x) => x.id === sel.id); return a && <AlertView a={a} />; })();
  if (!body) return null;
  return (
    <aside key={`${sel!.kind}-${sel!.id}`} className="slide-in thin-scroll absolute inset-y-3 right-3 z-10 w-[360px] max-w-[88vw] overflow-y-auto rounded-2xl border border-white/[.08] bg-panel/90 p-5 shadow-[0_24px_60px_rgba(0,0,0,.6)] backdrop-blur-xl" onClick={(e) => e.stopPropagation()}>
      <button onClick={() => s.select(null)} aria-label="Close" className="absolute right-3 top-3 rounded px-2 py-1 text-dim hover:text-paper">✕</button>
      {body}
    </aside>
  );
}
