import type { CaseState, Edge } from './types';
import { DEFAULT_LABEL, RELATION_TEXT } from './types';

export interface Hop { from: string; fromId: string; relationText: string; to: string; toId: string; edgeId: string; sourceApp?: string; sourceTitle?: string; confidence: string; label?: string }
export interface TracePath { entityIds: string[]; edgeIds: string[]; hops: Hop[]; text: string }

export function hopFor(state: CaseState, edge: Edge, fromId: string): Hop {
  const forward = edge.from === fromId;
  const toId = forward ? edge.to : edge.from;
  const name = (id: string) => state.entities.find((e) => e.id === id)?.name ?? '?';
  let text = RELATION_TEXT[edge.relation][forward ? 0 : 1];
  const label = edge.label && edge.label !== DEFAULT_LABEL[edge.relation] ? edge.label : undefined;
  if (label) {
    // Verb labels ("emailed", "approved payment to") read as-is; role labels ("CFO") read as "is CFO of".
    const verb = /(ed|ed to|to|with)$/i.test(label) || /^(approved|paid|emailed|wrote|sent|signed)\b/i.test(label);
    if (edge.relation === 'paid') text += ` (${label})`;
    else if (verb) text = forward ? label : `← ${label}`;
    else text = forward ? `is ${label} of` : `has ${label}`;
    if (edge.relation === 'other') text = forward ? `— ${label} →` : `← ${label} —`;
  }
  const ev = edge.evidence[edge.evidence.length - 1];
  return { from: name(fromId), fromId, relationText: text, to: name(toId), toId, edgeId: edge.id, sourceApp: ev?.sourceApp, sourceTitle: ev?.sourceTitle, confidence: edge.confidence, label: edge.label };
}

/** Up to `limit` shortest simple paths, graph treated as undirected. */
export function trace(state: CaseState, fromId: string, toId: string, maxHops = 4, limit = 3): TracePath[] {
  if (fromId === toId) return [];
  const adj = new Map<string, Edge[]>();
  for (const e of state.edges) {
    (adj.get(e.from) ?? adj.set(e.from, []).get(e.from)!).push(e);
    (adj.get(e.to) ?? adj.set(e.to, []).get(e.to)!).push(e);
  }
  const found: { nodes: string[]; edges: Edge[] }[] = [];
  let frontier: { nodes: string[]; edges: Edge[] }[] = [{ nodes: [fromId], edges: [] }];
  for (let depth = 0; depth < maxHops && found.length < limit && frontier.length; depth++) {
    const next: typeof frontier = [];
    for (const p of frontier) {
      const last = p.nodes[p.nodes.length - 1];
      for (const e of adj.get(last) ?? []) {
        const other = e.from === last ? e.to : e.from;
        if (p.nodes.includes(other)) continue;
        const np = { nodes: [...p.nodes, other], edges: [...p.edges, e] };
        if (other === toId) found.push(np); else next.push(np);
      }
    }
    frontier = next.slice(0, 5000);
  }
  return found.slice(0, limit).map((p) => {
    const hops = p.edges.map((e, i) => hopFor(state, e, p.nodes[i]));
    return {
      entityIds: p.nodes, edgeIds: p.edges.map((e) => e.id), hops,
      text: hops.map((h, i) => (i === 0 ? `${h.from} ${h.relationText} ${h.to}` : `${h.relationText} ${h.to}`)).join(', which '),
    };
  });
}
