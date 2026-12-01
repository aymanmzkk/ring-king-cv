import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GymSession } from '../game/gymSession';
import { DRILL_INFO, useDrillHud } from '../game/drills';
import { useApp, type Medal } from '../state/store';
import { PostFX, SceneSetup } from './SceneKit';
import PiPFeed from './PiPFeed';
import LoadingOverlay from './LoadingOverlay';
import { KeyHint } from './FightScreen';
import { Btn } from './Menus';

const MEDAL_COLORS: Record<Medal, string> = { bronze: '#cd7f32', silver: '#d8dde6', gold: '#f6c544' };

export function MedalBadge({ medal, size = 40 }: { medal: Medal | null | undefined; size?: number }) {
  if (!medal) return <div style={{ width: size, height: size }} className="rounded-full border-2 border-dashed border-white/20" />;
  return (
    <div
      className="flex items-center justify-center rounded-full font-display text-ink shadow-[0_0_20px_rgba(0,0,0,0.5)]"
      style={{ width: size, height: size, background: `radial-gradient(circle at 30% 30%, #fff, ${MEDAL_COLORS[medal]} 45%, #6b5212)`, fontSize: size * 0.42 }}
    >
      {medal[0].toUpperCase()}
    </div>
  );
}

function Runner({ session, onProgress, onReady, pulse }: { session: GymSession; onProgress: (p: number) => void; onReady: () => void; pulse: { value: number } }) {
  const { scene, camera } = useThree();
  const ok = useRef(false);
  useEffect(() => {
    let alive = true;
    session.load(scene, onProgress).then(() => {
      if (!alive) return;
      ok.current = true;
      onReady();
    });
    return () => {
      alive = false;
      ok.current = false;
      session.dispose(scene);
    };
  }, [session, scene, onProgress, onReady]);
  if (import.meta.env.DEV)
    (window as unknown as { __advance: (sec: number) => void }).__advance = (sec: number) => {
      for (let i = 0; i < Math.round(sec * 30); i++) session.update(1 / 30, camera as THREE.PerspectiveCamera);
    };
  useFrame((_, dt) => {
    if (!ok.current) return;
    session.update(Math.min(dt, 1 / 20), camera as THREE.PerspectiveCamera);
    pulse.value = 0;
  });
  return null;
}

