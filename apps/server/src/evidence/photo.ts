/**
 * Photo & screenshot analysis.
 *  - Claude vision (when ANTHROPIC_API_KEY is set): reads the image, transcribes the evidence and proposes sourced
 *    relationships as structured JSON.
 *  - Offline OCR (tesseract, bundled English data, no network): reads the text; names already on the board and
 *    "Name · Role · Company" lines become suggestions. Lower accuracy, but works on a plane.
 * Neither path identifies people from their appearance: names come only from text visible in the image.
 */
import Anthropic from '@anthropic-ai/sdk';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { resolve } from '../graph/resolve';
import { ENTITY_TYPES, RELATIONS, type EntityType, type Suggestion } from '../graph/types';
import { mentions } from './background';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

const Rel = z.object({
  from: z.string(), from_type: z.enum(ENTITY_TYPES), to: z.string(), to_type: z.enum(ENTITY_TYPES), relation: z.enum(RELATIONS),
  relation_label: z.string(), amount: z.number().nullable(), currency: z.string().nullable(), date: z.string().nullable(),
  confidence: z.enum(['confirmed', 'suspected']), quote: z.string(), why: z.string(),
});
export const AnalysisSchema = z.object({
  kind: z.enum(['document', 'receipt', 'invoice', 'business_card', 'screenshot', 'email', 'whiteboard', 'photo', 'other']),
  title: z.string(), summary: z.string(), text: z.string(),
  entities: z.array(z.object({ name: z.string(), type: z.enum(ENTITY_TYPES), role: z.string(), quote: z.string() })),
  relationships: z.array(Rel), flags: z.array(z.string()),
});
export type Analysis = z.infer<typeof AnalysisSchema>;

const str = { type: 'string' } as const;
const nullable = (t: 'number' | 'string') => ({ type: [t, 'null'] });
const JSON_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['kind', 'title', 'summary', 'text', 'entities', 'relationships', 'flags'],
  properties: {
    kind: { type: 'string', enum: AnalysisSchema.shape.kind.options },
    title: { ...str, description: 'Short title for the evidence card, max 60 characters, e.g. "Invoice INV-0419 — Larkspur Holdings".' },
    summary: { ...str, description: 'One or two sentences on what the image shows and why it might matter to the investigation.' },
    text: { ...str, description: 'The legible text in the image, transcribed verbatim, most important parts first. Max ~3000 characters.' },
    entities: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'type', 'role', 'quote'], properties: {
      name: str, type: { type: 'string', enum: [...ENTITY_TYPES] }, role: { ...str, description: 'Role or identifiers shown, or empty.' }, quote: { ...str, description: 'Verbatim text where the name appears.' } } } },
    relationships: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['from', 'from_type', 'to', 'to_type', 'relation', 'relation_label', 'amount', 'currency', 'date', 'confidence', 'quote', 'why'],
      properties: {
        from: { ...str, description: 'The actor: payer, director, officer, employee, sender.' }, from_type: { type: 'string', enum: [...ENTITY_TYPES] },
        to: { ...str, description: 'The target: payee, company, employer, recipient, address.' }, to_type: { type: 'string', enum: [...ENTITY_TYPES] },
        relation: { type: 'string', enum: [...RELATIONS] }, relation_label: { ...str, description: 'Short human label, e.g. "CFO", "invoice", "sole director".' },
        amount: nullable('number'), currency: nullable('string'), date: { ...nullable('string'), description: 'YYYY-MM-DD if shown.' },
        confidence: { type: 'string', enum: ['confirmed', 'suspected'], description: '"confirmed" only when the text states it outright.' },
        quote: { ...str, description: 'The exact text in the image that supports this relationship.' },
        why: { ...str, description: 'One short sentence explaining the link.' },
      } } },
    flags: { type: 'array', items: str, description: 'Anything an investigator should notice: missing PO, mismatched dates, an address shared with another company, edits or redactions.' },
  },
};

const SYSTEM = `You analyse evidence images for a financial-crime investigation board (fraud, AML, due diligence).
Read the image and return what it establishes about people, companies, accounts, addresses and payments.
Rules:
- Use only what is visible in the image. Quote text verbatim; never invent names, amounts or dates.
- Never identify a person from their face or appearance. Names come only from visible text (captions, name tags, signatures, documents).
- Prefer the exact names already on the case board when the image refers to the same entity.
- Direction matters: "from" is the actor (payer, director, officer, employee, sender); "to" is the target (payee, company, employer, recipient).
- Use officer_of for executive roles and put the role in relation_label. Mark a relationship "suspected" unless the text states it outright.
- If the image holds nothing relevant, return empty lists and say so in the summary.`;

