import { beforeEach, describe, expect, test } from 'bun:test';
process.env.REDSTRING_PERSIST = '0';
const store = await import('./store');
const { buildCalder, DEMO_CAPTURES } = await import('../seed/case-calder');
const { resolve, score } = await import('./resolve');
store.registerSeed('calder', buildCalder);

const kinds = () => store.getCase('calder').alerts.map((a) => a.kind).sort();
beforeEach(() => { store.resetCase('calder'); store.resetCase('t'); });

describe('seed case', () => {
  test('loads with only the acknowledged shared-footprint alert, and without Marcus Hale', () => {
    const s = store.getCase('calder');
    expect(s.entities.length).toBe(10);
    expect(s.edges.length).toBe(9);
    expect(kinds()).toEqual(['shared_footprint']);
    expect(s.alerts[0].acknowledged).toBe(true);
    expect(s.entities.some((e) => /hale/i.test(e.name))).toBe(false);
  });
});

describe('the three demo captures', () => {
  test('no loop until the third capture closes it; the loop is unconfirmed while the payment is suspected', () => {
    const a = store.addEdge('calder', { ...DEMO_CAPTURES[0].args });
    expect(a.createdEntities).toEqual(['Marcus Hale']);
    expect(a.alerts).toEqual([]);
    const b = store.addEdge('calder', { ...DEMO_CAPTURES[1].args });
    expect(b.alerts).toEqual([]);
    expect(b.createdEntities).toEqual([]);
    const c = store.addEdge('calder', { ...DEMO_CAPTURES[2].args });
    expect(c.alerts.map((x) => x.kind)).toEqual(['self_dealing_loop']);
    expect(c.alerts[0].unconfirmed).toBe(true);
    expect(c.alerts[0].totalAmount).toBe(240000);
    expect(c.summary).toContain('SELF-DEALING LOOP');
    const al = store.getCase('calder').alerts.find((x) => x.kind === 'self_dealing_loop')!;
    // Loop order: payer → payee → controller, each edge joining consecutive entities.
    expect(al.entityIds.map((id) => store.getCase('calder').entities.find((e) => e.id === id)!.name)).toEqual(['Calder Freight Inc', 'Larkspur Holdings Ltd', 'Marcus Hale']);
    expect(al.edgeIds.length).toBe(3);
  });
  test('short names and pronoun-free variants resolve to the same entities', () => {
    store.addEdge('calder', { ...DEMO_CAPTURES[0].args });
    store.addEdge('calder', { ...DEMO_CAPTURES[1].args, from: 'Calder', to: 'Larkspur' });
    const c = store.addEdge('calder', { from: 'Hale', to: 'Calder Freight', relation: 'officer_of', relation_label: 'CFO', confidence: 'confirmed' });
    expect(c.createdEntities).toEqual([]);
    expect(c.alerts.length).toBe(1);
    expect(c.spokenOnly).toBe(true);
    expect(store.getCase('calder').entities.length).toBe(11);
  });
  test('confirming the payment clears "unconfirmed"; undo removes the loop and the alert', () => {
    for (const d of DEMO_CAPTURES) store.addEdge('calder', { ...d.args });
    const s = store.getCase('calder');
    const pay = s.edges.find((e) => e.amount === 240000)!;
    store.setEdgeConfidence('calder', pay.id, 'confirmed');
    expect(s.alerts.find((a) => a.kind === 'self_dealing_loop')!.unconfirmed).toBe(false);
    store.undo('calder');
    expect(kinds()).toEqual(['shared_footprint']);
    store.undo('calder'); store.undo('calder');
    expect(store.getCase('calder').entities.length).toBe(10);
    expect(store.getCase('calder').edges.length).toBe(9);
  });
  test('ordinary vendors never trigger a loop', () => {
    store.addEdge('calder', { from: 'Dana Ruiz', to: 'Northline Fuel Supply', relation: 'associate_of', confidence: 'suspected' });
    expect(kinds()).toEqual(['shared_footprint']);
  });
});

