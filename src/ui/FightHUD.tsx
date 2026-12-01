import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { useApp, useHud, type HudFighter } from '../state/store';
import { JUDGES } from '../game/judges';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Bar({ value, color, flip, height = 'h-4', ghost = true }: { value: number; color: string; flip?: boolean; height?: string; ghost?: boolean }) {
  const [lag, setLag] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setLag(value), 450);
    return () => clearTimeout(id);
  }, [value]);
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={`relative ${height} w-full overflow-hidden rounded-sm bg-black/70 ring-1 ring-white/10`}>
      {ghost && (
        <div
          className="absolute inset-y-0 bg-white/70 transition-[width] duration-500"
          style={{ width: `${Math.max(v, Math.min(100, lag))}%`, [flip ? 'right' : 'left']: 0 }}
        />
      )}
      <div
        className="absolute inset-y-0 transition-[width] duration-100"
        style={{ width: `${v}%`, [flip ? 'right' : 'left']: 0, background: `linear-gradient(180deg, ${color}, ${color}cc 60%, ${color}88)` }}
      />
      <div className="absolute inset-x-0 top-0 h-1/2 bg-white/15" />
    </div>
  );
}

function FighterPanel({ f, side }: { f: HudFighter; side: 0 | 1 }) {
  const flip = side === 1;
  const hp = f.health > 50 ? '#3ee07a' : f.health > 25 ? '#ffd23f' : '#ff3b3b';
  return (
    <div className={`flex w-[min(40vw,520px)] flex-col gap-1 ${flip ? 'items-end' : 'items-start'}`}>
      <div className={`flex w-full items-end gap-2 ${flip ? 'flex-row-reverse' : ''}`}>
        <div className="h-9 w-2 rounded-sm" style={{ background: side === 0 ? '#d8262f' : '#2f6fe0' }} />
        <div className={flip ? 'text-right' : ''}>
          <div className="font-cond text-[11px] font-bold uppercase tracking-[0.25em] text-white/60">{f.nickname}</div>
          <div className="font-display text-3xl leading-none tracking-wide text-white">{f.name}</div>
        </div>
        <div className={`ml-auto flex gap-1 ${flip ? 'ml-0 mr-auto' : ''}`}>
          {[0, 1, 2].map((k) => (
            <span key={k} className={`h-3 w-3 rotate-45 border border-white/40 ${k < f.knockdowns ? 'bg-blood' : 'bg-black/50'}`} />
          ))}
        </div>
      </div>
      <Bar value={f.health} color={hp} flip={flip} height="h-5" />
      <div className={`flex w-full gap-2 ${flip ? 'flex-row-reverse' : ''}`}>
        <div className="w-2/3">
          <Bar value={f.stamina} color="#3fb6ff" flip={flip} height="h-2" ghost={false} />
        </div>
        <div className="w-1/3">
          <Bar value={f.guard} color="#ffd23f" flip={flip} height="h-2" ghost={false} />
        </div>
      </div>
      <div className={`flex h-6 gap-2 font-cond text-xs font-bold uppercase tracking-widest ${flip ? 'flex-row-reverse' : ''}`}>
        <span className="text-white/45">{f.stance === 1 ? 'Orthodox' : 'Southpaw'}</span>
        {f.points !== null && <span className="rounded bg-sky-400 px-2 text-ink">{f.points} PTS</span>}
        {f.momentum > 0 && <span className="rounded bg-gold px-2 text-ink shadow-[0_0_16px_#f6c544]">MOMENTUM ×1.35</span>}
        {f.counter && <span className="rounded bg-emerald-400 px-2 text-ink shadow-[0_0_16px_#36e07a]">COUNTER WINDOW</span>}
      </div>
    </div>
  );
}

