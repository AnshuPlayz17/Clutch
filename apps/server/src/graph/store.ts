import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { reconcile } from './detectors';
import { resolve, normalise, tokens, type Resolution } from './resolve';
import { trace as tracePaths, hopFor, type TracePath } from './trace';
import type { Alert, Capture, CaseState, Confidence, Edge, Entity, EntityType, Evidence, Flag, Focus, Photo, Relation, Suggestion, TurnMeta, UndoLog } from './types';
import { addPhotoDoc, removePhotoDoc } from '../evidence/locker';
import { DEFAULT_LABEL, money } from './types';

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

// ───────────────────────── event hub (SSE) ─────────────────────────
export interface BoardEvent { type: string; caseId: string; at: string; payload: unknown }
type Listener = (e: BoardEvent) => void;
const listeners = new Map<string, Set<Listener>>();
export function subscribe(caseId: string, fn: Listener) {
  (listeners.get(caseId) ?? listeners.set(caseId, new Set()).get(caseId)!).add(fn);
  return () => listeners.get(caseId)?.delete(fn);
}
export function emit(caseId: string, type: string, payload: unknown) {
  const e: BoardEvent = { type, caseId, at: new Date().toISOString(), payload };
  for (const fn of listeners.get(caseId) ?? []) { try { fn(e); } catch { /* a dead stream must not break a write */ } }
}

// ───────────────────────── state + persistence ─────────────────────────
export const DATA_DIR = process.env.REDSTRING_DATA_DIR ?? join(import.meta.dir, '../../data');
const PERSIST = process.env.REDSTRING_PERSIST !== '0';
const cases = new Map<string, CaseState>();
const seeds = new Map<string, () => CaseState>();
let counter = 0;
export const newId = (p: string) => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const now = () => new Date().toISOString();

export function registerSeed(id: string, build: () => CaseState) { seeds.set(id, build); }
const emptyCase = (id: string): CaseState => ({ id, name: id === 'sandbox' ? 'Sandbox' : id, subtitle: 'Untitled case', entities: [], edges: [], flags: [], alerts: [], captures: [], focus: { filter: 'all', depth: 1 } });

const timers = new Map<string, ReturnType<typeof setTimeout>>();
function persist(state: CaseState) {
  if (!PERSIST) return;
  clearTimeout(timers.get(state.id));
  timers.set(state.id, setTimeout(() => {
    try {
      const file = join(DATA_DIR, `${state.id}.json`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(state));
    } catch (err) { console.error('[store] persist failed', err); }
  }, 150));
}

export function getCase(id: string): CaseState {
  if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(id)) throw new HttpError(400, `Invalid case id "${id}"`);
  let s = cases.get(id);
  if (s) return s;
  const file = join(DATA_DIR, `${id}.json`);
  if (PERSIST && existsSync(file)) {
    try { s = JSON.parse(readFileSync(file, 'utf8')) as CaseState; } catch { /* corrupt file: fall through to seed */ }
  }
  if (!s) { s = seeds.get(id)?.() ?? emptyCase(id); refreshAlerts(s, true); }
  for (const p of s.photos ?? []) addPhotoDoc(p.id, p.title, p.text);
  cases.set(id, s);
  return s;
}

export function resetCase(id: string): CaseState {
  for (const p of cases.get(id)?.photos ?? []) removePhotoDoc(p.id);
  suggestionSets.delete(id);
  const s = seeds.get(id)?.() ?? emptyCase(id);
  refreshAlerts(s, true);
  cases.set(id, s);
  persist(s);
  emit(id, 'snapshot', view(s));
  return s;
}

/** Seeded alerts start acknowledged: they show as a badge, not the banner. */
function refreshAlerts(s: CaseState, silent = false): Alert[] {
  const d = reconcile(s, () => newId('al'), now());
  s.alerts = d.alerts;
  if (silent) { for (const a of s.alerts) a.acknowledged = true; return []; }
  for (const a of d.removed) emit(s.id, 'alert.removed', { id: a.id });
  for (const a of d.updated) emit(s.id, 'alert.updated', a);
  for (const a of d.raised) emit(s.id, 'alert.raised', a);
  return d.raised;
}