describe('detectors', () => {
  test('self-dealing through a holding chain (person → holdco → vendor)', () => {
    store.addEdge('t', { from: 'Acme Inc', from_type: 'company', to: 'Shell Ltd', to_type: 'company', relation: 'paid', amount: 5000 });
    store.addEdge('t', { from: 'HoldCo Ltd', from_type: 'company', to: 'Shell Ltd', to_type: 'company', relation: 'owner_of' });
    store.addEdge('t', { from: 'Pat Doe', from_type: 'person', to: 'HoldCo Ltd', relation: 'shareholder_of' });
    expect(store.getCase('t').alerts.length).toBe(0);
    const r = store.addEdge('t', { from: 'Pat Doe', to: 'Acme Inc', relation: 'employee_of', relation_label: 'controller' });
    expect(r.alerts[0].kind).toBe('self_dealing_loop');
    expect(r.alerts[0].hops).toBe(4);
  });
  test('round trip: a directed payment cycle, with the bottleneck amount and day span', () => {
    store.addEdge('t', { from: 'A Co', from_type: 'company', to: 'B Co', to_type: 'company', relation: 'paid', amount: 900, date: '2026-01-01' });
    store.addEdge('t', { from: 'B Co', to: 'C Co', to_type: 'company', relation: 'paid', amount: 700, date: '2026-01-10' });
    const r = store.addEdge('t', { from: 'C Co', to: 'A Co', relation: 'paid', amount: 800, date: '2026-01-21' });
    expect(r.alerts.map((a) => a.kind)).toEqual(['round_trip']);
    const a = store.getCase('t').alerts[0];
    expect(a.totalAmount).toBe(700);
    expect(a.spanDays).toBe(20);
  });
  test('shared footprint disappears once the two companies are directly linked', () => {
    store.addEdge('t', { from: 'One Ltd', from_type: 'company', to: '5 High St', relation: 'registered_at' });
    const r = store.addEdge('t', { from: 'Two Ltd', from_type: 'company', to: '5 High St', relation: 'registered_at' });
    expect(r.alerts.map((a) => a.kind)).toEqual(['shared_footprint']);
    store.addEdge('t', { from: 'One Ltd', to: 'Two Ltd', relation: 'owner_of' });
    expect(store.getCase('t').alerts.length).toBe(0);
  });
  test('alerts are deduplicated by signature', () => {
    for (const d of DEMO_CAPTURES) store.addEdge('calder', { ...d.args });
    const again = store.addEdge('calder', { ...DEMO_CAPTURES[2].args });
    expect(again.alerts).toEqual([]);
    expect(again.created).toBe(false);
    expect(store.getCase('calder').alerts.filter((a) => a.kind === 'self_dealing_loop').length).toBe(1);
  });
});

describe('entity resolution', () => {
  const ents = () => store.getCase('calder').entities;
  test('company suffixes and punctuation are ignored', () => {
    expect(resolve(ents(), 'Larkspur Holdings Limited').match?.name).toBe('Larkspur Holdings Ltd');
    expect(resolve(ents(), 'calder freight, inc.').match?.name).toBe('Calder Freight Inc');
    expect(resolve(ents(), 'Orrin and Vale').match?.name).toBe('Orrin & Vale LLP');
  });
  test('initials match a full name with the same surname', () => {
    store.pinEntity('calder', { name: 'Marcus James Hale', type: 'person' });
    expect(resolve(ents(), 'M. Hale', 'person').match?.name).toBe('Marcus James Hale');
    expect(resolve(ents(), 'M J Hale').match?.name).toBe('Marcus James Hale');
    expect(resolve(ents(), 'D. Hale', 'person').match).toBeUndefined();
  });
  test('a person never resolves to a company, and near-misses are only candidates', () => {
    expect(resolve(ents(), 'Calder Freight Inc', 'person').match).toBeUndefined();
    const r = resolve(ents(), 'Pembroke Consultants');
    expect(r.match).toBeUndefined();
    expect(score('Pembroke Consultants', 'Pembrook Consulting Ltd', false)).toBeGreaterThan(0.8);
  });
  test('an ambiguous short name is not guessed', () => {
    store.pinEntity('calder', { name: 'Marcus Hale', type: 'person' });
    store.pinEntity('calder', { name: 'Rebecca Hale', type: 'person' });
    const r = resolve(ents(), 'Hale');
    expect(r.match).toBeUndefined();
    expect(r.ambiguous).toBe(true);
  });
});

describe('trace, merge, undo', () => {
  test('trace finds the shortest path and words each hop by direction', () => {
    for (const d of DEMO_CAPTURES) store.addEdge('calder', { ...d.args });
    const r = store.traceConnection('calder', { from: 'Dana Ruiz', to: 'Hale' });
    expect(r.paths[0].hops.length).toBe(2);
    expect(r.paths[0].hops[1].relationText).toBe('has CFO');
    expect(store.traceConnection('calder', { from: 'Priya', to: 'Keystone', max_hops: 1 }).paths).toEqual([]);
  });
  test('merge re-attaches strings and can close a loop; undo restores both entries', () => {
    store.addEdge('calder', { ...DEMO_CAPTURES[1].args });
    store.addEdge('calder', { from: 'Mark Hall', from_type: 'person', to: 'Larkspur Holdings Ltd', relation: 'director_of' });
    store.addEdge('calder', { from: 'Marcus Hale', from_type: 'person', to: 'Calder Freight Inc', relation: 'officer_of', relation_label: 'CFO' });
    expect(kinds()).toEqual(['shared_footprint']);
    const m = store.mergeEntities('calder', { keep: 'Marcus Hale', merge: 'Mark Hall' });
    expect(m.alerts.map((a) => a.kind)).toEqual(['self_dealing_loop']);
    expect(store.getCase('calder').entities.find((e) => e.name === 'Marcus Hale')!.aliases).toContain('Mark Hall');
    store.undo('calder');
    expect(kinds()).toEqual(['shared_footprint']);
    expect(store.getCase('calder').entities.some((e) => e.name === 'Mark Hall')).toBe(true);
  });
  test('undo with nothing to undo is an honest error', () => {
    expect(() => store.undo('t')).toThrow('nothing to undo');
  });
});
