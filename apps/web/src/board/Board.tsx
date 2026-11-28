import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { select } from 'd3-selection';
import 'd3-transition';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { neighbourhood } from '../live/sse';
import { FILTERS, post, useBoard } from '../live/store';
import { CONTROL, money, sentence, shortDate, type Alert, type Edge, type Entity } from '../types';
import { CARD_H, CARD_W, curve, halves, initSim, pinNode, pinOf, positions, syncSim, tilt } from './layout';
import { TypeGlyph } from './glyphs';
import { Ambience, type AmbientMode } from './Ambience';
import { CORK_LAYERS } from './textures';

const DRAW_MS = 650;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export function Board() {
  const s = useBoard();
  const host = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const [t, setT] = useState<ZoomTransform>(zoomIdentity);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const firstFit = useRef(true);
  const [size, setSize] = useState({ w: 1200, h: 800 });
  useEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /** Where a thing lifted off the cork casts its shadow: away from the lamp, which hangs above the top of the view. */
  const lightAt = (x: number, y: number, f = 1) => {
    const sx = x * t.k + t.x, sy = y * t.k + t.y;
    const dx = sx - size.w * 0.48, dy = sy + size.h * 0.3;
    const d = Math.hypot(dx, dy) || 1;
    const m = (5 + 10 * Math.min(1, d / (size.h * 1.5))) * f;
    return { x: (dx / d) * m, y: (dy / d) * m };
  };

  // ── simulation ──
  useEffect(() => initSim(bump, () => {
    const pos: Record<string, { x: number; y: number }> = {};
    for (const [id, n] of positions) pos[id] = { x: n.x, y: n.y };
    post('/positions', { positions: pos }).catch(() => {});
  }), []);
  useEffect(() => { syncSim(s.entities, s.edges); bump(); }, [s.entities, s.edges]);

  // ── pan / zoom ──
  useEffect(() => {
    const el = host.current!;
    const z = zoom<HTMLDivElement, unknown>().scaleExtent([0.2, 2.2])
      .filter((ev: Event) => ev.type === 'wheel' || !(ev.target as HTMLElement).closest('[data-nopan]'))
      .on('zoom', (ev) => { setT(ev.transform); if (ev.sourceEvent) useBoard.setState({ lastInteraction: Date.now() }); });
    zoomRef.current = z;
    select(el).call(z).on('dblclick.zoom', null);
    return () => { select(el).on('.zoom', null); };
  }, []);

  // ── camera: frame the new item and its neighbours, unless the analyst is driving ──
  useEffect(() => {
    const cam = s.camera, el = host.current, z = zoomRef.current;
    if (!cam || !el || !z || !positions.size) return;
    if (!firstFit.current && cam.ids.length && Date.now() - s.lastInteraction < 3500) return;
    const nodes = (cam.ids.length ? cam.ids : [...positions.keys()]).map((id) => positions.get(id)).filter(Boolean) as { x: number; y: number }[];
    if (!nodes.length) return;
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    const x0 = Math.min(...xs) - CARD_W, x1 = Math.max(...xs) + CARD_W, y0 = Math.min(...ys) - CARD_H * 1.4, y1 = Math.max(...ys) + CARD_H * 1.6;
    // Keep the framed cards clear of the evidence drawer and the alert banner when they are open.
    const st = useBoard.getState();
    const right = st.selection && el.clientWidth > 900 ? 360 : 0, top = st.bannerAlertId ? 96 : 44;
    const W = el.clientWidth - right, H = el.clientHeight - top;
    const k = Math.max(0.22, Math.min(1, W / (x1 - x0), H / (y1 - y0)));
    const target = zoomIdentity.translate(W / 2 - k * (x0 + x1) / 2, top + H / 2 - k * (y0 + y1) / 2).scale(k);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (firstFit.current || reduce) select(el).call(z.transform, target); else select(el).transition().duration(600).call(z.transform, target);
    firstFit.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.camera]);

  // ── animation clock: only runs while something transient is on screen ──
  const transient = Object.keys(s.newEdges).length + Object.keys(s.newEntities).length + s.cuts.length + s.ghosts.length;
  useEffect(() => {
    if (!transient) return;
    let raf = 0;
    const loop = () => {
      const now = performance.now(), st = useBoard.getState();
      const keep = (m: Record<string, number>, ms: number) => Object.fromEntries(Object.entries(m).filter(([, at]) => now - at < ms));
      const ne = keep(st.newEdges, 1700), nn = keep(st.newEntities, 1300), cuts = st.cuts.filter((c) => now - c.at < 700), ghosts = st.ghosts.filter((g) => now - g.at < 650);
      if (Object.keys(ne).length !== Object.keys(st.newEdges).length || Object.keys(nn).length !== Object.keys(st.newEntities).length || cuts.length !== st.cuts.length || ghosts.length !== st.ghosts.length)
        useBoard.setState({ newEdges: ne, newEntities: nn, cuts, ghosts });
      bump();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [transient > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useBoard.getState().paletteOpen) { useBoard.getState().clearEffects(); useBoard.getState().select(null); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const entities = Object.values(s.entities), edges = Object.values(s.edges);
  const alert = s.alerts.find((a) => a.id === s.activeAlertId) ?? null;

  // What stays lit. null = everything.
  const lit = useMemo(() => {
    const ends = (ids: Iterable<string>) => { const n = new Set<string>(); for (const id of ids) { const e = s.edges[id]; if (e) { n.add(e.from); n.add(e.to); } } return n; };
    if (alert) return { n: new Set(alert.entityIds), e: new Set(alert.edgeIds) };
    if (s.trace) return { n: new Set(s.trace.entityIds), e: new Set(s.trace.edgeIds) };
    if (s.highlight) return { n: new Set([...s.highlight.entityIds, ...ends(s.highlight.edgeIds)]), e: new Set(s.highlight.edgeIds) };
    const f = s.focus;
    const pass = (e: Edge) => f.filter === 'all' || (f.filter === 'money' && e.relation === 'paid') || (f.filter === 'control' && CONTROL.includes(e.relation)) || (f.filter === 'suspected' && e.confidence === 'suspected') || (f.filter === 'alerts' && s.alerts.some((a) => a.edgeIds.includes(e.id)));
    if (f.entityId && s.entities[f.entityId]) {
      const n = new Set(neighbourhood(f.entityId, f.depth));
      return { n, e: new Set(edges.filter((e) => n.has(e.from) && n.has(e.to) && pass(e)).map((e) => e.id)) };
    }
    if (f.filter !== 'all') { const e = new Set(edges.filter(pass).map((x) => x.id)); return { n: ends(e), e }; }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert, s.trace, s.highlight, s.focus, s.edges, s.entities, s.alerts]);

  // Parallel strings between the same two pins hang in separate lanes.
  const lanes = useMemo(() => {
    const seen = new Map<string, number>(), out: Record<string, number> = {};
    for (const e of edges) { const k = [e.from, e.to].sort().join('|'); const n = seen.get(k) ?? 0; out[e.id] = n; seen.set(k, n + 1); }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.edges]);

  const now = performance.now();
  const listening = s.listening && s.listening.until > Date.now();
  const touchedId = listening ? [...entities].sort((a, b) => b.lastTouchedAt.localeCompare(a.lastTouchedAt))[0]?.id : null;
  const geometry = (e: Edge) => {
    const a = positions.get(e.from), b = positions.get(e.to);
    if (!a || !b) return null;
    const age = s.newEdges[e.id] != null ? now - s.newEdges[e.id] : Infinity;
    const wobble = age >= DRAW_MS && age < 1700 ? 1 + 0.3 * Math.exp(-(age - DRAW_MS) / 170) * Math.cos((age - DRAW_MS) / 58) : 1;
    return { cv: curve(pinOf(a), pinOf(b), lanes[e.id] ?? 0, wobble), draw: age < DRAW_MS ? easeOut(age / DRAW_MS) : 1, fresh: age < 1700 };
  };

  // The closed path the light travels around, in the alert's loop order.
  const loopPath = (() => {
    if (!alert || alert.kind === 'shared_footprint') return null;
    const ids = alert.entityIds;
    const start = positions.get(ids[0]);
    if (!start) return null;
    let d = `M${pinOf(start).x},${pinOf(start).y}`;
    for (let i = 0; i < alert.edgeIds.length; i++) {
      const e = s.edges[alert.edgeIds[i]], a = positions.get(ids[i]), b = positions.get(ids[(i + 1) % ids.length]);
      if (!e || !a || !b) return null;
      const cv = curve(pinOf(a), pinOf(b), lanes[e.id] ?? 0);
      d += ` Q${cv.c.x.toFixed(1)},${cv.c.y.toFixed(1)} ${cv.b.x.toFixed(1)},${cv.b.y.toFixed(1)}`;
    }
    return d;
  })(); // recomputed each render on purpose: cards move

  const ambient: AmbientMode = alert ? 'alert' : s.trace ? 'trace' : listening ? 'listen' : 'idle';
  const cork = {
    backgroundImage: CORK_LAYERS.map((l) => l.image).join(','),
    backgroundSize: CORK_LAYERS.map((l) => `${l.size * t.k}px ${l.size * t.k}px`).join(','),
    backgroundPosition: `${t.x}px ${t.y}px`,
  };

  const clickBoard = (ev: React.MouseEvent) => {
    if ((ev.target as HTMLElement).closest('[data-nopan],[data-chrome]')) return;
    if (s.selection || alert || s.trace || s.highlight || s.focus.filter !== 'all' || s.focus.entityId) { s.clearEffects(); s.select(null); }
  };

  return (
    <div ref={host} onClick={clickBoard} className="wall relative h-full w-full touch-none overflow-hidden select-none">
      <div className="cork" style={cork} />
      <div className="absolute left-0 top-0 z-[1]" style={{ transform: `translate(${t.x}px,${t.y}px) scale(${t.k})`, transformOrigin: '0 0' }}>
        {/* cards */}
        {entities.map((e) => <PinCard key={e.id} e={e} k={t.k} dim={!!lit && !lit.n.has(e.id)} fresh={s.newEntities[e.id] != null} selected={s.selection?.id === e.id}
          touched={touchedId === e.id} loopIndex={alert && alert.kind !== 'shared_footprint' ? alert.entityIds.indexOf(e.id) : -1} inLoop={!!alert?.entityIds.includes(e.id)} inTrace={!!s.trace?.entityIds.includes(e.id)}
          sources={sourceCount(e, edges)} shadow={(() => { const n = positions.get(e.id); return n ? lightAt(n.x, n.y) : { x: 0, y: 8 }; })()} />)}
        {s.ghosts.map((g) => { const into = positions.get(g.intoId); const p = now - g.at > 40 && into ? into : g.from; return (
          <div key={`ghost-${g.entity.id}`} className="card ghost" style={{ transform: `translate(${p.x}px,${p.y}px) scale(${p === g.from ? 1 : 0.3})`, opacity: p === g.from ? 1 : 0 }}>
            <div className="card-face" style={{ ['--rot' as string]: `${tilt(g.entity.id)}deg` }}><span className="pushpin" /><div className="font-semibold leading-tight">{g.entity.name}</div></div>
          </div>); })}

        {/* strings */}
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1">
          <defs>
            <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b" /><feFlood floodColor="#ff2d4a" floodOpacity=".9" /><feComposite in2="b" operator="in" result="g" /><feMerge><feMergeNode in="g" /><feMergeNode in="g" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
            <filter id="strshadow" filterUnits="userSpaceOnUse" x="-20000" y="-20000" width="40000" height="40000"><feGaussianBlur stdDeviation="1.8" /></filter>
            <filter id="spark" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          </defs>
          {/* string shadows on the cork, cast away from the lamp */}
          <g filter="url(#strshadow)">
            {edges.map((e) => {
              const g = geometry(e); if (!g) return null;
              const o = lightAt(g.cv.mid.x, g.cv.mid.y, 1.3);
              return <path key={e.id} d={g.cv.d} transform={`translate(${o.x.toFixed(1)},${o.y.toFixed(1)})`} fill="none" stroke="rgba(0,0,0,.7)" strokeWidth={2.6} strokeLinecap="round"
                pathLength={g.draw < 1 ? 1 : undefined} strokeDasharray={g.draw < 1 ? `${g.draw} 1.01` : e.confidence === 'suspected' ? '6 5' : undefined} opacity={lit && !lit.e.has(e.id) ? 0.12 : 1} style={{ transition: 'opacity .4s' }} />;
            })}
          </g>
          {edges.map((e) => {
            const g = geometry(e); if (!g) return null;
            const inLoop = !!alert?.edgeIds.includes(e.id), traceIdx = s.trace ? s.trace.edgeIds.indexOf(e.id) : -1;
            const drawing = g.draw < 1, dashed = e.confidence === 'suspected' && !drawing;
            const dash = drawing ? `${g.draw} 1.01` : dashed ? '6 5' : undefined;
            return (
              <g key={e.id} className={`string-group ${lit && !lit.e.has(e.id) ? 'dim' : ''} ${traceIdx >= 0 ? 'in-trace' : ''}`} filter={inLoop ? 'url(#glow)' : undefined}>
                <path className="string" d={g.cv.d} strokeWidth={inLoop ? 3.2 : s.selection?.id === e.id ? 3.2 : 2.5} pathLength={drawing ? 1 : undefined} strokeDasharray={dash} style={traceIdx >= 0 ? { animationDelay: `${traceIdx * 380}ms` } : undefined} />
                {!drawing && !dashed && <path className="string fiber" d={g.cv.d} strokeWidth={1.2} strokeDasharray="0.7 2.3" />}
                {!drawing && <path className="string sheen" d={g.cv.d} strokeWidth={0.7} strokeDasharray={dashed ? '6 5' : undefined} transform="translate(-0.4,-0.7)" />}
                <path className="string-hit" d={g.cv.d} data-nopan onClick={(ev) => { ev.stopPropagation(); s.select({ kind: 'edge', id: e.id }); }}><title>{e.label}</title></path>
              </g>
            );
          })}
          {s.cuts.map((c) => { const cv = curve(pinOf(c.a), pinOf(c.b)); const [l, r] = halves(cv.a, cv.c, cv.b); return <g key={`cut-${c.edge.id}`}><path className="cut-half l" d={l} /><path className="cut-half r" d={r} /></g>; })}
          {loopPath && <circle className="particle" r={5} fill="#fff" filter="url(#spark)"><animateMotion dur="2.4s" repeatCount="indefinite" path={loopPath} /></circle>}
        </svg>

        {/* string tags */}
        {edges.map((e) => {
          const g = geometry(e); if (!g) return null;
          const text = e.relation === 'paid' && e.amount != null ? `${money(e.amount, e.currency)}${e.date ? ` · ${shortDate(e.date)}` : ''}` : e.label;
          if (!text) return null;
          return <div key={e.id} data-nopan onClick={(ev) => { ev.stopPropagation(); s.select({ kind: 'edge', id: e.id }); }}
            className={`tag ${e.relation === 'paid' ? 'money' : ''} ${e.confidence === 'suspected' ? 'suspected' : ''} ${lit && !lit.e.has(e.id) ? 'dim' : ''} ${g.fresh ? 'fresh' : ''}`}
            style={{ transform: `translate(${g.cv.mid.x}px,${g.cv.mid.y}px) translate(-50%,-50%) rotate(${tilt(e.id) * 0.8}deg)` }}>{text}{e.confidence === 'suspected' ? ' ?' : ''}</div>;
        })}

        {/* hunches */}
        {s.flags.map((f, i) => {
          const n = positions.get(f.targetId); if (!n) return null;
          const stack = s.flags.slice(0, i).filter((x) => x.targetId === f.targetId).length;
          return <div key={f.id} data-nopan onClick={(ev) => { ev.stopPropagation(); s.select({ kind: 'entity', id: f.targetId }); }} className={`hunch ${lit && !lit.n.has(f.targetId) ? 'dim' : ''}`}
            style={{ transform: `translate(${n.x + 74 + stack * 16}px,${n.y + 26 + stack * 22}px) rotate(${3 - stack * 2}deg)` }}>{f.note}</div>;
        })}
      </div>

      <Ambience mode={ambient} />

      {/* board chrome */}
      <div data-chrome className="absolute left-3 top-3 z-[3] flex flex-wrap items-center gap-1.5">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => post('/focus', { filter: f.id }).catch((e) => s.notify(e.message, 'bad'))}
            className={`rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors ${s.focus.filter === f.id && !s.focus.entityId ? 'border-paper bg-paper text-ink' : 'glass text-paper/70 hover:text-paper'}`}>{f.label}</button>
        ))}
        {s.alerts.map((a) => <AlertChip key={a.id} a={a} active={a.id === s.activeAlertId} onClick={() => { const off = a.id === s.activeAlertId; s.select(off ? null : { kind: 'alert', id: a.id }); s.showAlert(off ? null : a.id); }} />)}
      </div>
      {s.trace && <div data-chrome className="glass absolute bottom-4 left-1/2 z-[3] -translate-x-1/2 rounded-full px-4 py-1.5 font-mono text-[11px] text-amber">
        Path · {s.trace.edgeIds.length} hop{s.trace.edgeIds.length === 1 ? '' : 's'}{s.trace.others > 0 ? ` · ${s.trace.others} other path${s.trace.others > 1 ? 's' : ''}` : ''} · Esc to clear</div>}
      <div className="pointer-events-none absolute bottom-2 right-3 z-[3] font-mono text-[10px] tracking-wider text-dim/70">Fictional case — all names invented</div>
    </div>
  );
}

