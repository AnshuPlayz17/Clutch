import { positions } from '../board/layout';
import type { Alert, Capture, Edge, Entity, Flag, Focus, Photo } from '../types';
import { useBoard } from './store';

const byId = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]));
type Msg = { type: string; payload: any };

function apply({ type, payload: p }: Msg) {
  const s = useBoard.getState();
  const now = performance.now();
  switch (type) {
    case 'snapshot':
      return s.set({
        loaded: true, name: p.name, subtitle: p.subtitle, entities: byId<Entity>(p.entities), edges: byId<Edge>(p.edges), flags: p.flags, alerts: p.alerts, captures: p.captures,
        focus: { filter: 'all', depth: 1 }, adapterSeenAt: p.adapter?.lastSeenAt ?? null, adapterConnected: !!p.adapter?.lastSeenAt && Date.now() - p.adapter.lastSeenAt < 10_000,
        selection: null, activeAlertId: null, bannerAlertId: null, trace: null, highlight: null, newEntities: {}, newEdges: {}, cuts: [], ghosts: [],
        photos: byId<Photo>(p.photos ?? []), findings: null, background: null, analyzing: null,
        camera: { ids: [], nonce: Date.now() },
      });
    case 'entity.created': {
      const e = p as Entity;
      return s.set({ entities: { ...s.entities, [e.id]: e }, newEntities: { ...s.newEntities, [e.id]: now } });
    }
    case 'entity.updated': return s.set({ entities: { ...s.entities, [p.id]: p as Entity } });
    case 'entity.removed': {
      const { [p.id]: _gone, ...rest } = s.entities;
      return s.set({ entities: rest, selection: s.selection?.id === p.id ? null : s.selection });
    }
    case 'entity.merged': {
      const gone = s.entities[p.mergedId];
      const { [p.mergedId]: _g, ...rest } = s.entities;
      const edges = { ...s.edges };
      for (const e of p.edges as Edge[]) edges[e.id] = e;
      const from = positions.get(p.mergedId);
      s.set({
        entities: { ...rest, [p.keptId]: p.entity }, edges, flags: s.flags.map((f) => (f.targetId === p.mergedId ? { ...f, targetId: p.keptId } : f)),
        ghosts: gone && from ? [...s.ghosts, { entity: gone, intoId: p.keptId, at: now, from: { x: from.x, y: from.y } }] : s.ghosts,
        selection: s.selection?.id === p.mergedId ? { kind: 'entity', id: p.keptId } : s.selection,
      });
      return s.frame([p.keptId]);
    }
    case 'edge.created': {
      const e = p as Edge;
      s.set({ edges: { ...s.edges, [e.id]: e }, newEdges: { ...s.newEdges, [e.id]: now } });
      return s.frame([e.from, e.to]);
    }
    case 'edge.updated': return s.set({ edges: { ...s.edges, [p.id]: p as Edge } });
    case 'edge.removed': {
      const e = s.edges[p.id];
      const { [p.id]: _gone, ...rest } = s.edges;
      const a = e && positions.get(e.from), b = e && positions.get(e.to);
      return s.set({ edges: rest, cuts: e && a && b && p.reason !== 'merge' ? [...s.cuts, { edge: e, at: now, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } }] : s.cuts, selection: s.selection?.id === p.id ? null : s.selection });
    }
    case 'flag.created': return s.set({ flags: [...s.flags, p as Flag] });
    case 'flag.updated': return s.set({ flags: s.flags.map((f) => (f.id === p.id ? (p as Flag) : f)) });
    case 'flag.removed': return s.set({ flags: s.flags.filter((f) => f.id !== p.id) });
    case 'alert.raised': {
      const a = p as Alert;
      s.set({ alerts: [...s.alerts.filter((x) => x.id !== a.id), a] });
      // Let the closing string finish drawing before the board dims around the loop.
      return void setTimeout(() => { useBoard.getState().set({ bannerAlertId: a.id }); useBoard.getState().showAlert(a.id); }, 900);
    }
    case 'alert.updated': return s.set({ alerts: s.alerts.map((x) => (x.id === p.id ? (p as Alert) : x)) });
    case 'alert.removed': return s.set({ alerts: s.alerts.filter((x) => x.id !== p.id), activeAlertId: s.activeAlertId === p.id ? null : s.activeAlertId, bannerAlertId: s.bannerAlertId === p.id ? null : s.bannerAlertId, selection: s.selection?.id === p.id ? null : s.selection });
    case 'capture.logged': {
      const c = p as Capture;
      return s.set({ captures: [...s.captures.filter((x) => x.id !== c.id), c].slice(-60), listening: null, replayUntil: c.replay ? Date.now() + 15_000 : s.replayUntil });
    }
    case 'capture.updated': return s.set({ captures: s.captures.map((c) => (c.id === p.id ? { ...c, ...p } : c)) });
    case 'voice.listening': if (!p.replay) s.set({ heardVoice: true }); return s.set({ listening: { until: Date.now() + (p.transcript ? 9000 : 12_000), transcript: p.transcript, app: p.frontmostApp, replay: p.replay }, replayUntil: p.replay ? Date.now() + 15_000 : s.replayUntil });
    case 'focus.changed': {
      const f = p as Focus;
      s.set({ focus: f, trace: null, activeAlertId: f.alertId ?? (f.filter === 'alerts' ? s.alerts[s.alerts.length - 1]?.id ?? null : null), highlight: null });
      if (f.entityId) { s.set({ selection: { kind: 'entity', id: f.entityId } }); return s.frame(neighbourhood(f.entityId, f.depth)); }
      return s.frame(f.alertId ? s.alerts.find((a) => a.id === f.alertId)?.entityIds ?? [] : []);
    }
    case 'focus.path': {
      const first = p.paths[0];
      if (!first) return s.notify('No path between those two on this board.');
      s.set({ trace: { entityIds: first.entityIds, edgeIds: first.edgeIds, at: now, others: p.paths.length - 1 }, activeAlertId: null, bannerAlertId: null, highlight: null });
      return s.frame(first.entityIds);
    }
    case 'photo.analyzing': return s.set({ analyzing: { filename: p.filename, method: p.method } });
    case 'photo.added': { const ph = p as Photo; s.set({ photos: { ...s.photos, [ph.id]: ph }, analyzing: null }); return ph.entityId ? s.frame([ph.entityId]) : undefined; }
    case 'suggestions.offered': return s.set({ findings: { origin: p.origin, suggestions: p.suggestions } });
    case 'adapter.status': return s.set({ adapterConnected: !!p.connected, adapterSeenAt: p.lastSeenAt ?? s.adapterSeenAt });
  }
}

