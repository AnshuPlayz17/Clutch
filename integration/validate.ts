/**
 * Local manifest validator. The official one (`bunx @voiceos/integration-sdk validate`) could not be run because
 * the SDK is not published yet; this checks every rule the manifest, UI-block, hooks and intents references state.
 * Run the official validator too as soon as you have the SDK.   bun validate.ts voiceos.integration.json
 */
const file = process.argv[2] ?? 'voiceos.integration.json';
const m = JSON.parse(await Bun.file(file).text());
const errors: string[] = [];
const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);
const isUrl = (u: unknown) => { try { new URL(String(u)); return true; } catch { return false; } };
const KNOWN_TOP = ['schemaVersion', 'id', 'version', 'name', 'summary', 'description', 'icon', 'homepage', 'repository', 'categories', 'publisher', 'runtime', 'auth', 'permissions', 'preferences', 'tools', 'intents', 'asr', 'hooks'];

if (m.schemaVersion !== 1) err('schemaVersion', 'must be 1');
if (!/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(m.id ?? '')) err('id', 'must be reverse-DNS');
if (!/^\d+\.\d+\.\d+$/.test(m.version ?? '')) err('version', 'must be major.minor.patch');
if (!m.name?.trim()) err('name', 'required');
if (!m.summary || m.summary.length > 140 || /\n/.test(m.summary)) err('summary', `1–140 chars, one line (is ${m.summary?.length})`);
for (const k of ['homepage', 'repository']) if (m[k] !== undefined && !isUrl(m[k])) err(k, 'must be a valid URL');
if (!m.publisher?.id || !m.publisher?.name) err('publisher', 'id and name required');
if (m.publisher?.url !== undefined && !isUrl(m.publisher.url)) err('publisher.url', 'must be a valid URL');
for (const k of Object.keys(m)) if (!KNOWN_TOP.includes(k)) err(k, 'unknown top-level field');
const rt = m.runtime ?? {};
if (rt.kind === 'local-mcp') { if (!rt.command) err('runtime.command', 'required'); }
else if (rt.kind === 'remote-mcp') { if (!isUrl(rt.url) || !String(rt.url).startsWith('https://')) err('runtime.url', 'must be an https URL'); }
else err('runtime.kind', 'must be local-mcp or remote-mcp (hosted is reserved)');

const perms: any[] = m.permissions ?? [];
const has = (kind: string) => perms.some((p) => p.kind === kind);
for (const [i, p] of perms.entries()) {
  if (!['network', 'background', 'notify', 'store', 'webhook', 'transcript'].includes(p.kind)) err(`permissions[${i}].kind`, 'unknown');
  if (p.kind === 'network' && !(Array.isArray(p.domains) && p.domains.length)) err(`permissions[${i}].domains`, 'list at least one domain');
  if (p.kind === 'transcript' && !['agent', 'dictation', 'all'].includes(p.scope)) err(`permissions[${i}].scope`, 'agent | dictation | all');
}
if (m.hooks) {
  if (!has('transcript')) err('hooks', 'any hook requires the transcript permission');
  for (const k of Object.keys(m.hooks)) if (!['transcript', 'dictation', 'preToolUse', 'postToolUse', 'turnComplete'].includes(k)) err(`hooks.${k}`, 'unknown hook');
  for (const k of ['preToolUse', 'postToolUse']) if (m.hooks[k] && m.hooks[k].scope !== 'own') err(`hooks.${k}.scope`, 'must be "own"');
  if (m.hooks.dictation && !m.hooks.dictation.apps?.length) err('hooks.dictation.apps', 'dictation hooks must name their apps');
}
for (const [i, p] of (m.preferences ?? []).entries()) {
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(p.name ?? '')) err(`preferences[${i}].name`, 'invalid');
  if (!p.title) err(`preferences[${i}].title`, 'required');
  if (!['text', 'password', 'boolean', 'select', 'number'].includes(p.type)) err(`preferences[${i}].type`, 'invalid');
  if (p.type === 'select' && !p.options?.length) err(`preferences[${i}].options`, 'required for select');
}

const INPUTS = ['textField', 'passwordField', 'select', 'toggle', 'chips'];
const BLOCKS = ['card', 'stack', 'text', 'markdown', 'keyValue', 'metadata', 'list', 'listItem', 'image', 'badge', 'progress', 'divider', 'button', 'actions', 'widget', ...INPUTS];
function checkView(path: string, v: any, props: string[]) {
  if (v?.schemaVersion !== 1 || !v.root) return err(path, 'must be { schemaVersion: 1, root }');
  let confirms = 0, cancels = 0, widgets = 0, buttons = 0;
  const bindings = (s: unknown, p: string) => { for (const b of String(s ?? '').matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) { const top = b[1].split('.')[0]; if (!props.includes(top)) err(p, `binding {{${b[1]}}} is not an inputSchema property`); } };
  const walk = (b: any, p: string) => {
    if (!b || !BLOCKS.includes(b.type)) return err(p, `unknown block type "${b?.type}"${b?.type === 'canvas' ? ' (canvas is reserved)' : ''}`);
    if (b.type === 'widget') widgets++;
    if (b.type === 'button') buttons++;
    if (INPUTS.includes(b.type)) { if (!b.bind) err(p, 'input needs bind'); bindings(b.bind, `${p}.bind`); if (b.type === 'select' && !b.options?.length) err(p, 'select needs options'); }
    if (b.type === 'text' || b.type === 'markdown') { if (!b.text) err(p, 'text required'); bindings(b.text, `${p}.text`); }
    if (b.visibleIf) bindings(b.visibleIf, `${p}.visibleIf`);
    if (b.type === 'actions') { buttons++; for (const [i, a] of (b.items ?? []).entries()) { if (a.role === 'custom') err(`${p}.items[${i}]`, 'role custom is reserved'); if (a.role === 'confirm') confirms++; if (a.role === 'cancel') cancels++; if (!a.label) err(`${p}.items[${i}]`, 'label required'); } }
    for (const key of ['children', 'footer']) for (const [i, c] of (b[key] ?? []).entries()) walk(c, `${p}.${key}[${i}]`);
  };
  walk(v.root, `${path}.root`);
  if (widgets > 1) err(path, 'at most one widget');
  if (widgets && buttons) err(path, 'a widget view may not contain button/actions');
  if (!widgets && (confirms !== 1 || cancels !== 1)) err(path, `needs exactly one confirm and one cancel (has ${confirms}/${cancels})`);
}

