import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { getCase, subscribe, view } from '../graph/store';
import { adapter } from './api';

export const stream = new Hono();

stream.get('/stream', (c) => {
  const caseId = c.req.query('case') ?? 'calder';
  return streamSSE(c, async (s) => {
    const queue: string[] = [];
    let wake: (() => void) | null = null;
    let open = true;
    const push = (data: string) => { queue.push(data); wake?.(); };
    const off = subscribe(caseId, (e) => push(JSON.stringify(e)));
    s.onAbort(() => { open = false; off(); wake?.(); });
    push(JSON.stringify({ type: 'snapshot', caseId, at: new Date().toISOString(), payload: { ...view(getCase(caseId)), adapter: { lastSeenAt: adapter.lastSeenAt || null } } }));
    const beat = setInterval(() => push(''), 15_000);
    try {
      while (open) {
        while (queue.length) {
          const d = queue.shift()!;
          if (d === '') await s.write(': heartbeat\n\n'); else await s.writeSSE({ data: d });
        }
        await new Promise<void>((r) => { wake = r; });
        wake = null;
      }
    } finally { clearInterval(beat); off(); }
  });
});