export function neighbourhood(id: string, depth: number): string[] {
  const { edges } = useBoard.getState();
  const seen = new Set([id]);
  let frontier = [id];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const e of Object.values(edges)) for (const n of frontier) {
      const o = e.from === n ? e.to : e.to === n ? e.from : null;
      if (o && !seen.has(o)) { seen.add(o); next.push(o); }
    }
    frontier = next;
  }
  return [...seen];
}

export function connect() {
  const { caseId } = useBoard.getState();
  let es: EventSource | null = null, closed = false, wasLost = false;
  const open = () => {
    es = new EventSource(`/api/stream?case=${encodeURIComponent(caseId)}`);
    es.onopen = () => { useBoard.getState().set({ sse: 'open' }); if (wasLost) useBoard.getState().notify('Reconnected to the RedString server.'); wasLost = false; };
    es.onmessage = (m) => { try { apply(JSON.parse(m.data)); } catch (err) { console.error('bad event', err); } };
    es.onerror = () => {
      if (closed) return;
      es?.close();
      if (!wasLost) useBoard.getState().notify('Lost the RedString server — reconnecting…', 'bad');
      wasLost = true;
      useBoard.getState().set({ sse: 'lost' });
      setTimeout(open, 1500);
    };
  };
  open();
  fetch('/api/health').then((r) => r.json()).then((h) => useBoard.getState().set({ integrationPath: h.integrationPath ?? null, adapterConnected: !!h.adapterConnected, vision: h.vision ?? null })).catch(() => {});
  // The adapter heartbeats the backend; poll its liveness so the status dot is honest even between events.
  const poll = setInterval(async () => {
    try { const h = await (await fetch('/api/health')).json(); useBoard.getState().set({ adapterConnected: !!h.adapterConnected, adapterSeenAt: h.lastAdapterSeenAt, integrationPath: h.integrationPath ?? null, vision: h.vision ?? null }); } catch { /* covered by the SSE toast */ }
  }, 4000);
  return () => { closed = true; es?.close(); clearInterval(poll); };
}
