/**
 * Background finder: everything the case's own evidence says about one person or company, plus the public company
 * registry for companies. Each finding becomes a *suggestion* carrying the exact line it came from; nothing touches
 * the board until the analyst accepts it.
 */
import { resolve, tokens } from '../graph/resolve';
import type { CaseState, Entity, EntityType, Relation, Suggestion } from '../graph/types';
import { documents, type LockerDoc } from './locker';
import { lookupCompany, type RegistryRecord } from './registry';

export interface Hit { docId: string; title: string; app: string; line: string }
const COMPANY_RE = /\b(ltd|limited|inc|llc|llp|corp|corporation|company|co|plc|gmbh|holdings|group|consulting|partners)\b\.?/i;
const lineTokens = (l: string) => l.toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** Does `line` mention `name`? People match on surname plus first name or initial ("M. Hale", "HALE, Marcus", marcus.hale@…). */
export function mentions(line: string, name: string, type?: EntityType): boolean {
  const t = lineTokens(line), n = tokens(name);
  if (!n.length) return false;
  const isPerson = type === 'person' || (type === undefined && n.length >= 2 && n.length <= 4 && !COMPANY_RE.test(name));
  if (isPerson && n.length >= 2) {
    const first = n[0], last = n[n.length - 1];
    for (let i = 0; i < t.length; i++) {
      if (t[i] !== last) continue;
      for (let j = Math.max(0, i - 3); j < i; j++) if (t[j] === first || (t[j].length === 1 && t[j] === first[0])) return true;
      if (t[i + 1] === first) return true;
    }
    return false;
  }
  // Companies and everything else: the name's core words, in order and adjacent.
  outer: for (let i = 0; i + n.length <= t.length; i++) {
    for (let k = 0; k < n.length; k++) if (t[i + k] !== n[k]) continue outer;
    return true;
  }
  return false;
}

const ROLES: [RegExp, Relation, string][] = [
  [/chief financial officer|\bcfo\b/i, 'officer_of', 'CFO'], [/chief executive officer|\bceo\b/i, 'officer_of', 'CEO'],
  [/chief operating officer|\bcoo\b/i, 'officer_of', 'COO'], [/general counsel/i, 'officer_of', 'general counsel'],
  [/\bsecretary\b/i, 'officer_of', 'secretary'], [/\bvp\b|vice president/i, 'officer_of', 'VP'],
  [/\bdirector\b/i, 'director_of', 'director'], [/\bshareholder\b/i, 'shareholder_of', 'shareholder'],
  [/\bpartner\b/i, 'employee_of', 'partner'], [/\bmanager\b/i, 'employee_of', 'manager'],
];
const moneyIn = (s: string) => { const m = s.match(/(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+\.\d{2})/); return m ? Number(m[1].replace(/,/g, '')) : undefined; };
const dateIn = (s: string) => s.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
const clip = (s: string, n = 280) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** The company a document is about: the board company it mentions most (its title counts double). */
function subjectOf(doc: LockerDoc, s: CaseState): Entity | undefined {
  let best: Entity | undefined, bestN = 0;
  for (const e of s.entities.filter((x) => x.type === 'company')) {
    const names = [e.name, ...e.aliases];
    let n = names.some((nm) => mentions(doc.title, nm, 'company')) ? 2 : 0;
    for (const l of doc.lines) if (names.some((nm) => mentions(l, nm, 'company'))) n++;
    if (n > bestN) { bestN = n; best = e; }
  }
  return best;
}
const personInHeader = (h: string) => h.replace(/^\w+:\s*/, '').split(',').map((p) => p.replace(/<[^>]*>/g, '').trim()).filter((p) => p && !/@/.test(p) && !COMPANY_RE.test(p) && !/payable|accounts|team/i.test(p));

