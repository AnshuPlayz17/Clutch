import type { CaseState, Edge, Entity, EntityType, Relation } from '../graph/types';
import { DEFAULT_LABEL } from '../graph/types';

/** Fictional case. Every name here is invented for the demo. Marcus Hale is deliberately NOT seeded. */
export function buildCalder(): CaseState {
  const at = '2026-04-02T14:00:00.000Z';
  const entities: Entity[] = [], edges: Edge[] = [];
  const ent = (id: string, name: string, type: EntityType, x: number, y: number, extra: Partial<Entity> = {}) => {
    entities.push({ id, caseId: 'calder', name, type, aliases: [], evidence: [], createdAt: at, lastTouchedAt: at, seeded: true, pos: { x, y }, fixed: true, ...extra });
  };
  const src = (quote: string, sourceTitle: string, sourceApp: string) => [{ quote, sourceTitle, sourceApp, capturedAt: at, spokenOnly: false }];
  const edge = (id: string, from: string, to: string, relation: Relation, extra: Partial<Edge> = {}) => {
    edges.push({ id, caseId: 'calder', from, to, relation, label: DEFAULT_LABEL[relation], confidence: 'confirmed', evidence: [], createdAt: at, seeded: true, ...extra });
  };

  ent('en_calder', 'Calder Freight Inc', 'company', 0, 0, { role: 'Client under review', details: 'Mid-size logistics company', aliases: ['Calder Freight Inc.'] });
  ent('en_dana', 'Dana Ruiz', 'person', -330, -150, { role: 'AP Manager, Calder Freight' });
  ent('en_orrin', 'Orrin & Vale LLP', 'company', -60, -290, { role: 'External auditor', aliases: ['Orrin and Vale'] });
  ent('en_priya', 'Priya Natarajan', 'person', -340, -360, { role: 'Partner, Orrin & Vale' });
  ent('en_larkspur', 'Larkspur Holdings Ltd', 'company', 430, -150, { role: 'Advisory vendor', details: 'Corp. no. 2291-4470-BC', aliases: ['Larkspur Holdings Ltd.'] });
  ent('en_ferrous', '17 Ferrous Lane, Unit 4, Hamilton', 'address', 640, 90, { aliases: ['17 Ferrous Lane'] });
  ent('en_pembrook', 'Pembrook Consulting Ltd', 'company', 380, 290, { role: 'Consulting vendor', aliases: ['Pembrook Consulting Ltd.'] });
  ent('en_northline', 'Northline Fuel Supply', 'company', -390, 130, { role: 'Fuel vendor' });
  ent('en_harbour', 'Harbourgate Tire & Fleet', 'company', -210, 320, { role: 'Fleet maintenance vendor' });
  ent('en_keystone', 'Keystone Pallet Co', 'company', 60, 380, { role: 'Packaging vendor' });

  const ledger = 'Calder_Vendor_Payments_Q1_2026.xlsx';
  edge('ed_dana', 'en_dana', 'en_calder', 'employee_of', { label: 'AP Manager', evidence: src('Dana Ruiz — Accounts Payable Manager', 'Calder Freight — Staff directory', 'Chrome') });
  edge('ed_orrin', 'en_orrin', 'en_calder', 'other', { label: 'external auditor', evidence: src('Independent auditor: Orrin & Vale LLP', 'Calder_Annual_Report_2025.pdf', 'Preview') });
  edge('ed_priya', 'en_priya', 'en_orrin', 'employee_of', { label: 'Partner', evidence: src('Engagement partner: Priya Natarajan', 'Calder_Annual_Report_2025.pdf', 'Preview') });
  edge('ed_lark_addr', 'en_larkspur', 'en_ferrous', 'registered_at', { evidence: src('Registered office: 17 Ferrous Lane, Unit 4, Hamilton', 'Registry_Larkspur_Holdings.pdf', 'Preview') });
  edge('ed_pem_addr', 'en_pembrook', 'en_ferrous', 'registered_at', { evidence: src('Pembrook Consulting Ltd. · 17 Ferrous Lane, Unit 4, Hamilton', 'Pembrook invoice INV-2207.pdf', 'Preview') });
  edge('ed_pay_pem', 'en_calder', 'en_pembrook', 'paid', { label: 'consulting', amount: 86500, currency: 'USD', date: '2026-02-11', evidence: src('2026-02-11 · Pembrook Consulting Ltd · Process review · INV-2207 · 86,500.00', ledger, 'Excel') });
  edge('ed_pay_north', 'en_calder', 'en_northline', 'paid', { label: 'diesel', amount: 412380, currency: 'USD', date: '2026-01-29', evidence: src('2026-01-29 · Northline Fuel Supply · Diesel – January · 412,380.00', ledger, 'Excel') });
  edge('ed_pay_harb', 'en_calder', 'en_harbour', 'paid', { label: 'fleet maintenance', amount: 58940, currency: 'USD', date: '2026-02-20', evidence: src('2026-02-20 · Harbourgate Tire & Fleet · Fleet maintenance · 58,940.00', ledger, 'Excel') });
  edge('ed_pay_key', 'en_calder', 'en_keystone', 'paid', { label: 'pallets', amount: 23115, currency: 'USD', date: '2026-03-12', evidence: src('2026-03-12 · Keystone Pallet Co · Pallets & wrap · 23,115.00', ledger, 'Excel') });

  return {
    id: 'calder', name: 'Calder Freight', subtitle: 'Vendor fraud review', fictional: true, entities, edges,
    flags: [{ id: 'fl_pembrook', caseId: 'calder', targetId: 'en_pembrook', note: "Who's behind Pembrook? Same address as Larkspur.", createdAt: at }],
    alerts: [], captures: [], focus: { filter: 'all', depth: 1 },
  };
}

/** The three scripted demo captures, used by tests and by the clearly-labelled replay backup. */
export const DEMO_CAPTURES = [
  {
    transcript: "Larkspur's sole director — Marcus Hale.", frontmostApp: 'Preview',
    args: { from: 'Marcus Hale', from_type: 'person', to: 'Larkspur Holdings Ltd', to_type: 'company', relation: 'director_of', relation_label: 'sole director', confidence: 'confirmed', quote: 'Marcus James HALE · Director · Appointed 2025-01-14', source_title: 'Registry_Larkspur_Holdings.pdf', source_app: 'Preview' },
  },
  {
    transcript: "Calder paid them two-forty for advisory on March third — I'm not sure it's legit, mark it suspected.", frontmostApp: 'Excel',
    args: { from: 'Calder Freight Inc', from_type: 'company', to: 'Larkspur Holdings Ltd', to_type: 'company', relation: 'paid', relation_label: 'advisory fee', amount: 240000, currency: 'USD', date: '2026-03-03', confidence: 'suspected', quote: '2026-03-03 · Larkspur Holdings Ltd · Advisory services – Q1 · INV-0419 · 240,000.00 · M. Hale', source_title: 'Calder_Vendor_Payments_Q1_2026.xlsx', source_app: 'Excel' },
  },
  {
    transcript: "And he's Calder's CFO.", frontmostApp: 'Chrome',
    args: { from: 'Marcus Hale', from_type: 'person', to: 'Calder Freight Inc', to_type: 'company', relation: 'officer_of', relation_label: 'CFO', confidence: 'confirmed', quote: 'Marcus Hale — Chief Financial Officer', source_title: 'Leadership — Calder Freight', source_app: 'Chrome' },
  },
] as const;
