import { motion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { audio } from '../audio/AudioEngine';
import { OPPONENTS, PLAYER_LOOKS, type FighterProfile, type Tier } from '../game/roster';
import { useApp, type InputKind } from '../state/store';

// ------------------------------------------------------------------ building blocks
export function MenuShell({ title, kicker, children, back = 'menu', wide }: { title: string; kicker?: string; children: ReactNode; back?: 'menu' | 'title' | null; wide?: boolean }) {
  const go = useApp((s) => s.go);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && back) go(back);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back, go]);
  return (
    <div className="relative z-10 flex h-full flex-col px-[5vw] py-[4vh]">
      <div className="flex items-end justify-between">
        <div>
          {kicker && <div className="font-cond text-sm font-bold uppercase tracking-[0.45em] text-gold">{kicker}</div>}
          <h1 className="font-display text-7xl leading-[0.9] tracking-wide text-white">{title}</h1>
        </div>
        {back && (
          <button onClick={() => go(back)} className="rounded-full bg-white/10 px-5 py-2 font-cond text-sm font-bold uppercase tracking-[0.3em] text-white/80 ring-1 ring-white/15 hover:bg-white/20">
            ◂ Back (Esc)
          </button>
        )}
      </div>
      <div className={`mt-6 min-h-0 flex-1 overflow-y-auto pr-2 ${wide ? '' : 'max-w-[1100px]'}`}>{children}</div>
    </div>
  );
}

export function Btn({ children, onClick, primary, disabled, className = '' }: { children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button
      disabled={disabled}
      onClick={() => {
        audio.unlock();
        audio.play('soft_medium_0', { vol: 0.25, rate: 1.4 });
        onClick?.();
      }}
      className={`rounded-lg px-6 py-3 font-cond text-lg font-extrabold uppercase tracking-[0.2em] transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${
        primary ? 'bg-gold text-ink shadow-[0_8px_30px_rgba(246,197,68,0.35)] hover:bg-[#ffd866]' : 'bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/50">{label}</div>}
      <div className="inline-flex flex-wrap gap-1 rounded-lg bg-black/40 p-1 ring-1 ring-white/10">
        {options.map((o) => (
          <button
            key={String(o.v)}
            onClick={() => onChange(o.v)}
            className={`rounded-md px-3 py-1.5 font-cond text-sm font-bold uppercase tracking-wider transition ${value === o.v ? 'bg-gold text-ink' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const TIER_NAMES: Record<Tier, string> = { 1: 'Amateur', 2: 'Contender', 3: 'Champion', 4: 'Mandatory Challenger' };
const TIER_SUB: Record<Tier, string> = { 1: 'Sparring partner', 2: 'Club fighter', 3: 'Title holder', 4: 'Undisputed boss' };

function FighterCard({ f, locked, beaten, selected, onClick, idx }: { f: FighterProfile; locked?: boolean; beaten?: boolean; selected?: boolean; onClick?: () => void; idx?: number }) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: (idx ?? 0) * 0.06 }}
      onClick={locked ? undefined : onClick}
      className={`group relative overflow-hidden rounded-xl p-4 text-left ring-1 transition ${
        selected ? 'bg-white/15 ring-gold' : 'bg-panel/80 ring-white/10 hover:bg-white/10'
      } ${locked ? 'cursor-not-allowed opacity-45' : ''}`}
    >
      <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: f.color }} />
      <div className="flex items-start justify-between gap-2 pl-2">
        <div>
          <div className="font-cond text-[11px] font-bold uppercase tracking-[0.3em]" style={{ color: f.color }}>
            Tier {f.tier} · {TIER_NAMES[f.tier]}
          </div>
          <div className="font-display text-4xl leading-none text-white">{f.name}</div>
          <div className="font-cond text-lg font-bold italic text-white/70">“{f.nickname}”</div>
        </div>
        <div className="text-right font-cond text-sm text-white/60">
          <div className="font-bold text-white">{f.record}</div>
          <div>{f.hometown}</div>
        </div>
      </div>
      <p className="mt-2 pl-2 text-sm text-white/70">{f.bio}</p>
      <div className="mt-2 pl-2 font-cond text-xs font-bold uppercase tracking-widest text-white/45">{f.style}</div>
      {beaten && <div className="absolute right-3 top-3 rotate-12 rounded bg-emerald-400 px-2 py-0.5 font-display text-xl text-ink">BEATEN</div>}
      {locked && <div className="absolute inset-0 flex items-center justify-center font-display text-3xl text-white/80">🔒 LOCKED</div>}
    </motion.button>
  );
}

