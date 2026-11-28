import { forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import type { Edge, Entity } from '../types';

export const CARD_W = 170, CARD_H = 86;
export interface Node extends SimulationNodeDatum { id: string; x: number; y: number }
type Link = SimulationLinkDatum<Node> & { id: string };

/** Live card centres, shared with the event layer so removed strings and merged cards can animate from where they were. */
export const positions = new Map<string, Node>();
let sim: Simulation<Node, Link> | null = null;
let onTick: () => void = () => {};
let onSettle: () => void = () => {};

export function initSim(tick: () => void, settle: () => void) {
  onTick = tick; onSettle = settle;
  sim?.stop();
  sim = forceSimulation<Node, Link>([])
    .force('charge', forceManyBody<Node>().strength(-900).distanceMax(520))
    .force('collide', forceCollide<Node>(110).strength(0.9))
    .force('link', forceLink<Node, Link>([]).id((d) => d.id).distance(220).strength(0.12))
    .alphaDecay(0.06).velocityDecay(0.5)
    .on('tick', () => onTick()).on('end', () => onSettle());
  sim.stop();
  return () => { sim?.stop(); sim = null; };
}

/** Reconcile the simulation with the board. Seeded cards stay put; new cards find room near their neighbours. */
export function syncSim(entities: Record<string, Entity>, edges: Record<string, Edge>) {
  if (!sim) return;
  let changed = false;
  for (const id of [...positions.keys()]) if (!entities[id]) { positions.delete(id); changed = true; }
  for (const e of Object.values(entities)) {
    let n = positions.get(e.id);
    if (!n) {
      const anchor = Object.values(edges).map((x) => (x.from === e.id ? positions.get(x.to) : x.to === e.id ? positions.get(x.from) : undefined)).find(Boolean);
      const p = e.pos ?? (anchor ? { x: anchor.x + 160, y: anchor.y - 60 } : { x: (positions.size % 5) * 230 - 460, y: Math.floor(positions.size / 5) * 170 - 170 });
      n = { id: e.id, x: p.x, y: p.y };
      positions.set(e.id, n);
      changed = true;
    }
    if (e.fixed && n.fx == null) { n.fx = n.x; n.fy = n.y; }
  }
  const links: Link[] = Object.values(edges).filter((e) => positions.has(e.from) && positions.has(e.to)).map((e) => ({ id: e.id, source: e.from, target: e.to }));
  sim.nodes([...positions.values()]);
  (sim.force('link') as ReturnType<typeof forceLink<Node, Link>>).links(links);
  if (changed) sim.alpha(0.5).restart(); else onTick();
}

export function pinNode(id: string, x: number, y: number) {
  const n = positions.get(id);
  if (!n) return;
  n.fx = n.x = x; n.fy = n.y = y;
  onTick();
}
export const simRunning = () => !!sim && sim.alpha() > sim.alphaMin();

/** Stable ±2° tilt per card, seeded by id. */
export function tilt(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (((h >>> 0) % 4000) / 1000) - 2;
}
export const pinOf = (n: { x: number; y: number }) => ({ x: n.x, y: n.y - CARD_H / 2 + 5 });

/** A string between two pins: a quadratic that sags under its own weight. */
export function curve(a: { x: number; y: number }, b: { x: number; y: number }, lane = 0, sagScale = 1) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const sag = (Math.min(80, len * 0.12) + lane * 46) * sagScale;
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag };
  const mid = { x: 0.25 * a.x + 0.5 * c.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * c.y + 0.25 * b.y };
  return { a, b, c, mid, len, d: `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}` };
}
/** Split a quadratic at t=0.5 (de Casteljau) so a cut string can fall as two halves. */
export function halves(a: { x: number; y: number }, c: { x: number; y: number }, b: { x: number; y: number }) {
  const ac = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, cb = { x: (c.x + b.x) / 2, y: (c.y + b.y) / 2 };
  const m = { x: (ac.x + cb.x) / 2, y: (ac.y + cb.y) / 2 };
  return [`M${a.x},${a.y} Q${ac.x},${ac.y} ${m.x},${m.y}`, `M${m.x},${m.y} Q${cb.x},${cb.y} ${b.x},${b.y}`];
}
