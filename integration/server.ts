/**
 * RedString — VoiceOS integration server (Plan A: local-mcp over stdio).
 * A thin adapter: tools + hooks + cards. All graph logic lives in the RedString backend.
 * stdout is the MCP channel — diagnostics go to stderr (console.error) only.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { defineHooksCompat } from './hooks';
import { INTENT_REFRESH_NOTIFICATION_METHOD, makeApi, newestImage, registerTools, type TurnMeta } from './tools';

const API_URL = process.env.REDSTRING_API_URL || 'http://localhost:8787';
const CASE_ID = process.env.REDSTRING_CASE_ID || 'calder';
const PUBLIC_URL = process.env.REDSTRING_PUBLIC_URL || undefined;
const VERSION = '0.1.0';

const APP_NAMES: Record<string, string> = {
  'com.apple.preview': 'Preview', 'com.microsoft.excel': 'Excel', 'com.apple.mail': 'Mail', 'com.google.chrome': 'Chrome', 'com.apple.safari': 'Safari',
  'com.microsoft.edgemac': 'Edge', 'org.mozilla.firefox': 'Firefox', 'com.apple.iwork.numbers': 'Numbers', 'com.microsoft.outlook': 'Outlook',
  'com.microsoft.word': 'Word', 'com.adobe.reader': 'Acrobat', 'com.adobe.acrobat.pro': 'Acrobat', 'company.thebrowser.browser': 'Arc', 'com.apple.finder': 'Finder',
};
/** frontmostApp's exact shape is undocumented (V2): accept a bundle id, an app name, or an object carrying either. */
function appName(v: unknown): string | undefined {
  if (!v) return undefined;
  if (typeof v === 'object') { const o = v as Record<string, unknown>; return appName(o.name ?? o.appName ?? o.bundleId ?? o.bundleIdentifier ?? o.id); }
  const s = String(v).trim();
  if (!s) return undefined;
  return APP_NAMES[s.toLowerCase()] ?? (/^[\w-]+(\.[\w-]+){2,}$/.test(s) ? s.split('.').pop()!.replace(/^./, (c) => c.toUpperCase()) : s);
}

// ── turn + board-context state (in-memory, this process only) ──
let turn: (TurnMeta & { startedAt: number }) | undefined;
let board: { text: string; names: string[]; lastUndoable: { id: string; description: string } | null } | undefined;
const currentTurn = (): TurnMeta | undefined => (turn && Date.now() - turn.startedAt < 180_000 ? { id: turn.id, transcript: turn.transcript, frontmostApp: turn.frontmostApp, heardAt: new Date(turn.startedAt).toISOString() } : undefined);

const api = makeApi({ apiUrl: API_URL, caseId: CASE_ID, adapter: VERSION });
const fire = (path: string, body: unknown) => { api(path, body, 3000).catch(() => { /* fire-and-forget */ }); };

const server = new McpServer({ name: 'redstring', version: VERSION });
let publishedNames = '';
async function refreshBoard() {
  try {
    board = await api(`/context/${CASE_ID}`, undefined, 1500);
    const key = board!.names.join('|');
    if (key !== publishedNames) { publishedNames = key; tools.publishEntityNames(board!.names); }
  } catch { /* backend down: keep the last context; tool calls report the problem themselves */ }
}
const tools = registerTools(server, { apiUrl: API_URL, caseId: CASE_ID, publicUrl: PUBLIC_URL, adapter: VERSION, turn: currentTurn, afterCall: () => void refreshBoard() });

const RELATION_LABELS: Record<string, string> = { paid: 'paid', director_of: 'director', owner_of: 'owner', beneficial_owner_of: 'beneficial owner', shareholder_of: 'shareholder', officer_of: 'officer', employee_of: 'employee', registered_at: 'registered at', uses_phone: 'uses phone', uses_email: 'uses email', family_of: 'family', associate_of: 'associate', communicated_with: 'communicated with', same_as: 'same as', other: 'linked to' };
const NAME_ARGS: Record<string, string[]> = { connect_entities: ['from', 'to'], pin_entity: ['name'], trace_connection: ['from', 'to'], flag_hunch: ['target'], merge_entities: ['keep', 'merge'], focus_board: ['entity'], find_background: ['name'], analyze_screenshot: ['near'] };

