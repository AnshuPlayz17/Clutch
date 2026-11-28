import { useEffect } from 'react';
import { Board } from './board/Board';
import { connect } from './live/sse';
import { useBoard } from './live/store';
import { AlertBanner } from './panels/AlertBanner';
import { CaptureTicker } from './panels/CaptureTicker';
import { CommandPalette } from './panels/CommandPalette';
import { EvidenceDrawer } from './panels/EvidenceDrawer';
import { SourcesRail } from './panels/SourcesRail';
import { TopBar } from './panels/TopBar';
import { SetupChecklist } from './panels/SetupChecklist';
import { Intro } from './panels/Intro';
import { installTextures } from './board/textures';

installTextures();


function Toast() {
  const toast = useBoard((s) => s.toast), set = useBoard((s) => s.set);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => set({ toast: null }), 3800); return () => clearTimeout(t); }, [toast, set]);
  if (!toast) return null;
  return <div key={toast.nonce} role="status" className={`tick-in absolute bottom-20 left-1/2 z-50 -translate-x-1/2 rounded border px-4 py-2 text-[12.5px] shadow-2xl ${toast.tone === 'bad' ? 'border-red/60 bg-[#2a0f14] text-paper' : 'border-line bg-panel2 text-paper'}`}>{toast.text}</div>;
}

export default function App() {
  const loaded = useBoard((s) => s.loaded);
  const active = useBoard((s) => s.alerts.find((a) => a.id === s.activeAlertId));
  const roomMode = active ? (active.severity === 'high' ? 'alert' : 'amber') : 'off';
  useEffect(() => connect(), []);
  useEffect(() => {
    // ⇧⌥R — BACKUP ONLY: replays the scripted demo captures through the same backend API. Clearly labelled on screen.
    const key = (e: KeyboardEvent) => {
      if (e.shiftKey && e.altKey && e.code === 'KeyR') {
        e.preventDefault();
        fetch(`/api/replay/${useBoard.getState().caseId}`, { method: 'POST' }).then(() => useBoard.getState().notify('Replay backup started — scripted captures, not live VoiceOS.')).catch(() => {});
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  return (
    <div className="relative flex h-full flex-col">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <SourcesRail />
        <main className="relative min-w-0 flex-1">
          {loaded ? <Board /> : <div className="wall flex h-full items-center justify-center font-mono text-[12px] text-dim">Connecting to the RedString server…</div>}
          {loaded && <SetupChecklist />}
          <AlertBanner />
          <EvidenceDrawer />
        </main>
      </div>
      <CaptureTicker />
      <CommandPalette />
      <Toast />
      <Intro />
      <div className="room-tint" data-mode={roomMode} aria-hidden="true" />
    </div>
  );
}
