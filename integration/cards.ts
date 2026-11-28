/**
 * Notch cards for RedString: glance blocks first, a sandboxed widget only for the two graph visuals.
 * The VoiceOS SDK was not obtainable during the build, so the helpers documented as inlinable
 * (glanceResult / the raw widget block) are written out here against the published block reference.
 */
export const ACCENT = '#B83A3F';
const GLYPHS = new Set('calendar clock timer bed car mail message music sun moon cloud rain star folder file globe pin phone person heart bolt check x mic note list battery chart dollar home wifi coffee plane sparkle'.split(' '));
type Block = Record<string, unknown> & { type: string };

export const trim = (v: unknown, max: number): string | undefined => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
};
const glyph = (g?: string) => (g && GLYPHS.has(g) ? g : undefined);
const drop = <T extends Record<string, unknown>>(o: T): T => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };

export const header = (title: string, o: { icon?: string; trailing?: string } = {}): Block =>
  drop({ type: 'header', title: trim(title, 60) ?? 'RedString', icon: glyph(o.icon), trailing: trim(o.trailing, 40) });
export const keyValue = (pairs: [string, unknown][]): Block | undefined => {
  const p = pairs.map(([l, v]) => [trim(l, 32), trim(v, 64)] as const).filter(([l, v]) => l && v).slice(0, 5);
  return p.length ? { type: 'keyValue', pairs: p } : undefined;
};
export const stats = (items: { label: string; value: unknown; tone?: 'good' | 'bad' | 'neutral' }[]): Block =>
  ({ type: 'stats', items: items.slice(0, 3).map((i) => drop({ label: trim(i.label, 48) ?? '—', value: trim(i.value, 20) ?? '0', tone: i.tone })) });
export const list = (rows: { title: string; subtitle?: string; trailing?: string; icon?: string; badge?: { text: string; tone?: 'good' | 'bad' | 'neutral' } }[], head?: string): Block | undefined => {
  const r = rows.filter((x) => trim(x.title, 60)).slice(0, 6).map((x) => drop({
    title: trim(x.title, 60), subtitle: trim(x.subtitle, 72), trailing: x.badge ? undefined : trim(x.trailing, 24), icon: glyph(x.icon),
    badge: x.badge && trim(x.badge.text, 24) ? drop({ text: trim(x.badge.text, 24), tone: x.badge.tone }) : undefined,
  }));
  return r.length ? drop({ type: 'list', header: trim(head, 60), rows: r }) : undefined;
};

/** `{ _voiceos_glance: { blocks } }` — spread into the tool's JSON result. 1–3 blocks, size-checked. */
export function glanceResult(blocks: (Block | undefined)[]) {
  const b = blocks.filter((x): x is Block => !!x).slice(0, 3);
  if (!b.length) throw new Error('glanceResult: pass 1-3 blocks');
  const hasWidget = b.some((x) => x.type === 'widget');
  if (JSON.stringify({ blocks: b }).length > (hasWidget ? 300_000 : 32_000)) throw new Error('glanceResult: card too large');
  return { _voiceos_glance: { blocks: b } };
}
export function widgetBlock(html: string, o: { height?: number; data?: unknown; label?: string } = {}): Block {
  if (html.length > 300_000) throw new Error('widget html too large');
  if (o.data !== undefined && JSON.stringify(o.data).length > 16_384) throw new Error('widget data too large');
  return drop({ type: 'widget', html, height: Math.max(60, Math.min(420, Math.round(o.height ?? 180))), data: o.data, label: trim(o.label, 60) });
}

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

/** Shared document shell: theme and corner radius come from the bridge, height is reported with the collapse guard. */
function doc(body: string, css: string): string {
  return `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;scrollbar-width:none}::-webkit-scrollbar{display:none}
:root{--k-radius:26px;--ink:rgba(255,255,255,.95);--mut:rgba(255,255,255,.55);--line:rgba(255,255,255,.12);--chip:rgba(255,255,255,.08);--paper:#F3EDE1;--red:${ACCENT}}
html[data-theme=light]{--ink:rgba(0,0,0,.9);--mut:rgba(0,0,0,.5);--line:rgba(0,0,0,.12);--chip:rgba(0,0,0,.06)}
body{margin:0;background:transparent;color:var(--ink);font:13px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif}
.card{border-radius:var(--k-radius);padding:13px 15px 14px;border:1px solid var(--line);background:linear-gradient(rgba(215,38,61,.16),rgba(215,38,61,.03))}
.mark{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--red);box-shadow:inset -1px -1px 2px rgba(0,0,0,.4);margin-right:7px;vertical-align:1px}
.t{font:700 12px/1.2 ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:.14em}.s{color:var(--mut);font-size:12px;margin-top:3px}
.foot{color:var(--mut);font:11px/1.3 ui-monospace,"SF Mono",Menlo,monospace;margin-top:8px}
.chip{display:inline-block;background:var(--chip);border-radius:6px;padding:1px 6px;font-size:10.5px;color:var(--mut);white-space:nowrap}
${css}</style>${body}<script>
addEventListener("message",function(e){var m=e.data;if(!m||m.type!=="voiceos:init")return;
document.documentElement.dataset.theme=(m.theme&&m.theme.mode)||"dark";
if(typeof m.radius==="number")document.documentElement.style.setProperty("--k-radius",m.radius+"px");report();});
new ResizeObserver(report).observe(document.documentElement);
function report(){if(document.hidden||!document.documentElement.offsetWidth)return;
var h=Math.ceil(document.documentElement.getBoundingClientRect().height);
if(h>=8)parent.postMessage({type:"voiceos:resize",height:h},"*");}
</script>`;
}

