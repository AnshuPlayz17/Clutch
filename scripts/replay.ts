/**
 * BACKUP ONLY — not the product.
 * Replays the three scripted demo captures through the same backend API the live VoiceOS adapter calls, with
 * realistic pauses. Every capture is stamped `replay: true`; the board shows "REPLAY · NOT LIVE" and each ticker
 * entry carries a REPLAY tag. Use it only if the live VoiceOS path fails on stage, and say so out loud.
 *   bun scripts/replay.ts [--reset] [--url http://localhost:8787] [--case calder]
 * Same thing from the web app: ⇧⌥R.
 */
const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const url = arg('url', process.env.REDSTRING_API_URL ?? 'http://localhost:8787'), id = arg('case', 'calder');
if (process.argv.includes('--reset')) await fetch(`${url}/api/reset/${id}`, { method: 'POST' });
const res = await fetch(`${url}/api/replay/${id}`, { method: 'POST' });
console.log(res.ok ? `Replay backup running against ${url} (case ${id}). Captures are labelled as replayed.` : `Replay failed: ${res.status} ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