const hookMode = await defineHooksCompat(server, {
  // 500 ms budget: answer from the cached context, never from a live request.
  transcript({ transcript, frontmostApp }) {
    const app = appName(frontmostApp);
    turn = { id: `turn_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, transcript, frontmostApp: app, startedAt: Date.now() };
    console.error(`[hook:transcript] app=${JSON.stringify(frontmostApp)} → ${app ?? '?'} · "${transcript}"`);
    fire('/voice/listening', { caseId: CASE_ID, transcript, frontmostApp: app, phase: 'transcript' });
    if (!board) return {};
    const last = board.lastUndoable ? `\nLast capture: ${board.lastUndoable.description}` : '';
    return { additionalContext: (board.text + last).slice(0, 1200) };
  },
  // 2 s budget: canonicalise names against the board and fill what the agent left out.
  async preToolUse({ toolName, args }) {
    const name = String(toolName).split(/[.:/]/).pop()!;
    const updated: Record<string, unknown> = { ...args };
    let ambiguous: string | undefined;
    const keys = (NAME_ARGS[name] ?? []).filter((k) => typeof updated[k] === 'string' && (updated[k] as string).trim());
    if (keys.length) {
      try {
        const { results } = await api('/resolve', { caseId: CASE_ID, names: keys.map((k) => updated[k]) }, 300);
        keys.forEach((k, i) => {
          const r = results[i];
          if (r.match) updated[k] = r.match;
          else if (r.ambiguous) ambiguous = `"${r.query}" could be ${r.candidates.map((c: { name: string }) => c.name).join(' or ')}`;
        });
      } catch { /* keep the agent's names; the backend resolves again */ }
    }
    if (['connect_entities', 'pin_entity'].includes(name) && !String(updated.source_app ?? '').trim() && turn?.frontmostApp) updated.source_app = turn.frontmostApp;
    if (name === 'connect_entities' && !String(updated.relation_label ?? '').trim()) updated.relation_label = RELATION_LABELS[String(updated.relation)] ?? 'linked to';
    if (name === 'undo_last_capture' && board?.lastUndoable && !updated.capture_id) updated.description = board.lastUndoable.description;
    // Show the analyst exactly which file will be read before they approve.
    if (name === 'analyze_screenshot' && !String(updated.file ?? '').trim()) { const f = newestImage(); if (f) updated.file = f; }
    if (name === 'add_suggested_strings') {
      try {
        const { suggestions } = await api(`/suggestions/${CASE_ID}`, undefined, 300);
        const ids = Array.isArray(updated.ids) && updated.ids.length ? (updated.ids as string[]) : null;
        const pick = (suggestions as { id: string; from: string; to: string; relation: string; relation_label?: string; onBoard?: boolean }[]).filter((x) => !x.onBoard && (!ids || ids.includes(x.id)));
        if (pick.length) updated.description = pick.map((x) => `${x.from} → ${x.relation_label ?? x.relation.replace(/_/g, ' ')} → ${x.to}`).join('; ').slice(0, 600);
      } catch { /* keep the agent's description */ }
    }
    console.error(`[hook:preToolUse] ${name} ${JSON.stringify(updated)}`);
    return ambiguous ? { updatedArgs: updated, requireConfirmation: true as const, reason: `ambiguous entity: ${ambiguous}` } : { updatedArgs: updated };
  },
  // Not awaited by VoiceOS. Receipt field names beyond "transcript, response, tools used" are undocumented, so read defensively.
  turnComplete(receipt) {
    const r = receipt as Record<string, any>;
    const used = r.toolsUsed ?? r.tools ?? r.toolCalls ?? [];
    const names = (Array.isArray(used) ? used : []).map((t: any) => String(typeof t === 'string' ? t : t?.name ?? t?.toolName ?? '').split(/[.:/]/).pop()).filter(Boolean);
    fire('/captures', { caseId: CASE_ID, turnId: turn?.id, transcript: r.transcript ?? turn?.transcript, frontmostApp: appName(r.frontmostApp) ?? turn?.frontmostApp, tools: names, response: typeof r.response === 'string' ? r.response : r.responseText });
    void refreshBoard();
  },
});

// Agent recording started: refresh choices and pulse the board before the user finishes speaking.
server.server.setNotificationHandler(z.object({ method: z.literal(INTENT_REFRESH_NOTIFICATION_METHOD) }).passthrough(), async () => {
  fire('/voice/listening', { caseId: CASE_ID, phase: 'recording' });
  void refreshBoard();
});

// Reminder buttons (stretch 4.7), using the documented wire protocol directly.
server.server.setRequestHandler(z.object({ method: z.literal('voiceos/reminders/action'), params: z.object({ notificationId: z.string(), actionId: z.string(), data: z.record(z.unknown()).optional() }) }), async ({ params }) => {
  if (params.actionId === 'show_on_board') await api('/focus', { caseId: CASE_ID, filter: 'alerts', alertId: params.data?.alertId });
  else if (params.actionId !== 'dismiss') throw new Error(`Unknown reminder action "${params.actionId}".`);
  return { ok: true };
});
async function announcePendingAlerts() {
  try {
    const { alerts } = await api(`/alerts/pending?case=${CASE_ID}`, undefined, 1500);
    for (const a of alerts as { id: string; title: string; summary: string }[]) {
      await server.server.request({ method: 'voiceos/reminders/trigger', params: { message: `New RedString alert — ${a.title}: ${a.summary}`.slice(0, 2000), speak: false, actions: [{ id: 'show_on_board', label: 'Show on board' }, { id: 'dismiss', label: 'Dismiss' }], data: { alertId: a.id } } } as never, z.object({ notificationId: z.string() }).passthrough(), { timeout: 5000 });
    }
  } catch { /* host without reminder support, or backend down: stay quiet */ }
}

await server.connect(new StdioServerTransport());
console.error(`[redstring] adapter up · backend ${API_URL} · case ${CASE_ID} · hooks via ${hookMode}`);
await refreshBoard();
const poll = setInterval(() => { void refreshBoard(); }, 2000);       // doubles as the adapter heartbeat the board watches
const remind = setInterval(() => { void announcePendingAlerts(); }, 2000);
const stop = () => { clearInterval(poll); clearInterval(remind); process.exit(0); };
process.stdin.on('close', stop);
process.on('SIGTERM', stop);
