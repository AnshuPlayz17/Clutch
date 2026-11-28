import type { Entity, EntityType } from './types';

const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'sir', 'mx']);
const COMPANY_SUFFIX = new Set(['ltd', 'limited', 'inc', 'incorporated', 'llc', 'llp', 'lp', 'corp', 'corporation', 'co', 'company', 'plc', 'gmbh']);

export function tokens(name: string): string[] {
  const raw = name.toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const t = raw.filter((w) => !HONORIFICS.has(w));
  // Strip company suffixes for matching only, but never strip down to nothing.
  const stripped = t.filter((w) => !COMPANY_SUFFIX.has(w));
  return stripped.length ? stripped : t;
}
export const normalise = (name: string) => tokens(name).join(' ');

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am = new Array(a.length).fill(false), bm = new Array(b.length).fill(false);
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (!bm[j] && a[i] === b[j]) { am[i] = bm[j] = true; m++; break; }
    }
  }
  if (!m) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < 4 && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

function tokenSetOverlap(a: string[], b: string[]): number {
  const A = new Set(a), B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / Math.max(1, new Set([...A, ...B]).size);
}
const subset = (a: string[], b: string[]) => a.length > 0 && a.every((x) => b.includes(x));

/** "M. Hale" / "M J Hale" vs "Marcus James Hale": same surname, initials consistent in order. */
function initialsMatch(q: string[], full: string[]): boolean {
  if (q.length < 2 || full.length < 2) return false;
  if (q[q.length - 1] !== full[full.length - 1]) return false;
  const given = q.slice(0, -1), fullGiven = full.slice(0, -1);
  if (!given.some((g) => g.length === 1)) return false;
  let i = 0;
  for (const g of given) {
    let found = false;
    while (i < fullGiven.length) {
      const f = fullGiven[i++];
      if (g.length === 1 ? f[0] === g : f === g) { found = true; break; }
    }
    if (!found) return false;
  }
  return true;
}

export function typesCompatible(a?: EntityType, b?: EntityType): boolean {
  if (!a || !b || a === 'other' || b === 'other') return true;
  return a === b;
}

export function score(query: string, candidate: string, isPerson: boolean): number {
  const q = tokens(query), c = tokens(candidate);
  const qs = q.join(' '), cs = c.join(' ');
  if (!qs || !cs) return 0;
  if (qs === cs) return 1;
  if (isPerson && (initialsMatch(q, c) || initialsMatch(c, q))) return 0.93;
  // A short form that is wholly contained in the longer name ("Hale" ⊂ "Marcus Hale", "Larkspur" ⊂ "Larkspur Holdings").
  if (subset(q, c) || subset(c, q)) return 0.93;
  const jw = jaroWinkler(qs, cs), ts = tokenSetOverlap(q, c);
  return Math.min(0.99, 0.7 * jw + 0.3 * Math.max(ts, jw));
}

export const SAME = 0.92, CANDIDATE = 0.8;
export interface Resolution { query: string; match?: Entity; score: number; candidates: { entity: Entity; score: number }[]; ambiguous: boolean }

export function resolve(entities: Entity[], query: string, type?: EntityType): Resolution {
  const scored: { entity: Entity; score: number }[] = [];
  for (const e of entities) {
    if (!typesCompatible(type, e.type)) continue;
    const isPerson = e.type === 'person' || type === 'person';
    const s = Math.max(score(query, e.name, isPerson), ...e.aliases.map((a) => score(query, a, isPerson)));
    if (s >= CANDIDATE) scored.push({ entity: e, score: s });
  }
  scored.sort((a, b) => b.score - a.score || b.entity.lastTouchedAt.localeCompare(a.entity.lastTouchedAt));
  const top = scored[0];
  if (!top || top.score < SAME) return { query, score: top?.score ?? 0, candidates: scored.slice(0, 3), ambiguous: false };
  // Two different entities both clearing the bar (and not an exact hit) means we must not guess.
  const rivals = scored.filter((s) => s.score >= SAME);
  if (top.score < 1 && rivals.length > 1) return { query, score: top.score, candidates: rivals.slice(0, 3), ambiguous: true };
  return { query, match: top.entity, score: top.score, candidates: scored.slice(1, 4), ambiguous: false };
}
