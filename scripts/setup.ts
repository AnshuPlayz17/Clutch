/**
 * One-time setup on the demo machine.   bun run setup
 *  1. installs dependencies
 *  2. makes sure the demo documents exist
 *  3. builds the web app (so `bun run start` serves everything on one port)
 *  4. regenerates integration/voiceos.integration.json with the ABSOLUTE path to bun — VoiceOS is a desktop app
 *     and does not see your Terminal's PATH, so a bare "bun" can fail to launch with no visible error
 *  5. validates the manifest and runs the MCP verification
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const bun = process.execPath;
const ok = (m: string) => console.log(`  \x1b[32m✓\x1b[0m ${m}`);
const bad = (m: string) => console.log(`  \x1b[31m✗\x1b[0m ${m}`);
async function run(label: string, cmd: string[], cwd = root, env: Record<string, string> = {}) {
  const p = Bun.spawn(cmd, { cwd, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if ((await p.exited) !== 0) { bad(label); console.log((out + err).trim().split('\n').slice(-15).join('\n')); process.exit(1); }
  ok(label);
  return out + err;
}

console.log('\nRedString setup\n');
ok(`bun ${Bun.version} at ${bun}`);
await run('dependencies installed', [bun, 'install']);
if (existsSync(join(root, 'demo-docs/out/Registry_Larkspur_Holdings.pdf'))) ok('demo documents present');
else await run('demo documents generated', [bun, 'demo-docs/generate.ts']);
await run('web app built', [bun, 'run', 'build'], join(root, 'apps/web'));
await run(`manifest written (runtime: ${bun})`, [bun, 'build-manifest.ts'], join(root, 'integration'), { REDSTRING_BUN_PATH: bun });
await run('manifest passes the documented rules', [bun, 'validate.ts', 'voiceos.integration.json'], join(root, 'integration'));
await run('integration verified over MCP (9 tools, hooks, cards)', [bun, 'verify.ts'], join(root, 'integration'));

if (!process.env.ANTHROPIC_API_KEY) console.log(`  \x1b[33m!\x1b[0m no ANTHROPIC_API_KEY: photos use offline OCR. For Claude vision: cp .env.example .env and add your key`);
else ok('ANTHROPIC_API_KEY found: photos are analysed by Claude');
console.log(`
Next:
  1. Start RedString and leave it running:     bun run start
  2. Open the board:                           http://localhost:8787
  3. In VoiceOS → Settings → Agent Mode → Integrations → Install from folder, choose:
       ${join(root, 'integration')}
  4. The board's setup checklist ticks itself off as each step connects.
`);
