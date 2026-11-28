import { useEffect, useState } from 'react';
import { post, useBoard } from '../live/store';

export function TopBar() {
  const s = useBoard();
  const [menu, setMenu] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  const listening = !!s.listening && s.listening.until > Date.now();
  const replay = s.replayUntil > Date.now();
  const counts = [['Entities', Object.keys(s.entities).length], ['Strings', Object.keys(s.edges).length], ['Alerts', s.alerts.length]] as const;
  const live = s.captures.filter((c) => !c.replay && !c.undone && c.transcript && c.frontmostApp !== 'RedString' && ['edge', 'pin', 'flag', 'merge'].includes(c.kind));
  const timed = live.filter((c) => c.latencyMs != null);
  const avg = timed.length ? timed.reduce((t, c) => t + c.latencyMs!, 0) / timed.length / 1000 : null;
  const reset = async () => { setMenu(false); try { await fetch(`/api/reset/${s.caseId}`, { method: 'POST' }); s.notify('Board reset to the seeded case.'); } catch { s.notify('Reset failed — is the server running?', 'bad'); } };
  const openBrief = async () => { try { await post('/brief'); } catch { /* the page itself renders live */ } window.open(`/brief/${s.caseId}`, '_blank', 'noopener'); };

  return (
    <header className="relative z-20 flex h-[56px] shrink-0 items-center gap-4 border-b border-white/[.06] bg-panel/95 px-4 backdrop-blur">
      <div className="flex shrink-0 items-baseline gap-3 overflow-hidden">
        <div className="flex items-center gap-2 font-type text-[17px] font-bold tracking-[0.22em] text-paper">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-red shadow-[inset_-1px_-1px_2px_rgba(0,0,0,.5)]" /><span className="hidden sm:inline">RED<span className="text-red">STRING</span></span>
        </div>
        <div className="hidden truncate text-[13px] text-dim md:block"><span className="font-medium text-paper">{s.name || '…'}</span>{s.subtitle ? ` — ${s.subtitle}` : ''}</div>
      </div>

      <div className="mx-auto flex min-w-0 items-center gap-3 whitespace-nowrap rounded-full border border-white/[.08] bg-white/[.03] px-3.5 py-1.5">
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold tracking-[0.18em] text-paper">
          <span className={`live-dot h-1.5 w-1.5 rounded-full ${s.sse === 'open' ? 'bg-red' : 'bg-dim'}`} />{s.sse === 'open' ? 'LIVE' : 'OFFLINE'}
        </span>
        <span className="h-3.5 w-px shrink-0 bg-line" />
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-dim" title={s.adapterConnected ? 'The RedString VoiceOS integration is running and talking to this server.' : 'Install the RedString integration: VoiceOS → Settings → Agent Mode → Integrations → Install from folder.'}>
          <span className={`h-2 w-2 rounded-full ${s.adapterConnected ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-zinc-600'}`} />
          <span className="hidden sm:inline">VoiceOS {s.adapterConnected ? 'connected' : 'not connected'}</span>
        </span>
        <span className={`wave ${listening ? 'on' : ''} flex h-4 items-center`} aria-label={listening ? 'Analyst is speaking' : undefined}><i /><i /><i /><i /><i /></span>
        {replay && <span className="rounded-sm bg-amber px-1.5 py-0.5 font-mono text-[9.5px] font-semibold tracking-wider text-ink" title="Scripted backup replay through the same backend API — not a live VoiceOS capture.">REPLAY<span className="hidden sm:inline"> · NOT LIVE</span></span>}
      </div>

      <div className="flex items-center gap-4">
        {live.length > 0 && (
          <div className="hidden items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 xl:flex" title="Captures made by voice, with no typing. Time is from speech heard to board updated.">
            <span className="font-mono text-[11px] font-semibold text-emerald-300">{live.length} hands-free</span>
            <span className="font-mono text-[10.5px] text-emerald-300/70">· 0 keystrokes{avg != null ? ` · avg ${avg.toFixed(1)}s` : ''}</span>
          </div>
        )}
        <div className="hidden items-center gap-4 lg:flex">
          {counts.map(([label, n]) => (
            <div key={label} className="flex items-baseline gap-1.5"><span className={`font-mono text-[15px] font-semibold tabular-nums ${label === 'Alerts' && n ? 'text-red' : 'text-paper'}`}>{n}</span><span className="font-mono text-[10px] uppercase tracking-wider text-dim">{label}</span></div>
          ))}
        </div>
        <button onClick={() => s.set({ paletteOpen: true })} className="hidden rounded border border-line px-2 py-1 font-mono text-[10.5px] text-dim hover:text-paper sm:block" title="Add an entity or string by typing">⌘K</button>
        <button onClick={openBrief} className="rounded-full bg-paper px-3.5 py-1.5 text-[12px] font-semibold text-ink hover:bg-white">Brief</button>
        <div className="relative">
          <button onClick={() => setMenu((m) => !m)} aria-label="More" className="rounded px-1.5 py-1 text-dim hover:text-paper">⋯</button>
          {menu && (
            <div className="absolute right-0 top-9 w-56 rounded-xl border border-line bg-panel2 p-1 shadow-2xl">
              <button onClick={() => { setMenu(false); s.set({ introOpen: true }); }} className="block w-full rounded px-3 py-2 text-left text-[12.5px] text-paper hover:bg-white/5">Presenter intro <span className="float-right font-mono text-[10.5px] text-dim">P</span></button>
              <button onClick={reset} className="block w-full rounded px-3 py-2 text-left text-[12.5px] text-paper hover:bg-white/5">Reset demo board</button>
              <a href="/demo-site/calder/leadership.html" target="_blank" rel="noreferrer" className="block rounded px-3 py-2 text-[12.5px] text-paper hover:bg-white/5">Open demo documents</a>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