export interface Source { title: string; app: string; count: number; entityIds: string[]; edgeIds: string[] }
export function sources(s: CaseState): Source[] {
  const m = new Map<string, Source>();
  const add = (ev: Evidence | undefined, kind: 'entityIds' | 'edgeIds', id: string) => {
    if (!ev?.sourceTitle) return;
    const key = `${ev.sourceApp ?? ''}|${ev.sourceTitle}`;
    const src = m.get(key) ?? m.set(key, { title: ev.sourceTitle, app: ev.sourceApp ?? 'Unknown', count: 0, entityIds: [], edgeIds: [] }).get(key)!;
    src.count++;
    if (!src[kind].includes(id)) src[kind].push(id);
  };
  for (const e of s.entities) for (const ev of e.evidence) add(ev, 'entityIds', e.id);
  for (const e of s.edges) for (const ev of e.evidence) add(ev, 'edgeIds', e.id);
  return [...m.values()].sort((a, b) => a.app.localeCompare(b.app) || a.title.localeCompare(b.title));
}
/** Public view of a case: undo logs stay server-side. */
export function view(s: CaseState) {
  return { ...s, captures: s.captures.slice(-60).map(({ undo, ...c }) => c), sources: sources(s) };
}

// ───────────────────────── helpers ─────────────────────────
const clip = (v: string | undefined, n: number) => { const t = v?.trim(); return t ? (t.length > n ? t.slice(0, n - 1) + '…' : t) : undefined; };
function evidence(i: { quote?: string; sourceTitle?: string; sourceApp?: string }, turn: TurnMeta | undefined, captureId: string): Evidence {
  const quote = clip(i.quote, 300);
  return { quote, sourceTitle: clip(i.sourceTitle, 160), sourceApp: clip(i.sourceApp, 60), capturedAt: now(), transcript: clip(turn?.transcript, 500), captureId, spokenOnly: !quote };
}
const hasContent = (ev: Evidence) => !!(ev.quote || ev.sourceTitle || ev.transcript);
const touch = (e: Entity) => { e.lastTouchedAt = now(); };
const clone = <T>(v: T): T => structuredClone(v);

function capture(s: CaseState, c: Omit<Capture, 'id' | 'caseId' | 'at'> & { id?: string }, turn?: TurnMeta): Capture {
  const at = now();
  // Speech-to-board time: from the moment VoiceOS handed us the transcript to the moment the board changed.
  const heard = turn?.heardAt ? Date.parse(turn.heardAt) : NaN;
  const latencyMs = Number.isFinite(heard) && Date.parse(at) >= heard ? Date.parse(at) - heard : undefined;
  const cap: Capture = { id: c.id ?? newId('cap'), caseId: s.id, at, turnId: turn?.id, transcript: clip(turn?.transcript, 500), frontmostApp: turn?.frontmostApp, replay: turn?.replay, latencyMs, ...c };
  s.captures.push(cap);
  if (s.captures.length > 400) s.captures.splice(0, s.captures.length - 400);
  const { undo, ...pub } = cap;
  emit(s.id, 'capture.logged', pub);
  return cap;
}

interface Upsert { entity: Entity; created: boolean; matched: boolean; possible: Entity[] }
function upsertEntity(s: CaseState, name: string, type: EntityType | undefined, log: UndoLog, near?: Entity): Upsert {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new HttpError(400, 'Entity name is empty.');
  const r = resolve(s.entities, clean, type);
  if (r.match) {
    const e = r.match;
    // Remember a genuinely different spelling ("M. Hale", "Larkspur Holdings Limited"), but not bare short forms.
    const isNew = normalise(clean) !== normalise(e.name) && !e.aliases.some((a) => normalise(a) === normalise(clean));
    if (isNew && tokens(clean).length >= 2) {
      e.aliases.push(clean);
      (log.aliases ??= []).push({ entityId: e.id, alias: clean });
    }
    if (e.type === 'other' && type && type !== 'other') e.type = type;
    touch(e);
    emit(s.id, 'entity.updated', e);
    return { entity: e, created: false, matched: clean.toLowerCase() !== e.name.toLowerCase(), possible: [] };
  }
  const e: Entity = { id: newId('en'), caseId: s.id, name: clean, type: type ?? 'other', aliases: [], evidence: [], createdAt: now(), lastTouchedAt: now(), seeded: false };
  if (near?.pos) e.pos = spawnNear(s, near);
  s.entities.push(e);
  (log.entityIds ??= []).push(e.id);
  return { entity: e, created: true, matched: false, possible: r.candidates.map((c) => c.entity) };
}

/** Spawn 160px from the first linked neighbour, at the angle with the most free space. */
function spawnNear(s: CaseState, near: Entity): { x: number; y: number } {
  const c = near.pos!;
  let best = { x: c.x + 240, y: c.y }, bestD = -1;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.3;
    const p = { x: c.x + Math.cos(a) * 250, y: c.y + Math.sin(a) * 190 };
    const d = Math.min(...s.entities.filter((e) => e.pos && e.id !== near.id).map((e) => Math.hypot((e.pos!.x - p.x) * 0.75, e.pos!.y - p.y)), 9999);
    if (d > bestD) { bestD = d; best = p; }
  }
  return best;
}

