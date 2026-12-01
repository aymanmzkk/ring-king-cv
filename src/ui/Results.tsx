import { motion } from 'framer-motion';
import { useEffect } from 'react';
import { audio } from '../audio/AudioEngine';
import { OPPONENTS } from '../game/roster';
import { useApp, type CompuBox } from '../state/store';
import { Btn, MenuShell } from './Menus';

function StatRow({ label, a, b, pct }: { label: string; a: number | string; b: number | string; pct?: [number, number] }) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-white/5 py-1.5">
      <div className="flex items-center justify-end gap-2">
        {pct && (
          <div className="h-2 w-40 overflow-hidden rounded bg-white/10">
            <div className="ml-auto h-full bg-corner-red" style={{ width: `${pct[0]}%` }} />
          </div>
        )}
        <span className="w-24 text-right font-cond text-xl font-bold tabular-nums text-white">{a}</span>
      </div>
      <div className="w-44 text-center font-cond text-xs font-bold uppercase tracking-[0.25em] text-gold">{label}</div>
      <div className="flex items-center gap-2">
        <span className="w-24 font-cond text-xl font-bold tabular-nums text-white">{b}</span>
        {pct && (
          <div className="h-2 w-40 overflow-hidden rounded bg-white/10">
            <div className="h-full bg-corner-blue" style={{ width: `${pct[1]}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

const pct = (x: number, y: number) => (y ? Math.round((x / y) * 100) : 0);
const ratio = (x: number, y: number) => `${x}/${y} (${pct(x, y)}%)`;
const defense = (s: CompuBox) => pct(s.blocked + s.evaded, s.incoming);

/** Post-fight: decision / stoppage, judges' scorecards round by round, CompuBox punch stats. */
export default function Results() {
  const result = useApp((s) => s.result);
  const startMatch = useApp((s) => s.startMatch);
  const go = useApp((s) => s.go);
  const profile = useApp((s) => s.profile);
  useEffect(() => {
    audio.stopCrowd();
  }, []);
  if (!result) return null;
  const [a, b] = result.stats;
  const w = result.winner;
  const nextOpp = OPPONENTS.find((o) => !profile.careerBeaten.includes(o.id));
  return (
    <MenuShell title={w === -1 ? 'DRAW' : result.names[w] === 'You' ? 'YOU WIN' : `${result.names[w].toUpperCase()} WINS`} kicker={`${result.methodText} · Round ${result.round} · ${result.time}`} wide>
      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="broadcast-bar rounded-xl p-5">
          <div className="mb-2 flex items-center justify-between">
            <div className="font-display text-3xl text-white">COMPUBOX PUNCH STATS</div>
            <div className="font-cond text-xs uppercase tracking-[0.3em] text-white/50">landed / thrown</div>
          </div>
          <div className="mb-2 grid grid-cols-[1fr_auto_1fr] gap-3 font-display text-2xl">
            <div className="text-right text-[#ff6b6b]">{result.names[0]}</div>
            <div className="w-44" />
            <div className="text-[#6ba3ff]">{result.names[1]}</div>
          </div>
          <StatRow label="Jabs" a={ratio(a.jabsLanded, a.jabsThrown)} b={ratio(b.jabsLanded, b.jabsThrown)} pct={[pct(a.jabsLanded, a.jabsThrown), pct(b.jabsLanded, b.jabsThrown)]} />
          <StatRow label="Power punches" a={ratio(a.powerLanded, a.powerThrown)} b={ratio(b.powerLanded, b.powerThrown)} pct={[pct(a.powerLanded, a.powerThrown), pct(b.powerLanded, b.powerThrown)]} />
          <StatRow
            label="Total punches"
            a={ratio(a.jabsLanded + a.powerLanded, a.jabsThrown + a.powerThrown)}
            b={ratio(b.jabsLanded + b.powerLanded, b.jabsThrown + b.powerThrown)}
            pct={[pct(a.jabsLanded + a.powerLanded, a.jabsThrown + a.powerThrown), pct(b.jabsLanded + b.powerLanded, b.jabsThrown + b.powerThrown)]}
          />
          <StatRow label="Defense efficiency" a={`${defense(a)}%`} b={`${defense(b)}%`} pct={[defense(a), defense(b)]} />
          <StatRow label="Blocked" a={a.blocked} b={b.blocked} />
          <StatRow label="Slipped / ducked" a={a.evaded} b={b.evaded} />
          <StatRow label="Counters landed" a={a.counters} b={b.counters} />
          <StatRow label="Named combos" a={a.combos} b={b.combos} />
          <StatRow label="Longest streak" a={a.maxCombo} b={b.maxCombo} />
          <StatRow label="Knock-downs scored" a={a.knockdowns} b={b.knockdowns} />
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="broadcast-bar rounded-xl p-5">
          <div className="mb-3 font-display text-3xl text-white">{result.method === 'PTS' ? 'SPARRING POINTS' : 'JUDGES’ SCORECARDS'}</div>
          <div className="mb-4 grid grid-cols-3 gap-2">
            {result.judges.map((j) => (
              <div key={j.name} className="rounded-lg bg-white/5 p-3 text-center">
                <div className="font-cond text-xs font-bold uppercase tracking-widest text-white/50">{j.name}</div>
                <div className="font-display text-4xl text-white">
                  <span className="text-[#ff6b6b]">{j.scores[0]}</span>–<span className="text-[#6ba3ff]">{j.scores[1]}</span>
                </div>
              </div>
            ))}
          </div>
          {result.roundCards.length > 0 && result.method !== 'PTS' && (
            <table className="w-full font-cond text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-widest text-white/45">
                  <th className="text-left">Round</th>
                  {result.judges.map((j) => (
                    <th key={j.name} className="text-right">
                      {j.name.replace('Judge ', '')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.roundCards.map((rc, i) => (
                  <tr key={i} className="border-t border-white/5">
                    <td className="py-1 text-white/70">R{i + 1}</td>
                    {rc.map((c, j) => (
                      <td key={j} className="text-right font-bold tabular-nums text-white">
                        {c[0]}–{c[1]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Btn primary onClick={() => startMatch({ ...result.config })}>
              Rematch
            </Btn>
            {result.config.mode === 'career' && w === 0 && nextOpp && (
              <Btn
                onClick={() =>
                  startMatch({ ...result.config, p2: nextOpp.id, tier: nextOpp.tier, rounds: [3, 4, 6, 10][OPPONENTS.indexOf(nextOpp)] ?? 3 })
                }
              >
                Next: {nextOpp.name} ▸
              </Btn>
            )}
            <Btn onClick={() => go(result.config.mode === 'sparring' ? 'gym' : 'menu')}>Menu</Btn>
          </div>
        </motion.div>
      </div>
    </MenuShell>
  );
}
