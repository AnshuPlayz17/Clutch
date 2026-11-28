export type EntityType = 'person' | 'company' | 'account' | 'address' | 'phone' | 'email' | 'domain' | 'vehicle' | 'event' | 'document' | 'other';
export type Relation = 'paid' | 'director_of' | 'owner_of' | 'beneficial_owner_of' | 'shareholder_of' | 'officer_of' | 'employee_of' | 'registered_at' | 'uses_phone' | 'uses_email' | 'family_of' | 'associate_of' | 'communicated_with' | 'same_as' | 'other';
export interface Evidence { quote?: string; sourceTitle?: string; sourceApp?: string; capturedAt: string; transcript?: string; captureId?: string; spokenOnly: boolean }
export interface Entity { id: string; name: string; type: EntityType; aliases: string[]; role?: string; details?: string; evidence: Evidence[]; createdAt: string; lastTouchedAt: string; seeded: boolean; pos?: { x: number; y: number }; fixed?: boolean; photoId?: string }
export interface Suggestion { id: string; from: string; from_type?: EntityType; to: string; to_type?: EntityType; relation: Relation; relation_label?: string; amount?: number; currency?: string; date?: string; confidence: 'confirmed' | 'suspected'; quote?: string; source_title?: string; source_app?: string; why: string; onBoard?: boolean; photoId?: string }
export interface Photo { id: string; filename: string; title: string; kind: string; summary: string; text: string; method: 'claude' | 'ocr' | 'none'; methodNote?: string; flags: string[]; suggestions: Suggestion[]; entityId?: string; createdAt: string }
export interface Hit { docId: string; title: string; app: string; line: string }
export interface RegistryRecord { lei: string; legalName: string; jurisdiction?: string; status?: string; legalAddress?: string; parent?: { lei: string; legalName: string; kind: string }[]; url: string }
export interface Background { name: string; onBoard: boolean; type: string; hits: Hit[]; documents: string[]; suggestions: Suggestion[]; registry: { records: RegistryRecord[]; error?: string; checked: boolean }; summary: string }
export interface Edge { id: string; from: string; to: string; relation: Relation; label?: string; amount?: number; currency?: string; date?: string; confidence: 'confirmed' | 'suspected'; evidence: Evidence[]; createdAt: string; seeded: boolean }
export interface Flag { id: string; targetId: string; note: string; evidence?: Evidence; createdAt: string }
export interface Alert { id: string; kind: 'self_dealing_loop' | 'round_trip' | 'shared_footprint'; severity: 'high' | 'medium'; title: string; summary: string; entityIds: string[]; edgeIds: string[]; totalAmount?: number; currency?: string; spanDays?: number; unconfirmed: boolean; createdAt: string; acknowledged?: boolean }
export interface Capture { id: string; turnId?: string; transcript?: string; frontmostApp?: string; tool?: string; resultSummary?: string; response?: string; at: string; undone?: boolean; replay?: boolean; kind: string; latencyMs?: number }
export type Filter = 'all' | 'money' | 'control' | 'suspected' | 'alerts';
export interface Focus { entity?: string; entityId?: string; filter: Filter; depth: number; alertId?: string }
export interface Source { title: string; app: string; count: number; entityIds: string[]; edgeIds: string[] }

export const CONTROL: Relation[] = ['director_of', 'owner_of', 'beneficial_owner_of', 'shareholder_of', 'officer_of', 'employee_of'];
export const RELATIONS: Relation[] = ['paid', 'director_of', 'owner_of', 'beneficial_owner_of', 'shareholder_of', 'officer_of', 'employee_of', 'registered_at', 'uses_phone', 'uses_email', 'family_of', 'associate_of', 'communicated_with', 'same_as', 'other'];
export const ENTITY_TYPES: EntityType[] = ['person', 'company', 'account', 'address', 'phone', 'email', 'domain', 'vehicle', 'event', 'document', 'other'];

/** 'SELF-DEALING LOOP' → 'Self-dealing loop' for display. */
export const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
export const money = (n: number, cur = 'USD') => {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); } catch { return `${n.toLocaleString('en-US')} ${cur}`; }
};
export const shortDate = (d?: string) => (d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
/** Reads an edge as a sentence fragment starting from `fromId`. */
const TEXT: Record<Relation, [string, string]> = {
  paid: ['paid', 'was paid by'], director_of: ['is director of', 'has director'], owner_of: ['owns', 'is owned by'], beneficial_owner_of: ['is beneficial owner of', 'has beneficial owner'],
  shareholder_of: ['is shareholder of', 'has shareholder'], officer_of: ['is an officer of', 'has officer'], employee_of: ['works for', 'employs'], registered_at: ['is registered at', 'is the registered address of'],
  uses_phone: ['uses phone', 'is the phone of'], uses_email: ['uses email', 'is the email of'], family_of: ['is family of', 'is family of'], associate_of: ['is an associate of', 'is an associate of'],
  communicated_with: ['communicated with', 'communicated with'], same_as: ['is the same as', 'is the same as'], other: ['is linked to', 'is linked to'],
};
const DEFAULTS = new Set(['paid', 'director', 'owner', 'beneficial owner', 'shareholder', 'officer', 'employee', 'registered at', 'uses phone', 'uses email', 'family', 'associate', 'communicated with', 'same as', 'linked to']);
export function relationText(e: Edge, fromId: string): string {
  const fwd = e.from === fromId;
  const custom = e.label && !DEFAULTS.has(e.label) ? e.label : undefined;
  if (!custom) return TEXT[e.relation][fwd ? 0 : 1];
  if (e.relation === 'paid') return `${TEXT.paid[fwd ? 0 : 1]} (${custom})`;
  if (/(ed|ed to|to|with)$/i.test(custom) || /^(approved|paid|emailed|wrote|sent|signed)\b/i.test(custom)) return fwd ? custom : `← ${custom}`;
  if (e.relation === 'other') return fwd ? `— ${custom} →` : `← ${custom} —`;
  return fwd ? `is ${custom} of` : `has ${custom}`;
}
