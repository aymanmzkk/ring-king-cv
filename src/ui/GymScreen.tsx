import { motion } from 'framer-motion';
import { DRILL_INFO } from '../game/drills';
import { useApp, type DrillId, type InputKind } from '../state/store';
import { Btn, MenuShell, Segmented } from './Menus';
import { MedalBadge } from './DrillScreen';

const ORDER: DrillId[] = ['heavyBag', 'speedBag', 'doubleEnd', 'mitts', 'jumpRope', 'shadow', 'sparring'];

/** Training gym hub: 7 drills with medals and high scores. */
export default function GymScreen() {
  const profile = useApp((s) => s.profile);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const startDrill = useApp((s) => s.startDrill);
  const startMatch = useApp((s) => s.startMatch);
  const start = (d: DrillId) => {
    if (d === 'sparring')
      startMatch({ mode: 'sparring', p1: profile.look, p2: 'rosa', tier: 2, rounds: 3, roundSeconds: 60, inputs: [settings.p1Input, 'ai'] });
    else startDrill(d);
  };
  return (
    <MenuShell title="TRAINING GYM" kicker={`King's Boxing Club · stamina conditioning +${(profile.staminaBonus * 100).toFixed(1)}%`} wide>
      <div className="grid max-w-[1200px] grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ORDER.map((d, i) => {
          const info = DRILL_INFO[d];
          return (
            <motion.button
              key={d}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              onClick={() => start(d)}
              className="group relative flex flex-col rounded-xl bg-panel/80 p-4 text-left ring-1 ring-white/10 backdrop-blur transition hover:-translate-y-1 hover:bg-white/10 hover:ring-gold/50"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-gold">
                    {i + 1} · {info.sub}
                  </div>
                  <div className="font-display text-4xl leading-none text-white">{info.title}</div>
                </div>
                <MedalBadge medal={profile.medals[d]} size={44} />
              </div>
              <p className="mt-2 text-sm text-white/65">{info.how}</p>
              <div className="mt-auto flex items-center justify-between pt-3 font-cond text-sm font-bold uppercase tracking-widest">
                <span className="text-white/45">
                  Best: <b className="text-white">{profile.highScores[d] ?? '—'}</b> {info.unit}
                </span>
                <span className="text-white/30 transition group-hover:text-gold">Train ▸</span>
              </div>
            </motion.button>
          );
        })}
      </div>
      <div className="mt-5 flex flex-wrap items-end gap-6">
        <Segmented<InputKind>
          label="Controls"
          value={settings.p1Input}
          onChange={(v) => setSettings({ p1Input: v })}
          options={[
            { v: 'webcam', label: '📷 Webcam' },
            { v: 'keyboard', label: '⌨ Keyboard' },
            { v: 'gamepad', label: '🎮 Gamepad' },
          ]}
        />
        <Btn onClick={() => useApp.getState().go('poselab')}>Open Pose Lab</Btn>
      </div>
    </MenuShell>
  );
}