const tools: any[] = m.tools ?? [];
if (!tools.length) err('tools', 'at least one tool');
const names = new Set<string>();
for (const [i, t] of tools.entries()) {
  const p = `tools[${i}](${t.name})`;
  if (!/^[a-z][a-z0-9_]*$/.test(t.name ?? '')) err(p, 'name must be snake_case');
  if (names.has(t.name)) err(p, 'duplicate name');
  names.add(t.name);
  if (!t.description?.trim()) err(p, 'description required');
  if (t.inputSchema?.type !== 'object' || typeof t.inputSchema.properties !== 'object') err(`${p}.inputSchema`, 'must be an object schema');
  const props = Object.keys(t.inputSchema?.properties ?? {});
  for (const k of props) if (!t.inputSchema.properties[k].description) err(`${p}.inputSchema.properties.${k}`, 'describe every property');
  for (const r of t.inputSchema?.required ?? []) if (!props.includes(r)) err(`${p}.inputSchema.required`, `"${r}" is not a property`);
  if (t.execution && !['sync', 'background'].includes(t.execution.mode)) err(`${p}.execution.mode`, 'sync | background');
  if (t.execution?.mode === 'background' && !has('background')) err(p, 'background tools require the background permission');
  if (t.visibility && !['user', 'agent'].includes(t.visibility)) err(`${p}.visibility`, 'user | agent');
  if (t.confirmation) checkView(`${p}.confirmation`, t.confirmation, props);
}

const intents: any[] = m.intents ?? [];
if (intents.length > 30) err('intents', 'at most 30');
const inames = new Set<string>();
for (const [i, it] of intents.entries()) {
  const p = `intents[${i}](${it.name})`;
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(it.name ?? '')) err(p, 'invalid name');
  if (inames.has(it.name)) err(p, 'duplicate');
  inames.add(it.name);
  const t = tools.find((x) => x.name === it.tool);
  if (!t) { err(`${p}.tool`, 'not a declared tool'); continue; }
  if (t.execution?.mode === 'background') err(`${p}.tool`, 'background tools are excluded from fast selection');
  if (!it.description || it.description.length > 1000) err(`${p}.description`, '1–1000 chars');
  const props = Object.keys(t.inputSchema.properties ?? {}), slots = it.slots ?? {}, fixed = it.fixedArgs ?? {};
  for (const k of [...Object.keys(slots), ...Object.keys(fixed)]) if (!props.includes(k)) err(`${p}`, `"${k}" is not an input of ${it.tool}`);
  for (const [k, s] of Object.entries<any>(slots)) {
    if (!['string', 'number', 'enum'].includes(s.type)) err(`${p}.slots.${k}.type`, 'invalid');
    if (s.type === 'enum' && !s.values?.length && s.valuesFrom !== 'tool') err(`${p}.slots.${k}`, 'enum needs values or valuesFrom: "tool"');
  }
  for (const r of t.inputSchema.required ?? []) if (!(r in fixed) && !slots[r]?.required) err(p, `required input "${r}" must be fixed or a required slot`);
  const langs = Object.entries<string[]>(it.utterances ?? {});
  if (!langs.length) err(`${p}.utterances`, 'at least one language');
  for (const [lang, list] of langs) for (const u of list) {
    if (!u || u.length > 500) err(`${p}.utterances.${lang}`, '1–500 chars each');
    for (const [k, s] of Object.entries<any>(slots)) if (s.required && !u.includes(`{${k}}`)) err(`${p}.utterances.${lang}`, `"${u}" is missing {${k}}`);
  }
  if (!Object.keys(it.response ?? {}).length) err(`${p}.response`, 'required');
}
const vocab: string[] = m.asr?.vocabulary ?? [];
if (vocab.length > 50) err('asr.vocabulary', 'at most 50 terms');
for (const v of vocab) if (!v.trim() || v.trim().length > 80 || /[,\p{Cc}]/u.test(v)) err('asr.vocabulary', `invalid term "${v}"`);

if (errors.length) { for (const e of errors) console.error(`✗ ${e}`); process.exit(1); }
console.log(`✓ ${file} passes the documented manifest rules — ${tools.length} tools, ${intents.length} intents, ${Object.keys(m.hooks ?? {}).length} hooks`);