const findEntity = (s: CaseState, name: string): Resolution => resolve(s.entities, name);
function mustFind(s: CaseState, name: string, what: string): Entity {
  const r = findEntity(s, name);
  if (r.match) return r.match;
  if (r.ambiguous) throw new HttpError(409, `"${name}" could be ${r.candidates.map((c) => c.entity.name).join(' or ')}. Say the full name.`);
  const hint = r.candidates.length ? ` Did you mean ${r.candidates.map((c) => c.entity.name).join(' or ')}?` : '';
  throw new HttpError(404, `${what} "${name}" is not on the board.${hint}`);
}
const brief = (e: Entity) => ({ id: e.id, name: e.name, type: e.type });
const alertBrief = (a: Alert) => ({ id: a.id, kind: a.kind, title: a.title, summary: a.summary, severity: a.severity, unconfirmed: a.unconfirmed, totalAmount: a.totalAmount, currency: a.currency, hops: a.edgeIds.length });

// ───────────────────────── mutations ─────────────────────────
export interface EdgeInput {
  from: string; from_type?: EntityType; to: string; to_type?: EntityType; relation: Relation; relation_label?: string;
  amount?: number; currency?: string; date?: string; confidence?: Confidence; quote?: string; source_title?: string; source_app?: string;
}
export function addEdge(caseId: string, i: EdgeInput, turn?: TurnMeta) {
  const s = getCase(caseId);
  const log: UndoLog = {};
  const capId = newId('cap');
  // Infer types the agent left out, so resolution cannot cross person/company.
  const personFrom = ['director_of', 'officer_of', 'employee_of', 'family_of'].includes(i.relation);
  const fromType = i.from_type ?? (personFrom ? 'person' : undefined);
  const toType = i.to_type ?? (['director_of', 'officer_of', 'employee_of', 'owner_of', 'beneficial_owner_of', 'shareholder_of'].includes(i.relation) ? 'company'
    : i.relation === 'registered_at' ? 'address' : i.relation === 'uses_phone' ? 'phone' : i.relation === 'uses_email' ? 'email' : undefined);
  const pre = resolve(s.entities, i.to, toType).match;
  const a = upsertEntity(s, i.from, fromType, log, pre);
  const b = upsertEntity(s, i.to, toType, log, a.entity);
  if (a.entity.id === b.entity.id) throw new HttpError(400, `"${i.from}" and "${i.to}" resolve to the same entity (${a.entity.name}). Use merge_entities for aliases.`);
  if (a.created && !a.entity.pos && b.entity.pos) a.entity.pos = spawnNear(s, b.entity);
  for (const u of [a, b]) if (u.created) emit(s.id, 'entity.created', u.entity);

  const ev = evidence({ quote: i.quote, sourceTitle: i.source_title, sourceApp: i.source_app }, turn, capId);
  const label = clip(i.relation_label, 48) ?? DEFAULT_LABEL[i.relation];
  const date = i.date && /^\d{4}-\d{2}-\d{2}/.test(i.date) ? i.date.slice(0, 10) : undefined;
  const amount = typeof i.amount === 'number' && isFinite(i.amount) && i.amount > 0 ? i.amount : undefined;
  let edge = s.edges.find((e) => e.from === a.entity.id && e.to === b.entity.id && e.relation === i.relation && (i.relation !== 'paid' || amount == null || e.amount == null || e.amount === amount));
  let created = false;
  if (edge) {
    (log.edgePatches ??= []).push({ edgeId: edge.id, before: clone(edge) });
    if (hasContent(ev)) edge.evidence.push(ev);
    if (i.confidence) edge.confidence = i.confidence;
    if (i.relation_label) edge.label = label;
    edge.amount ??= amount; edge.date ??= date;
    emit(s.id, 'edge.updated', edge);
  } else {
    created = true;
    edge = { id: newId('ed'), caseId: s.id, from: a.entity.id, to: b.entity.id, relation: i.relation, label, amount, currency: amount != null ? (i.currency?.toUpperCase().slice(0, 3) || 'USD') : undefined, date, confidence: i.confidence ?? 'confirmed', evidence: hasContent(ev) ? [ev] : [{ ...ev }], createdAt: now(), seeded: false };
    s.edges.push(edge);
    (log.edgeIds ??= []).push(edge.id);
    emit(s.id, 'edge.created', edge);
  }
  const raised = refreshAlerts(s);
  const text = hopFor(s, edge, edge.from);
  const amt = edge.amount != null ? ` ${money(edge.amount, edge.currency)}` : '';
  let summary = created
    ? `String added: ${a.entity.name} ${edge.relation === 'paid' ? `paid${amt} to` : text.relationText} ${b.entity.name} (${edge.confidence}).`
    : `Already on the board: ${a.entity.name} → ${b.entity.name}. Evidence and confidence updated (${edge.confidence}).`;
  const made = [a, b].filter((u) => u.created).map((u) => u.entity.name);
  if (made.length) summary += ` New on the board: ${made.join(', ')}.`;
  if (ev.spokenOnly) summary += ' No on-screen quote was captured, so this is recorded as spoken-only evidence.';
  for (const al of raised) summary += ` ALERT — ${al.title}: ${al.summary}${al.unconfirmed ? ' (includes a suspected string)' : ''}`;
  capture(s, { id: capId, kind: 'edge', tool: 'connect_entities', args: i, resultSummary: summary, undo: log }, turn);
  persist(s);
  return {
    summary, edge, from: brief(a.entity), to: brief(b.entity), created,
    createdEntities: made, matchedExisting: [a, b].filter((u) => u.matched).map((u) => u.entity.name),
    possibleMatches: [...a.possible, ...b.possible].map((e) => e.name), spokenOnly: ev.spokenOnly,
    alerts: raised.map(alertBrief), alertDetails: raised, captureId: capId,
  };
}

