/**
 * Smoke test: speaks real MCP over stdio to server.ts the way VoiceOS does — handshake, tools/list, then a
 * tools/call per fixture — and checks every card against the published glance-block caps.
 *   bun verify.ts            read-only preview fixtures + acting fixtures, all against the "sandbox" case
 * Needs the RedString backend; if none is running on REDSTRING_API_URL it starts a throwaway one.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { FALLBACK_HOOK_TOOL } from './hooks';

const here = (f: string) => new URL(f, import.meta.url).pathname;
let failed = 0;
const ok = (cond: unknown, label: string, detail = '') => { if (cond) console.log(`✓ ${label}`); else { failed++; console.log(`✗ ${label}${detail ? ` — ${detail}` : ''}`); } };

const manifest = JSON.parse(await Bun.file(here('./voiceos.integration.json')).text());
const preview = JSON.parse(await Bun.file(here('./voiceos.integration.preview.json')).text());
ok(manifest.schemaVersion === 1, 'manifest schema version is v1');
ok(preview.schemaVersion === 1, 'preview fixture schema version is v1');

let apiUrl = process.env.REDSTRING_API_URL || 'http://localhost:8787';
let backend: ReturnType<typeof Bun.spawn> | undefined;
const healthy = async (u: string) => { try { return (await fetch(`${u}/api/health`, { signal: AbortSignal.timeout(800) })).ok; } catch { return false; } };
if (!(await healthy(apiUrl))) {
  const port = 18000 + Math.floor(Math.random() * 1000);
  apiUrl = `http://localhost:${port}`;
  backend = Bun.spawn(['bun', here('../apps/server/src/index.ts')], { env: { ...process.env, PORT: String(port), REDSTRING_PERSIST: '0', REDSTRING_VISION: 'ocr' }, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 40 && !(await healthy(apiUrl)); i++) await Bun.sleep(150);
}
ok(await healthy(apiUrl), `backend reachable at ${apiUrl}${backend ? ' (throwaway instance)' : ''}`);
await fetch(`${apiUrl}/api/reset/sandbox`, { method: 'POST' });

const transport = new StdioClientTransport({ command: 'bun', args: [here('./server.ts')], env: { ...process.env, REDSTRING_API_URL: apiUrl, REDSTRING_CASE_ID: 'sandbox' } as Record<string, string>, stderr: 'ignore' });
const client = new Client({ name: 'redstring-verify', version: '1.0.0' });
await client.connect(transport);
ok(true, 'initialize handshake');

const listed = (await client.listTools()).tools;
const hookNames = new Set(Object.values(FALLBACK_HOOK_TOOL));
const names = listed.map((t) => t.name).filter((n) => !n.startsWith('voiceos_hook_')).sort();
const declared = manifest.tools.map((t: any) => t.name).sort();
ok(JSON.stringify(names) === JSON.stringify(declared), `tools match voiceos.integration.json — ${names.join(', ')}`, `server has ${names.join(',')}`);
for (const t of manifest.tools) {
  const live = listed.find((x) => x.name === t.name);
  ok(live?.description === t.description && t.description.includes('Use when'), `${t.name} has a model-facing routing description`);
  ok(JSON.stringify(Object.keys(live?.inputSchema.properties ?? {})) === JSON.stringify(Object.keys(t.inputSchema.properties)), `${t.name} input schema matches the manifest`);
}
ok(listed.filter((t) => hookNames.has(t.name as never)).length === Object.keys(manifest.hooks).length, `hooks registered: ${listed.filter((t) => t.name.startsWith('voiceos_hook_')).map((t) => t.name).join(', ')}`);

// ── glance validation against the block reference ──
const GLYPHS = new Set('calendar clock timer bed car mail message music sun moon cloud rain star folder file globe pin phone person heart bolt check x mic note list battery chart dollar home wifi coffee plane sparkle'.split(' '));
const len = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
function blockErrors(b: any): string[] {
  const e: string[] = [];
  const icon = (g: unknown) => { if (g !== undefined && !GLYPHS.has(String(g))) e.push(`unknown glyph "${g}"`); };
  switch (b.type) {
    case 'header': if (!len(b.title, 1, 60)) e.push('title 1–60'); if (b.trailing !== undefined && !len(b.trailing, 1, 40)) e.push('trailing 1–40'); icon(b.icon); break;
    case 'keyValue': if (!(b.pairs?.length >= 1 && b.pairs.length <= 5)) e.push('1–5 pairs'); for (const [l, v] of b.pairs ?? []) if (!len(l, 1, 32) || !len(v, 1, 64)) e.push(`pair "${l}" out of caps`); break;
    case 'stats': if (!(b.items?.length >= 1 && b.items.length <= 3)) e.push('1–3 items'); for (const i of b.items ?? []) if (!len(i.label, 1, 48) || !len(i.value, 1, 20)) e.push('stat out of caps'); break;
    case 'list': if (!(b.rows?.length >= 1 && b.rows.length <= 6)) e.push('1–6 rows'); if (b.header !== undefined && !len(b.header, 1, 60)) e.push('header 1–60');
      for (const r of b.rows ?? []) { if (!len(r.title, 1, 60)) e.push('row title 1–60'); if (r.subtitle !== undefined && !len(r.subtitle, 1, 72)) e.push('subtitle 1–72'); if (r.trailing !== undefined && !len(r.trailing, 1, 24)) e.push('trailing 1–24'); if (r.badge && !len(r.badge.text, 1, 24)) e.push('badge 1–24'); icon(r.icon); } break;
    case 'widget': if (!len(b.html, 1, 300_000)) e.push('html 1–300000'); if (b.height !== undefined && (b.height < 60 || b.height > 420)) e.push('height 60–420'); if (b.data !== undefined && JSON.stringify(b.data).length > 16_384) e.push('data too large');
      if (/https?:\/\/(?!www\.w3\.org)/.test(b.html) || /<(img|link|script)[^>]+(src|href)=/i.test(b.html)) e.push('widget references the network'); if (!b.html.includes('voiceos:init') || !b.html.includes('voiceos:resize')) e.push('widget does not speak the bridge'); break;
    default: e.push(`unexpected block type "${b.type}"`);
  }
  return e;
}
async function call(name: string, args: Record<string, unknown>, expectBlocks?: number, expectType?: string) {
  const res: any = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text;
  if (res.isError) { ok(false, `${name} call`, text); return undefined; }
  let data: any;
  try { data = JSON.parse(text); } catch { ok(false, `${name} returns JSON text`); return undefined; }
  ok(typeof data.summary === 'string' && data.summary.length > 10, `${name} returns data with a narratable summary`);
  const blocks = data._voiceos_glance?.blocks ?? [];
  const errs = blocks.flatMap((b: any) => blockErrors(b).map((x) => `${b.type}: ${x}`));
  ok(blocks.length >= 1 && blocks.length <= 3 && !errs.length, `${name} returns ${blocks.length} valid glance block${blocks.length === 1 ? '' : 's'} (${blocks.map((b: any) => b.type).join(' + ')})`, errs.join('; '));
  if (expectBlocks !== undefined) ok(blocks.length === expectBlocks, `${name} block count is ${expectBlocks}`, `got ${blocks.length}`);
  if (expectType) ok(blocks.some((b: any) => b.type === expectType), `${name} card carries a ${expectType}`);
  return data;
}

// Acting tools, in the order of the demo — against the sandbox case only.
const src = { source_title: 'Registry_Example.pdf', source_app: 'Preview' };
await call('pin_entity', { name: 'Acme Haulage Inc', type: 'company', quote: 'Acme Haulage Inc. — active', ...src });
await call('connect_entities', { from: 'Jo Bloggs', from_type: 'person', to: 'Bluebell Advisory Ltd', to_type: 'company', relation: 'director_of', relation_label: 'sole director', confidence: 'confirmed', quote: 'Jo BLOGGS · Director', ...src });
await call('connect_entities', { from: 'Acme Haulage Inc', to: 'Bluebell Advisory', relation: 'paid', relation_label: 'advisory fee', amount: 240000, date: '2026-03-03', confidence: 'suspected', quote: 'Bluebell Advisory Ltd · 240,000.00', source_title: 'Payments.xlsx', source_app: 'Excel' });
const loop = await call('connect_entities', { from: 'Bloggs', to: 'Acme Haulage', relation: 'officer_of', relation_label: 'CFO', confidence: 'confirmed' }, 1, 'widget');
ok(loop?.alerts?.[0]?.kind === 'self_dealing_loop' && loop.alerts[0].unconfirmed === true, 'third capture raises SELF-DEALING LOOP (unconfirmed) in the tool data');
ok(/ALERT/.test(loop?.summary ?? ''), 'the alert is in the summary the agent narrates from');
ok(loop?.spokenOnly === true, 'a capture without a quote is marked spoken-only');
await call('flag_hunch', { target: 'Bluebell Advisory', note: 'Looks like a shell — no website, no staff.' });
await call('pin_entity', { name: 'J. Bloggs', type: 'other' });
const tr = await call('trace_connection', { from: 'Jo Bloggs', to: 'Acme Haulage Inc' }, 1, 'widget');
ok(tr?.paths?.length >= 2, 'trace returns more than one path around the loop');
await call('merge_entities', { keep: 'Bluebell Advisory Ltd', merge: 'Acme Haulage Inc' }).then(() => call('undo_last_capture', { description: 'Remove merge' }));
const st = await call('case_status', {}, 3);
ok(st?.counts?.alerts === 1, 'alert survives a merge + undo round-trip', `alerts=${st?.counts?.alerts}`);
await call('focus_board', { entity: 'Bloggs', depth: 2 }, 1);

// Background finder + accepting its suggestions (sandbox has no documents mentioning these names: honest empty result).
const bg = await call('find_background', { name: 'Jo Bloggs', include_registry: false });
ok(typeof bg?.summary === 'string', 'find_background returns a summary even with nothing to find');
// Screenshot analysis on a real image through the adapter, offline OCR path.
const shot = new URL('./fixtures/registry-screenshot.png', import.meta.url).pathname;
await call('pin_entity', { name: 'Larkspur Holdings Ltd', type: 'company' });
await call('pin_entity', { name: 'Marcus Hale', type: 'person' });
const an = await call('analyze_screenshot', { file: shot }, 2);
ok(an?.suggestions?.some((x: any) => x.from === 'Marcus Hale' && x.relation === 'director_of' && /Larkspur/.test(x.to)), 'analyze_screenshot reads "Marcus James HALE · Director" off a registry screenshot', JSON.stringify(an?.suggestions?.map((x: any) => `${x.from} ${x.relation} ${x.to}`)));
const added = await call('add_suggested_strings', { description: 'Marcus Hale → director → Larkspur Holdings Ltd' });
ok(added?.added?.length >= 1, 'add_suggested_strings puts the suggestion on the board');
const afterAdd = (await (await fetch(`${apiUrl}/api/case/sandbox`)).json()) as any;
ok(afterAdd.edges.some((e: any) => e.label === 'shows'), 'the photo is strung to what it shows');
await call('generate_case_brief', {}, 2);

// Undo re-evaluates alerts: removing the last string of the loop must clear it.
const before = (await (await fetch(`${apiUrl}/api/case/sandbox`)).json()) as any;
const cfo = before.captures.findLast((c: any) => c.kind === 'edge' && /CFO|officer/.test(JSON.stringify(c.args)));
await call('undo_last_capture', { description: 'Remove string', capture_id: cfo.id });
const after = (await (await fetch(`${apiUrl}/api/case/sandbox`)).json()) as any;
ok(after.alerts.length === 0, 'undoing the closing string clears the loop alert');

// Preview fixtures (what the Integration Studio runs): read-only, against the seeded demo case shape.
await fetch(`${apiUrl}/api/reset/sandbox`, { method: 'POST' });
for (const [name, fx] of Object.entries<any>(preview.tools)) {
  const res: any = await client.callTool({ name, arguments: fx.args });
  const text = res.content?.[0]?.text ?? '';
  // trace on an empty sandbox legitimately errors ("not on the board") — that is an honest tool error, not a crash.
  ok(typeof text === 'string' && text.length > 0, `${name} preview call returns text${res.isError ? ' (honest error on the empty sandbox)' : ''}`);
}

// Hooks, called the way VoiceOS would (reserved tool names — see DECISIONS.md V2).
await fetch(`${apiUrl}/api/entities`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ caseId: 'sandbox', name: 'Marcus Hale', type: 'person' }) });
await Bun.sleep(2300); // let the adapter's 2 s context poll pick the entity up
const hook = async (n: string, a: Record<string, unknown>) => JSON.parse(((await client.callTool({ name: n, arguments: a })) as any).content[0].text);
const t0 = performance.now();
const th = await hook(FALLBACK_HOOK_TOOL.transcript, { transcript: "he's the CFO of Calder", frontmostApp: 'com.google.Chrome' });
ok(performance.now() - t0 < 500, `transcript hook answers inside its 500 ms budget (${Math.round(performance.now() - t0)} ms)`);
ok(/Marcus Hale \(person\)/.test(th.additionalContext ?? '') && th.additionalContext.length <= 1200, 'transcript hook returns board context naming the entities');
const ph = await hook(FALLBACK_HOOK_TOOL.preToolUse, { toolName: 'dev.redstring.board.connect_entities', args: { from: 'Hale', to: 'Calder Freight', relation: 'officer_of', relation_label: '', confidence: 'confirmed' } });
ok(ph.updatedArgs?.from === 'Marcus Hale', 'preToolUse canonicalises "Hale" → "Marcus Hale"');
ok(ph.updatedArgs?.source_app === 'Chrome' && ph.updatedArgs?.relation_label === 'officer', 'preToolUse fills source_app from the frontmost app and a default relation label');
const slot = (await client.listTools()).tools.find((t) => t.name === 'trace_connection')?._meta?.['voiceos/intent-slot-values'] as any;
ok(slot?.from?.includes('Marcus Hale'), 'trace_connection publishes entity names for the fast intent');

await client.close();
await fetch(`${apiUrl}/api/reset/sandbox`, { method: 'POST' });
backend?.kill();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
