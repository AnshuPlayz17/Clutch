import { useBoard } from '../live/store';
import { money, sentence } from '../types';

export function AlertBanner() {
  const s = useBoard();
  const a = s.alerts.find((x) => x.id === s.bannerAlertId);
  if (!a) return null;
  const title = `${sentence(a.title)} detected`;
  const apps = new Set(a.edgeIds.map((id) => { const ev = s.edges[id]?.evidence; return ev?.[ev.length - 1]?.sourceApp; }).filter(Boolean));
  const meta = [a.totalAmount != null ? money(a.totalAmount, a.currency) : null, `${a.edgeIds.length} hops`, `${apps.size} app${apps.size === 1 ? '' : 's'}`, a.spanDays != null ? `${a.spanDays} days` : null, a.unconfirmed ? 'unconfirmed' : null].filter(Boolean).join(' · ');
  return (
    <div key={a.id} role="alert" data-chrome onClick={(e) => e.stopPropagation()} className="banner absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-line border-l-[3px] border-l-red bg-panel px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[17px] font-semibold text-paper"><span className="h-2 w-2 rounded-full bg-red live-dot" />{title}</div>
        <div className="mt-1 text-[13.5px] leading-snug text-paper">{a.summary}</div>
        <div className="mt-1 text-[12px] text-dim">{meta}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button onClick={() => { s.select({ kind: 'alert', id: a.id }); s.showAlert(a.id); }} className="rounded-md bg-red px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-[#c7454a]">View evidence chain</button>
        <button onClick={() => { s.clearEffects(); s.select(null); }} className="rounded-md border border-line px-3.5 py-2 text-[12.5px] text-dim hover:text-paper">Dismiss</button>
      </div>
    </div>
  );
}