export const claudeAvailable = () => process.env.REDSTRING_VISION !== 'ocr' && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
let client: Anthropic | null = null;

async function viaClaude(bytes: Buffer, mime: ImageType, boardNames: string[]): Promise<Analysis> {
  client ??= new Anthropic({ timeout: 90_000, maxRetries: 1 });
  const res = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: JSON_SCHEMA } },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data: bytes.toString('base64') } },
        { type: 'text', text: `Entities already on the case board: ${boardNames.slice(0, 60).join('; ') || 'none yet'}.\nAnalyse this image.` },
      ],
    }],
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to analyse this image.');
  if (res.stop_reason === 'max_tokens') throw new Error('The analysis was cut off before it finished.');
  const block = res.content.find((b) => b.type === 'text');
  if (!block || block.type !== 'text') throw new Error('Claude returned no analysis.');
  return AnalysisSchema.parse(JSON.parse(block.text));
}

// ── offline OCR ──
type Worker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
let worker: Promise<Worker> | null = null;
export interface OcrLine { text: string; x0: number; x1: number; y0: number; y1: number }
/** Read text as positioned lines. Sparse-text mode copes with cards, columns and screenshots far better than page mode. */
async function ocr(bytes: Buffer): Promise<OcrLine[]> {
  worker ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    const langPath = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0');
    const w = await createWorker('eng', 1, { langPath, cacheMethod: 'none', gzip: true, logger: () => {}, errorHandler: () => {} });
    await w.setParameters({ tessedit_pageseg_mode: '11' as never });
    return w;
  })();
  const { data } = await (await worker).recognize(bytes, {}, { blocks: true, text: true });
  const out: OcrLine[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    const text = l.text.replace(/\s+/g, ' ').trim();
    // Drop OCR noise: fragments with almost no letters ("~~", "IN", "—-").
    if ((text.match(/[A-Za-z]/g) ?? []).length < 4 || l.confidence < 35) continue;
    out.push({ text, x0: l.bbox.x0, x1: l.bbox.x1, y0: l.bbox.y0, y1: l.bbox.y1 });
  }
  return out;
}
/** The next cell to the right on the same row, e.g. "Director" beside a name in a table. */
function rightOf(l: OcrLine, all: OcrLine[]): OcrLine | undefined {
  const h = l.y1 - l.y0;
  return all.filter((o) => o !== l && o.x0 >= l.x1 - 2 && o.x0 - l.x1 < h * 25 && Math.min(o.y1, l.y1) - Math.max(o.y0, l.y0) > h * 0.4).sort((a, b) => a.x0 - b.x0)[0];
}
/** The line printed directly beneath `l` (same column), e.g. a job title under a name on a card. */
function below(l: OcrLine, all: OcrLine[]): OcrLine | undefined {
  const h = l.y1 - l.y0;
  return all.filter((o) => o !== l && o.y0 >= l.y1 - h * 0.2 && o.y0 - l.y1 < h * 1.6 && Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > 0)
    .sort((a, b) => a.y0 - b.y0)[0];
}
const COMPANY = /\b([A-Z][\w&'.-]*(?:\s+(?:&\s+)?[A-Z][\w&'.-]*){0,4}\s+(?:Ltd|Limited|Inc|LLC|LLP|Corp|Corporation|PLC|GmbH|Co)\b\.?)/g;
const ROLE: [RegExp, (typeof RELATIONS)[number], string][] = [
  [/chief financial officer|\bcfo\b/i, 'officer_of', 'CFO'], [/chief executive officer|\bceo\b/i, 'officer_of', 'CEO'], [/\bdirector\b/i, 'director_of', 'director'],
  [/\bsecretary\b/i, 'officer_of', 'secretary'], [/\bpartner\b/i, 'employee_of', 'partner'], [/\bmanager\b/i, 'employee_of', 'manager'],
];

