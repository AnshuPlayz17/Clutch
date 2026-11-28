import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serveStatic } from 'hono/bun';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { registerSeed, subscribe } from './graph/store';
import { buildCalder } from './seed/case-calder';
import { adapter, api, queueAlert } from './routes/api';
import { stream } from './routes/stream';
import { brief } from './routes/brief';
import { mcp } from './routes/mcp';
import * as store from './graph/store';

registerSeed('calder', buildCalder);
store.getCase('calder');

const app = new Hono();
app.use('/api/*', cors());
app.route('/api', api);
app.route('/api', stream);
app.route('/', brief);
app.route('/', mcp);

const root = join(import.meta.dir, '../../..');
app.use('/demo-site/*', serveStatic({ root: join(root, 'demo-docs/out'), rewriteRequestPath: (p) => p.replace(/^\/demo-site/, '/site') }));
app.use('/demo-docs/*', serveStatic({ root: join(root, 'demo-docs/out'), rewriteRequestPath: (p) => p.replace(/^\/demo-docs/, '') }));
const dist = join(root, 'apps/web/dist');
if (existsSync(join(dist, 'index.html'))) {
  app.use('/*', serveStatic({ root: dist }));
  app.get('*', serveStatic({ path: join(dist, 'index.html') }));
} else {
  app.get('/', (c) => c.text('RedString backend is running. Start the web app with `bun run dev` (http://localhost:5173) or build it with `bun run build`.'));
}

// Alerts raised with no live voice turn are queued for the adapter to announce in the notch (stretch 4.7).
subscribe('calder', (e) => { if (e.type === 'alert.raised' && !inVoiceTurn()) queueAlert('calder', e.payload); });
let lastVoice = 0;
subscribe('calder', (e) => { if (e.type === 'voice.listening') lastVoice = Date.now(); });
const inVoiceTurn = () => Date.now() - lastVoice < 30_000;

// Tell the board when the adapter goes quiet.
let wasConnected = false;
setInterval(() => {
  const connected = Date.now() - adapter.lastSeenAt < 10_000;
  if (wasConnected && !connected) store.emit('calder', 'adapter.status', { connected: false, lastSeenAt: adapter.lastSeenAt });
  wasConnected = connected;
}, 2000);

const port = Number(process.env.PORT ?? 8787);
export default { port, fetch: app.fetch, idleTimeout: 0 };
console.error(`[redstring] backend on http://localhost:${port}`);
