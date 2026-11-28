import type { EntityType } from '../types';

const P: Record<EntityType, string> = {
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  company: 'M4 20V6l8-3v17M12 9l8 2v9M3 20h18M7 8.5h2M7 12h2M7 15.5h2M15 13.5h2M15 16.5h2',
  account: 'M3 9l9-5 9 5M4 9h16M6 9v8M10 9v8M14 9v8M18 9v8M3 20h18',
  address: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  phone: 'M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z',
  email: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm4-8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1',
  domain: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18',
  vehicle: 'M4 16v-4l2-5h12l2 5v4M4 16h16M4 16v2M20 16v2M7.5 13h.01M16.5 13h.01',
  event: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  document: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  other: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
};
export function TypeGlyph({ type, size = 15 }: { type: EntityType; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[type] ?? P.other} />
    </svg>
  );
}

const APPS: [RegExp, string, string][] = [
  [/preview|acrobat|pdf/i, '#C2675A', 'PDF'], [/excel|numbers|sheets/i, '#6E9E7A', 'Sheet'], [/mail|outlook|gmail/i, '#6F8FB8', 'Mail'],
  [/chrome|safari|edge|firefox|arc|browser/i, '#B79A5E', 'Web'], [/word|pages|docs/i, '#6F8FB8', 'Doc'], [/photo/i, '#A08BB5', 'Photo'], [/gleif|registry/i, '#8D8A84', 'Registry'], [/background/i, '#8D8A84', 'Finder'],
];
/** Small app badge for the sources rail and evidence chips — drawn, not a logo. */
export function AppBadge({ app }: { app?: string }) {
  const hit = APPS.find(([re]) => re.test(app ?? ''));
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded border border-line px-1.5 text-[10.5px] font-medium text-dim">
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: hit?.[1] ?? '#8D8A84' }} />{hit?.[2] ?? app ?? '?'}
    </span>
  );
}