/** OCR'd headings are often all caps: "PROVINCIAL CORPORATE REGISTRY" → "Provincial Corporate Registry". */
const tidy = (t: string) => (t === t.toUpperCase() ? t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : t);
export function fromText(input: string | OcrLine[], board: { name: string; type: EntityType; aliases: string[] }[]): Analysis {
  const ocrLines: OcrLine[] = typeof input === 'string'
    ? input.split('\n').map((t, i) => ({ text: t.replace(/\s+/g, ' ').trim(), x0: 0, x1: 1000, y0: i * 10, y1: i * 10 + 8 })).filter((l) => l.text.length > 2)
    : input;
  const lines = ocrLines.map((l) => l.text);
  const found = new Map<string, { name: string; type: EntityType; role: string; quote: string }>();
  for (const l of lines) {
    for (const e of board) if ([e.name, ...e.aliases].some((n) => mentions(l, n, e.type))) found.set(e.name, { name: e.name, type: e.type, role: '', quote: l.slice(0, 200) });
    for (const m of l.matchAll(COMPANY)) {
      const nm = m[1].replace(/\s+/g, ' ').trim();
      const known = resolve(board.map((b, i) => ({ ...b, id: String(i), caseId: '', evidence: [], createdAt: '', lastTouchedAt: '', seeded: false })), nm, 'company').match;
      if (!found.has(known?.name ?? nm)) found.set(known?.name ?? nm, { name: known?.name ?? nm, type: 'company', role: '', quote: l.slice(0, 200) });
    }
  }
  const companies = [...found.values()].filter((e) => e.type === 'company');
  const relationships: Analysis['relationships'] = [];
  ocrLines.forEach((ol) => {
    const l = ol.text;
    const ctx = `${l} ${rightOf(ol, ocrLines)?.text ?? ''} ${below(ol, ocrLines)?.text ?? ''}`.replace(/\s+/g, ' ');
    for (const p of [...found.values()].filter((e) => e.type === 'person' && mentions(l, e.name, 'person'))) {
      const role = ROLE.find(([re]) => re.test(ctx));
      const co = companies.find((c) => mentions(ctx, c.name, 'company')) ?? (companies.length === 1 ? companies[0] : undefined);
      if (role && co) relationships.push({ from: p.name, from_type: 'person', to: co.name, to_type: 'company', relation: role[1], relation_label: role[2], amount: null, currency: null, date: ctx.match(/\b20\d{2}-\d{2}-\d{2}\b/)?.[0] ?? null, confidence: 'suspected', quote: ctx.trim().slice(0, 280), why: `OCR read "${role[2]}" next to ${p.name}` });
    }
  });
  const entities = [...found.values()];
  return {
    kind: 'other', title: tidy(lines.find((l) => l.length > 8 && l.length < 70) ?? 'Photo evidence').slice(0, 60),
    summary: `Offline OCR read ${lines.length} line${lines.length === 1 ? '' : 's'} of text${entities.length ? ` and found ${entities.map((e) => e.name).slice(0, 4).join(', ')}` : ''}.`,
    text: lines.join('\n').slice(0, 4000), entities, relationships, flags: [],
  };
}

export async function analyzeImage(bytes: Buffer, mime: ImageType, board: { name: string; type: EntityType; aliases: string[] }[]) {
  if (claudeAvailable()) {
    try {
      return { analysis: await viaClaude(bytes, mime, board.map((b) => b.name)), method: 'claude' as const, methodNote: 'Analysed by Claude' };
    } catch (err) {
      console.error('[photo] Claude analysis failed, falling back to offline OCR:', err instanceof Error ? err.message : err);
      const note = err instanceof Anthropic.AuthenticationError ? 'ANTHROPIC_API_KEY was rejected' : err instanceof Anthropic.RateLimitError ? 'Claude is rate-limited right now' : err instanceof Anthropic.APIConnectionError ? 'Claude could not be reached' : err instanceof Error ? err.message : 'Claude analysis failed';
      return { analysis: fromText(await ocr(bytes), board), method: 'ocr' as const, methodNote: `${note} — used offline OCR instead` };
    }
  }
  return { analysis: fromText(await ocr(bytes), board), method: 'ocr' as const, methodNote: 'Offline OCR (set ANTHROPIC_API_KEY for full analysis)' };
}

/** Turn an analysis into board suggestions, sourced to the photo. */
export function toSuggestions(a: Analysis, photoId: string, title: string): Suggestion[] {
  return a.relationships.filter((r) => r.from.trim() && r.to.trim() && r.from.trim().toLowerCase() !== r.to.trim().toLowerCase()).map((r, i) => ({
    id: `${photoId}_s${i}`, from: r.from.trim(), from_type: r.from_type, to: r.to.trim(), to_type: r.to_type, relation: r.relation,
    relation_label: r.relation_label || undefined, amount: r.amount ?? undefined, currency: r.currency ?? undefined,
    date: r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : undefined, confidence: r.confidence,
    quote: r.quote.slice(0, 300), source_title: title, source_app: 'Photo', why: r.why, photoId,
  }));
}
