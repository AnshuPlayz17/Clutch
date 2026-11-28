import { useEffect, useRef } from 'react';

export type AmbientMode = 'idle' | 'listen' | 'trace' | 'alert';

/**
 * The room around the board: a desk lamp's pool of warm light, a faint beam, dust drifting through it,
 * and a coloured wash that follows what the board is doing (red alarm on an alert, amber on a trace).
 */
export function Ambience({ mode }: { mode: AmbientMode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = canvas.current!, ctx = c.getContext('2d')!;
    const dpr = Math.min(2, devicePixelRatio || 1);
    let W = 1, H = 1;
    const resize = () => { W = c.clientWidth || 1; H = c.clientHeight || 1; c.width = W * dpr; c.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    type Mote = { x: number; y: number; r: number; vx: number; vy: number; p: number; z: number };
    const spawn = (top: boolean): Mote => ({ x: Math.random() * W, y: top ? -4 : Math.random() * H, r: 0.35 + Math.random() * 1.3, vx: (Math.random() - 0.5) * 0.12, vy: 0.015 + Math.random() * 0.06, p: Math.random() * 6.283, z: Math.random() });
    const motes = Array.from({ length: 34 }, () => spawn(false));
    let raf = 0, last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || now - last < 33) return;
      const dt = last ? Math.min(3, (now - last) / 16.7) : 1;
      last = now;
      ctx.clearRect(0, 0, W, H);
      const m = modeRef.current;
      const col = m === 'alert' ? '255,130,140' : m === 'trace' ? '255,208,150' : '255,226,186';
      for (const d of motes) {
        d.p += 0.012 * dt;
        d.x += (d.vx + Math.sin(d.p) * 0.06) * dt;
        d.y += (d.vy + Math.cos(d.p * 0.7) * 0.035) * dt;
        if (d.y > H + 4 || d.x < -4 || d.x > W + 4) Object.assign(d, spawn(true));
        const lx = (d.x - W * 0.48) / (W * 0.4), ly = (d.y - H * 0.42) / (H * 0.55);
        const light = Math.exp(-(lx * lx + ly * ly) * 1.5);
        const a = (0.02 + 0.42 * light) * (0.55 + 0.45 * Math.sin(d.p * 2.3 + d.z * 9));
        if (a < 0.03) continue;
        ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r * (0.6 + d.z * 0.9), 0, 6.283);
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <div className="ambience" data-mode={mode} aria-hidden="true">
      <div className="amb-falloff" />
      <div className="amb-warm" />
      <div className="amb-beam"><div /></div>
      <canvas ref={canvas} className="amb-motes" />
      <div className="amb-tint" />
    </div>
  );
}