export interface PinInput { name: string; type: EntityType; role?: string; details?: string; quote?: string; source_title?: string; source_app?: string }
export function pinEntity(caseId: string, i: PinInput, turn?: TurnMeta) {
  const s = getCase(caseId);
  const log: UndoLog = {};
  const capId = newId('cap');
  const before = resolve(s.entities, i.name, i.type).match;
  if (before) (log.entityPatches ??= []).push({ entityId: before.id, before: clone(before) });
  const u = upsertEntity(s, i.name, i.type, log);
  const e = u.entity;
  if (u.created && !e.pos) {
    const xs = s.entities.filter((x) => x.pos).map((x) => x.pos!);
    e.pos = xs.length ? { x: Math.max(...xs.map((p) => p.x)) + 240, y: xs.reduce((t, p) => t + p.y, 0) / xs.length } : { x: 0, y: 0 };
  }
  if (i.role) e.role = clip(i.role, 80);
  if (i.details) e.details = clip(i.details, 240);
  const ev = evidence({ quote: i.quote, sourceTitle: i.source_title, sourceApp: i.source_app }, turn, capId);
  if (hasContent(ev)) e.evidence.push(ev);
  emit(s.id, u.created ? 'entity.created' : 'entity.updated', e);
  let summary = u.created ? `Pinned ${e.name} (${e.type}) to the board.` : `${e.name} is already on the board${u.matched ? ` (matched "${i.name}")` : ''}; evidence added.`;
  if (u.possible.length) summary += ` Possible match already on the board: ${u.possible.map((p) => p.name).join(', ')}. Ask whether to merge.`;
  if (ev.spokenOnly) summary += ' No on-screen quote was captured.';
  capture(s, { id: capId, kind: 'pin', tool: 'pin_entity', args: i, resultSummary: summary, undo: log }, turn);
  persist(s);
  return { summary, entity: e, created: u.created, matchedExisting: u.matched ? [e.name] : [], possibleMatches: u.possible.map((p) => p.name), spokenOnly: ev.spokenOnly, captureId: capId };
}

export function addFlag(caseId: string, i: { target: string; note: string; quote?: string; source_title?: string; source_app?: string }, turn?: TurnMeta) {
  const s = getCase(caseId);
  const target = mustFind(s, i.target, 'Entity');
  const capId = newId('cap');
  const ev = evidence({ quote: i.quote, sourceTitle: i.source_title, sourceApp: i.source_app }, turn, capId);
  const flag: Flag = { id: newId('fl'), caseId: s.id, targetId: target.id, note: clip(i.note, 240) ?? '', evidence: hasContent(ev) ? ev : undefined, createdAt: now() };
  if (!flag.note) throw new HttpError(400, 'The hunch is empty.');
  s.flags.push(flag);
  touch(target);
  emit(s.id, 'flag.created', flag);
  const summary = `Hunch attached to ${target.name}: "${flag.note}"`;
  capture(s, { id: capId, kind: 'flag', tool: 'flag_hunch', args: i, resultSummary: summary, undo: { flagIds: [flag.id] } }, turn);
  persist(s);
  return { summary, flag, target: brief(target), captureId: capId };
}

