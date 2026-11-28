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
    <div key={a.id} role="alert" data-chrome onClick={(e) => e.stopPropagation()} className="banner absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-red/40 bg-[#140a0c]/92 px-5 py-3.5 backdrop-blur-xl">
      <div className="min-w-0 flex-1">
        <div className="font-mono text-[19px] font-semibold tracking-[0.12em] text-red"><span className="typewriter" style={{ ['--n' as string]: title.length }}>{title}</span><span className="caret" /></div>
        <div className="mt-1 text-[13.5px] leading-snug text-paper">{a.summary}</div>
        <div className="mt-1 font-mono text-[11px] tracking-wide text-dim">{meta}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button onClick={() => { s.select({ kind: 'alert', id: a.id }); s.showAlert(a.id); }} className="rounded-full bg-red px-4 py-2 text-[12.5px] font-semibold text-white shadow-[0_0_20px_rgba(229,72,77,.5)] hover:bg-[#ee5a5f]">View evidence chain</button>
        <button onClick={() => { s.clearEffects(); s.select(null); }} className="rounded-full border border-line px-3.5 py-2 text-[12.5px] text-dim hover:text-paper">Dismiss</button>
      </div>
    </div>
  );
}