export async function findBackground(s: CaseState, query: string, opts: { registry?: boolean } = {}) {
  const onBoard = resolve(s.entities, query).match;
  const name = onBoard?.name ?? query.trim();
  const type: EntityType | undefined = onBoard?.type ?? (COMPANY_RE.test(name) ? 'company' : undefined);
  const variants = [name, ...(onBoard?.aliases ?? [])];
  const hit = (l: string) => variants.some((v) => mentions(l, v, type));
  const docs = await documents();
  const hits: Hit[] = [];
  const suggestions: Suggestion[] = [];
  const add = (x: Omit<Suggestion, 'id'>) => {
    const key = `${x.from}|${x.relation}|${x.to}`.toLowerCase();
    if (suggestions.some((y) => `${y.from}|${y.relation}|${y.to}`.toLowerCase() === key)) return;
    suggestions.push({ id: `sg_${suggestions.length}_${Date.now().toString(36)}`, ...x });
  };
  const isPerson = type === 'person' || (!type && tokens(name).length >= 2 && !COMPANY_RE.test(name));
  let otherApprovals = 0;

  for (const doc of docs) {
    const subject = subjectOf(doc, s);
    doc.lines.forEach((line, i) => {
      if (!hit(line)) return;
      hits.push({ docId: doc.id, title: doc.title, app: doc.app, line: clip(line) });
      const src = { source_title: doc.title, source_app: doc.app };

      // Ledgers: a payment row names the vendor and who approved it.
      if (doc.kind === 'sheet' && doc.header && doc.owner) {
        const cells = line.split(' · ');
        const col = (re: RegExp) => { const k = doc.header!.findIndex((h) => re.test(h)); return k >= 0 ? cells[k] : undefined; };
        const vendor = col(/vendor|payee|supplier/i), approver = col(/approv/i), desc = col(/descr|memo/i);
        const amount = moneyIn(col(/amount/i) ?? line), date = dateIn(line);
        const payer = resolve(s.entities, doc.owner, 'company').match?.name ?? doc.owner;
        if (vendor && hit(vendor)) add({ from: payer, from_type: 'company', to: vendor, to_type: 'company', relation: 'paid', relation_label: desc?.toLowerCase(), amount, currency: 'USD', date, confidence: 'confirmed', quote: clip(line), ...src, why: `Payment row in ${doc.title}` });
        // Approvals only matter for vendors already under review; the rest are counted, not suggested.
        if (approver && hit(approver) && vendor && !resolve(s.entities, vendor, 'company').match) { otherApprovals++; return; }
        if (approver && hit(approver) && vendor) add({ from: name, from_type: 'person', to: vendor, to_type: 'company', relation: 'other', relation_label: 'approved payment to', amount, currency: 'USD', date, confidence: 'confirmed', quote: clip(line), ...src, why: `${name} is the approver on a payment to ${vendor}` });
        return;
      }
      // Email headers: who wrote to whom.
      if (doc.kind === 'email' && /^(From|To|Cc):/i.test(line) && isPerson) {
        const from = personInHeader(doc.header?.find((h) => /^From:/i.test(h)) ?? '')[0];
        const subj = doc.header?.find((h) => /^Subject:/i.test(h)) ?? '';
        if (from && !variants.some((v) => mentions(from, v, 'person'))) add({ from, from_type: 'person', to: name, to_type: 'person', relation: 'communicated_with', relation_label: 'emailed', confidence: 'confirmed', quote: clip(`${subj} — ${line}`), ...src, why: `${from} wrote to ${name} (${line.split(':')[0]})` });
        return;
      }
      // Roles: "Marcus James HALE · Director · 2025-01-14", or a name followed by its title on the next line.
      if (isPerson && subject) {
        const ctx = `${line} ${doc.lines[i + 1] ?? ''}`;
        for (const [re, relation, label] of ROLES) {
          if (!re.test(ctx)) continue;
          const former = /resign|former|ceased/i.test(line);
          add({ from: name, from_type: 'person', to: subject.name, to_type: 'company', relation, relation_label: former ? `former ${label}` : label, date: dateIn(line), confidence: former ? 'suspected' : 'confirmed', quote: clip(ctx.trim()), ...src, why: `${doc.title} lists ${name} as ${former ? 'a former ' : ''}${label} of ${subject.name}` });
          break;
        }
      }
      // Registered office of a company.
      if (!isPerson) {
        const m = line.match(/registered office\s*[·:]?\s*(.+)$/i);
        if (m) add({ from: name, from_type: 'company', to: m[1].replace(/\s*·.*$/, '').trim(), to_type: 'address', relation: 'registered_at', confidence: 'confirmed', quote: clip(line), ...src, why: `Registered office given in ${doc.title}` });
      }
    });
  }

  // Public registry (companies only).
  let registry: { records: RegistryRecord[]; error?: string; checked: boolean } = { records: [], checked: false };
  if (s.fictional) registry = { records: [], checked: false, error: 'Public registry lookups are off for the fictional demo case, so invented names are never matched to real companies.' };
  else if (opts.registry !== false && !isPerson) {
    const r = await lookupCompany(name);
    registry = { ...r, checked: true };
    const top = r.records[0];
    if (top) {
      // A registry hit is a NAME match: it may be a different company with the same name. Suggest, never confirm.
      const src = { source_title: `GLEIF LEI record ${top.lei}`, source_app: 'GLEIF' };
      const caveat = `Name match on the public LEI record of ${top.legalName} (${top.jurisdiction ?? 'unknown jurisdiction'}) — check it is the same company.`;
      for (const p of top.parent ?? []) add({ from: p.legalName, from_type: 'company', to: name, to_type: 'company', relation: 'owner_of', relation_label: `${p.kind} parent`, confidence: 'suspected', quote: `GLEIF: ${p.kind} parent of ${top.legalName} is ${p.legalName} (LEI ${p.lei})`, ...src, why: caveat });
      if (top.legalAddress) add({ from: name, from_type: 'company', to: top.legalAddress, to_type: 'address', relation: 'registered_at', relation_label: 'legal address', confidence: 'suspected', quote: `GLEIF: legal address of ${top.legalName} — ${top.legalAddress}`, ...src, why: caveat });
    }
  }

  // Mark what is already on the board.
  for (const sg of suggestions) {
    const a = resolve(s.entities, sg.from, sg.from_type).match, b = resolve(s.entities, sg.to, sg.to_type).match;
    sg.onBoard = !!(a && b && s.edges.some((e) => e.relation === sg.relation && ((e.from === a.id && e.to === b.id) || (sg.relation === 'communicated_with' && e.from === b.id && e.to === a.id))));
  }
  const docsHit = new Set(hits.map((h) => h.title));
  const fresh = suggestions.filter((x) => !x.onBoard);
  const summary = hits.length || registry.records.length
    ? (`${name}: mentioned ${hits.length} time${hits.length === 1 ? '' : 's'} across ${docsHit.size} document${docsHit.size === 1 ? '' : 's'} in the case${registry.records.length ? `, and found in the public LEI registry as ${registry.records[0].legalName}` : registry.checked ? '; no public LEI registry record' : ''}. ${fresh.length} new connection${fresh.length === 1 ? '' : 's'} suggested${fresh.length ? `: ${fresh.slice(0, 4).map((x) => `${x.from} ${x.relation_label ?? x.relation.replace(/_/g, ' ')} ${x.to}`).join('; ')}` : ''}.`)
    + (otherApprovals ? ` ${name} also approved ${otherApprovals} payment${otherApprovals === 1 ? '' : 's'} to vendors not on the board.` : '')
    : `Nothing in the case documents mentions ${name}${registry.checked ? (registry.error ? `, and ${registry.error.toLowerCase()}` : ', and there is no public LEI registry record') : ''}.`;
  return { summary, name, onBoard: !!onBoard, type: type ?? (isPerson ? 'person' : 'other'), hits: hits.slice(0, 25), documents: [...docsHit], suggestions, registry };
}
