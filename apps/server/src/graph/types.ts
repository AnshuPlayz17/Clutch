export const ENTITY_TYPES = ['person', 'company', 'account', 'address', 'phone', 'email', 'domain', 'vehicle', 'event', 'document', 'other'] as const;
export const RELATIONS = ['paid', 'director_of', 'owner_of', 'beneficial_owner_of', 'shareholder_of', 'officer_of', 'employee_of', 'registered_at', 'uses_phone', 'uses_email', 'family_of', 'associate_of', 'communicated_with', 'same_as', 'other'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];
export type Relation = (typeof RELATIONS)[number];
export type Confidence = 'confirmed' | 'suspected';

export interface Evidence { quote?: string; sourceTitle?: string; sourceApp?: string; capturedAt: string; transcript?: string; captureId?: string; spokenOnly: boolean }
export interface Entity {
  id: string; caseId: string; name: string; type: EntityType; aliases: string[]; role?: string; details?: string;
  evidence: Evidence[]; createdAt: string; lastTouchedAt: string; seeded: boolean; pos?: { x: number; y: number }; fixed?: boolean;
  /** Set on document entities created from an analysed photo. */
  photoId?: string;
}
export interface Edge {
  id: string; caseId: string; from: string; to: string; relation: Relation; label?: string; amount?: number; currency?: string; date?: string;
  confidence: Confidence; evidence: Evidence[]; createdAt: string; seeded: boolean;
}
export interface Flag { id: string; caseId: string; targetId: string; note: string; evidence?: Evidence; createdAt: string }
export type AlertKind = 'self_dealing_loop' | 'round_trip' | 'shared_footprint';
export interface Alert {
  id: string; caseId: string; kind: AlertKind; severity: 'high' | 'medium';
  title: string; summary: string; entityIds: string[]; edgeIds: string[]; totalAmount?: number; currency?: string; spanDays?: number;
  unconfirmed: boolean; signature: string; createdAt: string; acknowledged?: boolean;
}
/** What a capture changed, so it can be undone precisely. */
export interface UndoLog {
  entityIds?: string[]; edgeIds?: string[]; flagIds?: string[];
  aliases?: { entityId: string; alias: string }[];
  edgePatches?: { edgeId: string; before: Edge }[];
  entityPatches?: { entityId: string; before: Entity }[];
  merge?: { merged: Entity; keptBefore: Entity; edgesBefore: Edge[]; flagsBefore: Flag[]; removedEdgeIds: string[] };
}
export interface Capture {
  id: string; caseId: string; turnId?: string; transcript?: string; frontmostApp?: string; tool?: string; args?: unknown;
  resultSummary?: string; response?: string; at: string; undone?: boolean; replay?: boolean; latencyMs?: number; kind: 'edge' | 'pin' | 'flag' | 'merge' | 'undo' | 'read' | 'turn';
  undo?: UndoLog;
}
/** A relationship proposed from evidence (photo analysis, background finder). Never on the board until accepted. */
export interface Suggestion {
  id: string; from: string; from_type?: EntityType; to: string; to_type?: EntityType; relation: Relation; relation_label?: string;
  amount?: number; currency?: string; date?: string; confidence: Confidence; quote?: string; source_title?: string; source_app?: string;
  why: string; onBoard?: boolean; photoId?: string;
}
export interface Photo {
  id: string; caseId: string; filename: string; mime: string; bytes: number; title: string; kind: string; summary: string; text: string;
  method: 'claude' | 'ocr' | 'none'; methodNote?: string; flags: string[]; entities: { name: string; type: EntityType; role?: string; quote?: string }[];
  suggestions: Suggestion[]; entityId?: string; createdAt: string;
}
export interface Focus { entity?: string; entityId?: string; filter: 'all' | 'money' | 'control' | 'suspected' | 'alerts'; depth: number }
export interface CaseState {
  id: string; name: string; subtitle: string;
  entities: Entity[]; edges: Edge[]; flags: Flag[]; alerts: Alert[]; captures: Capture[]; focus: Focus;
  photos?: Photo[];
  /** Demo cases are invented: never match their names against real-world sources. */
  fictional?: boolean;
}
export interface TurnMeta { id?: string; transcript?: string; frontmostApp?: string; replay?: boolean; heardAt?: string }

export const CONTROL: Relation[] = ['director_of', 'owner_of', 'beneficial_owner_of', 'shareholder_of'];
export const EMPLOYMENT: Relation[] = ['officer_of', 'employee_of'];
export const MONEY: Relation[] = ['paid'];
export const FOOTPRINT: Relation[] = ['registered_at', 'uses_phone', 'uses_email'];

export const DEFAULT_LABEL: Record<Relation, string> = {
  paid: 'paid', director_of: 'director', owner_of: 'owner', beneficial_owner_of: 'beneficial owner', shareholder_of: 'shareholder',
  officer_of: 'officer', employee_of: 'employee', registered_at: 'registered at', uses_phone: 'uses phone', uses_email: 'uses email',
  family_of: 'family', associate_of: 'associate', communicated_with: 'communicated with', same_as: 'same as', other: 'linked to',
};
/** Sentence fragments for a relation read forwards (from → to) and backwards. */
export const RELATION_TEXT: Record<Relation, [string, string]> = {
  paid: ['paid', 'was paid by'], director_of: ['is director of', 'has director'], owner_of: ['owns', 'is owned by'],
  beneficial_owner_of: ['is beneficial owner of', 'has beneficial owner'], shareholder_of: ['is shareholder of', 'has shareholder'],
  officer_of: ['is an officer of', 'has officer'], employee_of: ['works for', 'employs'], registered_at: ['is registered at', 'is the registered address of'],
  uses_phone: ['uses phone', 'is the phone of'], uses_email: ['uses email', 'is the email of'], family_of: ['is family of', 'is family of'],
  associate_of: ['is an associate of', 'is an associate of'], communicated_with: ['communicated with', 'communicated with'],
  same_as: ['is the same as', 'is the same as'], other: ['is linked to', 'is linked to'],
};
export const money = (n: number, cur = 'USD') => {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); }
  catch { return `${n.toLocaleString('en-US')} ${cur}`; }
};
