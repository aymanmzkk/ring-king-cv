import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { FightSession } from '../game/session';
import { KEY_LABELS, KEYS_P1, KEYS_P2 } from '../game/controllers';
import { useApp, useHud } from '../state/store';
import { PostFX, SceneSetup } from './SceneKit';
import FightHUD from './FightHUD';
import PiPFeed from './PiPFeed';
import TaleOfTape from './TaleOfTape';
import LoadingOverlay from './LoadingOverlay';

function Runner({ session, onProgress, onReady, pulse }: { session: FightSession; onProgress: (p: number) => void; onReady: () => void; pulse: { value: number } }) {
  const { gl, scene, camera } = useThree();
  const started = useRef(false);
  useEffect(() => {
    let alive = true;
    session.load(gl, scene, onProgress).then(() => {
      if (!alive) return;
      started.current = true;
      session.start();
      onReady();
    });
    return () => {
      alive = false;
      started.current = false;
      session.dispose(scene);
    };
  }, [session, gl, scene, onProgress, onReady]);
  if (import.meta.env.DEV)
    (window as unknown as { __advance: (sec: number) => void }).__advance = (sec: number) => {
      for (let i = 0; i < Math.round(sec * 30); i++) session.update(1 / 30, camera as THREE.PerspectiveCamera);
    };
  useFrame((_, dt) => {
    if (!started.current) return;
    session.update(Math.min(dt, 1 / 20), camera as THREE.PerspectiveCamera);
    pulse.value = session.director.traumaLevel;
  });
  return null;
}

export function KeyHint({ inputs }: { inputs: string[] }) {
  const maps = inputs.map((k, i) => (k === 'keyboard' ? KEY_LABELS(i === 0 ? KEYS_P1 : KEYS_P2) : null));
  if (!maps.some(Boolean)) return null;
  const pretty = (c: string) =>
    c
      .replace(/^Key/, '')
      .replace(/Key/g, '')
      .replace(/Arrow(\w+)/g, (_m, d: string) => ({ Up: '↑', Down: '↓', Left: '←', Right: '→' })[d] ?? d)
      .replace(/Numpad/g, 'Num')
      .replace('Period', '.')
      .replace('Comma', ',')
      .replace('Slash', '/');
  return (
    <div className="flex gap-4">
      {maps.map(
        (m, i) =>
          m && (
            <div key={i} className="flex max-w-[640px] flex-wrap gap-x-3 gap-y-0.5 rounded-lg bg-black/55 px-3 py-1.5 font-cond text-[11px] uppercase tracking-wider text-white/70 ring-1 ring-white/10">
              <b className="text-gold">P{i + 1}</b>
              {Object.entries(m).map(([k, v]) => (
                <span key={k}>
                  <b className="text-white">{pretty(v)}</b> {k}
                </span>
              ))}
            </div>
          ),
      )}
    </div>
  );
}

export default function FightScreen() {
  const match = useApp((s) => s.match)!;
  const settings = useApp((s) => s.settings);
  const go = useApp((s) => s.go);
  const phase = useHud((s) => s.phase);
  const session = useMemo(() => new FightSession(match, settings), [match]); // eslint-disable-line react-hooks/exhaustive-deps
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const pulse = useMemo(() => ({ value: 0 }), []);
  if (import.meta.env.DEV) (window as unknown as { __session: FightSession }).__session = session;
  const onReady = useCallback(() => setReady(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') go('menu');
      if (e.code === 'Enter' && session.fight?.phase === 'intro') session.skipIntro();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, session]);
  const p1 = session.profiles?.[0];
  const p2 = session.profiles?.[1];
  const title =
    match.mode === 'career' ? 'Championship Career' : match.mode === 'versus' ? 'Local 2-Player Duel' : match.mode === 'sparring' ? 'Controlled Sparring' : 'Exhibition Bout';
  return (
    <div className="relative h-full w-full bg-ink">
      <Canvas
        shadows
        dpr={[1, settings.quality === 'high' ? 1.75 : 1.2]}
        gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
        camera={{ fov: 50, near: 0.05, far: 160, position: [7, 4, 7] }}
      >
        <SceneSetup />
        <Runner session={session} onProgress={setProgress} onReady={onReady} pulse={pulse} />
        <PostFX pulse={pulse} quality={settings.quality} />
      </Canvas>
      {ready && <FightHUD onQuit={() => go('menu')} controlsHint={<KeyHint inputs={match.inputs} />} />}
      {ready && settings.showPiP && match.inputs.includes('webcam') && (
        <PiPFeed players={match.mode === 'versus' && match.inputs[1] === 'webcam' ? 2 : 1} className="absolute bottom-4 right-4 w-[300px]" />
      )}
      {ready && phase === 'intro' && p1 && p2 && <TaleOfTape a={p1} b={p2} title={title} onSkip={() => session.skipIntro()} />}
      {!ready && <LoadingOverlay progress={progress} label="Building the arena" />}
    </div>
  );
}
