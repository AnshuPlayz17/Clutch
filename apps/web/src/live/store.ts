import { create } from 'zustand';
import type { Alert, Background, Capture, Edge, Entity, Filter, Flag, Focus, Photo, Source, Suggestion } from '../types';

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
  integrationPath: string | null; heardVoice: boolean; vision: 'claude' | 'ocr' | null;
  photos: Record<string, Photo>;
  findings: { origin: { kind: 'photo' | 'background'; label: string }; suggestions: Suggestion[] } | null;
  analyzing: { filename: string; method: string } | null;
  background: (Background & { loading?: boolean }) | null;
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
  integrationPath: null, heardVoice: false, vision: null, photos: {}, findings: null, analyzing: null, background: null,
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

/** Shrink a photo in the browser before upload: retina screenshots are often over Claude's 5 MB image limit. */
export async function fileToDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(file); });
  const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('That file is not an image the browser can read.')); i.src = raw; });
  const max = 2200, scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  if (scale === 1 && file.size < 3_500_000 && /png|jpeg|webp/.test(file.type)) return raw;
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}
export async function uploadPhoto(file: File, near?: string) {
  const s = useBoard.getState();
  if (!file.type.startsWith('image/')) { s.notify('Drop an image: a photo or a screenshot.', 'bad'); return; }
  s.set({ analyzing: { filename: file.name, method: s.vision ?? 'ocr' } });
  try {
    const dataUrl = await fileToDataUrl(file);
    await post('/photos', { filename: file.name || 'Pasted image.png', dataUrl, near });
  } catch (err) {
    s.notify((err as Error).message, 'bad');
  } finally {
    useBoard.getState().set({ analyzing: null });
  }
}
export async function runBackground(name: string) {
  const s = useBoard.getState();
  s.set({ background: { name, onBoard: false, type: '', hits: [], documents: [], suggestions: [], registry: { records: [], checked: false }, summary: '', loading: true } });
  try { s.set({ background: await post<Background>('/background', { name }) }); }
  catch (err) { s.set({ background: null }); s.notify((err as Error).message, 'bad'); }
}
export async function acceptSuggestions(ids?: string[]) {
  const s = useBoard.getState();
  try {
    const r = await post<{ summary: string; added: unknown[] }>('/suggestions/accept', { ids, turn: { frontmostApp: 'RedString' } });
    const mark = (list: Suggestion[]) => list.map((x) => (!ids || ids.includes(x.id) ? { ...x, onBoard: true } : x));
    const st = useBoard.getState();
    st.set({
      findings: st.findings ? { ...st.findings, suggestions: mark(st.findings.suggestions) } : null,
      background: st.background ? { ...st.background, suggestions: mark(st.background.suggestions) } : null,
    });
    s.notify(r.summary.split(' ALERT')[0]);
  } catch (err) { s.notify((err as Error).message, 'bad'); }
}
