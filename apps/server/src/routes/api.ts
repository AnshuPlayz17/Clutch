import { Hono } from 'hono';
import { z } from 'zod';
import * as store from '../graph/store';
import { ENTITY_TYPES, RELATIONS } from '../graph/types';
import { DEMO_CAPTURES } from '../seed/case-calder';
import { buildBrief } from './brief';
import { findBackground } from '../evidence/background';
import { analyzeImage, claudeAvailable, IMAGE_TYPES, MAX_IMAGE_BYTES, toSuggestions, type ImageType } from '../evidence/photo';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join as pjoin } from 'node:path';
import { resolve } from 'node:path';

const INTEGRATION_DIR = resolve(import.meta.dir, '../../../../integration');

export const adapter = { lastSeenAt: 0, version: '' };
export function adapterSeen(v?: string) {
  const was = Date.now() - adapter.lastSeenAt < 10_000;
  adapter.lastSeenAt = Date.now();
  if (v) adapter.version = v;
  return was;
}

const str = (max: number) => z.string().trim().max(max);
const opt = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), str(max).optional());
const turn = z.object({ id: opt(80), transcript: opt(2000), frontmostApp: opt(120), replay: z.boolean().optional(), heardAt: opt(40) }).optional();
const caseId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,40}$/).default('calder');
const entityType = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.enum(ENTITY_TYPES).optional());
const source = { quote: opt(2000), source_title: opt(300), source_app: opt(120) };
const num = z.preprocess((v) => (v === '' || v === null ? undefined : typeof v === 'string' ? Number(v.replace(/[, $]/g, '')) : v), z.number().finite().optional());

const edgeBody = z.object({
  caseId, turn, from: str(160).min(1), from_type: entityType, to: str(160).min(1), to_type: entityType,
  relation: z.enum(RELATIONS), relation_label: opt(80), amount: num, currency: opt(8), date: opt(40),
  confidence: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.enum(['confirmed', 'suspected']).optional()), ...source,
});
const pinBody = z.object({ caseId, turn, name: str(160).min(1), type: z.preprocess((v) => v || 'other', z.enum(ENTITY_TYPES)), role: opt(120), details: opt(400), ...source });
const flagBody = z.object({ caseId, turn, target: str(160).min(1), note: str(600).min(1), ...source });
const mergeBody = z.object({ caseId, turn, keep: str(160).min(1), merge: str(160).min(1), ...source });
const traceBody = z.object({ caseId, from: str(160).min(1), to: str(160).min(1), max_hops: z.coerce.number().int().min(1).max(6).optional() });
const focusBody = z.object({ caseId, entity: opt(160), filter: z.preprocess((v) => v || undefined, z.enum(['all', 'money', 'control', 'suspected', 'alerts']).optional()), depth: z.coerce.number().int().min(1).max(3).optional(), alertId: opt(80) });

export const api = new Hono();

api.onError((err, c) => {
  if (err instanceof store.HttpError) return c.json({ error: err.message }, err.status as 400);
  if (err instanceof z.ZodError) return c.json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, 400);
  if (err instanceof SyntaxError) return c.json({ error: 'Body must be JSON.' }, 400);
  console.error('[api]', err);
  return c.json({ error: 'Internal error.' }, 500);
});
api.use('*', async (c, next) => {
  if (c.req.header('x-redstring-adapter')) {
    const wasLive = adapterSeen(c.req.header('x-redstring-adapter'));
    if (!wasLive) store.emit(c.req.header('x-redstring-case') ?? 'calder', 'adapter.status', { connected: true, lastSeenAt: adapter.lastSeenAt });
  }
  await next();
});

const body = async <T extends z.ZodTypeAny>(c: { req: { json: () => Promise<unknown> } }, schema: T): Promise<z.infer<T>> => schema.parse(await c.req.json().catch(() => ({})));

