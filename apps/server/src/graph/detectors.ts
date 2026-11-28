import type { Alert, CaseState, Edge, Entity } from './types';
import { CONTROL, EMPLOYMENT, FOOTPRINT, money } from './types';

type Draft = Omit<Alert, 'id' | 'caseId' | 'createdAt' | 'signature' | 'unconfirmed'>;
const days = (a: string, b: string) => Math.round(Math.abs(Date.parse(b) - Date.parse(a)) / 86_400_000);

export function detect(state: CaseState): Draft[] {
  const byId = new Map(state.entities.map((e) => [e.id, e]));
  const ent = (id: string) => byId.get(id) as Entity;
  const isCo = (id: string) => ent(id)?.type === 'company';
  const isPerson = (id: string) => ent(id)?.type === 'person';
  const moneyEdges = state.edges.filter((e) => e.relation === 'paid');
  const controlEdges = state.edges.filter((e) => CONTROL.includes(e.relation));
  const out: Draft[] = [];

  /** People with a control path into `companyId` (≤ maxHops control edges, so ownership chains count). */
  const controllersOf = (companyId: string, maxHops = 3) => {
    const res: { personId: string; path: Edge[] }[] = [];
    const walk = (target: string, path: Edge[], seen: Set<string>) => {
      if (path.length >= maxHops) return;
      for (const e of controlEdges) {
        if (e.to !== target || seen.has(e.from)) continue;
        const p = [...path, e];
        if (isPerson(e.from)) res.push({ personId: e.from, path: p });
        else walk(e.from, p, new Set([...seen, e.from]));
      }
    };
    walk(companyId, [], new Set([companyId]));
    return res;
  };
  const insiderEdges = (companyId: string) =>
    state.edges.filter((e) => e.to === companyId && isPerson(e.from) && (EMPLOYMENT.includes(e.relation) || CONTROL.includes(e.relation)));

  // 1. Self-dealing loop: X pays Y, and someone who controls Y is an insider of X.
  for (const m of moneyEdges) {
    if (!isCo(m.from) || !isCo(m.to)) continue;
    for (const c of controllersOf(m.to)) {
      for (const ins of insiderEdges(m.from)) {
        if (ins.from !== c.personId) continue;
        const X = ent(m.from), Y = ent(m.to), P = ent(c.personId);
        // Loop order: X → Y → (holding chain) → P → back to X. edge[i] joins entity[i] and entity[i+1].
        const chain = c.path.map((e) => e.from);
        const role = ins.label || (EMPLOYMENT.includes(ins.relation) ? 'an insider' : 'a controller');
        const amt = m.amount != null ? ` ${money(m.amount, m.currency)}` : '';
        out.push({
          kind: 'self_dealing_loop', severity: 'high', title: 'SELF-DEALING LOOP',
          summary: `${X.name} paid${amt} to ${Y.name}, controlled by ${P.name}, ${role} of ${X.name}.`,
          entityIds: [X.id, Y.id, ...chain], edgeIds: [m.id, ...c.path.map((e) => e.id), ins.id],
          totalAmount: m.amount, currency: m.currency,
        });
      }
    }
  }

  // 2. Round trip: a directed cycle of payments, or money that comes back to an insider of the payer.
  const outMoney = new Map<string, Edge[]>();
  for (const m of moneyEdges) (outMoney.get(m.from) ?? outMoney.set(m.from, []).get(m.from)!).push(m);
  const span = (edges: Edge[]) => {
    const d = edges.map((e) => e.date).filter(Boolean).sort() as string[];
    return d.length > 1 ? days(d[0], d[d.length - 1]) : undefined;
  };
  const minAmount = (edges: Edge[]) => {
    const a = edges.map((e) => e.amount).filter((x): x is number => x != null);
    return a.length ? Math.min(...a) : undefined;
  };
  for (const start of outMoney.keys()) {
    const walk = (node: string, path: Edge[]) => {
      if (path.length >= 5) return;
      for (const m of outMoney.get(node) ?? []) {
        if (path.includes(m)) continue;
        const p = [...path, m];
        if (m.to === start) {
          if (p.length >= 2) {
            const ids = p.map((e) => e.from);
            // Report each cycle once, from its lexicographically smallest node.
            if (start === [...ids].sort()[0]) {
              const total = minAmount(p);
              out.push({
                kind: 'round_trip', severity: 'high', title: 'ROUND TRIP',
                summary: `Money leaves ${ent(start).name} and returns through ${p.length} payments${total != null ? ` (${money(total, p[0].currency)} makes the full trip)` : ''}.`,
                entityIds: ids, edgeIds: p.map((e) => e.id), totalAmount: total, currency: p[0].currency, spanDays: span(p),
              });
            }
          }
          continue;
        }
        if (p.some((e) => e.from === m.to)) continue;
        if (isPerson(m.to)) {
          const back = insiderEdges(start).find((e) => e.from === m.to);
          if (back) {
            const total = minAmount(p);
            out.push({
              kind: 'round_trip', severity: 'high', title: 'ROUND TRIP',
              summary: `Money leaving ${ent(start).name} reaches ${ent(m.to).name}, who is ${back.label || 'an insider'} of ${ent(start).name}.`,
              entityIds: [start, ...p.map((e) => e.to)], edgeIds: [...p.map((e) => e.id), back.id], totalAmount: total, currency: p[0].currency, spanDays: span(p),
            });
          }
        }
        walk(m.to, p);
      }
    };
    walk(start, []);
  }

  // 3. Shared footprint: companies sharing an address / phone / email with no direct edge between them.
  const direct = (a: string, b: string) => state.edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  for (const node of state.entities) {
    const links = state.edges.filter((e) => FOOTPRINT.includes(e.relation) && e.to === node.id && isCo(e.from));
    const cos = [...new Set(links.map((e) => e.from))];
    const unlinked = cos.filter((a) => cos.some((b) => a !== b && !direct(a, b)));
    if (unlinked.length < 2) continue;
    const used = links.filter((e) => unlinked.includes(e.from));
    out.push({
      kind: 'shared_footprint', severity: 'medium', title: 'SHARED FOOTPRINT',
      summary: `${unlinked.map((id) => ent(id).name).join(' and ')} share ${node.type === 'address' ? 'the address' : `the ${node.type}`} ${node.name} with no recorded link between them.`,
      entityIds: [node.id, ...unlinked], edgeIds: used.map((e) => e.id),
    });
  }
  return out;
}

