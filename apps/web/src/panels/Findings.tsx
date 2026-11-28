import { AppBadge } from '../board/glyphs';
import { acceptSuggestions, useBoard } from '../live/store';
import { money, type Suggestion } from '../types';

const label = (x: Suggestion) => x.relation_label ?? x.relation.replace(/_/g, ' ');

function Row({ x }: { x: Suggestion }) {
  return (
    <li className={`rounded-lg border p-3 ${x.onBoard ? 'border-line/60 opacity-55' : 'border-line bg-white/[.02]'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-[13px] leading-snug text-paper">
          <span className="font-medium">{x.from}</span> <span className="text-dim">{label(x)}</span> <span className="font-medium">{x.to}</span>
          {x.amount != null && <span className="text-dim"> · {money(x.amount, x.currency)}</span>}
          {x.confidence === 'suspected' && <span className="ml-1.5 rounded border border-dashed border-red/60 px-1 text-[10.5px] text-red">suspected</span>}
        </div>
        {x.onBoard
          ? <span className="shrink-0 text-[11px] text-dim">On board</span>
          : <button onClick={() => acceptSuggestions([x.id])} className="shrink-0 rounded-md bg-paper px-2.5 py-1 text-[11.5px] font-semibold text-ink hover:bg-white">Add</button>}
      </div>
      {x.quote && <p className="mt-2 border-l-2 border-red/70 pl-2.5 text-[12px] leading-snug text-paper/80">“{x.quote}”</p>}
      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-dim">
        <AppBadge app={x.source_app} /><span className="truncate">{x.source_title}</span>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-dim">{x.why}</p>
    </li>
  );
}

/** Suggestions from photo analysis and the background finder. Nothing reaches the board until the analyst adds it. */
export function Findings() {
  const findings = useBoard((s) => s.findings), analyzing = useBoard((s) => s.analyzing), photos = useBoard((s) => s.photos), set = useBoard((s) => s.set);
  if (!findings && !analyzing) return null;
  const fresh = findings?.suggestions.filter((x) => !x.onBoard) ?? [];
  const photo = findings?.origin.kind === 'photo' ? Object.values(photos).find((p) => p.title === findings.origin.label) : undefined;
  return (
    <aside data-chrome onClick={(e) => e.stopPropagation()} className="slide-in thin-scroll absolute bottom-3 right-3 top-3 z-[11] flex w-[380px] max-w-[90vw] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[0_24px_60px_rgba(0,0,0,.55)]">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-dim">{analyzing ? 'Analysing evidence' : findings!.origin.kind === 'photo' ? 'Photo analysis' : 'Background finder'}</div>
          <div className="truncate text-[15px] font-semibold text-paper">{analyzing ? analyzing.filename : findings!.origin.label}</div>
        </div>
        {!analyzing && <button onClick={() => set({ findings: null })} aria-label="Close" className="rounded px-1.5 text-dim hover:text-paper">✕</button>}
      </header>
      <div className="thin-scroll flex-1 overflow-y-auto px-4 py-3">
        {analyzing && (
          <div className="py-6">
            <div className="h-1 overflow-hidden rounded bg-line"><div className="h-full w-1/3 animate-[scan_1.2s_ease-in-out_infinite] rounded bg-red" /></div>
            <p className="mt-3 text-[12.5px] text-dim">{analyzing.method === 'claude' ? 'Claude is reading the image: text, names, amounts, dates and how they connect.' : 'Reading the text in the image with offline OCR.'}</p>
          </div>
        )}
        {!analyzing && photo && (
          <div className="mb-3 rounded-lg border border-line bg-white/[.02] p-3 text-[12.5px] leading-snug text-paper/85">
            <img src={`/api/photos/${photo.id}/image`} alt={photo.title} className="mb-2.5 max-h-40 w-full rounded-md object-cover object-top" />
            {photo.summary}
            {photo.flags.length > 0 && <ul className="mt-2 space-y-1">{photo.flags.map((f) => <li key={f} className="flex gap-1.5 text-[12px] text-amber"><span>●</span>{f}</li>)}</ul>}
            <div className="mt-2 text-[11px] text-dim">{photo.methodNote}</div>
          </div>
        )}
        {!analyzing && findings && findings.suggestions.length === 0 && <p className="py-4 text-[12.5px] text-dim">No connections found.</p>}
        {!analyzing && findings && <ul className="space-y-2">{findings.suggestions.map((x) => <Row key={x.id} x={x} />)}</ul>}
      </div>
      {!analyzing && fresh.length > 1 && (
        <footer className="border-t border-line px-4 py-3">
          <button onClick={() => acceptSuggestions(fresh.map((x) => x.id))} className="w-full rounded-lg bg-red py-2 text-[13px] font-semibold text-white hover:bg-[#b02e36]">Add all {fresh.length}</button>
        </footer>
      )}
    </aside>
  );
}