export default function FightHUD({ onQuit, controlsHint }: { onQuit: () => void; controlsHint?: React.ReactNode }) {
  const hud = useHud();
  const [f0, f1] = hud.fighters;
  const showBars = hud.phase !== 'intro';
  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      {/* top broadcast bar */}
      <AnimatePresence>
        {showBars && (
          <motion.div
            initial={{ y: -80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -80, opacity: 0 }}
            className="absolute inset-x-0 top-0 flex items-start justify-between gap-4 px-5 pt-4"
          >
            <FighterPanel f={f0} side={0} />
            <div className="broadcast-bar mt-1 flex min-w-[130px] flex-col items-center rounded-lg px-4 py-1.5">
              <div className="font-cond text-[11px] font-bold uppercase tracking-[0.3em] text-gold">
                Round {hud.round}/{hud.rounds}
              </div>
              <div className={`font-display text-5xl leading-none tabular-nums ${hud.clock < 10 && hud.phase === 'fighting' ? 'text-blood' : 'text-white'}`}>
                {fmt(hud.clock)}
              </div>
            </div>
            <FighterPanel f={f1} side={1} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* centre banner */}
      <AnimatePresence>
        {hud.banner && (
          <motion.div
            key={hud.banner.id}
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ type: 'spring', stiffness: 260, damping: 22 }}
            onAnimationComplete={() => {
              const id = hud.banner?.id;
              setTimeout(() => {
                if (useHud.getState().banner?.id === id) useHud.getState().set({ banner: null });
              }, 1500);
            }}
            className="absolute inset-x-0 top-[34%] flex flex-col items-center"
          >
            <div className="broadcast-bar flex flex-col items-center px-16 py-3" style={{ clipPath: 'polygon(4% 0, 100% 0, 96% 100%, 0 100%)' }}>
              <div className="font-display text-7xl leading-none tracking-wider text-stroke" style={{ color: hud.banner.color ?? '#fff' }}>
                {hud.banner.text}
              </div>
              {hud.banner.sub && <div className="mt-1 font-cond text-lg font-bold uppercase tracking-[0.3em] text-white/80">{hud.banner.sub}</div>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* combo lower third */}
      <AnimatePresence>
        {hud.combo && (
          <motion.div
            key={hud.combo.id}
            initial={{ x: hud.combo.player === 0 ? -400 : 400, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ opacity: 0 }}
            onAnimationComplete={() => {
              const id = hud.combo?.id;
              setTimeout(() => {
                if (useHud.getState().combo?.id === id) useHud.getState().set({ combo: null });
              }, 1400);
            }}
            className={`absolute bottom-[22%] ${hud.combo.player === 0 ? 'left-6' : 'right-6'}`}
          >
            <div className="flex items-stretch overflow-hidden rounded-md shadow-[0_0_40px_rgba(246,197,68,0.45)]">
              <div className="bg-gold px-3 py-2 font-display text-4xl leading-none text-ink">COMBO!</div>
              <div className="broadcast-bar px-4 py-1">
                <div className="font-display text-3xl leading-none text-white">{hud.combo.name}</div>
                <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-gold">Damage & stamina ×1.35</div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* punch callouts */}
      <AnimatePresence>
        {hud.callout && (
          <motion.div
            key={hud.callout.id}
            initial={{ scale: 1.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ opacity: 0, y: -30 }}
            onAnimationComplete={() => {
              const id = hud.callout?.id;
              setTimeout(() => {
                if (useHud.getState().callout?.id === id) useHud.getState().set({ callout: null });
              }, 650);
            }}
            className={`absolute top-[24%] ${hud.callout.player === 0 ? 'left-[18%]' : 'right-[18%]'}`}
          >
            <div className="font-display text-5xl italic tracking-wide text-stroke" style={{ color: hud.callout.color }}>
              {hud.callout.text}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* knock-down count */}
      <AnimatePresence>
        {hud.count !== null && hud.count > 0 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex flex-col items-center justify-center bg-black/25">
            <motion.div key={hud.count} initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="font-display text-[12rem] leading-none text-white text-stroke">
              {hud.count}
            </motion.div>
            {hud.downPlayer !== null && isHumanFighter(hud.downPlayer) && (
              <div className="mt-2 flex w-[420px] flex-col items-center gap-2">
                <div className="animate-pulse font-display text-4xl text-gold text-stroke">PUMP YOUR FISTS — GET UP!</div>
                <div className="font-cond text-sm uppercase tracking-widest text-white/80">Fast hand pumps (or mash punch keys) · keep your head steady</div>
                <div className="h-4 w-full overflow-hidden rounded bg-black/70 ring-1 ring-white/20">
                  <div className="h-full bg-gradient-to-r from-blood via-gold to-emerald-400" style={{ width: `${Math.round(hud.getUp * 100)}%` }} />
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* between rounds scorecard */}
      <AnimatePresence>
        {hud.scorecard && (
          <motion.div
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 60, opacity: 0 }}
            className="broadcast-bar absolute bottom-10 left-1/2 w-[560px] -translate-x-1/2 rounded-xl p-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="font-display text-3xl text-white">ROUND {hud.scorecard.round} SCORECARDS</div>
              <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-gold">10-point must</div>
            </div>
            <table className="w-full font-cond text-lg">
              <thead>
                <tr className="text-xs uppercase tracking-widest text-white/50">
                  <th className="text-left">Judge</th>
                  <th className="text-right" style={{ color: '#ff6b6b' }}>
                    {f0.name}
                  </th>
                  <th className="text-right" style={{ color: '#6ba3ff' }}>
                    {f1.name}
                  </th>
                </tr>
              </thead>
              <tbody>
                {hud.scorecard.cards.map((c, i) => (
                  <tr key={i} className="border-t border-white/10">
                    <td className="py-1 text-white/80">{JUDGES[i]?.name ?? 'Coach'}</td>
                    <td className="text-right font-bold tabular-nums text-white">{c[0]}</td>
                    <td className="text-right font-bold tabular-nums text-white">{c[1]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hud.tip && (
              <div className="mt-4 rounded-lg bg-white/5 p-3 font-sans text-sm text-white/90">
                <span className="mr-2 font-cond font-bold uppercase tracking-widest text-gold">Corner:</span>
                {hud.tip}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {controlsHint && <div className="absolute bottom-3 left-1/2 -translate-x-1/2">{controlsHint}</div>}
      <button
        onClick={onQuit}
        className="pointer-events-auto absolute bottom-4 left-4 rounded-md bg-black/50 px-3 py-1 font-cond text-xs font-bold uppercase tracking-widest text-white/70 ring-1 ring-white/15 hover:bg-black/80 hover:text-white"
      >
        Quit (Esc)
      </button>
    </div>
  );
}

/** Whether a fighter index is human — read from the current match config. */
function isHumanFighter(i: 0 | 1) {
  const m = useApp.getState().match;
  if (!m) return i === 0;
  return i === 0 || m.inputs[1] !== 'ai';
}