// ------------------------------------------------------------------ screens
export function TitleScreen() {
  const go = useApp((s) => s.go);
  useEffect(() => {
    const onKey = () => {
      audio.unlock();
      go('menu');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);
  return (
    <div
      className="relative z-10 flex h-full cursor-pointer flex-col justify-center px-[7vw]"
      onClick={() => {
        audio.unlock();
        audio.bell(1);
        go('menu');
      }}
    >
      <motion.div initial={{ opacity: 0, x: -40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8 }}>
        <div className="font-cond text-lg font-bold uppercase tracking-[0.6em] text-white/60">Webcam motion-capture boxing</div>
        <div className="font-display text-[11rem] leading-[0.8] tracking-wide gold-text drop-shadow-[0_10px_40px_rgba(246,197,68,0.35)]">RING KING</div>
        <div className="flex items-center gap-4">
          <div className="font-display text-7xl leading-none text-blood">CV</div>
          <div className="max-w-md font-sans text-white/70">Throw real jabs, hooks and uppercuts. Slip, weave and block with your whole body. Your webcam is the controller.</div>
        </div>
      </motion.div>
      <motion.div animate={{ opacity: [0.35, 1, 0.35] }} transition={{ repeat: Infinity, duration: 2 }} className="mt-14 font-cond text-2xl font-bold uppercase tracking-[0.5em] text-white">
        Press any key / click to start
      </motion.div>
      <div className="absolute bottom-6 left-[7vw] font-cond text-xs uppercase tracking-widest text-white/35">
        Characters & animation: Quaternius (CC0) · Audio: Kenney (CC0) · Pose: Google MediaPipe
      </div>
    </div>
  );
}

const MENU: { id: 'career' | 'exhibition' | 'versus' | 'gym' | 'poselab' | 'settings'; title: string; sub: string; color: string }[] = [
  { id: 'career', title: 'Championship Career', sub: 'Climb four opponents to the undisputed title', color: '#f6c544' },
  { id: 'exhibition', title: 'Exhibition', sub: 'Pick any opponent, tier and round count', color: '#e8323c' },
  { id: 'versus', title: '2-Player Duel', sub: 'Split-screen webcam duel on one PC', color: '#3f7fe0' },
  { id: 'gym', title: 'Training Gym', sub: '7 drills · medals · high scores', color: '#36e07a' },
  { id: 'poselab', title: 'Pose Lab', sub: 'Live skeleton & move detector debug view', color: '#c9b2ff' },
  { id: 'settings', title: 'Settings', sub: 'Camera, controls, stance, audio, graphics', color: '#8a94a8' },
];

export function MainMenu() {
  const go = useApp((s) => s.go);
  const profile = useApp((s) => s.profile);
  return (
    <MenuShell title="MAIN EVENT" kicker={`Record ${profile.record.w}-${profile.record.l}-${profile.record.d} · ${profile.record.ko} KO`} back="title">
      <div className="grid max-w-[560px] gap-3">
        {MENU.map((m, i) => (
          <motion.button
            key={m.id}
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.05 }}
            onClick={() => {
              audio.unlock();
              audio.play('soft_medium_1', { vol: 0.3, rate: 1.3 });
              go(m.id);
            }}
            className="group flex items-center gap-4 rounded-xl bg-panel/70 p-4 text-left ring-1 ring-white/10 backdrop-blur transition hover:translate-x-2 hover:bg-white/10"
          >
            <div className="h-12 w-1.5 rounded" style={{ background: m.color }} />
            <div>
              <div className="font-display text-4xl leading-none text-white">{m.title}</div>
              <div className="font-cond text-sm font-bold uppercase tracking-wider text-white/55">{m.sub}</div>
            </div>
            <div className="ml-auto font-display text-3xl text-white/20 transition group-hover:text-gold">▸</div>
          </motion.button>
        ))}
      </div>
    </MenuShell>
  );
}

