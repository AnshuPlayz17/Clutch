/**
 * The evidence locker: every document the case has (the files in REDSTRING_LOCKER, default demo-docs/out, plus the
 * text read out of analysed photos), indexed line by line so the background finder can say exactly where a name
 * appears. Nothing here leaves the machine.
 */
import ExcelJS from 'exceljs';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

export interface LockerDoc { id: string; title: string; app: string; lines: string[]; kind: 'pdf' | 'sheet' | 'email' | 'web' | 'text' | 'photo'; owner?: string; header?: string[] }
const DIR = resolve(process.env.REDSTRING_LOCKER ?? join(import.meta.dir, '../../../../demo-docs/out'));

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&ndash;|&mdash;/g, '—');
/** HTML → readable lines: one line per table row, heading, paragraph or list item. */
function htmlLines(html: string): { title?: string; lines: string[] } {
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1];
  const body = html.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(td|th)>/gi, ' · ').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(tr|p|div|h[1-6]|li|article|section|header|footer|nav|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const lines = decode(body).split('\n').map((l) => l.replace(/\s+/g, ' ').replace(/(\s·\s*)+$/, '').replace(/^\s*·\s*/, '').trim()).filter((l) => l.length > 2);
  return { title: title ? decode(title).trim() : undefined, lines };
}

async function load(): Promise<LockerDoc[]> {
  if (!existsSync(DIR)) return [];
  const docs: LockerDoc[] = [];
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk(DIR);
  for (const file of files) {
    const ext = extname(file).toLowerCase(), name = basename(file);
    try {
      if (ext === '.html') {
        const { title, lines } = htmlLines(readFileSync(file, 'utf8'));
        // A document that was printed to PDF is filed under the PDF's name: that is what the analyst sees on screen.
        const pdf = file.replace(/\.html$/i, '.pdf');
        if (existsSync(pdf)) docs.push({ id: basename(pdf), title: basename(pdf), app: 'Preview', lines, kind: 'pdf' });
        else docs.push({ id: name, title: title ?? name, app: /mail/i.test(name) ? 'Mail' : 'Chrome', lines, kind: /mail/i.test(name) ? 'email' : 'web' });
      } else if (ext === '.eml') {
        const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
        const [head, ...rest] = raw.split('\n\n');
        const headers = head.split('\n').filter((l) => /^(From|To|Cc|Subject|Date):/i.test(l));
        const subject = headers.find((h) => /^Subject:/i.test(h))?.replace(/^Subject:\s*/i, '');
        docs.push({ id: name, title: subject ?? name, app: 'Mail', kind: 'email', header: headers, lines: [...headers, ...rest.join('\n\n').split('\n').map((l) => l.trim()).filter((l) => l.length > 2)] });
      } else if (ext === '.xlsx') {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.readFile(file);
        for (const ws of wb.worksheets) {
          const rows: string[][] = [];
          ws.eachRow((r) => rows.push((r.values as unknown[]).slice(1).map((v) => {
            if (v instanceof Date) return v.toISOString().slice(0, 10);
            if (v && typeof v === 'object' && 'result' in (v as object)) return String((v as { result: unknown }).result ?? '');
            return typeof v === 'number' ? v.toLocaleString('en-US', { minimumFractionDigits: 2 }) : String(v ?? '');
          })));
          const headerIdx = rows.findIndex((r) => r.filter(Boolean).length >= 3);
          const header = headerIdx >= 0 ? rows[headerIdx] : undefined;
          // The ledger's owner is named in its title row, e.g. "Calder Freight Inc. — Vendor payments, Q1 2026".
          const owner = rows[0]?.[0]?.split(/\s+[—-]\s+/)[0]?.trim();
          docs.push({ id: name, title: name, app: 'Excel', kind: 'sheet', owner, header, lines: rows.slice(headerIdx + 1).map((r) => r.filter((c) => c !== '').join(' · ')).filter((l) => l.length > 2) });
        }
      } else if (ext === '.txt' || ext === '.md') {
        docs.push({ id: name, title: name, app: 'Notes', kind: 'text', lines: readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.length > 2) });
      }
    } catch (err) { console.error(`[locker] could not read ${name}`, err); }
  }
  return docs;
}

let cache: Promise<LockerDoc[]> | null = null;
const photoDocs = new Map<string, LockerDoc>();
export const lockerDir = () => DIR;
export async function documents(): Promise<LockerDoc[]> {
  cache ??= load();
  return [...(await cache), ...photoDocs.values()];
}
export function addPhotoDoc(id: string, title: string, text: string) {
  photoDocs.set(id, { id, title, app: 'Photo', kind: 'photo', lines: text.split('\n').map((l) => l.trim()).filter((l) => l.length > 2) });
}
export function removePhotoDoc(id: string) { photoDocs.delete(id); }
export function clearPhotoDocs() { photoDocs.clear(); }
