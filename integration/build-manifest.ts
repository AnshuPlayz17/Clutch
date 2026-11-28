/**
 * Generates voiceos.integration.json from the live tool registrations, so the manifest's input schemas
 * can never drift from what server.ts actually serves over tools/list.   bun build-manifest.ts
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { INTENTS, TOOL_META, registerTools } from './tools';

const server = new McpServer({ name: 'redstring', version: '0.1.0' });
registerTools(server, { apiUrl: 'http://localhost:8787', caseId: 'calder' });
const [a, b] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'manifest-builder', version: '1.0.0' });
await Promise.all([server.connect(a), client.connect(b)]);
const { tools } = await client.listTools();

const clean = (s: any) => { const { $schema, additionalProperties, ...rest } = s; return { ...rest, properties: rest.properties ?? {} }; };
const manifest = {
  schemaVersion: 1,
  id: 'dev.redstring.board',
  version: '0.1.0',
  name: 'RedString',
  summary: 'Point at evidence in any app and say how it connects. RedString reads your Agent requests to match names on your case board.',
  description: 'RedString turns what you point at and say into a sourced investigation board: entities, relationships, evidence quotes and automatic pattern alerts.\n\n**What it listens for.** Hooks read your Agent Mode requests and the name of the frontmost app, only to resolve names and pronouns against the current case and to log each capture on the board. \"Analyse my last screenshot\" reads only the newest image in your screenshots folder, and only after you approve. Nothing is sent anywhere except your own RedString server.',
  icon: 'icon.svg',
  homepage: 'https://github.com/AnshuPlayz17/Clutch',
  categories: ['investigation', 'research', 'productivity'],
  publisher: { id: 'dev.redstring', name: 'RedString' },
  // Desktop apps on macOS do not inherit your shell PATH, so `bun run setup` passes bun's absolute path here.
  runtime: { kind: 'local-mcp', command: process.env.REDSTRING_BUN_PATH || 'bun', args: ['server.ts'] },
  auth: { kind: 'none' },
  preferences: [
    { name: 'REDSTRING_API_URL', title: 'RedString server URL', description: 'Where the RedString backend runs, e.g. http://localhost:8787', type: 'text', default: 'http://localhost:8787' },
    { name: 'REDSTRING_CASE_ID', title: 'Active case', description: 'Case ID shown in the RedString web app top bar', type: 'text', default: 'calder' },
    { name: 'REDSTRING_SCREENSHOT_DIR', title: 'Screenshots folder (optional)', description: 'Where "analyse my last screenshot" looks. Defaults to your macOS screenshot location, usually the Desktop.', type: 'text', placeholder: '~/Desktop' },
    { name: 'REDSTRING_PUBLIC_URL', title: 'Public https URL (optional)', description: 'Tunnel or deployed https URL of the RedString server. Used for the case-brief link you can share.', type: 'text', placeholder: 'https://your-tunnel.trycloudflare.com' },
  ],
  permissions: [
    { kind: 'network', domains: ['localhost', '127.0.0.1'] },
    { kind: 'background' },
    { kind: 'notify' },
    { kind: 'transcript', scope: 'agent' },
  ],
  hooks: { transcript: {}, preToolUse: { scope: 'own' }, turnComplete: {} },
  tools: tools.map((t) => {
    const meta = TOOL_META[t.name];
    return { name: t.name, title: meta.title, description: t.description, inputSchema: clean(t.inputSchema), ...(meta.execution ? { execution: meta.execution } : {}), ...(meta.confirmation ? { confirmation: meta.confirmation } : {}) };
  }),
  intents: INTENTS,
  asr: { vocabulary: ['RedString', 'Larkspur Holdings', 'Calder Freight', 'Marcus Hale', 'beneficial owner', 'nominee director', 'UBO', 'Orrin and Vale', 'Pembrook Consulting', 'self-dealing'] },
};
await Bun.write(new URL('./voiceos.integration.json', import.meta.url), JSON.stringify(manifest, null, 2) + '\n');
console.error(`wrote voiceos.integration.json — ${manifest.tools.length} tools, ${manifest.intents.length} intents`);
process.exit(0);
