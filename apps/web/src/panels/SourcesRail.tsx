import { useMemo } from 'react';
import { AppBadge } from '../board/glyphs';
import { deriveSources, useBoard } from '../live/store';

export function SourcesRail() {
  const entities = useBoard((s) => s.entities), edges = useBoard((s) => s.edges), highlight = useBoard((s) => s.highlight), set = useBoard((s) => s.set);
  const sources = useMemo(() => deriveSources(entities, edges), [entities, edges]);
  const groups = useMemo(() => { const m = new Map<string, typeof sources>(); for (const x of sources) (m.get(x.app) ?? m.set(x.app, []).get(x.app)!).push(x); return [...m.entries()]; }, [sources]);
  return (
    <aside className="thin-scroll hidden w-[260px] shrink-0 overflow-y-auto border-r border-white/[.06] bg-panel lg:block">
      <div className="sticky top-0 border-b border-line bg-panel px-4 py-3">
        <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] text-dim">Sources</div>
        <div className="mt-0.5 text-[11.5px] text-dim/80">Built from what was pointed at. Nothing uploaded.</div>
      </div>
      {groups.length === 0 && <p className="px-4 py-6 text-[12.5px] leading-relaxed text-dim">No sources yet. Point at a document in any app, hold the VoiceOS trigger and say what it means.</p>}
      {groups.map(([app, list]) => (
        <section key={app} className="px-2 py-2">
          <div className="flex items-center gap-2 px-2 py-1.5"><AppBadge app={app} /><span className="font-mono text-[11px] text-dim">{app}</span></div>
          {list.map((src) => {
            const on = highlight?.label === src.title;
            return (
              <button key={src.title} onClick={() => set(on ? { highlight: null } : { highlight: { label: src.title, entityIds: src.entityIds, edgeIds: src.edgeIds }, activeAlertId: null, trace: null })}
                className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] leading-snug transition-colors ${on ? 'bg-red/20 text-white' : 'text-paper/90 hover:bg-white/5'}`}>
                <span className="break-all">{src.title}</span><span className="mt-0.5 shrink-0 font-mono text-[10.5px] text-dim">({src.count})</span>
              </button>
            );
          })}
        </section>
      ))}
    </aside>
  );
}
