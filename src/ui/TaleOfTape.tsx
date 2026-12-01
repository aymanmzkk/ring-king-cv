import { motion } from 'framer-motion';
import type { FighterProfile } from '../game/roster';

const rows: [string, (f: FighterProfile) => string][] = [
  ['Record', (f) => f.record],
  ['Age', (f) => `${f.age}`],
  ['Height', (f) => `${f.heightCm} cm`],
  ['Reach', (f) => `${f.reachCm} cm`],
  ['Weight', (f) => `${f.weightKg} kg`],
  ['Hometown', (f) => f.hometown],
  ['Style', (f) => f.style],
];

/** Broadcast "tale of the tape" pre-fight overlay. */
export default function TaleOfTape({ a, b, onSkip, title }: { a: FighterProfile; b: FighterProfile; onSkip: () => void; title: string }) {
  return (
    <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-end bg-gradient-to-t from-black/85 via-black/30 to-transparent pb-10">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="mb-3 font-cond text-sm font-bold uppercase tracking-[0.5em] text-gold">
        {title}
      </motion.div>
      <div className="flex w-[min(92vw,980px)] items-stretch">
        <motion.div
          initial={{ x: -300, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="flex-1 rounded-l-xl bg-gradient-to-r from-corner-red/90 to-corner-red/40 p-5 text-right"
        >
          <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/70">Red corner</div>
          <div className="font-display text-5xl leading-none text-white">{a.name}</div>
          <div className="font-cond text-xl font-bold italic text-white/90">“{a.nickname}”</div>
        </motion.div>
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5, type: 'spring' }} className="z-10 -mx-4 flex items-center">
          <div className="rounded-full bg-ink px-4 py-3 font-display text-4xl text-gold ring-4 ring-gold">VS</div>
        </motion.div>
        <motion.div
          initial={{ x: 300, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="flex-1 rounded-r-xl bg-gradient-to-l from-corner-blue/90 to-corner-blue/40 p-5"
        >
          <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/70">Blue corner</div>
          <div className="font-display text-5xl leading-none text-white">{b.name}</div>
          <div className="font-cond text-xl font-bold italic text-white/90">“{b.nickname}”</div>
        </motion.div>
      </div>
      <motion.table initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }} className="broadcast-bar mt-3 w-[min(92vw,980px)] rounded-xl font-cond text-lg">
        <tbody>
          {rows.map(([label, get], i) => (
            <motion.tr key={label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 + i * 0.12 }} className="border-b border-white/5 last:border-0">
              <td className="w-[42%] px-5 py-1.5 text-right font-bold text-white">{get(a)}</td>
              <td className="w-[16%] text-center text-xs font-bold uppercase tracking-[0.25em] text-gold">{label}</td>
              <td className="w-[42%] px-5 py-1.5 font-bold text-white">{get(b)}</td>
            </motion.tr>
          ))}
        </tbody>
      </motion.table>
      <button
        onClick={onSkip}
        className="mt-4 rounded-full bg-white/10 px-6 py-2 font-cond text-sm font-bold uppercase tracking-[0.3em] text-white ring-1 ring-white/20 hover:bg-gold hover:text-ink"
      >
        Skip intro ▸ (Enter)
      </button>
    </div>
  );
}
