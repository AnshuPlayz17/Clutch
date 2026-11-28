import { Hono } from 'hono';
import { getCase, sources } from '../graph/store';
import { hopFor } from '../graph/trace';
import type { CaseState, Edge, Evidence } from '../graph/types';
import { money } from '../graph/types';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const when = (iso?: string) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—');
const lastEv = (e: Edge): Evidence | undefined => e.evidence[e.evidence.length - 1];

export function buildBrief(s: CaseState, baseUrl: string) {
  const url = `${baseUrl}/brief/${s.id}`;
  const high = s.alerts.filter((a) => a.severity === 'high');
  const shareable = `RedString case brief — ${s.name}: ${s.entities.length} entities, ${s.edges.length} sourced relationships, ${s.alerts.length} alert${s.alerts.length === 1 ? '' : 's'}.` +
    (high[0] ? ` Lead finding: ${high[0].summary}${high[0].unconfirmed ? ' (one link still marked suspected)' : ''}` : '') + ` Full brief: ${url}`;
  return {
    summary: `Case brief ready for ${s.name}: ${s.alerts.length} alert${s.alerts.length === 1 ? '' : 's'}, ${s.edges.length} sourced relationships, ${s.flags.length} open hunch${s.flags.length === 1 ? '' : 'es'}, ${sources(s).length} source documents. Open it at ${url}`,
    brief_url: url, shareable_summary: shareable,
    counts: { entities: s.entities.length, strings: s.edges.length, alerts: s.alerts.length, hunches: s.flags.length, sources: sources(s).length },
  };
}