function DrillHUD({ session, onExit }: { session: GymSession; onExit: () => void }) {
  const hud = useDrillHud();
  const info = DRILL_INFO[session.drillId];
  const left = hud.duration ? Math.max(0, hud.duration - hud.time) : hud.time;
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute left-5 top-4 flex items-start gap-4">
        <div className="broadcast-bar rounded-xl px-5 py-3">
          <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-gold">{info.sub}</div>
          <div className="font-display text-4xl leading-none text-white">{info.title}</div>
        </div>
        <div className="broadcast-bar rounded-xl px-5 py-2 text-center">
          <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/50">{hud.duration ? 'Time' : 'Elapsed'}</div>
          <div className="font-display text-5xl leading-none tabular-nums text-white">{Math.ceil(left)}</div>
        </div>
        <div className="broadcast-bar rounded-xl px-5 py-2 text-center">
          <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/50">Score</div>
          <div className="font-display text-5xl leading-none tabular-nums text-gold">{hud.score}</div>
        </div>
        {hud.streak > 1 && (
          <div className="broadcast-bar rounded-xl px-5 py-2 text-center">
            <div className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/50">Streak</div>
            <div className="font-display text-5xl leading-none tabular-nums text-emerald-400">{hud.streak}</div>
          </div>
        )}
      </div>
      {/* medal ladder */}
      <div className="broadcast-bar absolute right-5 top-4 rounded-xl px-4 py-3">
        {(['gold', 'silver', 'bronze'] as Medal[]).map((m, i) => (
          <div key={m} className={`flex items-center gap-3 font-cond text-sm font-bold uppercase tracking-widest ${hud.score >= info.medals[2 - i] ? 'text-white' : 'text-white/40'}`}>
            <MedalBadge medal={m} size={22} />
            {info.medals[2 - i]} {info.unit}
          </div>
        ))}
      </div>
      {/* rhythm beat (speed bag) */}
      {session.drillId === 'speedBag' && (
        <div className="absolute left-1/2 top-[18%] -translate-x-1/2">
          <div className="relative h-24 w-24">
            <div className="absolute inset-0 rounded-full border-4 border-white/20" />
            <div className="absolute inset-0 rounded-full border-4 border-gold" style={{ transform: `scale(${1.6 - hud.beat * 0.6})`, opacity: 1 - hud.beat }} />
            <div className="absolute inset-4 rounded-full bg-gold/80" style={{ opacity: hud.beat < 0.12 || hud.beat > 0.88 ? 1 : 0.2 }} />
          </div>
        </div>
      )}
      {/* big readout */}
      <AnimatePresence>
        {hud.big && (
          <motion.div key={hud.big + hud.score} initial={{ scale: 1.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="absolute left-1/2 top-[30%] -translate-x-1/2 font-display text-6xl text-white text-stroke">
            {hud.big}
          </motion.div>
        )}
      </AnimatePresence>
      {/* prompt */}
      <AnimatePresence>
        {hud.prompt && (
          <motion.div key={hud.prompt.id} initial={{ y: 30, opacity: 0, scale: 0.8 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="absolute inset-x-0 top-[42%] flex flex-col items-center">
            <div className="font-display text-7xl tracking-wide text-stroke" style={{ color: hud.prompt.color }}>
              {hud.prompt.text}
            </div>
            {hud.prompt.sub && <div className="font-cond text-lg font-bold uppercase tracking-[0.3em] text-white/85">{hud.prompt.sub}</div>}
          </motion.div>
        )}
      </AnimatePresence>
      {/* live stats */}
      {hud.lines.length > 0 && (
        <div className="broadcast-bar absolute bottom-24 left-5 min-w-[220px] rounded-xl px-4 py-3">
          {hud.lines.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-6 font-cond text-base">
              <span className="uppercase tracking-wider text-white/55">{k}</span>
              <b className="tabular-nums text-white">{v}</b>
            </div>
          ))}
        </div>
      )}
      {hud.tip && (
        <div className="absolute bottom-24 left-1/2 max-w-xl -translate-x-1/2 rounded-xl bg-black/65 px-5 py-3 text-center ring-1 ring-gold/40">
          <span className="mr-2 font-cond font-bold uppercase tracking-widest text-gold">Coach:</span>
          <span className="text-white">{hud.tip}</span>
        </div>
      )}
      {/* countdown */}
      <AnimatePresence>
        {hud.countdown !== null && (
          <motion.div key={hud.countdown} initial={{ scale: 2.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex items-center justify-center font-display text-[14rem] text-white text-stroke">
            {hud.countdown}
          </motion.div>
        )}
      </AnimatePresence>
      {/* intro card */}
      {session.phase === 'intro' && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/45">
          <div className="broadcast-bar max-w-xl rounded-2xl p-7 text-center">
            <div className="font-cond text-sm font-bold uppercase tracking-[0.4em] text-gold">{info.sub}</div>
            <div className="font-display text-6xl text-white">{info.title}</div>
            <p className="mt-2 text-white/80">{info.how}</p>
            {session.drillId === 'jumpRope' && session.input !== 'webcam' && <p className="mt-2 text-sm text-gold">Keyboard: press SPACE each time the rope reaches your feet.</p>}
            <div className="mt-4 flex justify-center gap-3">
              <Btn primary onClick={() => session.begin()}>
                Start ▸
              </Btn>
              <Btn onClick={onExit}>Back</Btn>
            </div>
          </div>
        </div>
      )}
      {/* results */}
      {hud.finished && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/55">
          <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="broadcast-bar w-[460px] rounded-2xl p-7 text-center">
            <div className="font-cond text-sm font-bold uppercase tracking-[0.4em] text-gold">{info.title} complete</div>
            <div className="mt-2 flex justify-center">
              <MedalBadge medal={hud.finished.medal} size={92} />
            </div>
            <div className="mt-2 font-display text-7xl text-white">{hud.finished.score}</div>
            <div className="font-cond uppercase tracking-widest text-white/60">
              {info.unit} · best {hud.finished.best} {hud.finished.newBest && <b className="text-emerald-400">· NEW HIGH SCORE!</b>}
            </div>
            {hud.finished.extra && <div className="mt-2 text-sm text-gold">{hud.finished.extra}</div>}
            <div className="mt-4 text-left">
              {hud.lines.map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-white/5 py-1 font-cond">
                  <span className="uppercase tracking-wider text-white/55">{k}</span>
                  <b className="text-white">{v}</b>
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-center gap-3">
              <Btn primary onClick={() => useApp.getState().startDrill(session.drillId)}>
                Again
              </Btn>
              <Btn onClick={onExit}>Gym</Btn>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

export default function DrillScreen() {
  const drill = useApp((s) => s.drill)!;
  const settings = useApp((s) => s.settings);
  const go = useApp((s) => s.go);
  const session = useMemo(() => new GymSession(drill, settings), [drill]); // eslint-disable-line react-hooks/exhaustive-deps
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [, force] = useState(0);
  const pulse = useMemo(() => ({ value: 0 }), []);
  const onReady = useCallback(() => setReady(true), []);
  if (import.meta.env.DEV) (window as unknown as { __gym: GymSession }).__gym = session;
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 250); // re-render intro/finished overlays
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') go('gym');
      if (e.code === 'Enter') session.begin();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener('keydown', onKey);
    };
  }, [go, session]);
  return (
    <div className="relative h-full w-full bg-ink">
      <Canvas shadows dpr={[1, settings.quality === 'high' ? 1.75 : 1.2]} gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }} camera={{ fov: 52, near: 0.05, far: 60 }}>
        <SceneSetup background="#1a140f" fog={[18, 40]} envIntensity={0.5} />
        <Runner session={session} onProgress={setProgress} onReady={onReady} pulse={pulse} />
        <PostFX pulse={pulse} quality={settings.quality} />
      </Canvas>
      {ready && <DrillHUD session={session} onExit={() => go('gym')} />}
      {ready && settings.showPiP && session.input === 'webcam' && <PiPFeed players={1} className="absolute bottom-4 right-4 w-[300px]" />}
      {ready && session.input === 'keyboard' && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
          <KeyHint inputs={['keyboard']} />
        </div>
      )}
      {!ready && <LoadingOverlay progress={progress} label="Opening the gym" />}
    </div>
  );
}
