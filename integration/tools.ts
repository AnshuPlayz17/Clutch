/**
 * RedString tools — the single tools module shared by Plan A (local-mcp adapter, server.ts)
 * and Plan B (remote-mcp endpoint served by the backend at POST /mcp).
 * It holds no graph logic: every tool calls the RedString backend over HTTP and turns the answer into
 * data for the agent to narrate plus a notch card.
 */
import type { McpServer, RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { existsSync, readdirSync, readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { extname, join, basename } from 'node:path';
import { glanceResult, header, keyValue, list, loopWidget, stats, traceWidget, trim } from './cards';

export const ENTITY_TYPES = ['person', 'company', 'account', 'address', 'phone', 'email', 'domain', 'vehicle', 'event', 'document', 'other'] as const;
export const RELATIONS = ['paid', 'director_of', 'owner_of', 'beneficial_owner_of', 'shareholder_of', 'officer_of', 'employee_of', 'registered_at', 'uses_phone', 'uses_email', 'family_of', 'associate_of', 'communicated_with', 'same_as', 'other'] as const;
export const INTENT_SLOT_VALUES_META_KEY = 'voiceos/intent-slot-values';
export const INTENT_REFRESH_NOTIFICATION_METHOD = 'notifications/voiceos/refresh_intent_values';

export interface TurnMeta { id?: string; transcript?: string; frontmostApp?: string; heardAt?: string }
export interface ToolContext {
  apiUrl: string; caseId: string; publicUrl?: string; adapter?: string;
  /** The voice turn currently in flight, if the transcript hook saw one. */
  turn?: () => TurnMeta | undefined;
  /** Called after every tool so the adapter can refresh its cached board context. */
  afterCall?: () => void;
}

export function makeApi(ctx: Pick<ToolContext, 'apiUrl' | 'caseId' | 'adapter'>) {
  const base = ctx.apiUrl.replace(/\/+$/, '').replace(/\/api$/, '') + '/api';
  return async function api<T = any>(path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', ...(ctx.adapter ? { 'x-redstring-adapter': ctx.adapter, 'x-redstring-case': ctx.caseId } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new Error(`RedString backend is not reachable at ${base}. Start it with "bun run dev" and check the server URL in the integration's Configure panel.`);
    }
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(json?.error ?? `RedString backend returned ${res.status} for ${path}.`);
    return json as T;
  };
}

const jsonResult = (payload: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(payload) }] });
const optStr = (d: string) => z.string().optional().describe(d);
const typeEnum = (d: string) => z.enum(ENTITY_TYPES).optional().describe(d);
const QUOTE = 'Copy VERBATIM the text visible in the screen region the user pointed at or selected that supports this (max 300 characters). Do not paraphrase. Leave empty if no supporting text is visible.';
const SRC_TITLE = "Title of the document, file, browser tab, spreadsheet or email subject visible on screen, e.g. 'Registry_Larkspur_Holdings.pdf'.";
const SRC_APP = 'Name of the app the evidence is in, e.g. Preview, Excel, Mail, Chrome.';
const money = (n?: number, cur = 'USD') => (n == null ? undefined : `${cur === 'USD' ? '$' : ''}${n.toLocaleString('en-US')}${cur === 'USD' ? '' : ` ${cur}`}`);

/** Manifest-only metadata (titles, execution, confirmation views). Schemas and descriptions live with the handlers. */
export const TOOL_META: Record<string, { title: string; execution?: { mode: 'sync' | 'background'; estimatedDurationMs?: number }; confirmation?: unknown }> = {};
const actions = (confirm: string) => [{ type: 'actions', items: [{ label: 'Cancel', role: 'cancel' }, { label: confirm, role: 'confirm', color: 'accent' }] }];
const view = (title: string, children: unknown[], confirm: string) => ({ schemaVersion: 1, root: { type: 'card', title, children, footer: actions(confirm) } });

export function registerTools(server: McpServer, ctx: ToolContext) {
  const api = makeApi(ctx);
  const turn = () => ctx.turn?.();
  const done = <T>(v: T): T => { ctx.afterCall?.(); return v; };
  const withCase = <T extends object>(b: T, withTurn = true) => ({ caseId: ctx.caseId, ...(withTurn ? { turn: turn() } : {}), ...b });
  const registered: Record<string, RegisteredTool> = {};
  const tool = <S extends z.ZodRawShape>(name: string, meta: (typeof TOOL_META)[string], description: string, shape: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>, extra: Record<string, unknown> = {}) => {
    TOOL_META[name] = meta;
    registered[name] = server.registerTool(name, { title: meta.title, description, inputSchema: shape, ...extra }, (async (args: z.infer<z.ZodObject<S>>) => jsonResult(done(await handler(args)))) as never);
  };

  /** The card shown when a capture raises an alert: the loop itself. Falls back to a list if the widget cannot be built. */
  const alertCard = (alert: any, r: any) => {
    const names: Record<string, string> = Object.fromEntries((r.entities ?? []).map((e: any) => [e.id, e.name]));
    const footer = [money(alert.totalAmount, alert.currency), `${alert.edgeIds.length} hops`, `${r.sourceCount ?? '?'} sources`].filter(Boolean).join(' · ');
    try {
      return glanceResult([loopWidget({
        title: alert.title, summary: alert.summary, footer, unconfirmed: alert.unconfirmed,
        nodes: alert.entityIds.map((id: string) => ({ name: names[id] ?? '?' })), labels: (r.hopLabels ?? []) as string[],
      })]);
    } catch (err) {
      console.error('[cards] loop widget failed, using list', err);
      return glanceResult([header(alert.title, { icon: 'bolt', trailing: 'alert' }), list((r.hopLabels ?? []).map((l: string, i: number) => ({ title: `${names[alert.entityIds[i]] ?? '?'} → ${l}` })), footer)]);
    }
  };
  /** Enough graph detail to draw an alert without a second round-trip per node. */
  const alertContext = async (alert: any) => {
    const c = await api(`/case/${ctx.caseId}`);
    const edges = alert.edgeIds.map((id: string) => c.edges.find((e: any) => e.id === id)).filter(Boolean);
    const srcs = new Set(edges.flatMap((e: any) => e.evidence.map((v: any) => v.sourceTitle).filter(Boolean)));
    return { entities: c.entities, hopLabels: edges.map((e: any) => (e.relation === 'paid' ? `paid ${money(e.amount, e.currency) ?? ''}`.trim() : e.label)), sourceCount: srcs.size };
  };

  // ── 1. connect_entities ─────────────────────────────────────────────────────────────
  tool('connect_entities', {
    title: 'Add a string',
    confirmation: view('Add string', [
      { type: 'text', text: '{{from}} → {{relation_label}} → {{to}}', variant: 'title' },
      { type: 'select', bind: '{{confidence}}', label: 'Confidence', options: [{ label: 'Confirmed', value: 'confirmed' }, { label: 'Suspected', value: 'suspected' }] },
      { type: 'textField', bind: '{{quote}}', label: 'Evidence', multiline: true, placeholder: 'Quote from screen' },
      { type: 'text', text: 'Source: {{source_title}}', variant: 'caption', color: 'muted', visibleIf: '{{source_title}}' },
      { type: 'text', text: 'Amount: {{amount}} {{currency}}', variant: 'caption', color: 'muted', visibleIf: '{{amount}}' },
      { type: 'text', text: 'Date: {{date}}', variant: 'caption', color: 'muted', visibleIf: '{{date}}' },
    ], 'Add string'),
  },
  "Record a relationship between two people, companies, accounts or other entities on the RedString case board, with the on-screen evidence. Creates either entity if it is not on the board yet. Use when the user points at something and says how it relates to something else, e.g. 'Larkspur's sole director, Marcus Hale', 'Calder paid them 240k for advisory', 'he's Calder's CFO', 'this account belongs to Hale', 'same address as Pembrook', 'mark that as suspected'. Prefer names already on the board (provided in context).",
  {
    from: z.string().describe("The actor: payer, owner, director, officer, employee, or account holder. Use the exact name already on the board when it refers to the same entity."),
    from_type: typeEnum("Type of the 'from' entity."),
    to: z.string().describe('The target: payee, company owned or managed, employer, or the shared address/phone/email.'),
    to_type: typeEnum("Type of the 'to' entity."),
    relation: z.enum(RELATIONS).describe("Relationship from 'from' to 'to'. Use officer_of for executive roles like CFO or CEO, and put the role in relation_label."),
    relation_label: z.string().describe("Short human label for the relationship in the user's words, e.g. 'sole director', 'CFO', 'advisory fee', 'paid'. Always provide one."),
    amount: z.number().optional().describe("For 'paid': the amount as a plain number, e.g. 240000. Read it from the screen when visible."),
    currency: optStr('ISO currency code if visible, e.g. USD, CAD. Default USD.'),
    date: optStr('Date of the event in YYYY-MM-DD, read from the screen when visible.'),
    confidence: z.enum(['confirmed', 'suspected']).describe("'suspected' if the user expresses doubt ('I think', 'maybe', 'not sure', 'mark it suspected'), otherwise 'confirmed'."),
    quote: optStr(QUOTE), source_title: optStr(SRC_TITLE), source_app: optStr(SRC_APP),
  },
  async (a) => {
    const r = await api('/edges', withCase(a));
    const { alertDetails, ...data } = r;
    if (alertDetails?.length) return { ...data, ...alertCard(alertDetails[0], await alertContext(alertDetails[0])) };
    const e = r.edge;
    return {
      ...data,
      ...glanceResult([
        header(r.created ? 'String added' : 'String updated', { icon: 'check', trailing: e.confidence }),
        keyValue([['From', r.from.name], ['Relation', e.relation === 'paid' && e.amount != null ? `${e.label} · ${money(e.amount, e.currency)}${e.date ? ` · ${e.date}` : ''}` : e.label], ['To', r.to.name], ['Source', a.source_title || (r.spokenOnly ? 'spoken only' : a.source_app)]]),
      ]),
    };
  });

  // ── 2. pin_entity ───────────────────────────────────────────────────────────────────
  tool('pin_entity', {
    title: 'Pin an entity',
    confirmation: view('Pin to board', [
      { type: 'textField', bind: '{{name}}', label: 'Name', required: true },
      { type: 'select', bind: '{{type}}', label: 'Type', options: ENTITY_TYPES.map((t) => ({ label: t[0].toUpperCase() + t.slice(1), value: t })) },
      { type: 'textField', bind: '{{quote}}', label: 'Evidence', multiline: true, placeholder: 'Quote from screen' },
    ], 'Pin it'),
  },
  "Pin a person, company, account, address, phone, email or other entity to the RedString case board with on-screen evidence. Use when the user points at something and says 'pin this', 'add this person', 'note this company', 'this is the auditor', 'keep an eye on this account'. If the user also says how it relates to something, use connect_entities instead.",
  {
    name: z.string().describe('Name of the entity, copied from the screen region the user pointed at when visible. Use the exact name already on the board if it is the same entity.'),
    type: z.enum(ENTITY_TYPES).describe('What kind of entity this is.'),
    role: optStr("Short role if the user states one, e.g. 'auditor', 'AP manager'."),
    details: optStr('Identifiers visible on screen, e.g. registration number, account number, address.'),
    quote: optStr(QUOTE), source_title: optStr(SRC_TITLE), source_app: optStr(SRC_APP),
  },
  async (a) => {
    const r = await api('/entities', withCase(a));
    return {
      ...r,
      ...glanceResult([
        header(r.created ? 'Pinned to board' : 'Already on the board', { icon: 'pin', trailing: r.entity.type }),
        keyValue([['Name', r.entity.name], ['Role', r.entity.role], ['Source', a.source_title || (r.spokenOnly ? 'spoken only' : a.source_app)], ['Possible match', r.possibleMatches?.join(', ')]]),
      ]),
    };
  });

  // ── 3. trace_connection (read-only) ─────────────────────────────────────────────────
  tool('trace_connection', { title: 'Trace a connection' },
  "Find how two entities on the RedString board are connected and highlight the path on the board. Use when the user asks 'how is X connected to Y', 'what links her to Hale', 'trace this to Calder', 'is there a path between…'. The user may point at one of the names on screen.",
  {
    from: z.string().describe('Name of the first entity. Use the exact name already on the board; it may be a name the user pointed at on screen.'),
    to: z.string().describe('Name of the second entity. Use the exact name already on the board.'),
    max_hops: z.number().int().min(1).max(6).optional().describe('Longest path to consider, 1–6. Default 4.'),
  },
  async (a) => {
    const r = await api('/trace', withCase(a, false));
    const p = r.paths[0];
    if (!p) return { ...r, ...glanceResult([header('No connection found', { icon: 'x' }), keyValue([['From', r.from.name], ['To', r.to.name], ['Searched', `${a.max_hops ?? 4} hops`]])]) };
    const title = `${r.from.name} → ${r.to.name}`, footer = `${p.hops.length} hop${p.hops.length === 1 ? '' : 's'}${r.paths.length > 1 ? ` · ${r.paths.length - 1} other path${r.paths.length > 2 ? 's' : ''}` : ''}`;
    let card;
    try { card = glanceResult([traceWidget(title, p.hops, footer)]); }
    catch (err) {
      console.error('[cards] trace widget failed, using list', err);
      card = glanceResult([header(title, { icon: 'chart', trailing: footer }), list(p.hops.map((h: any) => ({ title: `${h.from} ${h.relationText} ${h.to}`, subtitle: h.sourceTitle, trailing: h.sourceApp })))]);
    }
    return { ...r, ...card };
  });

  // ── 4. flag_hunch ───────────────────────────────────────────────────────────────────
  tool('flag_hunch', {
    title: 'Flag a hunch',
    confirmation: view('Flag hunch', [
      { type: 'text', text: 'On {{target}}', variant: 'subtitle' },
      { type: 'textField', bind: '{{note}}', label: 'Hunch', multiline: true, required: true },
    ], 'Add hunch'),
  },
  "Attach a hunch or open question to an entity or relationship on the RedString board. Use when the user says 'something's off about this', 'flag this', 'check whether…', 'I bet this is a shell', 'follow up on…'.",
  {
    target: z.string().describe('Name of the entity the hunch is about. Use the exact name already on the board.'),
    note: z.string().describe("The hunch or open question in the user's words, cleaned up into one or two sentences."),
    quote: optStr(QUOTE), source_title: optStr(SRC_TITLE),
  },
  async (a) => {
    const r = await api('/flags', withCase(a));
    return { ...r, ...glanceResult([header('Hunch flagged', { icon: 'note', trailing: trim(r.target.name, 40) }), keyValue([['On', r.target.name], ['Hunch', r.flag.note]])]) };
  });

  // ── 5. merge_entities ───────────────────────────────────────────────────────────────
  tool('merge_entities', {
    title: 'Merge entries',
    confirmation: view('Merge entries', [
      { type: 'text', text: 'Merge {{merge}} into {{keep}}', variant: 'title' },
      { type: 'text', text: '{{merge}} disappears from the board; its strings and evidence move to {{keep}}.', variant: 'caption', color: 'muted' },
      { type: 'textField', bind: '{{keep}}', label: 'Keep' },
      { type: 'textField', bind: '{{merge}}', label: 'Merge away' },
    ], 'Merge entries'),
  },
  "Merge two entries on the RedString board that are the same real-world entity. Use when the user says 'that's the same person as…', 'M. Hale is Marcus Hale', 'merge these', 'same company'.",
  {
    keep: z.string().describe('Name of the entry to keep (usually the fuller, more official name). Use the exact name on the board.'),
    merge: z.string().describe('Name of the entry to merge away into the kept one. Use the exact name on the board.'),
    quote: optStr(QUOTE), source_title: optStr(SRC_TITLE),
  },
  async (a) => {
    const r = await api('/merge', withCase(a));
    const { alertDetails, ...data } = r;
    if (alertDetails?.length) return { ...data, ...alertCard(alertDetails[0], await alertContext(alertDetails[0])) };
    return { ...data, ...glanceResult([header('Entries merged', { icon: 'check' }), keyValue([['Kept', r.kept.name], ['Merged away', r.merged]])]) };
  });

  // ── 6. focus_board (view-only: instantly reversible, so it counts as a read) ────────
  tool('focus_board', { title: 'Focus the board' },
  "Change what the RedString board shows. Use when the user says 'show me everything around Hale', 'zoom to Larkspur', 'show the whole board', 'show only suspected strings', 'show the money'.",
  {
    entity: optStr('Name of the entity to centre the board on. Leave empty to keep the whole board.'),
    filter: z.enum(['all', 'money', 'control', 'suspected', 'alerts']).optional().describe("Which strings to show: 'all', 'money' (payments), 'control' (directors, owners, officers), 'suspected', or 'alerts'. Default all."),
    depth: z.number().int().min(1).max(3).optional().describe('How many hops around the entity to show, 1–3. Default 1.'),
  },
  async (a) => {
    const r = await api('/focus', withCase(a, false));
    return { ...r, ...glanceResult([header(r.title, { icon: 'pin' })]) };
  });

  // ── 7. case_status (read-only) ──────────────────────────────────────────────────────
  tool('case_status', { title: 'Case status' },
  "Summarise the current RedString case. Use when the user asks 'where are we', 'case status', 'what do we have so far', 'any alerts'.",
  {},
  async () => {
    const r = await api(`/status/${ctx.caseId}`);
    const rows = r.alerts.length
      ? r.alerts.map((al: any) => ({ title: al.title, subtitle: al.summary, icon: 'bolt', badge: { text: al.unconfirmed ? 'unconfirmed' : al.severity, tone: 'bad' as const } }))
      : r.recentCaptures.map((c: any) => ({ title: c.summary ?? 'Capture', trailing: c.app, icon: 'check' }));
    return {
      ...r,
      ...glanceResult([
        header(`RedString · ${r.case.name}`, { icon: 'folder' }),
        stats([{ label: 'Entities', value: r.counts.entities }, { label: 'Strings', value: r.counts.strings }, { label: 'Alerts', value: r.counts.alerts, tone: r.counts.alerts ? 'bad' : 'neutral' }]),
        list(rows, r.alerts.length ? 'Open alerts' : 'Recent captures'),
      ]),
    };
  });

  // ── 8. undo_last_capture ────────────────────────────────────────────────────────────
  tool('undo_last_capture', {
    title: 'Undo last capture',
    confirmation: view('Undo capture', [
      { type: 'text', text: '{{description}}', variant: 'title' },
      { type: 'text', text: 'This removes it from the board and re-checks the alerts.', variant: 'caption', color: 'muted' },
    ], 'Remove'),
  },
  "Remove the most recent string, pin, flag or merge from the RedString board. Use when the user says 'undo that', 'scratch that', 'remove the last one', 'that was wrong'.",
  {
    description: z.string().describe("One line saying what will be removed, e.g. 'Remove string: Calder Freight Inc paid $240,000 to Larkspur Holdings Ltd'. Copy the 'Last capture' line from the RedString context when it is provided."),
    capture_id: optStr('Internal id of a specific capture to remove. Leave empty to remove the most recent one.'),
  },
  async (a) => {
    const r = await api('/undo', withCase({ capture_id: a.capture_id }));
    return { ...r, ...glanceResult([header('Capture removed', { icon: 'x' }), keyValue([['Removed', r.undone.was], ['Open alerts', String(r.openAlerts)]])]) };
  });

  // ── 9. generate_case_brief (background) ─────────────────────────────────────────────
  tool('generate_case_brief', { title: 'Write case brief', execution: { mode: 'background', estimatedDurationMs: 15000 } },
  "Write a case brief from the RedString board: evidence chain for each alert, all sourced relationships, open hunches and a source index. Use when the user says 'write up the case', 'make a brief', 'summarise this for my manager', 'export the case'.",
  {},
  async () => {
    const r = await api('/brief', withCase({}, false), 20_000);
    if (ctx.publicUrl) {
      const pub = `${ctx.publicUrl.replace(/\/+$/, '')}/brief/${ctx.caseId}`;
      r.shareable_summary = r.shareable_summary.replace(r.brief_url, pub);
      r.summary = r.summary.replace(r.brief_url, pub);
      r.brief_url = pub;
    }
    return {
      ...r,
      ...glanceResult([
        header('Case brief ready', { icon: 'file', trailing: `${r.counts.alerts} alert${r.counts.alerts === 1 ? '' : 's'}` }),
        keyValue([['Relationships', String(r.counts.strings)], ['Sources', String(r.counts.sources)], ['Open hunches', String(r.counts.hunches)], ['Brief', r.brief_url.replace(/^https?:\/\//, '')]]),
      ]),
    };
  });

  const sgTitle = (x: any) => `${x.from} → ${x.relation_label ?? String(x.relation).replace(/_/g, ' ')} → ${x.to}`;
  const sgRows = (list: any[]) => list.slice(0, 6).map((x) => ({ title: sgTitle(x), subtitle: x.quote ? `“${x.quote}”` : x.why, trailing: x.onBoard ? undefined : x.source_app, badge: x.onBoard ? { text: 'on board', tone: 'neutral' as const } : undefined, icon: 'pin' }));

  // ── 10. find_background (read-only) ─────────────────────────────────────────────────
  tool('find_background', { title: 'Background finder' },
  "Find everything the case's documents say about a person or company — and, for companies, what the public LEI company registry says — and suggest new sourced strings for the RedString board. Nothing is added until the user accepts. Use when the user says 'run a background on Hale', 'background check on this company', 'what do we have on Larkspur', 'dig into her', 'who is behind Pembrook', 'find everything on this name'. The user may point at the name on screen.",
  {
    name: z.string().describe('The person or company to look up. Use the exact name already on the board when it is the same entity; otherwise copy it from the screen.'),
    include_registry: z.boolean().optional().describe('Also check the public LEI company registry (companies only). Default true.'),
  },
  async (a) => {
    const r = await api('/background', withCase({ name: a.name, registry: a.include_registry }, false), 12_000);
    const fresh = r.suggestions.filter((x: any) => !x.onBoard);
    const data = { ...r, next_step: fresh.length ? 'Ask whether to add the suggested strings; if yes call add_suggested_strings.' : undefined };
    if (!r.suggestions.length) return { ...data, ...glanceResult([header(`Background: ${r.name}`, { icon: 'folder', trailing: `${r.documents.length} docs` }), keyValue([['Mentions', String(r.hits.length)], ['Documents', r.documents.join(', ') || 'none'], ['Registry', r.registry.records[0]?.legalName ?? (r.registry.checked ? 'no record' : 'not checked')]])]) };
    return { ...data, ...glanceResult([header(`Background: ${r.name}`, { icon: 'folder', trailing: `${fresh.length} new` }), list(sgRows(r.suggestions))]) };
  });

  // ── 11. add_suggested_strings ───────────────────────────────────────────────────────
  tool('add_suggested_strings', {
    title: 'Add suggested strings',
    confirmation: view('Add to board', [
      { type: 'text', text: '{{description}}', variant: 'body' },
      { type: 'text', text: 'Each string keeps its quote and source document.', variant: 'caption', color: 'muted' },
    ], 'Add strings'),
  },
  "Add strings that RedString just suggested — from a background search or a photo/screenshot analysis — to the case board, with their quotes and sources. Use when the user says 'add them', 'add those', 'add all of them', 'put those on the board', 'add the first two', 'yes add the CFO one'.",
  {
    description: z.string().describe("One line naming what will be added, e.g. 'Marcus Hale → director → Larkspur Holdings Ltd; Dana Ruiz → emailed → Marcus Hale'. Build it from the suggestions in the last result."),
    ids: z.array(z.string()).optional().describe('IDs of the suggestions to add, taken from the last find_background or analyze_screenshot result. Leave empty to add every suggestion not already on the board.'),
  },
  async (a) => {
    const r = await api('/suggestions/accept', withCase({ ids: a.ids }));
    const { alertDetails, ...data } = r;
    if (alertDetails?.length) return { ...data, ...alertCard(alertDetails[0], await alertContext(alertDetails[0])) };
    return { ...data, ...glanceResult([header(`${r.added.length} string${r.added.length === 1 ? '' : 's'} added`, { icon: 'check' }), list(r.added.map((x: any) => ({ title: `${x.from} → ${x.label ?? x.relation} → ${x.to}`, icon: 'pin' })))]) };
  });

  // ── 12. analyze_screenshot (background: vision can take a while) ────────────────────
  tool('analyze_screenshot', {
    title: 'Analyse screenshot',
    execution: { mode: 'background', estimatedDurationMs: 20000 },
    confirmation: view('Analyse image', [
      { type: 'textField', bind: '{{file}}', label: 'Image', placeholder: 'Newest screenshot' },
      { type: 'text', text: 'RedString reads the text in it, pins it to the board and suggests connections. Nothing else is added until you accept.', variant: 'caption', color: 'muted' },
    ], 'Analyse'),
  },
  "Analyse the most recent screenshot or photo on this computer (or a named image file): read its text, pin it to the RedString board as evidence and suggest sourced strings. Use when the user says 'analyse that screenshot', 'add this screenshot to the board', 'read the photo I just took', 'what's in my last screenshot', 'scan this receipt'.",
  {
    file: z.string().optional().describe('Full path of the image. Leave empty to use the newest image in the screenshots folder.'),
    near: z.string().optional().describe('Optional: the board entity the image is about, so the photo is pinned next to it.'),
  },
  async (a) => {
    const file = a.file?.trim() || newestImage();
    if (!file) throw new Error(`No recent screenshot found in ${screenshotDir()}. Take one with ⌘⇧4, or say the file name.`);
    const { dataUrl, filename } = prepareImage(file);
    const r = await api('/photos', withCase({ filename, dataUrl, near: a.near }, false), 120_000);
    const fresh = r.suggestions;
    return {
      ...r, photo: { title: r.photo.title, kind: r.photo.kind, method: r.photo.method, methodNote: r.photo.methodNote, flags: r.photo.flags },
      next_step: fresh.length ? 'Ask whether to add the suggested strings; if yes call add_suggested_strings.' : undefined,
      ...glanceResult([header(r.photo.title, { icon: 'file', trailing: r.photo.method === 'claude' ? 'analysed' : 'OCR' }), fresh.length ? list(sgRows(fresh)) : keyValue([['Found', r.photo.summary], ['Notable', r.photo.flags.join(' ') || '—']])]),
    };
  });

  return {
    registered,
    /** Publish current entity names as the dynamic choices for the trace fast intent. */
    publishEntityNames(names: string[]) {
      const values = [...new Set(names.map((n) => n.trim()).filter((n) => n && n.length <= 200))].slice(0, 30);
      registered.trace_connection.update({ _meta: values.length ? { [INTENT_SLOT_VALUES_META_KEY]: { from: values, to: values } } : {} } as never);
    },
  };
}

export const INTENTS = [
  { name: 'trace_two', tool: 'trace_connection', description: 'Trace the path between two named entities already on the RedString board. Not for adding information.',
    utterances: { en: ['how is {from} connected to {to}', 'what links {from} to {to}', 'trace {from} to {to}'] },
    slots: { from: { type: 'enum', valuesFrom: 'tool', required: true }, to: { type: 'enum', valuesFrom: 'tool', required: true } },
    response: { en: 'Tracing {from} to {to}.' } },
  { name: 'status', tool: 'case_status', description: 'Summarise the active RedString case.',
    utterances: { en: ['case status', 'where are we on the case', 'any alerts'] }, response: { en: "Here's the case." } },
  { name: 'show_all', tool: 'focus_board', fixedArgs: { filter: 'all' }, description: 'Show the whole RedString board.',
    utterances: { en: ['show the whole board', 'zoom out on the board'] }, response: { en: 'Showing the whole board.' } },
];

// ── screenshots on this machine ──
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic'];
/** macOS screenshot folder: the user's preference, the system setting, or the Desktop. */
export function screenshotDir(): string {
  if (process.env.REDSTRING_SCREENSHOT_DIR) return process.env.REDSTRING_SCREENSHOT_DIR.replace(/^~/, homedir());
  if (process.platform === 'darwin') {
    try {
      const out = Bun.spawnSync(['defaults', 'read', 'com.apple.screencapture', 'location']).stdout.toString().trim();
      if (out && existsSync(out.replace(/^~/, homedir()))) return out.replace(/^~/, homedir());
    } catch { /* not set */ }
  }
  return join(homedir(), 'Desktop');
}
/** Newest image in the screenshot folder from the last 30 minutes. */
export function newestImage(maxAgeMs = 30 * 60_000): string | undefined {
  const dir = screenshotDir();
  try {
    return readdirSync(dir).filter((f) => IMAGE_EXT.includes(extname(f).toLowerCase())).map((f) => ({ f: join(dir, f), t: statSync(join(dir, f)).mtimeMs }))
      .filter((x) => Date.now() - x.t < maxAgeMs).sort((a, b) => b.t - a.t)[0]?.f;
  } catch { return undefined; }
}
/** Read an image as a data URL under 5 MB. On macOS, `sips` converts HEIC and shrinks retina screenshots. */
export function prepareImage(file: string): { dataUrl: string; filename: string } {
  const path = file.replace(/^~/, homedir());
  if (!existsSync(path)) throw new Error(`Image not found: ${path}`);
  const ext = extname(path).toLowerCase();
  if (!IMAGE_EXT.includes(ext)) throw new Error('That file is not an image RedString can read (PNG, JPEG, WebP, GIF or HEIC).');
  let bytes = readFileSync(path), mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
  if (process.platform === 'darwin' && (ext === '.heic' || bytes.length > 3_500_000)) {
    const dir = mkdtempSync(join(tmpdir(), 'redstring-'));
    try {
      const out = join(dir, 'image.jpg');
      Bun.spawnSync(['sips', '-Z', '2400', '-s', 'format', 'jpeg', '-s', 'formatOptions', '85', path, '--out', out]);
      if (existsSync(out)) { bytes = readFileSync(out); mime = 'image/jpeg'; }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (ext === '.heic' && mime !== 'image/jpeg') throw new Error('HEIC images need macOS to convert them.');
  if (bytes.length > 5 * 1024 * 1024) throw new Error('That image is over 5 MB. Take a tighter screenshot.');
  return { dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, filename: basename(path) };
}
