import { create } from 'zustand';
import type { Alert, Capture, Edge, Entity, Filter, Flag, Focus, Source } from '../types';

export type Selection = { kind: 'entity' | 'edge' | 'alert'; id: string } | null;
export interface CutEdge { edge: Edge; at: number; a: { x: number; y: number }; b: { x: number; y: number } }
export interface MergeGhost { entity: Entity; intoId: string; at: number; from: { x: number; y: number } }
export interface TraceState { entityIds: string[]; edgeIds: string[]; at: number; others: number }

interface State {
  caseId: string; name: string; subtitle: string; loaded: boolean;
  entities: Record<string, Entity>; edges: Record<string, Edge>; flags: Flag[]; alerts: Alert[]; captures: Capture[];
  adapterSeenAt: number | null; adapterConnected: boolean; sse: 'connecting' | 'open' | 'lost';
  selection: Selection; activeAlertId: string | null; bannerAlertId: string | null; trace: TraceState | null;
  focus: Focus; highlight: { label: string; entityIds: string[]; edgeIds: string[] } | null;
  listening: { until: number; transcript?: string; app?: string; replay?: boolean } | null;
  newEntities: Record<string, number>; newEdges: Record<string, number>; cuts: CutEdge[]; ghosts: MergeGhost[];
  camera: { ids: string[]; nonce: number } | null; lastInteraction: number; toast: { text: string; tone: 'info' | 'bad'; nonce: number } | null;
  paletteOpen: boolean; replayUntil: number; introOpen: boolean;
  integrationPath: string | null; heardVoice: boolean;
  set: (p: Partial<State>) => void;
  select: (s: Selection) => void;
  showAlert: (id: string | null) => void;
  clearEffects: () => void;
  notify: (text: string, tone?: 'info' | 'bad') => void;
  frame: (ids: string[]) => void;
}

export const useBoard = create<State>((set, get) => ({
  caseId: new URLSearchParams(location.search).get('case') ?? 'calder', name: '', subtitle: '', loaded: false,
  entities: {}, edges: {}, flags: [], alerts: [], captures: [],
  adapterSeenAt: null, adapterConnected: false, sse: 'connecting',
  selection: null, activeAlertId: null, bannerAlertId: null, trace: null,
  focus: { filter: 'all', depth: 1 }, highlight: null, listening: null,
  newEntities: {}, newEdges: {}, cuts: [], ghosts: [], camera: null, lastInteraction: 0, toast: null, paletteOpen: false, replayUntil: 0, introOpen: new URLSearchParams(location.search).has('intro'),
  integrationPath: null, heardVoice: false,
  set: (p) => set(p),
  select: (selection) => set({ selection }),
  showAlert: (id) => {
    const a = get().alerts.find((x) => x.id === id);
    set({ activeAlertId: id, trace: null, highlight: null });
    if (a) get().frame(a.entityIds);
  },
  clearEffects: () => set({ activeAlertId: null, bannerAlertId: null, trace: null, highlight: null, focus: { filter: 'all', depth: 1 } }),
  notify: (text, tone = 'info') => set({ toast: { text, tone, nonce: Date.now() } }),
  frame: (ids) => set({ camera: { ids, nonce: Date.now() + Math.random() } }),
}));

export const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'money', label: 'Money' }, { id: 'control', label: 'Control' }, { id: 'suspected', label: 'Suspected' }, { id: 'alerts', label: 'Alerts' }];

/** Sources rail, derived from evidence on the board (nothing is stored separately). */
export function deriveSources(entities: Record<string, Entity>, edges: Record<string, Edge>): Source[] {
  const m = new Map<string, Source>();
  const add = (title: string | undefined, app: string | undefined, kind: 'entityIds' | 'edgeIds', id: string) => {
    if (!title) return;
    const key = `${app ?? ''}|${title}`;
    const s = m.get(key) ?? m.set(key, { title, app: app ?? 'Unknown', count: 0, entityIds: [], edgeIds: [] }).get(key)!;
    s.count++;
    if (!s[kind].includes(id)) s[kind].push(id);
  };
  for (const e of Object.values(entities)) for (const ev of e.evidence) add(ev.sourceTitle, ev.sourceApp, 'entityIds', e.id);
  for (const e of Object.values(edges)) for (const ev of e.evidence) add(ev.sourceTitle, ev.sourceApp, 'edgeIds', e.id);
  return [...m.values()].sort((a, b) => a.app.localeCompare(b.app) || a.title.localeCompare(b.title));
}

export async function post<T = unknown>(path: string, body: unknown = {}, method = 'POST'): Promise<T> {
  const res = await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ caseId: useBoard.getState().caseId, ...(body as object) }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Request failed (${res.status})`);
  return json as T;
}
