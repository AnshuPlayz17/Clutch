import { useEffect, useState } from 'react';
import { useBoard } from '../live/store';

const SLIDES = [
  { kicker: 'The problem', title: 'The most valuable evidence in an investigation is never written down.', body: 'Fraud and due-diligence analysts work across registry PDFs, ledgers, inboxes and websites that never integrate. Link-analysis tools need imports or manual entry, so the judgments that crack a case — “this director is also their CFO” — stay in the analyst’s head and leave with them.' },
  { kicker: 'RedString', title: 'Point at anything on your screen. Say what it means.', body: 'Through VoiceOS, RedString reads the region you point at together with your words and pins a sourced string to the case board: the exact quote, the document, the app and the time. No uploads. No typing. Works in apps that have no API.' },
  { kicker: 'The payoff', title: 'When the money comes back around, the board tells you.', body: 'Every string re-runs pattern detectors for self-dealing loops, round-trip payments and shared footprints, and every alert carries its evidence chain — ready to hand to a manager as a sourced brief.' },
];

/** Presenter intro: three beats, then the live board. Open with P, or ?intro in the URL. */
export function Intro() {
  const open = useBoard((s) => s.introOpen), set = useBoard((s) => s.set);
  const [i, setI] = useState(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const st = useBoard.getState();
      if (!st.introOpen) {
        if (e.key.toLowerCase() === 'p' && !st.paletteOpen && !(e.target as HTMLElement).closest('input,textarea,select')) { setI(0); set({ introOpen: true }); }
        return;
      }
      if (['ArrowRight', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); setI((x) => { if (x >= SLIDES.length - 1) { set({ introOpen: false }); return x; } return x + 1; }); }
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
      if (e.key === 'Escape') set({ introOpen: false });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [set]);
  if (!open) return null;
  const s = SLIDES[i];
  const next = () => (i >= SLIDES.length - 1 ? set({ introOpen: false }) : setI(i + 1));
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-[#08090B] px-6" onClick={next}>
      <div className="pointer-events-none absolute -left-[20vmax] -bottom-[30vmax] h-[70vmax] w-[70vmax] rounded-full bg-[radial-gradient(circle,rgba(229,72,77,.22),transparent_62%)] blur-3xl" />
      <div className="pointer-events-none absolute -right-[25vmax] -top-[35vmax] h-[70vmax] w-[70vmax] rounded-full bg-[radial-gradient(circle,rgba(110,130,255,.12),transparent_62%)] blur-3xl" />
      <div key={i} className="rise relative max-w-[880px]">
        <div className="mb-5 flex items-center gap-2.5 font-mono text-[12px] font-semibold uppercase tracking-[0.22em] text-red"><span className="h-2 w-2 rounded-full bg-red shadow-[0_0_12px_#E5484D]" />{s.kicker}</div>
        <h1 className="text-[clamp(30px,5vw,58px)] font-semibold leading-[1.05] tracking-[-0.03em] text-white">{s.title}</h1>
        <p className="mt-6 max-w-[680px] text-[clamp(15px,1.6vw,19px)] leading-relaxed text-white/60">{s.body}</p>
        <div className="mt-10 flex items-center gap-4">
          <div className="flex gap-1.5">{SLIDES.map((_, k) => <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-7 bg-red' : 'w-1.5 bg-white/20'}`} />)}</div>
          <span className="font-mono text-[11px] text-white/35">{i < SLIDES.length - 1 ? 'click or → to continue' : 'click or Enter to open the case'}</span>
        </div>
      </div>
    </div>
  );
}
