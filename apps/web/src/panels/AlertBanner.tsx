import { useBoard } from '../live/store';
import { money } from '../types';

export function AlertBanner() {
  const s = useBoard();
  const a = s.alerts.find((x) => x.id === s.bannerAlertId);
  if (!a) return null;
  const title = `${a.title} DETECTED`;
  const apps = new Set(a.edgeIds.map((id) => { const ev = s.edges[id]?.evidence; return ev?.[ev.length - 1]?.sourceApp; }).filter(Boolean));
  const meta = [a.totalAmount != null ? money(a.totalAmount, a.currency) : null, `${a.edgeIds.length} hops`, `${apps.size} app${apps.size === 1 ? '' : 's'}`, a.spanDays != null ? `${a.spanDays} days` : null, a.unconfirmed ? 'UNCONFIRMED' : null].filter(Boolean).join(' · ');
  return (
    <div key={a.id} role="alert" data-chrome onClick={(e) => e.stopPropagation()} className="banner absolute inset-x-0 top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-red/40 border-l-[6px] border-l-red bg-black/92 px-5 py-3.5 shadow-[0_18px_40px_rgba(0,0,0,.6)]">
      <div className="min-w-0 flex-1">
        <div className="font-type text-[20px] font-bold tracking-[0.14em] text-red"><span className="typewriter" style={{ ['--n' as string]: title.length }}>{title}</span><span className="caret" /></div>
        <div className="mt-1 text-[13.5px] leading-snug text-paper">{a.summary}</div>
        <div className="mt-1 font-mono text-[11px] tracking-wide text-dim">{meta}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button onClick={() => { s.select({ kind: 'alert', id: a.id }); s.showAlert(a.id); }} className="rounded bg-red px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-[#e63a50]">View evidence chain</button>
        <button onClick={() => { s.clearEffects(); s.select(null); }} className="rounded border border-line px-3 py-2 text-[12.5px] text-dim hover:text-paper">Dismiss</button>
      </div>
    </div>
  );
}