export function mergeEntities(caseId: string, i: { keep: string; merge: string; quote?: string; source_title?: string; source_app?: string }, turn?: TurnMeta) {
  const s = getCase(caseId);
  const kept = mustFind(s, i.keep, 'Entity'), gone = mustFind(s, i.merge, 'Entity');
  if (kept.id === gone.id) throw new HttpError(400, `"${i.keep}" and "${i.merge}" are already the same entry (${kept.name}).`);
  const capId = newId('cap');
  const log: UndoLog = { merge: { merged: clone(gone), keptBefore: clone(kept), edgesBefore: clone(s.edges.filter((e) => e.from === gone.id || e.to === gone.id)), flagsBefore: clone(s.flags.filter((f) => f.targetId === gone.id)), removedEdgeIds: [] } };
  kept.aliases = [...new Set([...kept.aliases, gone.name, ...gone.aliases])].filter((a) => a !== kept.name);
  kept.evidence.push(...gone.evidence);
  kept.role ??= gone.role; kept.details ??= gone.details;
  const ev = evidence({ quote: i.quote, sourceTitle: i.source_title, sourceApp: i.source_app }, turn, capId);
  if (hasContent(ev)) kept.evidence.push(ev);
  touch(kept);
  const touched: Edge[] = [];
  for (const e of [...s.edges]) {
    if (e.from !== gone.id && e.to !== gone.id) continue;
    if (e.from === gone.id) e.from = kept.id;
    if (e.to === gone.id) e.to = kept.id;
    const dup = s.edges.find((o) => o !== e && o.from === e.from && o.to === e.to && o.relation === e.relation);
    if (e.from === e.to || dup) {
      if (dup) { log.merge!.edgesBefore.push(clone(dup)); dup.evidence.push(...e.evidence); touched.push(dup); }
      s.edges.splice(s.edges.indexOf(e), 1);
      log.merge!.removedEdgeIds.push(e.id);
      emit(s.id, 'edge.removed', { id: e.id, reason: 'merge' });
    } else touched.push(e);
  }
  for (const f of s.flags) if (f.targetId === gone.id) f.targetId = kept.id;
  s.entities.splice(s.entities.indexOf(gone), 1);
  emit(s.id, 'entity.merged', { keptId: kept.id, mergedId: gone.id, entity: kept, edges: touched, flags: s.flags.filter((f) => f.targetId === kept.id) });
  const raised = refreshAlerts(s);
  let summary = `Merged ${gone.name} into ${kept.name}. ${touched.length} string${touched.length === 1 ? '' : 's'} re-attached.`;
  for (const al of raised) summary += ` ALERT — ${al.title}: ${al.summary}`;
  capture(s, { id: capId, kind: 'merge', tool: 'merge_entities', args: i, resultSummary: summary, undo: log }, turn);
  persist(s);
  return { summary, kept: brief(kept), merged: gone.name, alerts: raised.map(alertBrief), alertDetails: raised, captureId: capId };
}

const UNDOABLE = new Set(['edge', 'pin', 'flag', 'merge']);
export function lastUndoable(s: CaseState, id?: string): Capture | undefined {
  if (id) return s.captures.find((c) => c.id === id && UNDOABLE.has(c.kind) && !c.undone);
  return [...s.captures].reverse().find((c) => UNDOABLE.has(c.kind) && !c.undone);
}
export const describeCapture = (c: Capture) => `Remove ${c.kind === 'edge' ? 'string' : c.kind}: ${(c.resultSummary ?? '').replace(/^String added: /, '').split(/(?<=\.)\s/)[0]}`.slice(0, 200);