api.get('/health', (c) => c.json({ ok: true, vision: claudeAvailable() ? 'claude' : 'ocr', lastAdapterSeenAt: adapter.lastSeenAt || null, adapterConnected: Date.now() - adapter.lastSeenAt < 10_000, adapterVersion: adapter.version || null, integrationPath: INTEGRATION_DIR, now: Date.now() }));
api.get('/case/:id', (c) => c.json({ ...store.view(store.getCase(c.req.param('id'))), adapter: { lastSeenAt: adapter.lastSeenAt || null } }));
api.get('/context/:id', (c) => c.json(store.context(c.req.param('id'))));
api.post('/resolve', async (c) => { const b = await body(c, z.object({ caseId, names: z.array(str(160)).max(10) })); return c.json({ results: store.resolveNames(b.caseId, b.names) }); });
api.post('/entities', async (c) => { const { caseId: id, turn: t, ...i } = await body(c, pinBody); return c.json(store.pinEntity(id, i, t)); });
api.post('/edges', async (c) => { const { caseId: id, turn: t, ...i } = await body(c, edgeBody); return c.json(store.addEdge(id, i, t)); });
api.patch('/edges/:id', async (c) => { const b = await body(c, z.object({ caseId, confidence: z.enum(['confirmed', 'suspected']) })); return c.json(store.setEdgeConfidence(b.caseId, c.req.param('id'), b.confidence)); });
api.post('/trace', async (c) => { const { caseId: id, ...i } = await body(c, traceBody); return c.json(store.traceConnection(id, i)); });
api.post('/flags', async (c) => { const { caseId: id, turn: t, ...i } = await body(c, flagBody); return c.json(store.addFlag(id, i, t)); });
api.post('/merge', async (c) => { const { caseId: id, turn: t, ...i } = await body(c, mergeBody); return c.json(store.mergeEntities(id, i, t)); });
api.post('/focus', async (c) => { const { caseId: id, ...i } = await body(c, focusBody); return c.json(store.setFocus(id, i)); });
api.post('/undo', async (c) => { const b = await body(c, z.object({ caseId, turn, capture_id: opt(80) })); return c.json(store.undo(b.caseId, b.capture_id, b.turn)); });
api.post('/background', async (c) => {
  const b = await body(c, z.object({ caseId, name: str(160).min(1), registry: z.boolean().optional() }));
  const r = await findBackground(store.getCase(b.caseId), b.name, { registry: b.registry });
  store.offerSuggestions(b.caseId, r.suggestions, { kind: 'background', label: r.name });
  return c.json(r);
});
api.get('/suggestions/:id', (c) => c.json({ suggestions: store.currentSuggestions(c.req.param('id')) }));
api.post('/suggestions/accept', async (c) => {
  const b = await body(c, z.object({ caseId, turn, ids: z.array(str(120)).max(50).optional() }));
  return c.json(store.acceptSuggestions(b.caseId, b.ids, b.turn));
});

/** Photo or screenshot → saved to the case, analysed, pinned to the board, connections suggested. */
api.post('/photos', async (c) => {
  const b = await body(c, z.object({ caseId, filename: str(200).min(1), dataUrl: z.string().max(8_000_000), near: opt(160) }));
  const m = b.dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!m || !(IMAGE_TYPES as readonly string[]).includes(m[1])) return c.json({ error: 'Send a PNG, JPEG, WebP or GIF image.' }, 400);
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > MAX_IMAGE_BYTES) return c.json({ error: 'That image is over 5 MB. Resize it or take a tighter screenshot.' }, 413);
  const s = store.getCase(b.caseId);
  const id = store.newId('ph');
  const ext = m[1].split('/')[1].replace('jpeg', 'jpg');
  const dir = pjoin(store.DATA_DIR, 'uploads');
  mkdirSync(dir, { recursive: true });
  writeFileSync(pjoin(dir, `${id}.${ext}`), bytes);
  store.emit(b.caseId, 'photo.analyzing', { id, filename: b.filename, method: claudeAvailable() ? 'claude' : 'ocr' });
  const { analysis, method, methodNote } = await analyzeImage(bytes, m[1] as ImageType, s.entities.map((e) => ({ name: e.name, type: e.type, aliases: e.aliases })));
  const title = (analysis.title || b.filename).slice(0, 60);
  const suggestions = toSuggestions(analysis, id, title);
  const photo = { id, caseId: s.id, filename: b.filename, mime: m[1], bytes: bytes.length, title, kind: analysis.kind, summary: analysis.summary, text: analysis.text, method, methodNote, flags: analysis.flags, entities: analysis.entities, suggestions, createdAt: new Date().toISOString() };
  const entity = store.addPhoto(b.caseId, photo, b.near ?? suggestions[0]?.from);
  store.offerSuggestions(b.caseId, suggestions, { kind: 'photo', label: title });
  const summary = `${title}: ${analysis.summary}${suggestions.length ? ` ${suggestions.length} connection${suggestions.length === 1 ? '' : 's'} suggested: ${suggestions.slice(0, 4).map((x) => `${x.from} ${x.relation_label ?? x.relation} ${x.to}`).join('; ')}.` : ' No connections found.'}${analysis.flags.length ? ` Notable: ${analysis.flags.join(' ')}` : ''} (${methodNote}.)`;
  return c.json({ summary, photo: { ...photo, entityId: entity.id }, suggestions });
});
api.get('/photos/:id/image', (c) => {
  const id = c.req.param('id');
  if (!/^ph_[a-z0-9]+$/.test(id)) return c.json({ error: 'Bad id.' }, 400);
  for (const ext of ['png', 'jpg', 'webp', 'gif']) {
    const p = pjoin(store.DATA_DIR, 'uploads', `${id}.${ext}`);
    if (existsSync(p)) return new Response(readFileSync(p), { headers: { 'content-type': `image/${ext === 'jpg' ? 'jpeg' : ext}`, 'cache-control': 'private, max-age=86400' } });
  }
  return c.json({ error: 'Photo not found.' }, 404);
});