function sourceCount(e: Entity, edges: Edge[]): number {
  const set = new Set<string>();
  for (const ev of e.evidence) if (ev.sourceTitle) set.add(ev.sourceTitle);
  for (const x of edges) if (x.from === e.id || x.to === e.id) for (const ev of x.evidence) if (ev.sourceTitle) set.add(ev.sourceTitle);
  return set.size;
}

function AlertChip({ a, active, onClick }: { a: Alert; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} title={a.summary} className={`glass flex items-center gap-1.5 rounded-full !border px-3 py-1 text-[11.5px] font-medium transition-colors ${active ? '!border-red !bg-red text-white' : a.severity === 'high' ? '!border-red/60 text-red hover:!bg-red/20' : '!border-amber/40 text-amber hover:!bg-amber/15'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : a.severity === 'high' ? 'bg-red' : 'bg-amber'}`} />{sentence(a.title)}{a.unconfirmed ? ' · unconfirmed' : ''}
    </button>
  );
}

function PinCard({ e, k, dim, fresh, selected, touched, inLoop, inTrace, loopIndex, sources, shadow }: { e: Entity; k: number; dim: boolean; fresh: boolean; selected: boolean; touched: boolean; inLoop: boolean; inTrace: boolean; loopIndex: number; sources: number; shadow: { x: number; y: number } }) {
  const n = positions.get(e.id);
  const drag = useRef<{ x: number; y: number; nx: number; ny: number; moved: boolean } | null>(null);
  if (!n) return null;
  const down = (ev: React.PointerEvent) => { (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId); drag.current = { x: ev.clientX, y: ev.clientY, nx: n.x, ny: n.y, moved: false }; };
  const move = (ev: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    useBoard.setState({ lastInteraction: Date.now() });
    pinNode(e.id, d.nx + dx / k, d.ny + dy / k);
  };
  const up = () => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    if (d.moved) post('/positions', { positions: { [e.id]: { x: n.x, y: n.y } } }).catch(() => {});
    else useBoard.getState().select({ kind: 'entity', id: e.id });
  };
  const sub = e.role ?? e.details ?? e.type;
  return (
    <div data-nopan className={`card ${dim ? 'dim' : ''} ${fresh ? 'fresh' : ''} ${selected ? 'selected' : ''} ${touched ? 'touched' : ''} ${inLoop ? 'in-loop' : ''} ${inTrace ? 'in-trace' : ''}`}
      style={{ transform: `translate(${n.x}px,${n.y}px)`, zIndex: selected || inLoop ? 2 : 1, ['--rot' as string]: `${tilt(e.id)}deg`, ['--sx' as string]: `${shadow.x.toFixed(1)}px`, ['--sy' as string]: `${shadow.y.toFixed(1)}px` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onClick={(ev) => ev.stopPropagation()}
      onDoubleClick={() => post('/focus', { entity: e.name, depth: 1 }).catch(() => {})}>
      {e.type === 'person' && <Polaroid id={e.id} />}
      <div className={`card-face ${e.photoId ? 'photo-print' : ''}`}>
        <span className="pin-shadow" />
        <span className="pushpin" />
        {e.photoId && <img className="print-img" src={`/api/photos/${e.photoId}/image`} alt="" draggable={false} />}
        {loopIndex >= 0 && <span className="loop-badge">{loopIndex + 1}</span>}
        {e.photoId ? <div className="print-caption">{e.name}</div> : <>
        <div className="flex items-start gap-1.5">
          <span className="mt-[1px] shrink-0 text-ink/55"><TypeGlyph type={e.type} /></span>
          <div className="line-clamp-2 text-[14px] font-semibold leading-[1.15] tracking-[-0.015em]">{e.name}</div>
        </div>
        <div className="absolute bottom-[8px] left-[11px] right-[40px] truncate text-[11px] text-ink/55">{sub}</div>
        {sources > 0 && <span className="absolute bottom-[7px] right-[8px] rounded-sm bg-ink/80 px-1.5 py-[1px] font-mono text-[9.5px] text-paper" title={`${sources} source document${sources === 1 ? '' : 's'}`}>{sources}</span>}
        </>}
      </div>
    </div>
  );
}

/** An unidentified-subject photo clipped behind every person card. A silhouette, never a real face. */
function Polaroid({ id }: { id: string }) {
  return (
    <div className="polaroid" style={{ ['--prot' as string]: `${7 + tilt(id) * 2}deg` }}>
      <div className="photo">
        <svg viewBox="0 0 44 46" width="100%" height="100%" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <circle cx="22" cy="18" r="8.5" fill="#1d1c1a" />
          <path d="M3 47c1.5-12 9-17.5 19-17.5S39.5 35 41 47z" fill="#1d1c1a" />
        </svg>
      </div>
      <span className="tape" />
    </div>
  );
}
