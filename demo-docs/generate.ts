/**
 * Generates the fictional case documents the demo points at.   bun run docs
 *   out/Registry_Larkspur_Holdings.pdf        (via Playwright; falls back to the .html if Playwright is not installed)
 *   out/Calder_Vendor_Payments_Q1_2026.xlsx
 *   out/Re_Larkspur_advisory_invoice.eml      (opens in Apple Mail) + out/site/mail.html (webmail-style fallback)
 *   out/site/calder/leadership.html           (served by the backend at /demo-site/calder/leadership.html)
 * EVERYTHING HERE IS INVENTED. No real company, person, registry or filing is represented.
 */
import ExcelJS from 'exceljs';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const out = join(import.meta.dir, 'out');
mkdirSync(join(out, 'site/calder'), { recursive: true });
const FICTION = 'FICTIONAL DOCUMENT FOR DEMONSTRATION — all names, numbers and events are invented.';

// ───────────────────────── 1. registry profile (PDF) ─────────────────────────
const filings = [
  ['2025-11-03', 'Annual return', 'AR-2025', 'Filed by Castellan Filing Services (agent: R. Okonkwo)'],
  ['2025-06-19', 'Change of registered office', 'RO-0612', 'From 88 Wexcombe Road, Suite 210, Burlington — filed by T. Abernathy'],
  ['2025-01-14', 'Notice of change of directors', 'DIR-0114', 'Appointment: Marcus James HALE'],
  ['2024-11-30', 'Notice of change of directors', 'DIR-1130', 'Resignation: Elaine PORTER'],
  ['2024-10-08', 'Annual return', 'AR-2024', 'Filed by Castellan Filing Services (agent: J. Lindqvist)'],
  ['2024-02-27', 'Change of business activity', 'BA-0227', 'From "Property holding" to "Management advisory services"'],
  ['2023-10-11', 'Annual return', 'AR-2023', 'Filed by Brightwater Corporate Agents (agent: S. Mbeki)'],
  ['2023-03-02', 'Change of registered office', 'RO-0302', 'From 4 Tannery Mews, Dundas — filed by H. Varga'],
  ['2022-10-14', 'Annual return', 'AR-2022', 'Filed by Brightwater Corporate Agents (agent: D. Achterberg)'],
  ['2022-05-20', 'Notice of change of directors', 'DIR-0520', 'Appointment: Elaine PORTER · Resignation: Gordon WHITLOCK'],
  ['2021-09-30', 'Articles of amendment', 'AM-0930', 'Name changed from 2291447 Holdings Ltd. — filed by N. Castellanos'],
  ['2021-04-06', 'Certificate of incorporation', 'INC-0406', 'Incorporator: Gordon WHITLOCK · Agent: Pryce & Hallam Corporate (L. Pryce)'],
];
const row = (c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
const registryHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Registry_Larkspur_Holdings.pdf</title><style>
@page{size:Letter;margin:16mm 15mm}*{box-sizing:border-box}body{font:10.5px/1.45 "Helvetica Neue",Arial,sans-serif;color:#111;margin:0}
.head{display:flex;justify-content:space-between;border-bottom:3px double #1d3557;padding-bottom:8px}.crest{font:700 15px Georgia,serif;letter-spacing:.06em;color:#1d3557}
h1{font:700 17px Georgia,serif;margin:14px 0 2px}h2{font:700 10px Arial;letter-spacing:.14em;text-transform:uppercase;background:#1d3557;color:#fff;padding:4px 8px;margin:16px 0 0}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #9aa5b1;padding:4px 7px;vertical-align:top;text-align:left}th{background:#e8edf2;font-size:9.5px;text-transform:uppercase;letter-spacing:.05em}
.kv td:first-child{width:32%;background:#f3f5f7;font-weight:600}.muted{color:#555}.foot{margin-top:14px;border-top:1px solid #999;padding-top:6px;font-size:9px;color:#444}
.stamp{border:2px solid #b3261e;color:#b3261e;font:700 10px Arial;letter-spacing:.1em;padding:3px 8px;display:inline-block;transform:rotate(-2deg)}
</style></head><body>
<div class="head"><div><div class="crest">PROVINCIAL CORPORATE REGISTRY</div><div class="muted">Ministry of Enterprise Records · Public Search Service (fictional)</div></div>
<div style="text-align:right">Report no. PCR-7731-0092-K<br>Generated 2026-04-01 09:14<br>Page 1 of 1</div></div>
<h1>Corporation Profile Report</h1><div class="muted">Certified extract of the public record as of the date shown. <span class="stamp">${FICTION.split(' — ')[0]}</span></div>
<h2>Corporation</h2><table class="kv">
${row(['Legal name', '<b>LARKSPUR HOLDINGS LTD.</b>'])}${row(['Corporation number', '2291-4470-BC'])}${row(['Former name(s)', '2291447 Holdings Ltd. (to 2021-09-30)'])}
${row(['Status', 'Active — in good standing'])}${row(['Type', 'Private company limited by shares'])}${row(['Date of incorporation', '2021-04-06'])}
${row(['Registered office', '17 Ferrous Lane, Unit 4, Hamilton'])}${row(['Previous registered offices', '88 Wexcombe Road, Suite 210, Burlington (2023-03-02 to 2025-06-19) · 4 Tannery Mews, Dundas (2021-04-06 to 2023-03-02)'])}
${row(['Principal activity', 'Management advisory services (NAICS 541611)'])}${row(['Registered agent', 'Castellan Filing Services — contact: R. Okonkwo'])}${row(['Authorised signatory on last return', 'T. Abernathy, for the agent'])}
</table>
<h2>Directors</h2><table><tr><th>Name</th><th>Position</th><th>Appointed</th><th>Ceased</th><th>Address for service</th></tr>
${row(['<b>Marcus James HALE</b>', 'Director', '2025-01-14', '—', '17 Ferrous Lane, Unit 4, Hamilton'])}
${row(['Elaine PORTER', 'Director', '2022-05-20', 'Resigned 2024-11-30', 'c/o Brightwater Corporate Agents, 301 Quarry Street, Guelph'])}
${row(['Gordon WHITLOCK', 'Director (first)', '2021-04-06', 'Resigned 2022-05-20', 'c/o Pryce &amp; Hallam Corporate, 12 Linden Row, Oakville'])}
</table><div class="muted" style="margin-top:3px">Number of directors currently in office: <b>1</b>. Minimum required by articles: 1.</div>
<h2>Officers and shareholders on record</h2><table><tr><th>Name</th><th>Capacity</th><th>Since</th><th>Note</th></tr>
${row(['Castellan Nominees No. 4 Ltd.', 'Registered shareholder (100 common)', '2025-01-14', 'Held as nominee — beneficial owner not on public record'])}
${row(['Imogen STRAND', 'Corporate secretary', '2025-02-03', 'Employee of the registered agent'])}
${row(['Brightwater Nominees Ltd.', 'Former registered shareholder', '2022-05-20 to 2025-01-14', 'Transfer recorded DIR-0114'])}
</table>
<h2>Filing history</h2><table><tr><th>Date</th><th>Filing</th><th>Reference</th><th>Detail</th></tr>${filings.map(row).join('')}</table>
<div class="foot">${FICTION} The "Provincial Corporate Registry" does not exist. Any resemblance to real companies or persons is coincidental.</div>
</body></html>`;
await Bun.write(join(out, 'Registry_Larkspur_Holdings.html'), registryHtml);
try {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(registryHtml);
  await page.pdf({ path: join(out, 'Registry_Larkspur_Holdings.pdf'), format: 'Letter', printBackground: true });
  await browser.close();
  console.log('✓ Registry_Larkspur_Holdings.pdf');
} catch {
  console.log('! Playwright not available — wrote Registry_Larkspur_Holdings.html only. Open it and print to PDF, or `bun add -d playwright && bunx playwright install chromium`.');
}

// ───────────────────────── 2. vendor payments ledger (XLSX) ─────────────────────────
type Pay = [string, string, string, string, number, string];
const vendors: [string, string, number][] = [
  ['Northline Fuel Supply', 'Diesel', 400000], ['Harbourgate Tire & Fleet', 'Fleet maintenance', 55000], ['Keystone Pallet Co', 'Pallets & wrap', 22000],
  ['Meridian Dock Staffing', 'Temp labour', 71000], ['Halvorsen Insurance Brokers', 'Fleet insurance premium', 96000], ['Tessellate Software Inc', 'TMS licence', 18500],
  ['Greywell Property Trust', 'Warehouse lease – Bay 3', 64000], ['Ostrander Customs Brokerage', 'Brokerage fees', 31000],
  ['Lakehead Telematics', 'ELD subscriptions', 12400], ['Fennimore Uniform Supply', 'Driver uniforms', 6800], ['Corbel Weigh Scales', 'Scale calibration', 9300],
  ['Quillfeather Print & Sign', 'Trailer decals', 4100], ['Radcliffe Reefer Service', 'Reefer unit repairs', 27500], ['Summit Ridge Toll Authority', 'Toll account top-up', 38000],
];
const approvers = ['D. Ruiz', 'D. Ruiz', 'K. Oyelaran', 'D. Ruiz', 'S. Venkataraman'];
let seed = 20260101;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const rows: Pay[] = [];
let inv = 381;
for (let m = 1; m <= 3; m++) for (const [v, d, base] of vendors) {
  if (rnd() < 0.12) continue;
  const day = String(2 + Math.floor(rnd() * 26)).padStart(2, '0');
  rows.push([`2026-0${m}-${day}`, v, `${d} – ${['January', 'February', 'March'][m - 1]}`, `INV-${String(inv++).padStart(4, '0')}`, Math.round(base * (0.9 + rnd() * 0.2) * 100) / 100, approvers[Math.floor(rnd() * approvers.length)]]);
}
// The rows the seeded board and the demo captures quote.
const pinned: Pay[] = [
  ['2026-01-29', 'Northline Fuel Supply', 'Diesel – January', 'INV-0388', 412380, 'D. Ruiz'],
  ['2026-02-11', 'Pembrook Consulting Ltd', 'Process review', 'INV-2207', 86500, 'M. Hale'],
  ['2026-02-20', 'Harbourgate Tire & Fleet', 'Fleet maintenance', 'INV-0402', 58940, 'D. Ruiz'],
  ['2026-03-03', 'Larkspur Holdings Ltd', 'Advisory services – Q1', 'INV-0419', 240000, 'M. Hale'],
  ['2026-03-12', 'Keystone Pallet Co', 'Pallets & wrap', 'INV-0431', 23115, 'K. Oyelaran'],
];
const all = [...rows.filter((r) => !pinned.some((p) => p[1] === r[1] && p[0].slice(0, 7) === r[0].slice(0, 7))), ...pinned].sort((a, b) => a[0].localeCompare(b[0]));
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Vendor payments Q1 2026', { views: [{ state: 'frozen', ySplit: 3 }] });
ws.addRow(['Calder Freight Inc. — Vendor payments, Q1 2026']).font = { bold: true, size: 14 };
ws.addRow([FICTION]).font = { italic: true, color: { argb: 'FF8A1626' }, size: 9 };
const head = ws.addRow(['Date', 'Vendor', 'Description', 'Invoice #', 'Amount (USD)', 'Approved by']);
head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D3557' } }; });
for (const r of all) ws.addRow(r);
ws.columns = [{ width: 13 }, { width: 30 }, { width: 34 }, { width: 13 }, { width: 16 }, { width: 18 }];
ws.getColumn(5).numFmt = '#,##0.00';
ws.addRow([]);
const total = ws.addRow(['', '', '', 'Total', { formula: `SUM(E4:E${3 + all.length})` }]);
total.font = { bold: true };
await wb.xlsx.writeFile(join(out, 'Calder_Vendor_Payments_Q1_2026.xlsx'));
console.log(`✓ Calder_Vendor_Payments_Q1_2026.xlsx (${all.length} rows)`);

// ───────────────────────── 3. email ─────────────────────────
const mail = {
  subject: 'Re: Larkspur advisory invoice — please expedite', from: 'Dana Ruiz <dana.ruiz@calderfreight.example>', to: 'Accounts Payable <ap@calderfreight.example>',
  cc: 'Marcus Hale <marcus.hale@calderfreight.example>', date: 'Mon, 02 Mar 2026 16:42:10 -0500',
  body: ['Team,', '', 'Marcus asked that we release INV-0419 before quarter close. Larkspur Holdings is the advisory vendor on the Q1 engagement — $240,000.00, net 0.',
    '', 'I know it has not been through the usual three-way match. Marcus says the statement of work is with him and he will forward it. Please queue it for tomorrow\'s run.',
    '', 'Thanks,', 'Dana Ruiz', 'Accounts Payable Manager, Calder Freight Inc.', '', '> On Fri, 27 Feb 2026, Accounts Payable wrote:', '> Dana — INV-0419 has no PO and no receiving record. Holding until we get one.', '', `[${FICTION}]`],
};
await Bun.write(join(out, 'Re_Larkspur_advisory_invoice.eml'), [`From: ${mail.from}`, `To: ${mail.to}`, `Cc: ${mail.cc}`, `Subject: ${mail.subject}`, `Date: ${mail.date}`, 'Message-ID: <fictional-0419@calderfreight.example>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', ...mail.body].join('\r\n'));
const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
await Bun.write(join(out, 'site/mail.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(mail.subject)}</title><style>
body{margin:0;font:14px/1.55 -apple-system,"Segoe UI",sans-serif;background:#f1f3f6;color:#1b1f24}.bar{background:#22303f;color:#fff;padding:12px 24px;font-weight:600}
.msg{max-width:780px;margin:28px auto;background:#fff;border:1px solid #d8dde3;border-radius:8px;padding:26px 30px}h1{font-size:20px;margin:0 0 14px}
.meta{font-size:13px;color:#56616d;border-bottom:1px solid #e3e7ec;padding-bottom:12px;margin-bottom:16px}.meta b{color:#1b1f24}pre{font:inherit;white-space:pre-wrap;margin:0}.note{font-size:11px;color:#8a1626;text-align:center;padding:14px}
</style></head><body><div class="bar">Calder Mail</div><div class="msg"><h1>${h(mail.subject)}</h1><div class="meta"><b>From:</b> ${h(mail.from)}<br><b>To:</b> ${h(mail.to)}<br><b>Cc:</b> ${h(mail.cc)}<br><b>Date:</b> ${h(mail.date)}</div><pre>${h(mail.body.slice(0, -1).join('\n'))}</pre></div><div class="note">${FICTION}</div></body></html>`);
console.log('✓ Re_Larkspur_advisory_invoice.eml + site/mail.html');

// ───────────────────────── 4. leadership page ─────────────────────────
const leaders: [string, string, string, string][] = [
  ['Ingrid Solheim', 'Chief Executive Officer', '#1d3557', 'Joined Calder in 2011 after fifteen years running cross-border linehaul operations.'],
  ['Marcus Hale', 'Chief Financial Officer', '#7a2e39', 'Leads finance, treasury and procurement. With Calder since 2019.'],
  ['Kemi Oyelaran', 'Chief Operating Officer', '#2a6f57', 'Runs terminals, fleet and safety across the network.'],
  ['Sanjay Venkataraman', 'VP, Technology', '#4a4e8c', 'Owns the transport management platform and data team.'],
  ['Beatriz Montalvo', 'VP, People', '#8c5a2b', 'Looks after the 640 people who keep Calder moving.'],
  ['Tobias Renner', 'General Counsel', '#3d5a66', 'Legal, compliance and risk.'],
];
const initials = (n: string) => n.split(' ').map((x) => x[0]).join('');
await Bun.write(join(out, 'site/calder/leadership.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Leadership — Calder Freight</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.55 "Helvetica Neue",Arial,sans-serif;color:#18222d;background:#fff}
nav{display:flex;flex-wrap:wrap;gap:8px 28px;align-items:center;padding:18px clamp(16px,5vw,64px);border-bottom:1px solid #e4e8ec}.logo{font-weight:800;letter-spacing:.04em;font-size:20px;color:#1d3557}.logo span{color:#d17a22}nav a{color:#4a5661;text-decoration:none;font-size:14px}
header{padding:56px clamp(16px,5vw,64px) 24px;max-width:1100px}h1{font-size:clamp(30px,4vw,44px);margin:0 0 10px;letter-spacing:-.02em}header p{color:#4a5661;max-width:60ch;margin:0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:22px;padding:24px clamp(16px,5vw,64px) 64px;max-width:1100px}
.p{border:1px solid #e4e8ec;border-radius:10px;padding:22px}.av{width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:24px;margin-bottom:14px}
h2{margin:0;font-size:19px}.role{color:#d17a22;font-weight:600;font-size:14px;margin:2px 0 10px}.p p{margin:0;color:#4a5661;font-size:14px}
footer{background:#18222d;color:#c9d1d9;font-size:12px;padding:22px clamp(16px,5vw,64px)}footer b{color:#ffb4bf}
</style></head><body><nav><div class="logo">CALDER<span>FREIGHT</span></div><a href="#">Services</a><a href="#">Network</a><a href="#"><b>Leadership</b></a><a href="#">Careers</a><a href="#">Contact</a></nav>
<header><h1>Leadership</h1><p>The team accountable for moving 9,400 loads a week across the Great Lakes corridor.</p></header>
<section class="grid">${leaders.map(([n, r, c, bio]) => `<article class="p"><div class="av" style="background:${c}" aria-hidden="true">${initials(n)}</div><h2>${n}</h2><div class="role">${r}</div><p>${bio}</p></article>`).join('')}</section>
<footer><b>${FICTION}</b><br>Calder Freight Inc. is not a real company. Avatars are initials; no photographs of real people are used.</footer></body></html>`);
console.log('✓ site/calder/leadership.html');
process.exit(0);
