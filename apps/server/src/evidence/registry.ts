/**
 * Public company registry lookup via GLEIF (the Global Legal Entity Identifier Foundation) — free, no key, real data.
 * Companies only: RedString does not look people up in outside databases.
 */
import { jaroWinkler, normalise } from '../graph/resolve';

export interface RegistryRecord {
  lei: string; legalName: string; jurisdiction?: string; status?: string; registrationStatus?: string;
  legalAddress?: string; headquarters?: string; legalForm?: string; registeredAt?: string; parent?: { lei: string; legalName: string; kind: 'direct' | 'ultimate' }[];
  url: string; score: number;
}
const BASE = 'https://api.gleif.org/api/v1';
const addr = (a?: { addressLines?: string[]; city?: string; region?: string; country?: string; postalCode?: string }) =>
  a ? [...(a.addressLines ?? []), a.city, a.region, a.postalCode, a.country].filter(Boolean).join(', ') : undefined;

async function get(path: string, timeoutMs: number) {
  const res = await fetch(`${BASE}${path}`, { headers: { accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GLEIF returned ${res.status}`);
  return res.json() as Promise<any>;
}
function toRecord(r: any, query: string): RegistryRecord {
  const a = r.attributes, e = a.entity;
  return {
    lei: a.lei, legalName: e.legalName?.name, jurisdiction: e.jurisdiction, status: e.status, registrationStatus: a.registration?.status,
    legalAddress: addr(e.legalAddress), headquarters: addr(e.headquartersAddress), legalForm: e.legalForm?.other ?? undefined,
    registeredAt: a.registration?.initialRegistrationDate?.slice(0, 10), url: `https://search.gleif.org/#/record/${a.lei}`,
    score: jaroWinkler(normalise(query), normalise(e.legalName?.name ?? '')),
  };
}

export async function lookupCompany(name: string, timeoutMs = 6000): Promise<{ records: RegistryRecord[]; error?: string }> {
  try {
    const q = encodeURIComponent(name);
    const json = await get(`/lei-records?filter%5Bfulltext%5D=${q}&page%5Bsize%5D=10`, timeoutMs);
    const records = ((json?.data ?? []) as any[]).map((r) => toRecord(r, name)).filter((r) => r.score >= 0.86).sort((a, b) => b.score - a.score).slice(0, 3);
    // Ownership: GLEIF publishes direct and ultimate accounting parents where the entity has reported them.
    await Promise.all(records.slice(0, 2).map(async (rec) => {
      const parents: RegistryRecord['parent'] = [];
      for (const kind of ['direct', 'ultimate'] as const) {
        try {
          const p = await get(`/lei-records/${rec.lei}/${kind}-parent`, timeoutMs);
          const pa = p?.data?.attributes;
          if (pa && !parents.some((x) => x.lei === pa.lei)) parents.push({ lei: pa.lei, legalName: pa.entity?.legalName?.name, kind });
        } catch { /* no parent reported */ }
      }
      if (parents.length) rec.parent = parents;
    }));
    return { records };
  } catch (err) {
    return { records: [], error: err instanceof Error && err.name === 'TimeoutError' ? 'The public registry did not answer in time.' : 'The public registry could not be reached.' };
  }
}