export interface LoopNode { name: string; type?: string }
export interface LoopData { title: string; summary: string; footer: string; nodes: LoopNode[]; labels: string[]; unconfirmed?: boolean }

/** Loop alert: 3–5 nodes in a ring, red strings, a travelling dot. No network, no images. */
export function loopWidget(d: LoopData): Block {
  const n = Math.max(2, Math.min(5, d.nodes.length));
  const W = 340, H = 168, cx = W / 2, cy = H / 2, rx = 112, ry = 52;
  const pts = d.nodes.slice(0, n).map((_, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
  let ring = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  let strings = '', labels = '';
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % n];
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    // Bow each string slightly outward from the centre so the ring reads as thread, not a polygon.
    const ox = mx + (mx - cx) * 0.22, oy = my + (my - cy) * 0.22;
    const seg = `Q${ox.toFixed(1)},${oy.toFixed(1)} ${q.x.toFixed(1)},${q.y.toFixed(1)}`;
    ring += ` ${seg}`;
    strings += `<path d="M${p.x.toFixed(1)},${p.y.toFixed(1)} ${seg}" class="str"/>`;
    const lab = d.labels[i];
    if (lab) labels += `<text x="${(cx + (mx - cx) * 0.52).toFixed(1)}" y="${(cy + (my - cy) * 0.52 + 3).toFixed(1)}" class="lab" text-anchor="middle">${esc(short(lab, 16))}</text>`;
  });
  const nodes = pts.map((p, i) => {
    const name = short(d.nodes[i].name, 19), w = Math.max(54, name.length * 5.7 + 16);
    return `<g transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})"><rect x="${(-w / 2).toFixed(1)}" y="-11" width="${w.toFixed(1)}" height="22" rx="4" class="nd"/><circle cy="-11" r="3.2" class="pin"/><text y="4" text-anchor="middle" class="nm">${esc(name)}</text></g>`;
  }).join('');
  const body = `<div class="card"><div class="t"><span class="mark"></span>${esc(d.title)}${d.unconfirmed ? ' <span class="chip">unconfirmed</span>' : ''}</div><div class="s">${esc(short(d.summary, 150))}</div>
<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(d.title)}">${strings}${labels}<circle r="3.4" class="dot"><animateMotion dur="2.4s" repeatCount="indefinite" path="${ring}"/></circle>${nodes}</svg>
<div class="foot">${esc(d.footer)}</div></div>`;
  const css = `svg{display:block;margin:6px 0 0;overflow:visible}.str{fill:none;stroke:var(--red);stroke-width:1.8;stroke-linecap:round}.nd{fill:var(--paper)}.pin{fill:var(--red)}
.nm{font:600 9.5px -apple-system,system-ui,sans-serif;fill:#1C1A17}.lab{font:8.5px ui-monospace,Menlo,monospace;fill:var(--mut)}.dot{fill:#fff;filter:drop-shadow(0 0 4px #ff8b98)}
@media (prefers-reduced-motion:reduce){.dot{display:none}}`;
  return widgetBlock(doc(body, css), { height: 262, data: d, label: d.title });
}

export interface TraceHop { from: string; relationText: string; to: string; sourceApp?: string; sourceTitle?: string; confidence?: string }

/** Trace path: a vertical chain of pinned names with the relation and source between each pair. */
export function traceWidget(title: string, hops: TraceHop[], footer: string): Block {
  const h = hops.slice(0, 6);
  const node = (name: string) => `<div class="n"><span class="p"></span>${esc(short(name, 34))}</div>`;
  const rows = h.map((x) => `<div class="hop${x.confidence === 'suspected' ? ' sus' : ''}"><span class="rel">${esc(short(x.relationText, 34))}</span>${x.sourceApp ? `<span class="chip">${esc(short(x.sourceApp, 14))}</span>` : ''}${x.confidence === 'suspected' ? '<span class="chip">suspected</span>' : ''}</div>${node(x.to)}`).join('');
  const body = `<div class="card"><div class="t"><span class="mark"></span>${esc(short(title, 40))}</div><div class="chain">${node(h[0].from)}${rows}</div><div class="foot">${esc(footer)}</div></div>`;
  const css = `.card{background:linear-gradient(rgba(242,165,65,.14),rgba(242,165,65,.02))}.chain{margin-top:10px}
.n{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px}.p{width:9px;height:9px;border-radius:50%;background:var(--red);flex:none}
.hop{margin-left:4px;border-left:1.6px solid var(--red);padding:5px 0 5px 12px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.hop.sus{border-left-style:dashed}
.rel{color:var(--mut);font-size:12px}`;
  return widgetBlock(doc(body, css), { height: Math.min(420, 92 + h.length * 52), data: { title, hops: h }, label: 'Connection path' });
}