export function undo(caseId: string, captureId?: string, turn?: TurnMeta) {
  const s = getCase(caseId);
  const cap = lastUndoable(s, captureId);
  if (!cap) throw new HttpError(404, captureId ? `Capture ${captureId} was not found or is already undone.` : 'There is nothing to undo on this board.');
  const log = cap.undo ?? {};
  if (log.merge) {
    const m = log.merge;
    const kept = s.entities.find((e) => e.id === m.keptBefore.id);
    if (kept) Object.assign(kept, m.keptBefore);
    s.entities.push(m.merged);
    emit(s.id, 'entity.created', m.merged);
    if (kept) emit(s.id, 'entity.updated', kept);
    for (const before of m.edgesBefore) {
      const cur = s.edges.find((e) => e.id === before.id);
      if (cur) { Object.assign(cur, before); emit(s.id, 'edge.updated', cur); }
      else if (m.removedEdgeIds.includes(before.id)) { s.edges.push(before); emit(s.id, 'edge.created', before); }
    }
    for (const f of m.flagsBefore) { const cur = s.flags.find((x) => x.id === f.id); if (cur) { cur.targetId = f.targetId; emit(s.id, 'flag.updated', cur); } }
  }
  for (const id of log.flagIds ?? []) { const k = s.flags.findIndex((f) => f.id === id); if (k >= 0) { s.flags.splice(k, 1); emit(s.id, 'flag.removed', { id }); } }
  for (const id of log.edgeIds ?? []) { const k = s.edges.findIndex((e) => e.id === id); if (k >= 0) { s.edges.splice(k, 1); emit(s.id, 'edge.removed', { id, reason: 'undo' }); } }
  for (const p of log.edgePatches ?? []) { const cur = s.edges.find((e) => e.id === p.edgeId); if (cur) { Object.assign(cur, p.before); emit(s.id, 'edge.updated', cur); } }
  for (const p of log.entityPatches ?? []) { const cur = s.entities.find((e) => e.id === p.entityId); if (cur) { Object.assign(cur, p.before); emit(s.id, 'entity.updated', cur); } }
  for (const a of log.aliases ?? []) { const cur = s.entities.find((e) => e.id === a.entityId); if (cur) { cur.aliases = cur.aliases.filter((x) => x !== a.alias); emit(s.id, 'entity.updated', cur); } }
  for (const id of log.entityIds ?? []) {
    // Only remove an entity this capture created if nothing else has been tied to it since.
    const inUse = s.edges.some((e) => e.from === id || e.to === id) || s.flags.some((f) => f.targetId === id);
    const k = s.entities.findIndex((e) => e.id === id);
    if (k >= 0 && !inUse) { s.entities.splice(k, 1); emit(s.id, 'entity.removed', { id }); }
  }
  cap.undone = true;
  emit(s.id, 'capture.updated', { id: cap.id, undone: true });
  refreshAlerts(s);
  const summary = `Undone: ${cap.resultSummary?.split(/(?<=\.)\s/)[0] ?? cap.kind}`;
  capture(s, { kind: 'undo', tool: 'undo_last_capture', args: { capture_id: cap.id }, resultSummary: summary }, turn);
  persist(s);
  return { summary, undone: { id: cap.id, kind: cap.kind, was: cap.resultSummary }, openAlerts: s.alerts.length };
}

export function setEdgeConfidence(caseId: string, edgeId: string, confidence: Confidence) {
  const s = getCase(caseId);
  const e = s.edges.find((x) => x.id === edgeId);
  if (!e) throw new HttpError(404, 'String not found.');
  e.confidence = confidence;
  emit(s.id, 'edge.updated', e);
  refreshAlerts(s);
  persist(s);
  return { edge: e };
}

export function acknowledgeAlert(caseId: string, alertId: string) {
  const s = getCase(caseId);
  const a = s.alerts.find((x) => x.id === alertId);
  if (!a) throw new HttpError(404, 'Alert not found.');
  a.acknowledged = true;
  emit(s.id, 'alert.updated', a);
  persist(s);
  return { alert: a };
}

export function setFocus(caseId: string, i: { entity?: string; filter?: Focus['filter']; depth?: number; alertId?: string }) {
  const s = getCase(caseId);
  const target = i.entity ? mustFind(s, i.entity, 'Entity') : undefined;
  if (target) touch(target);
  s.focus = { entity: target?.name, entityId: target?.id, filter: i.filter ?? 'all', depth: Math.min(3, Math.max(1, i.depth ?? 1)) };
  emit(s.id, 'focus.changed', { ...s.focus, alertId: i.alertId });
  const what = target ? `around ${target.name}` : s.focus.filter === 'all' ? 'whole board' : `${s.focus.filter} only`;
  return { summary: `Board now shows: ${what}.`, focus: s.focus, title: `Board: ${what}` };
}

export function traceConnection(caseId: string, i: { from: string; to: string; max_hops?: number }) {
  const s = getCase(caseId);
  const a = mustFind(s, i.from, 'Entity'), b = mustFind(s, i.to, 'Entity');
  touch(a); touch(b);
  const paths: TracePath[] = tracePaths(s, a.id, b.id, Math.min(6, Math.max(1, i.max_hops ?? 4)));
  emit(s.id, 'focus.path', { from: a.id, to: b.id, paths: paths.map((p) => ({ entityIds: p.entityIds, edgeIds: p.edgeIds })) });
  const summary = paths.length
    ? `${a.name} and ${b.name} are connected in ${paths[0].hops.length} hop${paths[0].hops.length === 1 ? '' : 's'}: ${paths[0].text}.${paths.length > 1 ? ` ${paths.length - 1} other path${paths.length > 2 ? 's' : ''} found.` : ''}`
    : `No path between ${a.name} and ${b.name} within ${i.max_hops ?? 4} hops on this board.`;
  return { summary, from: brief(a), to: brief(b), paths };
}

