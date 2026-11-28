import { useState } from 'react';
import { useBoard } from '../live/store';

const KEY = 'redstring.setup.dismissed';
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Live checklist that ticks itself off as each link in the VoiceOS chain connects. */
export function SetupChecklist() {
  const s = useBoard();
  const [dismissed, setDismissed] = useState(read);
  const [copied, setCopied] = useState(false);
  const handsFree = s.captures.some((c) => !c.replay && c.transcript && c.frontmostApp !== 'RedString' && ['edge', 'pin', 'flag', 'merge'].includes(c.kind));
  const steps = [
    { done: s.sse === 'open', title: 'RedString server running', hint: 'Run  bun run start  in the project folder.' },
    { done: s.adapterConnected, title: 'VoiceOS integration connected', hint: 'VoiceOS → Settings → Agent Mode → Integrations → Install from folder, and pick:' , path: true },
    { done: s.heardVoice || handsFree, title: 'Voice request heard', hint: 'Hold the Agent Mode trigger and ask "case status".' },
    { done: handsFree, title: 'First hands-free capture', hint: 'Point at a name in any app and say how it connects.' },
  ];
  const all = steps.every((x) => x.done);
  if (dismissed || all) return null;
  const current = steps.findIndex((x) => !x.done);
  const close = () => { setDismissed(true); try { localStorage.setItem(KEY, '1'); } catch { /* private window */ } };
  const copy = async () => { if (!s.integrationPath) return; try { await navigator.clipboard.writeText(s.integrationPath); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };
  return (
    <div data-chrome onClick={(e) => e.stopPropagation()} className="glass rise absolute bottom-4 left-4 !bg-[#101115]/95 z-[3] w-[330px] max-w-[calc(100%-32px)] rounded-2xl p-4 shadow-2xl">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-[13px] font-semibold text-paper">Connect VoiceOS</div>
        <button onClick={close} className="text-[11px] text-dim hover:text-paper">Hide</button>
      </div>
      <ol className="space-y-2.5">
        {steps.map((x, i) => (
          <li key={x.title} className="flex gap-2.5">
            <span className={`mt-[1px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${x.done ? 'bg-emerald-500 text-white' : i === current ? 'border border-red text-red' : 'border border-line text-dim'}`}>{x.done ? '✓' : i + 1}</span>
            <div className="min-w-0">
              <div className={`text-[12.5px] ${x.done ? 'text-dim line-through decoration-dim/40' : 'text-paper'}`}>{x.title}</div>
              {i === current && <div className="mt-1 text-[11.5px] leading-snug text-dim">{x.hint}</div>}
              {i === current && x.path && s.integrationPath && (
                <button onClick={copy} title="Copy folder path" className="mt-1.5 block w-full truncate rounded-md border border-line bg-black/30 px-2 py-1 text-left font-mono text-[10.5px] text-paper/90 hover:border-red/60">{copied ? 'Copied ✓' : s.integrationPath}</button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
