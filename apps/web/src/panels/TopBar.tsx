import { useEffect, useRef, useState } from 'react';
import { post, uploadPhoto, useBoard } from '../live/store';

export function TopBar() {
  const s = useBoard();
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select')) { e.preventDefault(); searchRef.current?.focus(); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    try { await post('/focus', { entity: q.trim(), depth: 1 }); setQ(''); searchRef.current?.blur(); } catch (err) { s.notify((err as Error).message, 'bad'); }
  };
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
        <div className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.01em] text-paper">
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 5 Q9 12 15 4" fill="none" stroke="var(--color-red)" strokeWidth="1.6" /><path d="M3 5 Q5 14 10 15" fill="none" stroke="var(--color-red)" strokeWidth="1.6" /><circle cx="3" cy="5" r="2" fill="#EEEBE4" /><circle cx="15" cy="4" r="2" fill="#EEEBE4" /><circle cx="10" cy="15" r="2" fill="#EEEBE4" /></svg>
          <span className="hidden sm:inline">RedString</span>
        </div>
        <span className="hidden h-4 w-px bg-line md:block" />
        <div className="hidden truncate text-[13px] text-dim md:block"><span className="font-medium text-paper">{s.name || '…'}</span>{s.subtitle ? ` — ${s.subtitle}` : ''}</div>
      </div>

      <div className="mx-auto flex min-w-0 shrink-0 items-center gap-3 whitespace-nowrap rounded-full border border-white/[.08] bg-white/[.03] px-3.5 py-1.5">
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-paper">
          <span className={`h-1.5 w-1.5 rounded-full ${s.sse === 'open' ? 'bg-red live-dot' : 'bg-dim'}`} />{s.sse === 'open' ? 'Live' : 'Offline'}
        </span>
        <span className="h-3.5 w-px shrink-0 bg-line" />
        <span className="flex items-center gap-1.5 text-[12px] text-dim" title={s.adapterConnected ? 'The RedString VoiceOS integration is running and talking to this server.' : 'Install the RedString integration: VoiceOS → Settings → Agent Mode → Integrations → Install from folder.'}>
          <span className={`h-2 w-2 rounded-full ${s.adapterConnected ? 'bg-ok' : 'bg-zinc-600'}`} />
          <span className="hidden sm:inline">VoiceOS {s.adapterConnected ? 'connected' : 'not connected'}</span>
        </span>
        <span className={`wave ${listening ? 'on' : ''} flex h-4 items-center`} aria-label={listening ? 'Analyst is speaking' : undefined}><i /><i /><i /><i /><i /></span>
        {replay && <span className="rounded bg-amber px-1.5 py-0.5 text-[10.5px] font-semibold text-ink" title="Scripted backup replay through the same backend API — not a live VoiceOS capture.">Replay<span className="hidden sm:inline"> · not live</span></span>}
      </div>

      <div className="flex items-center gap-4">
        {live.length > 0 && (
          <div className="hidden items-center gap-1.5 whitespace-nowrap text-[12px] 2xl:flex" title="Captures made by voice, with no typing. Time is from speech heard to board updated.">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            <span className="font-medium text-paper">{live.length} hands-free</span>
            <span className="text-dim">· 0 keystrokes{avg != null ? ` · ${avg.toFixed(1)} s avg` : ''}</span>
          </div>
        )}
        <div className="hidden items-center gap-3.5 whitespace-nowrap xl:flex">
          {counts.map(([label, n]) => (
            <div key={label} className="flex items-baseline gap-1.5"><span className={`text-[14px] font-semibold tabular-nums ${label === 'Alerts' && n ? 'text-red' : 'text-paper'}`}>{n}</span><span className="text-[12px] text-dim">{label.toLowerCase()}</span></div>
          ))}
        </div>
        <form onSubmit={find} className="hidden lg:block">
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} list="entity-names" placeholder="Find on board  /" aria-label="Find an entity on the board"
            className="w-[170px] rounded-md border border-line bg-white/[.03] px-2.5 py-1.5 text-[12.5px] text-paper placeholder:text-dim/70 focus:w-[220px] focus:border-paper/40 focus:outline-none transition-[width]" />
          <datalist id="entity-names">{Object.values(s.entities).map((e) => <option key={e.id} value={e.name} />)}</datalist>
        </form>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPhoto(f); e.target.value = ''; }} />
        <button onClick={() => fileRef.current?.click()} className="whitespace-nowrap rounded-md border border-line px-3 py-1.5 text-[12px] font-medium text-paper hover:border-paper/40" title="Analyse a photo or screenshot. You can also drop one on the board or paste with ⌘V.">Add evidence</button>
        <button onClick={() => s.set({ paletteOpen: true })} className="hidden rounded border border-line px-2 py-1 font-mono text-[10.5px] text-dim hover:text-paper sm:block" title="Add an entity or string by typing">⌘K</button>
        <button onClick={openBrief} className="rounded-md bg-paper px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-white">Brief</button>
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
