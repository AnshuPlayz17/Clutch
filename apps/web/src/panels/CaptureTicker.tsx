import { AppBadge } from '../board/glyphs';
import { useBoard } from '../live/store';
import { clock } from '../types';

const VERB: Record<string, string> = { edge: 'string added', pin: 'pinned', flag: 'hunch flagged', merge: 'merged', undo: 'undone', read: 'looked up', turn: 'heard' };

export function CaptureTicker() {
  const captures = useBoard((s) => s.captures), listening = useBoard((s) => s.listening), adapter = useBoard((s) => s.adapterConnected);
  const items = [...captures].reverse().slice(0, 14);
  const live = listening && listening.until > Date.now();
  return (
    <footer className="relative z-10 flex h-16 shrink-0 items-center gap-3 overflow-hidden border-t border-line bg-panel pl-4">
      <div className="shrink-0 font-mono text-[10px] font-semibold uppercase leading-tight tracking-[0.18em] text-dim">Capture<br />log</div>
      <div className="thin-scroll flex h-full flex-1 items-center gap-2 overflow-x-auto pr-4">
        {live && (
          <div className="tick-in flex h-10 shrink-0 items-center gap-2 rounded-xl border border-red/60 bg-red/10 px-3 text-[12.5px]">
            <span className="wave on flex h-4 items-center"><i /><i /><i /></span>
            {listening.app && <AppBadge app={listening.app} />}
            <span className="max-w-[420px] truncate text-paper">{listening.transcript ? `“${listening.transcript}”` : 'Listening…'}</span>
          </div>
        )}
        {items.length === 0 && !live && (
          <div className="text-[12.5px] text-dim">
            {adapter ? 'Hold the VoiceOS Agent trigger, sweep the cursor over evidence in any app, and say what it means.' : 'VoiceOS not connected — install the RedString integration (Settings → Agent Mode → Integrations → Install from folder). You can still add strings by typing: ⌘K.'}
          </div>
        )}
        {items.map((c) => (
          <div key={c.id} title={c.resultSummary} className={`tick-in flex h-10 shrink-0 items-center gap-2 rounded-xl border border-line bg-white/[.03] px-3 text-[12px] ${c.undone ? 'opacity-45 line-through' : ''}`}>
            <span className="font-mono text-[10.5px] text-dim">{clock(c.at)}</span>
            {c.frontmostApp && <AppBadge app={c.frontmostApp} />}
            {c.replay && <span className="rounded-sm bg-amber px-1 font-mono text-[9px] font-semibold text-ink">REPLAY</span>}
            <span className="max-w-[340px] truncate text-paper/90">{c.transcript ? `“${c.transcript}”` : c.resultSummary ?? c.tool}</span>
            <span className="font-mono text-[10.5px] text-red">→ {VERB[c.kind] ?? c.kind}</span>
            {c.latencyMs != null && !c.replay && <span className="rounded-full bg-emerald-500/15 px-1.5 py-px font-mono text-[10px] text-emerald-300" title="From the moment VoiceOS heard you to the moment the board changed">{(c.latencyMs / 1000).toFixed(1)}s</span>}
          </div>
        ))}
      </div>
    </footer>
  );
}