export function status(caseId: string) {
  const s = getCase(caseId);
  const recent = s.captures.filter((c) => UNDOABLE.has(c.kind) && !c.undone).slice(-6).reverse();
  const open = s.alerts;
  const summary = `Case "${s.name}": ${s.entities.length} entities, ${s.edges.length} strings, ${s.flags.length} open hunch${s.flags.length === 1 ? '' : 'es'}, ${open.length} alert${open.length === 1 ? '' : 's'}.` +
    (open.length ? ` Alerts: ${open.map((a) => `${a.title} — ${a.summary}${a.unconfirmed ? ' (unconfirmed)' : ''}`).join(' ')}` : '');
  return {
    summary, case: { id: s.id, name: s.name }, counts: { entities: s.entities.length, strings: s.edges.length, hunches: s.flags.length, alerts: open.length },
    alerts: open.map(alertBrief), recentCaptures: recent.map((c) => ({ at: c.at, summary: c.resultSummary, app: c.frontmostApp })),
  };
}

/** Compact board context for the transcript hook. Hard cap ~1,000 characters. */
export function context(caseId: string) {
  const s = getCase(caseId);
  const recent = [...s.entities].sort((a, b) => b.lastTouchedAt.localeCompare(a.lastTouchedAt));
  let list = '';
  for (const e of recent) {
    const item = `${e.name} (${e.type})`;
    if (list.length + item.length > 560) break;
    list += (list ? ', ' : '') + item;
  }
  const last = recent.slice(0, 2).map((e) => e.name).join(', ');
  const text = `RedString case "${s.name}" is active.\nEntities on board (most recent first): ${list || 'none yet'}.\n` +
    (last ? `Most recently mentioned: ${last}.\n` : '') +
    `Resolve pronouns like "he", "she", "them", "that company" to these names when they clearly refer to them. Use RedString tools for case-board requests; copy supporting on-screen text verbatim into "quote".`;
  return { text: text.slice(0, 1000), names: recent.slice(0, 30).map((e) => e.name), caseName: s.name, lastUndoable: (() => { const c = lastUndoable(s); return c ? { id: c.id, description: describeCapture(c) } : null; })() };
}

/** Turn receipt from the turnComplete hook: annotate this turn's captures, or log a read-only turn. */
export function logTurn(caseId: string, i: { turnId?: string; transcript?: string; frontmostApp?: string; tools?: string[]; response?: string; replay?: boolean }) {
  const s = getCase(caseId);
  const mine = i.turnId ? s.captures.filter((c) => c.turnId === i.turnId) : [];
  if (mine.length) {
    for (const c of mine) { c.response = clip(i.response, 600); c.transcript ??= clip(i.transcript, 500); emit(s.id, 'capture.updated', { id: c.id, response: c.response, transcript: c.transcript }); }
    persist(s);
    return { captures: mine.length };
  }
  if (!i.transcript) return { captures: 0 };
  capture(s, { kind: (i.tools?.length ?? 0) > 0 ? 'read' : 'turn', tool: i.tools?.[0], resultSummary: clip(i.response, 300), response: clip(i.response, 600) }, { id: i.turnId, transcript: i.transcript, frontmostApp: i.frontmostApp, replay: i.replay });
  persist(s);
  return { captures: 1 };
}

export function resolveNames(caseId: string, names: string[]) {
  const s = getCase(caseId);
  return names.map((n) => {
    const r = resolve(s.entities, n);
    return { query: n, match: r.match?.name ?? null, type: r.match?.type ?? null, score: +r.score.toFixed(3), ambiguous: r.ambiguous, candidates: r.candidates.map((c) => ({ name: c.entity.name, score: +c.score.toFixed(3) })) };
  });
}

export function savePositions(caseId: string, pos: Record<string, { x: number; y: number }>) {
  const s = getCase(caseId);
  for (const e of s.entities) if (pos[e.id]) e.pos = { x: Math.round(pos[e.id].x), y: Math.round(pos[e.id].y) };
  persist(s);
  return { ok: true };
}

// ───────────────────────── suggestions & photos ─────────────────────────
/** The latest suggestions offered per case (from a photo or a background search), so "add them" can refer back. */
const suggestionSets = new Map<string, Suggestion[]>();
export function offerSuggestions(caseId: string, list: Suggestion[], origin: { kind: 'photo' | 'background'; label: string }) {
  suggestionSets.set(caseId, list);
  emit(caseId, 'suggestions.offered', { origin, suggestions: list });
}
export const currentSuggestions = (caseId: string) => suggestionSets.get(caseId) ?? [];

