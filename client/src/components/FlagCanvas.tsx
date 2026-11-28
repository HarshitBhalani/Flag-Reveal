import { useEffect, useRef, useState } from 'react';
import { CANVAS_H, CANVAS_W, type RevealPatch } from '@flag/shared';

interface Props {
  roundId: string | null;
  patches: RevealPatch[];
  radius: number;
  enabled: boolean;
  fullFlag: string | null; // only set after the round ends
  onReveal: (x: number, y: number) => void;
  children?: React.ReactNode; // overlays (round splash, points popup)
}

interface Ripple {
  id: number;
  x: number;
  y: number;
}

let bgCache: HTMLCanvasElement | null = null;

function drawBackground(ctx: CanvasRenderingContext2D) {
  if (!bgCache) {
    bgCache = document.createElement('canvas');
    bgCache.width = CANVAS_W;
    bgCache.height = CANVAS_H;
    paintBackground(bgCache.getContext('2d')!);
  }
  ctx.drawImage(bgCache, 0, 0);
}

function paintBackground(ctx: CanvasRenderingContext2D) {
  // "fog of war": deep indigo with a faint map graticule and scattered question marks
  const g = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 40, CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.7);
  g.addColorStop(0, '#2c2656');
  g.addColorStop(1, '#19152f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= CANVAS_W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, CANVAS_H);
    ctx.stroke();
  }
  for (let y = 0; y <= CANVAS_H; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CANVAS_W, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let y = 32; y < CANVAS_H; y += 128) {
    for (let x = (y / 128) % 2 < 1 ? 32 : 96; x < CANVAS_W; x += 128) ctx.fillText('?', x, y);
  }
}

const FADE_MS = 220;

interface Loaded {
  img: HTMLImageElement;
  p: RevealPatch;
  start: number; // fade start; -Infinity = draw fully (replayed after reconnect)
}

export function FlagCanvas({ roundId, patches, radius, enabled, fullFlag, onReveal, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<{ roundId: string | null; count: number }>({ roundId: null, count: 0 });
  const loaded = useRef<Loaded[]>([]);
  const raf = useRef(0);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleId = useRef(0);

  // Repaint everything each frame while any patch is still fading in.
  function render() {
    cancelAnimationFrame(raf.current);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const now = performance.now();
    drawBackground(ctx);
    let animating = false;
    for (const l of loaded.current) {
      const k = Math.min(1, (now - l.start) / FADE_MS);
      if (k < 1) animating = true;
      ctx.globalAlpha = k;
      ctx.drawImage(l.img, l.p.x, l.p.y, l.p.w, l.p.h);
    }
    ctx.globalAlpha = 1;
    if (animating) raf.current = requestAnimationFrame(render);
  }

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  useEffect(() => {
    if (drawn.current.roundId !== roundId || patches.length < drawn.current.count) {
      drawn.current = { roundId, count: 0 };
      loaded.current = [];
      render();
    }
    const fresh = patches.slice(drawn.current.count);
    // patches replayed after a reconnect appear instantly, live ones fade in
    const animate = fresh.length === 1;
    for (const p of fresh) {
      const img = new Image();
      img.onload = () => {
        if (drawn.current.roundId !== p.roundId) return;
        loaded.current.push({ img, p, start: animate ? performance.now() : -Infinity });
        render();
      };
      img.src = p.png;
    }
    drawn.current.count = patches.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundId, patches]);

  function toCanvas(clientX: number, clientY: number, el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    return {
      x: Math.min(CANVAS_W, Math.max(0, ((clientX - rect.left) / rect.width) * CANVAS_W)),
      y: Math.min(CANVAS_H, Math.max(0, ((clientY - rect.top) / rect.height) * CANVAS_H)),
    };
  }

  function reveal(e: React.PointerEvent<HTMLDivElement>) {
    if (!enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const { x, y } = toCanvas(e.clientX, e.clientY, e.currentTarget);
    const id = ++rippleId.current;
    setRipples((r) => [...r, { id, x, y }]);
    setTimeout(() => setRipples((r) => r.filter((rp) => rp.id !== id)), 600);
    onReveal(Math.round(x), Math.round(y));
  }

  const pct = (v: number, max: number) => `${(v / max) * 100}%`;

  return (
    <div
      className={`flag-wrap ${enabled ? 'enabled' : ''}`}
      onPointerMove={(e) => enabled && e.pointerType === 'mouse' && setHover(toCanvas(e.clientX, e.clientY, e.currentTarget))}
      onPointerLeave={() => setHover(null)}
      onPointerUp={reveal}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H} />
      {enabled && hover && (
        <div
          className="spotlight"
          style={{ left: pct(hover.x, CANVAS_W), top: pct(hover.y, CANVAS_H), width: pct(radius * 2, CANVAS_W) }}
        />
      )}
      {ripples.map((r) => (
        <div
          key={r.id}
          className="ripple"
          style={{ left: pct(r.x, CANVAS_W), top: pct(r.y, CANVAS_H), width: pct(radius * 2, CANVAS_W) }}
        />
      ))}
      {fullFlag && <img className="full-flag" src={fullFlag} alt="" draggable={false} />}
      {children}
    </div>
  );
}
