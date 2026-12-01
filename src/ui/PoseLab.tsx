import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { poseEngine } from '../pose/PoseEngine';
import { CALIBRATION_SECONDS } from '../pose/GestureRecognizer';
import type { GestureEvent } from '../pose/types';
import type { SynthMove } from '../pose/synthetic';
import { Boxer } from '../three/boxer/Boxer';
import { BoxerAnimator } from '../three/boxer/animator';
import { PoseController } from '../game/controllers';
import { fighterById } from '../game/roster';
import { useApp } from '../state/store';
import { drawPoseFrame, STATE_COLORS } from './PiPFeed';
import { SceneSetup } from './SceneKit';
import { Btn, Segmented } from './Menus';

/**
 * Pose Lab — the PoseEngine debug visualiser. Live camera (or a scripted synthetic boxer) with the colour-coded
 * skeleton, raw kinematic readouts per hand, a checklist of the 11 boxing moves that lights up as each one
 * is detected, an event log, and a 3-D avatar mirroring the tracked body.
 */

const MOVES: { key: string; label: string; match: (e: GestureEvent) => boolean }[] = [
  { key: 'jab', label: 'Jab', match: (e) => e.type === 'strike' && e.kind === 'jab' },
  { key: 'cross', label: 'Cross', match: (e) => e.type === 'strike' && e.kind === 'cross' },
  { key: 'hook', label: 'Hook (L/R)', match: (e) => e.type === 'strike' && e.kind === 'hook' },
  { key: 'uppercut', label: 'Uppercut (L/R)', match: (e) => e.type === 'strike' && e.kind === 'uppercut' },
  { key: 'combo', label: 'Combo', match: (e) => e.type === 'combo' },
  { key: 'stance', label: 'Orthodox / Southpaw', match: (e) => e.type === 'stance' },
  { key: 'slip', label: 'Slip (L/R)', match: (e) => e.type === 'slip' },
  { key: 'weave', label: 'Bob & Weave', match: (e) => e.type === 'weave' },
  { key: 'duck', label: 'Duck', match: (e) => e.type === 'duck' },
  { key: 'block', label: 'Block / Cover', match: (e) => e.type === 'blockStart' },
  { key: 'clinch', label: 'Clinch', match: (e) => e.type === 'clinch' },
];

const SYNTH_BUTTONS: [SynthMove, string][] = [
  ['jab', 'Jab'],
  ['cross', 'Cross'],
  ['leadHook', 'Lead hook'],
  ['rearHook', 'Rear hook'],
  ['leadUppercut', 'Lead uppercut'],
  ['rearUppercut', 'Rear uppercut'],
  ['slipLeft', 'Slip L'],
  ['slipRight', 'Slip R'],
  ['duck', 'Duck'],
  ['weave', 'Bob & weave'],
  ['block', 'Block'],
  ['clinch', 'Clinch'],
];

function describe(e: GestureEvent): string {
  switch (e.type) {
    case 'strike':
      return `${e.role.toUpperCase()} ${e.kind.toUpperCase()} (#${e.num}) · power ${(e.power * 100).toFixed(0)}% · ${e.speed.toFixed(1)} m/s`;
    case 'combo':
      return `COMBO “${e.name}” [${e.seq.join('-')}] ×${e.multiplier}`;
    case 'slip':
      return `SLIP ${e.dir > 0 ? 'LEFT' : 'RIGHT'}`;
    case 'weave':
      return `BOB & WEAVE → ${e.dir > 0 ? 'left' : 'right'}`;
    case 'stance':
      return `STANCE → ${e.stance === 1 ? 'ORTHODOX' : 'SOUTHPAW'}`;
    default:
      return e.type.toUpperCase();
  }
}