function InputPicker({ value, onChange, label }: { value: InputKind; onChange: (v: InputKind) => void; label: string }) {
  return (
    <Segmented
      label={label}
      value={value}
      onChange={onChange}
      options={[
        { v: 'webcam', label: '📷 Webcam' },
        { v: 'keyboard', label: '⌨ Keyboard' },
        { v: 'gamepad', label: '🎮 Gamepad' },
      ]}
    />
  );
}

function LookPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Segmented label="Your fighter" value={value} onChange={onChange} options={PLAYER_LOOKS.slice(0, 2).map((p) => ({ v: p.id, label: p.nickname }))} />;
}

export function CareerScreen() {
  const profile = useApp((s) => s.profile);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const setProfile = useApp((s) => s.setProfile);
  const startMatch = useApp((s) => s.startMatch);
  const nextIdx = OPPONENTS.findIndex((o) => !profile.careerBeaten.includes(o.id));
  const [sel, setSel] = useState(Math.max(0, nextIdx));
  const champion = nextIdx === -1;
  const opp = OPPONENTS[sel];
  const rounds = [3, 4, 6, 10][sel] ?? 3;
  return (
    <MenuShell title="CAREER" kicker={champion ? '👑 Undisputed champion — defend your belts' : `Next: ${OPPONENTS[nextIdx].name}`}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {OPPONENTS.map((o, i) => (
          <FighterCard key={o.id} idx={i} f={o} locked={!champion && i > nextIdx} beaten={profile.careerBeaten.includes(o.id)} selected={sel === i} onClick={() => setSel(i)} />
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-end gap-6">
        <LookPicker value={profile.look} onChange={(v) => setProfile({ look: v })} />
        <InputPicker label="Your controls" value={settings.p1Input} onChange={(v) => setSettings({ p1Input: v })} />
        <div className="font-cond text-white/70">
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-white/50">Bout</div>
          <div className="text-lg font-bold">
            {rounds} rounds · {settings.roundSeconds}s · {TIER_NAMES[opp.tier]}
          </div>
        </div>
        <Btn
          primary
          onClick={() =>
            startMatch({ mode: 'career', p1: profile.look, p2: opp.id, tier: opp.tier, rounds, roundSeconds: settings.roundSeconds, inputs: [settings.p1Input, 'ai'] })
          }
        >
          Fight {opp.name.split(' ')[0]} ▸
        </Btn>
      </div>
    </MenuShell>
  );
}

export function ExhibitionScreen() {
  const profile = useApp((s) => s.profile);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const setProfile = useApp((s) => s.setProfile);
  const startMatch = useApp((s) => s.startMatch);
  const [opp, setOpp] = useState('rosa');
  const [tier, setTier] = useState<Tier>(2);
  return (
    <MenuShell title="EXHIBITION" kicker="Any opponent · any rules">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {OPPONENTS.map((o, i) => (
          <FighterCard
            key={o.id}
            idx={i}
            f={o}
            selected={opp === o.id}
            onClick={() => {
              setOpp(o.id);
              setTier(o.tier);
            }}
          />
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-end gap-6">
        <Segmented<Tier>
          label="AI difficulty"
          value={tier}
          onChange={setTier}
          options={([1, 2, 3, 4] as Tier[]).map((t) => ({ v: t, label: `${TIER_NAMES[t]}` }))}
        />
        <Segmented label="Rounds" value={settings.rounds} onChange={(v) => setSettings({ rounds: v })} options={[3, 6, 10, 12].map((r) => ({ v: r, label: `${r}` }))} />
        <Segmented
          label="Round length"
          value={settings.roundSeconds}
          onChange={(v) => setSettings({ roundSeconds: v })}
          options={[
            { v: 60, label: '60 s' },
            { v: 180, label: '180 s' },
          ]}
        />
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-6">
        <LookPicker value={profile.look} onChange={(v) => setProfile({ look: v })} />
        <InputPicker label="Your controls" value={settings.p1Input} onChange={(v) => setSettings({ p1Input: v })} />
        <div className="text-sm text-white/50">{TIER_SUB[tier]}</div>
        <Btn primary onClick={() => startMatch({ mode: 'exhibition', p1: profile.look, p2: opp, tier, rounds: settings.rounds, roundSeconds: settings.roundSeconds, inputs: [settings.p1Input, 'ai'] })}>
          Start bout ▸
        </Btn>
      </div>
    </MenuShell>
  );
}

export function VersusScreen() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const startMatch = useApp((s) => s.startMatch);
  const [p1, setP1] = useState('p-kid');
  const [p2, setP2] = useState('p-blue');
  const choices = [...PLAYER_LOOKS, ...OPPONENTS];
  const pick = (v: string, set: (s: string) => void, label: string) => (
    <Segmented label={label} value={v} onChange={set} options={choices.map((c) => ({ v: c.id, label: c.nickname }))} />
  );
  return (
    <MenuShell title="2-PLAYER DUEL" kicker="One PC · one camera · two fighters">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl bg-corner-red/15 p-4 ring-1 ring-corner-red/40">
          <div className="font-display text-4xl text-white">PLAYER 1 · RED</div>
          <p className="mb-3 text-sm text-white/70">Stand on the LEFT half of the camera picture.</p>
          {pick(p1, setP1, 'Fighter')}
          <div className="mt-3">
            <InputPicker label="Controls" value={settings.p1Input} onChange={(v) => setSettings({ p1Input: v })} />
          </div>
        </div>
        <div className="rounded-xl bg-corner-blue/15 p-4 ring-1 ring-corner-blue/40">
          <div className="font-display text-4xl text-white">PLAYER 2 · BLUE</div>
          <p className="mb-3 text-sm text-white/70">Stand on the RIGHT half. Tight room? Use the keyboard or a gamepad.</p>
          {pick(p2, setP2, 'Fighter')}
          <div className="mt-3">
            <InputPicker label="Controls" value={settings.p2Input} onChange={(v) => setSettings({ p2Input: v })} />
          </div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-end gap-6">
        <Segmented label="Rounds" value={settings.rounds} onChange={(v) => setSettings({ rounds: v })} options={[3, 6, 10, 12].map((r) => ({ v: r, label: `${r}` }))} />
        <Segmented
          label="Round length"
          value={settings.roundSeconds}
          onChange={(v) => setSettings({ roundSeconds: v })}
          options={[
            { v: 60, label: '60 s' },
            { v: 180, label: '180 s' },
          ]}
        />
        <Btn
          primary
          onClick={() =>
            startMatch({ mode: 'versus', p1, p2, tier: 2, rounds: settings.rounds, roundSeconds: settings.roundSeconds, inputs: [settings.p1Input, settings.p2Input] })
          }
        >
          Touch gloves ▸
        </Btn>
      </div>
      <p className="mt-4 max-w-3xl text-sm text-white/55">
        Poses are assigned by the centre of each torso, never by the hands, so a long punch across the laser divider can’t steal the other player’s skeleton. The camera
        switches to the ringside TV angle so both fighters are seen in profile.
      </p>
    </MenuShell>
  );
}
