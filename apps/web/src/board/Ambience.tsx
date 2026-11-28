export type AmbientMode = 'idle' | 'listen' | 'trace' | 'alert';

/** Soft ambient light around the board. It breathes while the analyst speaks, warms on a trace and turns red on an alert. */
export function Ambience({ mode }: { mode: AmbientMode }) {
  return (
    <div className="ambience" data-mode={mode} aria-hidden="true">
      <div className="amb-orb a" />
      <div className="amb-orb b" />
      <div className="amb-key" />
      <div className="amb-vignette" />
      <div className="amb-tint" />
    </div>
  );
}