/** 3-D avatar mirroring the tracked player (mirror view: the avatar faces you). */
function MirrorAvatar() {
  const look = useApp((s) => s.profile.look);
  const st = useRef<{ anim: BoxerAnimator | null; ctrl: PoseController | null }>({ anim: null, ctrl: null });
  const [root, setRoot] = useState<THREE.Object3D | null>(null);
  useEffect(() => {
    let alive = true;
    Boxer.create(fighterById(look).look).then((b) => {
      if (!alive) return;
      const anim = new BoxerAnimator(b);
      anim.opponentHead.set(0, 1.6, 1.2);
      st.current.anim = anim;
      st.current.ctrl = new PoseController(0, { anim }, { punch: (hand, kind) => anim.throwPunch(hand, kind), weave: (d) => (anim.weave = d), stance: (s) => (anim.stance = s) });
      setRoot(b.root);
    });
    return () => {
      alive = false;
      st.current.ctrl?.dispose();
    };
  }, [look]);
  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 1 / 20);
    const { anim, ctrl } = st.current;
    if (!anim || !ctrl) return;
    ctrl.update(dt);
    anim.update(dt);
    anim.boxer.update(dt);
  });
  return (
    <>
      <hemisphereLight args={['#cfd8ff', '#2a1a10', 0.9]} />
      <directionalLight position={[2, 4, 3]} intensity={2.4} castShadow />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[1.6, 48]} />
        <meshStandardMaterial color="#1a1d27" roughness={0.8} />
      </mesh>
      {root && <primitive object={root} />}
    </>
  );
}

