import { useEffect, useRef } from 'react';
import { poseEngine } from '../pose/PoseEngine';
import { POSE_EDGES, type PoseColorState, type PoseSample } from '../pose/types';
import { STATE_COLORS_HEX } from '../game/colors';

export const STATE_COLORS: Record<PoseColorState, string> = STATE_COLORS_HEX;

/** Draws a mirrored camera frame + colour-coded skeletons. Shared by the PiP feed, calibration and Pose Lab. */
export function drawPoseFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: { players: number; divider: boolean; showVideo?: boolean; thick?: number },
) {
  const v = poseEngine.video;
  ctx.save();
  ctx.fillStyle = '#07080c';
  ctx.fillRect(0, 0, w, h);
  if (opts.showVideo !== false && poseEngine.hasCamera && v.readyState >= 2) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    // cover-fit the video
    const vr = v.videoWidth / v.videoHeight;
    const cr = w / h;
    let sw = v.videoWidth;
    let sh = v.videoHeight;
    let sx = 0;
    let sy = 0;
    if (vr > cr) {
      sw = sh * cr;
      sx = (v.videoWidth - sw) / 2;
    } else {
      sh = sw / cr;
      sy = (v.videoHeight - sh) / 2;
    }
    ctx.globalAlpha = 0.85;
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    // studio grid when there is no camera (synthetic / keyboard)
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    for (let x = 0; x < w; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
  }
  if (opts.divider) {
    const g = ctx.createLinearGradient(w / 2 - 6, 0, w / 2 + 6, 0);
    g.addColorStop(0, 'rgba(255,40,80,0)');
    g.addColorStop(0.5, 'rgba(255,60,110,0.95)');
    g.addColorStop(1, 'rgba(255,40,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(w / 2 - 6, 0, 12, h);
    ctx.fillStyle = '#fff';
    ctx.fillRect(w / 2 - 1, 0, 2, h);
  }
  const vidAspect = poseEngine.hasCamera && v.videoWidth ? v.videoWidth / v.videoHeight : 16 / 9;
  const map = (s: PoseSample, i: number): [number, number] => {
    // mirrored, cover-fit mapping from normalised camera coords
    const cr = w / h;
    let x = 1 - s.image[i * 4];
    let y = s.image[i * 4 + 1];
    if (vidAspect > cr) x = (x - 0.5) * (vidAspect / cr) + 0.5;
    else y = (y - 0.5) * (cr / vidAspect) + 0.5;
    return [x * w, y * h];
  };
  for (let p = 0; p < opts.players; p++) {
    const pl = poseEngine.players[p];
    const s = pl.sample;
    if (!s) continue;
    const col = STATE_COLORS[pl.recognizer.state.color];
    ctx.lineCap = 'round';
    ctx.strokeStyle = col;
    ctx.lineWidth = opts.thick ?? 3;
    ctx.shadowColor = col;
    ctx.shadowBlur = 8;
    for (const [a, b] of POSE_EDGES) {
      if (s.image[a * 4 + 3] < 0.3 || s.image[b * 4 + 3] < 0.3) continue;
      const [x1, y1] = map(s, a);
      const [x2, y2] = map(s, b);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    for (const i of [0, 15, 16, 13, 14, 11, 12]) {
      if (s.image[i * 4 + 3] < 0.3) continue;
      const [x, y] = map(s, i);
      ctx.beginPath();
      ctx.arc(x, y, i === 15 || i === 16 ? (opts.thick ?? 3) * 1.8 : (opts.thick ?? 3), 0, Math.PI * 2);
      ctx.fill();
    }
    // player tag
    const [nx, ny] = map(s, 0);
    ctx.font = `bold ${Math.round(h / 14)}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = col;
    ctx.fillText(opts.players === 2 ? `P${p + 1}` : 'YOU', nx, ny - h / 10);
  }
  ctx.restore();
}

export default function PiPFeed({ players, className = '' }: { players: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const tick = () => {
      drawPoseFrame(ctx, c.width, c.height, { players, divider: players === 2, thick: 2.5 });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [players]);
  const legend: [string, string][] = [
    ['Neutral', STATE_COLORS.neutral],
    ['Evade', STATE_COLORS.evade],
    ['Block', STATE_COLORS.block],
    ['Strike', STATE_COLORS.strike],
  ];
  return (
    <div className={`pointer-events-none overflow-hidden rounded-xl border border-white/15 bg-black/60 shadow-2xl ${className}`}>
      <canvas ref={ref} width={384} height={216} className="block h-auto w-full" />
      <div className="flex justify-between gap-1 px-2 py-1 font-cond text-[10px] uppercase tracking-wider text-white/70">
        {legend.map(([l, c]) => (
          <span key={l} className="flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: c }} />
            {l}
          </span>
        ))}
        <span className="text-white/40">
          {poseEngine.mode === 'synthetic' ? 'SIM' : poseEngine.mode === 'none' ? 'OFF' : `${Math.round(poseEngine.fps)} FPS`}
        </span>
      </div>
    </div>
  );
}