api.get('/status/:id', (c) => c.json(store.status(c.req.param('id'))));
api.post('/alerts/:id/ack', async (c) => { const b = await body(c, z.object({ caseId })); return c.json(store.acknowledgeAlert(b.caseId, c.req.param('id'))); });
api.post('/positions', async (c) => { const b = await body(c, z.object({ caseId, positions: z.record(z.object({ x: z.number(), y: z.number() })) })); return c.json(store.savePositions(b.caseId, b.positions)); });
api.post('/brief', async (c) => {
  const b = await body(c, z.object({ caseId }));
  const s = store.getCase(b.caseId);
  const base = (process.env.REDSTRING_PUBLIC_URL || new URL(c.req.url).origin).replace(/\/$/, '');
  return c.json(buildBrief(s, base));
});
api.post('/voice/listening', async (c) => {
  const b = await body(c, z.object({ caseId, transcript: opt(2000), frontmostApp: opt(120), phase: z.enum(['recording', 'transcript']).optional() }));
  store.emit(b.caseId, 'voice.listening', { transcript: b.transcript, frontmostApp: b.frontmostApp, phase: b.phase ?? (b.transcript ? 'transcript' : 'recording') });
  return c.json({ ok: true });
});
api.post('/captures', async (c) => {
  const b = await body(c, z.object({ caseId, turnId: opt(80), transcript: opt(2000), frontmostApp: opt(120), tools: z.array(str(80)).max(20).optional(), response: opt(4000), replay: z.boolean().optional() }));
  const { caseId: id, ...i } = b;
  return c.json(store.logTurn(id, i));
});
api.post('/reset/:id', (c) => { const s = store.resetCase(c.req.param('id')); return c.json({ ok: true, entities: s.entities.length, edges: s.edges.length, alerts: s.alerts.length }); });

// Alerts raised outside a voice turn (manual palette, merges) wait here for the adapter to announce (stretch 4.7).
const pending = new Map<string, unknown[]>();
export function queueAlert(id: string, alert: unknown) { (pending.get(id) ?? pending.set(id, []).get(id)!).push(alert); }
api.get('/alerts/pending', (c) => { const id = c.req.query('case') ?? 'calder'; const list = pending.get(id) ?? []; pending.set(id, []); return c.json({ alerts: list }); });

/**
 * BACKUP ONLY. Replays the three scripted demo captures through the same code path the live adapter uses.
 * Every capture it makes is stamped replay:true and the board shows a "REPLAY" label. Not a substitute for the live loop.
 */
let replaying = false;
api.post('/replay/:id', async (c) => {
  const id = c.req.param('id');
  if (replaying) return c.json({ error: 'Replay already running.' }, 409);
  replaying = true;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    try {
      for (const [k, step] of DEMO_CAPTURES.entries()) {
        const t = { id: `replay_${Date.now()}_${k}`, transcript: step.transcript, frontmostApp: step.frontmostApp, replay: true };
        store.emit(id, 'voice.listening', { phase: 'recording', frontmostApp: step.frontmostApp, replay: true });
        await sleep(1700);
        store.emit(id, 'voice.listening', { phase: 'transcript', transcript: step.transcript, frontmostApp: step.frontmostApp, replay: true });
        await sleep(1100);
        store.addEdge(id, { ...step.args }, t);
        await sleep(3200);
      }
    } catch (err) { console.error('[replay]', err); } finally { replaying = false; }
  })();
  return c.json({ ok: true, steps: DEMO_CAPTURES.length, note: 'Replay backup started. Captures are labelled as replayed.' });
});