export default function PoseLab() {
  const go = useApp((s) => s.go);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [players, setPlayers] = useState(1);
  const [, tick] = useState(0);
  const [hits, setHits] = useState<Record<string, number>>({});
  const [log, setLog] = useState<{ t: string; p: number; text: string; color: string }[]>([]);
  const start = useMemo(() => performance.now(), []);

  useEffect(() => {
    const off = poseEngine.on((p, e) => {
      setHits((h) => {
        const n = { ...h };
        for (const m of MOVES) if (m.match(e)) n[m.key] = (n[m.key] ?? 0) + 1;
        return n;
      });
      if (e.type === 'blockEnd') return;
      const color = e.type === 'strike' ? (e.power > 0.6 ? '#ff3b3b' : '#ff9a6b') : e.type === 'combo' ? '#f6c544' : e.type === 'blockStart' ? '#ffd23f' : e.type === 'stance' ? '#c9b2ff' : '#36e07a';
      setLog((l) => [{ t: ((performance.now() - start) / 1000).toFixed(2), p, text: describe(e), color }, ...l].slice(0, 14));
    });
    let raf = 0;
    let frame = 0;
    const loop = () => {
      const c = canvas.current;
      if (c) drawPoseFrame(c.getContext('2d')!, c.width, c.height, { players, divider: players === 2, thick: 4 });
      // auto-calibrate whoever is tracked
      for (let i = 0; i < players; i++) {
        const r = poseEngine.players[i].recognizer;
        if (!r.calib && r.state.tracked && !r.isCalibrating) r.beginCalibration();
      }
      if (++frame % 6 === 0) tick((x) => x + 1);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [players, start]);

  useEffect(() => () => poseEngine.stop(), []);

  const startCam = async (n: number) => {
    setPlayers(n);
    for (const p of poseEngine.players) {
      p.recognizer.calib = null;
      p.recognizer.cfg.sensitivity = settings.sensitivity;
    }
    if (poseEngine.mode === 'synthetic') poseEngine.stop();
    await poseEngine.start({ numPoses: n, model: settings.model, deviceId: settings.cameraId || undefined });
    tick((x) => x + 1);
  };
  const startSynth = (n: number) => {
    setPlayers(n);
    poseEngine.startSynthetic(n, true);
    for (const p of poseEngine.players) p.recognizer.calib = null;
  };
  const recal = () => {
    for (const p of poseEngine.players) {
      p.recognizer.calib = null;
      p.recognizer.combos.reset();
    }
    setHits({});
  };

  const P = poseEngine.players;
  return (
    <div className="relative z-10 flex h-full flex-col gap-3 bg-ink p-4 text-white">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-cond text-xs font-bold uppercase tracking-[0.4em] text-gold">PoseEngine debug visualiser</div>
          <h1 className="font-display text-5xl leading-none">POSE LAB</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Btn onClick={() => startCam(1)}>📷 Webcam 1P</Btn>
          <Btn onClick={() => startCam(2)}>📷 Webcam 2P</Btn>
          <Btn onClick={() => startSynth(1)}>🤖 Simulated boxer</Btn>
          <Btn onClick={() => startSynth(2)}>🤖 Simulated 2P</Btn>
          <Btn onClick={recal}>Recalibrate</Btn>
          <Btn onClick={() => go('menu')}>◂ Menu</Btn>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)] gap-3">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="relative overflow-hidden rounded-xl ring-1 ring-white/10">
            <canvas ref={canvas} width={1280} height={720} className="block aspect-video w-full" />
            <div className="absolute left-3 top-3 rounded-md bg-black/60 px-3 py-1 font-cond text-xs uppercase tracking-widest text-white/80">
              {poseEngine.status} · {poseEngine.mode} {poseEngine.delegate && `· ${poseEngine.delegate}`} · {Math.round(poseEngine.fps)} fps · infer {poseEngine.inferMs.toFixed(1)} ms
            </div>
            {poseEngine.error && <div className="absolute inset-x-0 bottom-0 bg-blood/80 px-3 py-2 text-sm">{poseEngine.error}</div>}
            {poseEngine.mode === 'none' && (
              <div className="absolute inset-0 flex items-center justify-center text-center text-white/70">
                Start the webcam or the simulated boxer to see the skeleton and live move detection.
              </div>
            )}
          </div>
          {/* per-player kinematics */}
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${players}, minmax(0,1fr))` }}>
            {Array.from({ length: players }, (_, i) => {
              const r = P[i].recognizer;
              const s = r.state;
              const c = r.calib;
              return (
                <div key={i} className="rounded-xl bg-panel p-3 ring-1 ring-white/10">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="font-display text-2xl">{players === 2 ? `PLAYER ${i + 1}` : 'PLAYER'}</div>
                    <div className="flex items-center gap-2 font-cond text-xs uppercase tracking-widest">
                      <i className="inline-block h-3 w-3 rounded-full" style={{ background: STATE_COLORS[s.color] }} />
                      {s.color} · {s.tracked ? 'tracked' : 'lost'}
                    </div>
                  </div>
                  {!c ? (
                    <div className="font-cond text-sm text-gold">
                      {r.isCalibrating ? `Calibrating guard… ${Math.round(r.calibrationProgress * CALIBRATION_SECONDS * 10) / 10}/${CALIBRATION_SECONDS}s (hold hands up)` : 'Waiting for a tracked body…'}
                    </div>
                  ) : (
                    <table className="w-full font-mono text-[11px] text-white/80">
                      <tbody>
                        <tr>
                          <td className="text-white/45">stance</td>
                          <td>{s.stance === 1 ? 'orthodox (L lead)' : 'southpaw (R lead)'}</td>
                          <td className="text-white/45">shoulder W</td>
                          <td>{c.shoulderWidth.toFixed(2)} m</td>
                        </tr>
                        {[0, 1].map((h) => (
                          <tr key={h}>
                            <td className="text-white/45">{h === 0 ? 'L wrist' : 'R wrist'}</td>
                            <td>
                              {s.wristSpeed[h].toFixed(2)} m/s · {s.elbowAngle[h].toFixed(0)}°
                            </td>
                            <td className="text-white/45">rel</td>
                            <td>
                              {s.wristRel[h].x.toFixed(2)}, {s.wristRel[h].y.toFixed(2)}, {s.wristRel[h].z.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                        <tr>
                          <td className="text-white/45">slip</td>
                          <td>
                            {s.slip.toFixed(2)} {s.slipping ? (s.slipping > 0 ? '◀ LEFT' : 'RIGHT ▶') : ''}
                          </td>
                          <td className="text-white/45">duck</td>
                          <td>
                            {s.duck.toFixed(2)} {s.ducking ? 'DUCKING' : ''}
                          </td>
                        </tr>
                        <tr>
                          <td className="text-white/45">block</td>
                          <td>{s.block ? 'COVER UP' : '—'}</td>
                          <td className="text-white/45">clinch</td>
                          <td>{s.clinch ? 'CLINCHING' : '—'}</td>
                        </tr>
                        <tr>
                          <td className="text-white/45">lean</td>
                          <td>{s.lean.toFixed(2)}</td>
                          <td className="text-white/45">pump</td>
                          <td>{s.pump.toFixed(2)}</td>
                        </tr>
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
          {poseEngine.mode === 'synthetic' && (
            <div className="flex flex-wrap gap-1.5">
              <span className="self-center font-cond text-xs uppercase tracking-widest text-white/50">Simulate:</span>
              {SYNTH_BUTTONS.map(([m, l]) => (
                <button key={m} onClick={() => poseEngine.queueSynthetic(0, m, 'guard')} className="rounded bg-white/10 px-2.5 py-1 font-cond text-sm uppercase hover:bg-gold hover:text-ink">
                  {l}
                </button>
              ))}
              <button onClick={() => poseEngine.queueSynthetic(0, 'jab', 'cross', 'leadHook', 'guard')} className="rounded bg-white/10 px-2.5 py-1 font-cond text-sm uppercase hover:bg-gold hover:text-ink">
                1-2-3
              </button>
              <button
                onClick={() => {
                  const st = P[0].recognizer.state.stance === 1 ? -1 : 1;
                  poseEngine.setSyntheticStance(0, st);
                  poseEngine.queueSynthetic(0, 'switchStance');
                }}
                className="rounded bg-white/10 px-2.5 py-1 font-cond text-sm uppercase hover:bg-gold hover:text-ink"
              >
                Switch stance
              </button>
              <button onClick={() => (poseEngine.syntheticAuto = !poseEngine.syntheticAuto)} className="rounded bg-white/10 px-2.5 py-1 font-cond text-sm uppercase hover:bg-gold hover:text-ink">
                Auto: {poseEngine.syntheticAuto ? 'on' : 'off'}
              </button>
            </div>
          )}
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          <div className="rounded-xl bg-panel p-3 ring-1 ring-white/10">
            <div className="mb-1 font-display text-2xl">MOVE CHECKLIST</div>
            <div className="grid grid-cols-2 gap-1.5">
              {MOVES.map((m) => (
                <div key={m.key} className={`flex items-center justify-between rounded-md px-2 py-1 font-cond text-sm font-bold uppercase ${hits[m.key] ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50' : 'bg-white/5 text-white/45'}`}>
                  <span>{hits[m.key] ? '✓' : '○'} {m.label}</span>
                  <span className="tabular-nums">{hits[m.key] ?? 0}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="h-[220px] overflow-hidden rounded-xl ring-1 ring-white/10">
            <Canvas shadows camera={{ fov: 35, position: [0, 1.45, 3.6] }} onCreated={({ camera }) => camera.lookAt(0, 1.1, 0)}>
              <SceneSetup background="#0d1018" fog={[8, 20]} envIntensity={0.6} />
              <MirrorAvatar />
            </Canvas>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-xl bg-panel p-3 ring-1 ring-white/10">
            <div className="mb-1 font-display text-2xl">EVENT LOG</div>
            <div className="flex flex-col gap-0.5 font-mono text-[11px]">
              {log.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <span className="text-white/35">{l.t}s</span>
                  {players === 2 && <span className="text-white/50">P{l.p + 1}</span>}
                  <span style={{ color: l.color }}>{l.text}</span>
                </div>
              ))}
            </div>
          </div>
          <Segmented
            label="Sensitivity"
            value={settings.sensitivity}
            onChange={(v) => {
              setSettings({ sensitivity: v });
              poseEngine.configure({ sensitivity: v });
            }}
            options={[0.75, 1, 1.25, 1.5].map((v) => ({ v, label: `${v}×` }))}
          />
        </div>
      </div>
    </div>
  );
}
