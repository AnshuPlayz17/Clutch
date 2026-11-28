import { beforeEach, describe, expect, test } from 'bun:test';
process.env.REDSTRING_PERSIST = '0';
const store = await import('../graph/store');
const { buildCalder, DEMO_CAPTURES } = await import('../seed/case-calder');
const { findBackground, mentions } = await import('./background');
const { AnalysisSchema, fromText, toSuggestions } = await import('./photo');
store.registerSeed('calder', buildCalder);
beforeEach(() => { store.resetCase('calder'); });

describe('name matching', () => {
  test('people match on surname plus first name or initial, in any document style', () => {
    expect(mentions('Marcus James HALE · Director', 'Marcus Hale', 'person')).toBe(true);
    expect(mentions('… 240,000.00 · M. Hale', 'Marcus Hale', 'person')).toBe(true);
    expect(mentions('Cc: Marcus Hale <marcus.hale@calderfreight.example>', 'Marcus Hale', 'person')).toBe(true);
    expect(mentions('HALE, Marcus', 'Marcus Hale', 'person')).toBe(true);
    expect(mentions('Rebecca Hale, auditor', 'Marcus Hale', 'person')).toBe(false);
    expect(mentions('Hale and hearty', 'Marcus Hale', 'person')).toBe(false);
  });
  test('companies match on their core name, ignoring suffix and case', () => {
    expect(mentions('LARKSPUR HOLDINGS LTD.', 'Larkspur Holdings Ltd', 'company')).toBe(true);
    expect(mentions('Orrin & Vale', 'Orrin & Vale LLP', 'company')).toBe(true);
    expect(mentions('Larkspur advisory', 'Larkspur Holdings Ltd', 'company')).toBe(false);
  });
});

describe('background finder', () => {
  test('finds Hale across four documents and suggests the links that close the loop', async () => {
    const r = await findBackground(store.getCase('calder'), 'Marcus Hale');
    expect(r.documents.length).toBe(4);
    const said = r.suggestions.map((x) => `${x.from}|${x.relation}|${x.to}`);
    expect(said).toContain('Marcus Hale|director_of|Larkspur Holdings Ltd');
    expect(said).toContain('Marcus Hale|officer_of|Calder Freight Inc');
    expect(said).toContain('Marcus Hale|other|Larkspur Holdings Ltd');
    expect(said).toContain('Dana Ruiz|communicated_with|Marcus Hale');
    for (const x of r.suggestions) { expect(x.quote).toBeTruthy(); expect(x.source_title).toBeTruthy(); }
  });
  test('accepting the suggestions closes the self-dealing loop once the payment is on the board', async () => {
    store.addEdge('calder', { ...DEMO_CAPTURES[1].args });
    const r = await findBackground(store.getCase('calder'), 'Marcus Hale');
    store.offerSuggestions('calder', r.suggestions, { kind: 'background', label: r.name });
    const done = store.acceptSuggestions('calder', r.suggestions.filter((x) => x.relation !== 'other').map((x) => x.id));
    expect(done.alerts.map((a) => a.kind)).toContain('self_dealing_loop');
  });
  test('already-on-board links are marked, and routine approvals are counted, not suggested', async () => {
    for (const d of DEMO_CAPTURES) store.addEdge('calder', { ...d.args });
    const hale = await findBackground(store.getCase('calder'), 'Marcus Hale');
    expect(hale.suggestions.find((x) => x.relation === 'director_of')!.onBoard).toBe(true);
    const dana = await findBackground(store.getCase('calder'), 'Dana Ruiz');
    expect(dana.suggestions.filter((x) => x.relation_label === 'approved payment to').length).toBeLessThan(5);
    expect(dana.summary).toMatch(/also approved \d+ payments to vendors not on the board/);
  });
  test('the fictional case never queries the real public registry', async () => {
    const r = await findBackground(store.getCase('calder'), 'Larkspur Holdings Ltd');
    expect(r.registry.checked).toBe(false);
    expect(r.registry.error).toMatch(/fictional/);
  });
});

describe('photo analysis', () => {
  const board = [{ name: 'Marcus Hale', type: 'person' as const, aliases: [] }, { name: 'Larkspur Holdings Ltd', type: 'company' as const, aliases: [] }];
  test('OCR text: a name beside a role and a company becomes a suspected suggestion', () => {
    const a = fromText('LARKSPUR HOLDINGS LTD.\nDirectors\nMarcus James HALE · Director · 2025-01-14', board);
    expect(a.relationships).toHaveLength(1);
    expect(a.relationships[0]).toMatchObject({ from: 'Marcus Hale', relation: 'director_of', to: 'Larkspur Holdings Ltd', confidence: 'suspected', date: '2025-01-14' });
  });
  test('a Claude-shaped analysis validates and becomes photo-sourced suggestions', () => {
    const raw = { kind: 'invoice', title: 'Invoice INV-0419', summary: 'An advisory invoice.', text: 'INV-0419 …', entities: [],
      relationships: [{ from: 'Calder Freight Inc', from_type: 'company', to: 'Larkspur Holdings Ltd', to_type: 'company', relation: 'paid', relation_label: 'invoice', amount: 240000, currency: 'USD', date: '2026-03-03', confidence: 'confirmed', quote: 'Amount due: 240,000.00', why: 'Invoice addressed to Calder' },
        { from: 'X', from_type: 'other', to: 'x', to_type: 'other', relation: 'other', relation_label: '', amount: null, currency: null, date: 'March', confidence: 'suspected', quote: '', why: '' }],
      flags: ['No purchase order number'] };
    const a = AnalysisSchema.parse(raw);
    const sg = toSuggestions(a, 'ph_test', 'Invoice INV-0419');
    expect(sg).toHaveLength(1);
    expect(sg[0]).toMatchObject({ amount: 240000, date: '2026-03-03', source_app: 'Photo', source_title: 'Invoice INV-0419', photoId: 'ph_test' });
    expect(() => AnalysisSchema.parse({ ...raw, kind: 'selfie' })).toThrow();
  });
});