function page(s: CaseState): string {
  const name = (id: string) => s.entities.find((e) => e.id === id)?.name ?? '?';
  const edge = (id: string) => s.edges.find((e) => e.id === id);
  const evCell = (ev?: Evidence) => ev?.quote ? `<q>${esc(ev.quote)}</q>` : `<span class="spoken">spoken only — no on-screen quote captured</span>${ev?.transcript ? `<br><span class="said">said: “${esc(ev.transcript)}”</span>` : ''}`;
  const conf = (e: Edge) => `<span class="conf ${e.confidence}">${e.confidence}</span>`;

  const alerts = s.alerts.map((a) => {
    const rows = a.edgeIds.map((id, i) => {
      const e = edge(id); if (!e) return '';
      // Walk the loop in order where the alert has one; otherwise read each edge forwards.
      const fromId = a.kind === 'shared_footprint' ? e.from : (a.entityIds[i] === e.from || a.entityIds[i] === e.to ? a.entityIds[i] : e.from);
      const h = hopFor(s, e, fromId), ev = lastEv(e);
      return `<tr><td class="n">${i + 1}</td><td><b>${esc(h.from)}</b> ${esc(h.relationText)} <b>${esc(h.to)}</b>${e.amount != null ? `<br>${esc(money(e.amount, e.currency))}${e.date ? ` · ${esc(e.date)}` : ''}` : ''}</td><td>${evCell(ev)}</td><td>${esc(ev?.sourceTitle ?? '—')}</td><td>${esc(ev?.sourceApp ?? '—')}</td><td>${esc(when(ev?.capturedAt))}</td><td>${conf(e)}</td></tr>`;
    }).join('');
    return `<section class="alert ${a.severity}"><h3>${esc(a.title)}${a.unconfirmed ? ' <span class="tag">unconfirmed — includes a suspected string</span>' : ''}</h3><p>${esc(a.summary)}</p>
      <table><thead><tr><th>#</th><th>Hop</th><th>Quote</th><th>Source</th><th>App</th><th>Captured</th><th>Confidence</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }).join('') || '<p class="none">No pattern alerts on this board.</p>';

  const rel = [...s.entities].sort((a, b) => a.name.localeCompare(b.name)).map((en) => {
    const mine = s.edges.filter((e) => e.from === en.id || e.to === en.id);
    if (!mine.length) return '';
    return `<div class="ent"><h4>${esc(en.name)} <span class="type">${esc(en.type)}${en.role ? ` · ${esc(en.role)}` : ''}</span></h4>${en.aliases.length ? `<p class="aka">Also seen as: ${en.aliases.map(esc).join(', ')}</p>` : ''}<ul>` +
      mine.map((e) => { const h = hopFor(s, e, en.id), ev = lastEv(e); return `<li>${esc(h.relationText)} <b>${esc(h.to)}</b>${e.amount != null ? ` — ${esc(money(e.amount, e.currency))}` : ''}${e.date ? ` on ${esc(e.date)}` : ''} ${conf(e)} <span class="src">${ev?.sourceTitle ? `${esc(ev.sourceTitle)} (${esc(ev.sourceApp ?? '?')})` : 'no source document'}</span></li>`; }).join('') + '</ul></div>';
  }).join('');

  const hunches = s.flags.map((f) => `<li><b>${esc(name(f.targetId))}:</b> ${esc(f.note)}${f.evidence?.sourceTitle ? ` <span class="src">${esc(f.evidence.sourceTitle)}</span>` : ''}</li>`).join('') || '<li class="none">None.</li>';
  const srcs = sources(s).map((x) => `<tr><td>${esc(x.title)}</td><td>${esc(x.app)}</td><td>${x.count}</td><td>${[...x.entityIds.map(name), ...x.edgeIds.map((id) => { const e = edge(id); return e ? `${name(e.from)} → ${name(e.to)}` : ''; })].filter(Boolean).map(esc).join('; ')}</td></tr>`).join('');
  const timeline = s.captures.filter((c) => c.kind !== 'turn').map((c) => `<tr class="${c.undone ? 'undone' : ''}"><td>${esc(when(c.at))}</td><td>${esc(c.frontmostApp ?? '—')}${c.replay ? ' <span class="tag">replay</span>' : ''}</td><td>${c.transcript ? `“${esc(c.transcript)}”` : '—'}</td><td>${esc(c.resultSummary ?? c.tool ?? '')}${c.undone ? ' (undone)' : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="none">No captures yet.</td></tr>';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Case brief — ${esc(s.name)}</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{font:14px/1.5 Georgia,'Times New Roman',serif;color:#1c1a17;background:#f3ede1;margin:0;padding:40px 16px}
main{max-width:980px;margin:0 auto;background:#fffdf8;padding:48px 56px;box-shadow:0 2px 24px rgba(0,0,0,.18)}
header{border-bottom:3px solid #d7263d;padding-bottom:16px;margin-bottom:8px}h1{font:700 30px/1.15 Georgia,serif;margin:6px 0 4px}h2{font:700 13px/1 ui-monospace,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;margin:36px 0 12px;color:#8a1626}
h3{font:700 15px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.06em;margin:0 0 6px}h4{margin:14px 0 2px;font-size:15px}
.kicker,.meta,.type,.src,.aka,.said{font:12px/1.4 ui-monospace,Menlo,monospace;color:#6b6257}.kicker{letter-spacing:.2em;color:#d7263d;font-weight:700}
table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:8px}th,td{text-align:left;vertical-align:top;padding:7px 8px;border-bottom:1px solid #e3dac8}th{font:700 10.5px/1 ui-monospace,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#6b6257}
td.n{font-weight:700;color:#d7263d}q{font-style:italic;quotes:"“" "”"}.alert{border-left:4px solid #d7263d;padding:12px 16px;margin:14px 0;background:#fbf3ee;break-inside:avoid}.alert.medium{border-color:#c98a1b;background:#fbf6ea}
.conf{font:700 10px/1 ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:.08em;padding:2px 5px;border:1px solid currentColor;border-radius:3px;white-space:nowrap}.conf.confirmed{color:#2f6b3a}.conf.suspected{color:#b3541e;border-style:dashed}
.tag{font:700 10px/1 ui-monospace,Menlo,monospace;letter-spacing:.06em;background:#1c1a17;color:#fff;padding:2px 6px;border-radius:3px;text-transform:uppercase}.spoken{color:#b3541e;font-style:italic}.none{color:#6b6257;font-style:italic}
ul{margin:4px 0 0;padding-left:20px}li{margin:3px 0}.undone td{text-decoration:line-through;color:#9a9186}.foot{margin-top:40px;padding-top:12px;border-top:1px solid #e3dac8}.stats{display:flex;gap:28px;flex-wrap:wrap;margin-top:12px}.stats b{font:700 22px/1 Georgia,serif;display:block}
.tablewrap{overflow-x:auto}
@media (max-width:700px){main{padding:24px 18px}}
@media print{body{background:#fff;padding:0}main{box-shadow:none;max-width:none;padding:0}h2{break-after:avoid}}
</style></head><body><main>
<header><div class="kicker">REDSTRING · CASE BRIEF</div><h1>${esc(s.name)} — ${esc(s.subtitle)}</h1>
<div class="meta">Generated ${esc(when(new Date().toISOString()))} · case id ${esc(s.id)} · built only from evidence captured on the board; nothing here is inferred or added by a model.</div>
<div class="stats"><div><b>${s.entities.length}</b><span class="meta">entities</span></div><div><b>${s.edges.length}</b><span class="meta">strings</span></div><div><b>${s.alerts.length}</b><span class="meta">alerts</span></div><div><b>${s.flags.length}</b><span class="meta">open hunches</span></div><div><b>${sources(s).length}</b><span class="meta">sources</span></div></div></header>
<h2>Alerts and evidence chains</h2><div class="tablewrap">${alerts}</div>
<h2>Relationships by entity</h2>${rel || '<p class="none">No relationships recorded.</p>'}
<h2>Open hunches</h2><ul>${hunches}</ul>
<h2>Source index</h2><div class="tablewrap"><table><thead><tr><th>Document</th><th>App</th><th>Captures</th><th>What was captured from it</th></tr></thead><tbody>${srcs || '<tr><td colspan="4" class="none">No source documents recorded.</td></tr>'}</tbody></table></div>
<h2>Capture timeline</h2><div class="tablewrap"><table><thead><tr><th>When</th><th>App</th><th>Analyst said</th><th>Result</th></tr></thead><tbody>${timeline}</tbody></table></div>
<p class="meta foot">${s.id === 'calder' ? 'FICTIONAL CASE — all names, companies and documents are invented for demonstration. ' : ''}Seeded (pre-loaded) records are part of the demo case file; live captures carry the analyst's spoken words.</p>
</main></body></html>`;
}

export const brief = new Hono();
brief.get('/brief/:caseId', (c) => c.html(page(getCase(c.req.param('caseId')))));