export interface AlertDiff { alerts: Alert[]; raised: Alert[]; updated: Alert[]; removed: Alert[] }

/** Recompute alerts, keeping identity (id, createdAt, acknowledged) for signatures already known. */
export function reconcile(state: CaseState, newId: () => string, now: string): AlertDiff {
  const prev = new Map(state.alerts.map((a) => [a.signature, a]));
  const edgeById = new Map(state.edges.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const alerts: Alert[] = [], raised: Alert[] = [], updated: Alert[] = [];
  for (const d of detect(state)) {
    const signature = `${d.kind}:${[...d.edgeIds].sort().join(',')}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    const unconfirmed = d.edgeIds.some((id) => edgeById.get(id)?.confidence === 'suspected');
    const old = prev.get(signature);
    const a: Alert = { ...d, signature, unconfirmed, id: old?.id ?? newId(), caseId: state.id, createdAt: old?.createdAt ?? now, acknowledged: old?.acknowledged };
    alerts.push(a);
    if (!old) raised.push(a);
    else if (old.unconfirmed !== unconfirmed || old.summary !== a.summary || old.totalAmount !== a.totalAmount) updated.push(a);
  }
  const removed = state.alerts.filter((a) => !seen.has(a.signature));
  return { alerts, raised, updated, removed };
}