export function addPhoto(caseId: string, photo: Photo, near?: string) {
  const s = getCase(caseId);
  const anchor = near ? resolve(s.entities, near).match : undefined;
  const e: Entity = {
    id: newId('en'), caseId: s.id, name: photo.title, type: 'document', aliases: [], role: photo.kind.replace(/_/g, ' '), details: photo.summary.slice(0, 240),
    evidence: [{ quote: photo.text.split('\n').slice(0, 3).join(' · ').slice(0, 300) || undefined, sourceTitle: photo.filename, sourceApp: 'Photo', capturedAt: now(), spokenOnly: false }],
    createdAt: now(), lastTouchedAt: now(), seeded: false, photoId: photo.id,
  };
  e.pos = anchor?.pos ? spawnNear(s, anchor) : (() => { const xs = s.entities.filter((x) => x.pos).map((x) => x.pos!); return xs.length ? { x: Math.max(...xs.map((p) => p.x)) + 260, y: Math.min(...xs.map((p) => p.y)) } : { x: 0, y: 0 }; })();
  photo.entityId = e.id;
  s.entities.push(e);
  (s.photos ??= []).push(photo);
  addPhotoDoc(photo.id, photo.title, photo.text);
  emit(s.id, 'entity.created', e);
  emit(s.id, 'photo.added', photo);
  capture(s, { kind: 'pin', tool: 'analyze_photo', args: { filename: photo.filename }, resultSummary: `Photo pinned: ${photo.title}. ${photo.suggestions.length} connection${photo.suggestions.length === 1 ? '' : 's'} suggested.`, undo: { entityIds: [e.id] } }, { frontmostApp: 'Photo' });
  persist(s);
  return e;
}

/** Accept one suggestion: add the string, and tie the source photo to both ends so the board shows where it came from. */
export function acceptSuggestion(caseId: string, sg: Suggestion, turn?: TurnMeta) {
  const s = getCase(caseId);
  const r = addEdge(caseId, {
    from: sg.from, from_type: sg.from_type, to: sg.to, to_type: sg.to_type, relation: sg.relation, relation_label: sg.relation_label,
    amount: sg.amount, currency: sg.currency, date: sg.date, confidence: sg.confidence, quote: sg.quote, source_title: sg.source_title, source_app: sg.source_app,
  }, { ...turn, frontmostApp: turn?.frontmostApp ?? (sg.source_app === 'Photo' ? 'Photo' : 'Background finder') });
  const photo = sg.photoId ? s.photos?.find((p) => p.id === sg.photoId) : undefined;
  const doc = photo?.entityId ? s.entities.find((e) => e.id === photo.entityId) : undefined;
  if (doc) {
    const cap = s.captures.find((c) => c.id === r.captureId);
    for (const end of [r.from.id, r.to.id]) {
      if (s.edges.some((e) => (e.from === doc.id && e.to === end) || (e.to === doc.id && e.from === end))) continue;
      const link: Edge = { id: newId('ed'), caseId: s.id, from: doc.id, to: end, relation: 'other', label: 'shows', confidence: 'confirmed', evidence: [{ quote: sg.quote, sourceTitle: photo!.filename, sourceApp: 'Photo', capturedAt: now(), spokenOnly: !sg.quote }], createdAt: now(), seeded: false };
      s.edges.push(link);
      if (cap) ((cap.undo ??= {}).edgeIds ??= []).push(link.id);
      emit(s.id, 'edge.created', link);
    }
    persist(s);
  }
  sg.onBoard = true;
  return r;
}

export function acceptSuggestions(caseId: string, ids: string[] | undefined, turn?: TurnMeta) {
  const pool = currentSuggestions(caseId);
  const pick = (ids?.length ? pool.filter((x) => ids.includes(x.id)) : pool).filter((x) => !x.onBoard);
  if (!pick.length) throw new HttpError(404, pool.length ? 'Those suggestions are already on the board.' : 'There are no suggestions to add. Run a background search or analyse a photo first.');
  const results = pick.map((sg) => acceptSuggestion(caseId, sg, turn));
  const alerts = results.flatMap((r) => r.alerts);
  const summary = `Added ${results.length} string${results.length === 1 ? '' : 's'}: ${results.map((r) => `${r.from.name} → ${r.to.name}`).join('; ')}.` + alerts.map((a) => ` ALERT — ${a.title}: ${a.summary}`).join('');
  return { summary, added: results.map((r) => ({ from: r.from.name, to: r.to.name, relation: r.edge.relation, label: r.edge.label })), alerts, alertDetails: results.flatMap((r) => r.alertDetails) };
}
