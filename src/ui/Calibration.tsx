import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { audio } from '../audio/AudioEngine';
import { poseEngine } from '../pose/PoseEngine';
import { useApp } from '../state/store';
import { drawPoseFrame } from './PiPFeed';
import { Btn } from './Menus';

/**
 * Pre-match calibration: starts the webcam + pose model, assigns player zones (2P: left/right halves with a
 * laser divider) and records each player's guard for 3 seconds (shoulder width, nose height, lead hand).
 */
export default function Calibration() {
  const { match, drill, next, settings, go } = useApp();
  const setMatch = (inputs: ['webcam' | 'keyboard' | 'gamepad', 'webcam' | 'keyboard' | 'gamepad' | 'ai']) =>
    useApp.setState({ match: match ? { ...match, inputs } : null });
  const inputs: string[] = match ? match.inputs : [settings.p1Input];
  const webcamPlayers = inputs.map((k, i) => (k === 'webcam' ? i : -1)).filter((i) => i >= 0) as (0 | 1)[];
  const numPoses = match?.mode === 'versus' && inputs[1] === 'webcam' ? 2 : 1;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState(poseEngine.status);
  const [err, setErr] = useState('');
  const [progress, setProgress] = useState<number[]>([0, 0]);
  const [tracked, setTracked] = useState<boolean[]>([false, false]);
  const [done, setDone] = useState(false);
  const started = useRef(false);

  // nothing to calibrate → straight through
  useEffect(() => {
    if (webcamPlayers.length === 0) {
      for (const p of poseEngine.players) if (!p.recognizer.calib) p.recognizer.setDefaultCalibration();
      go(next ?? 'menu');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (webcamPlayers.length === 0 || started.current) return;
    started.current = true;
    for (const p of webcamPlayers) {
      const r = poseEngine.players[p].recognizer;
      r.cfg.sensitivity = settings.sensitivity;
      r.cfg.stanceMode = settings.stance[p];
      r.calib = null;
      r.combos.reset();
    }
    if (poseEngine.mode === 'synthetic') poseEngine.setNumPoses(numPoses);
    else
      poseEngine.start({ numPoses, model: settings.model, deviceId: settings.cameraId || undefined }).then(() => {
        setStatus(poseEngine.status);
        if (poseEngine.status === 'error') setErr(poseEngine.error);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let raf = 0;
    let fired = false;
    const tick = () => {
      const c = canvas.current;
      if (c) drawPoseFrame(c.getContext('2d')!, c.width, c.height, { players: numPoses, divider: numPoses === 2, thick: 4 });
      setStatus(poseEngine.status);
      const pr = [0, 0];
      const tr = [false, false];
      for (const p of webcamPlayers) {
        const r = poseEngine.players[p].recognizer;
        tr[p] = r.state.tracked;
        if (r.calib) pr[p] = 1;
        else {
          if (r.state.tracked && !r.isCalibrating) r.beginCalibration();
          pr[p] = r.calibrationProgress;
        }
      }
      setProgress(pr);
      setTracked(tr);
      if (!fired && webcamPlayers.length && webcamPlayers.every((p) => poseEngine.players[p].recognizer.calib)) {
        fired = true;
        setDone(true);
        audio.bell(1);
        // non-webcam players get the default body model
        for (const p of poseEngine.players) if (!p.recognizer.calib) p.recognizer.setDefaultCalibration();
        setTimeout(() => go(next ?? 'menu'), 1300);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const useKeyboard = () => {
    if (match) setMatch([match.inputs[0] === 'webcam' ? 'keyboard' : match.inputs[0], match.inputs[1] === 'webcam' ? 'keyboard' : match.inputs[1]]);
    else useApp.getState().setSettings({ p1Input: 'keyboard' });
    for (const p of poseEngine.players) p.recognizer.setDefaultCalibration();
    go(next ?? 'menu');
  };
  const useSimulated = () => {
    poseEngine.startSynthetic(numPoses, true);
    for (const p of webcamPlayers) {
      poseEngine.players[p].recognizer.calib = null;
    }
    setErr('');
  };

  const stance = (p: 0 | 1) => {
    const c = poseEngine.players[p].recognizer.calib;
    return c ? (c.stance === 1 ? 'Orthodox (left lead)' : 'Southpaw (right lead)') : '—';
  };

  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-4 bg-ink px-6">
      <div className="text-center">
        <div className="font-cond text-sm font-bold uppercase tracking-[0.5em] text-gold">{drill ? 'Training gym' : 'Pre-fight'} calibration</div>
        <h1 className="font-display text-6xl leading-none text-white">{done ? 'READY TO RUMBLE' : 'RAISE YOUR GUARD'}</h1>
        <p className="mt-1 text-white/70">
          {numPoses === 2
            ? 'Player 1 on the LEFT, Player 2 on the RIGHT of the laser line. Both raise your hands to your natural guard and hold for 3 seconds.'
            : 'Stand about 2 m from the camera with your head, shoulders and hips in view. Raise your hands to your natural guard and hold for 3 seconds.'}
        </p>
      </div>
      <div className="relative w-[min(92vw,1000px)] overflow-hidden rounded-2xl ring-2 ring-white/10">
        <canvas ref={canvas} width={1280} height={720} className="block aspect-video w-full" />
        <div className="pointer-events-none absolute inset-0 flex">
          {Array.from({ length: numPoses }).map((_, z) => {
            const p = (numPoses === 2 ? z : webcamPlayers[0] ?? 0) as 0 | 1;
            const isWeb = webcamPlayers.includes(p);
            return (
              <div key={z} className="relative flex flex-1 items-end justify-center pb-6">
                {isWeb ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-black/55 px-5 py-3 backdrop-blur">
                    <div className="font-cond text-xs font-bold uppercase tracking-[0.3em]" style={{ color: p === 0 ? '#ff6b6b' : '#6ba3ff' }}>
                      {numPoses === 2 ? `Player ${p + 1}` : 'You'} · {tracked[p] ? 'tracking' : 'step into view'}
                    </div>
                    <svg width="86" height="86" viewBox="0 0 86 86">
                      <circle cx="43" cy="43" r="36" stroke="rgba(255,255,255,0.15)" strokeWidth="8" fill="none" />
                      <circle
                        cx="43"
                        cy="43"
                        r="36"
                        stroke={progress[p] >= 1 ? '#36e07a' : '#f6c544'}
                        strokeWidth="8"
                        fill="none"
                        strokeDasharray={`${progress[p] * 226} 226`}
                        transform="rotate(-90 43 43)"
                        strokeLinecap="round"
                      />
                      <text x="43" y="51" textAnchor="middle" fill="#fff" fontSize="22" fontFamily="Bebas Neue">
                        {progress[p] >= 1 ? 'OK' : `${Math.ceil(3 - progress[p] * 3)}s`}
                      </text>
                    </svg>
                    <div className="font-cond text-sm text-white/80">{stance(p)}</div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-black/55 px-5 py-3 font-cond text-sm uppercase tracking-widest text-white/70">Player {p + 1}: {inputs[p]}</div>
                )}
              </div>
            );
          })}
        </div>
        {status !== 'running' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-center">
            {status === 'error' || err ? (
              <>
                <div className="font-display text-4xl text-blood">CAMERA UNAVAILABLE</div>
                <div className="max-w-md text-white/80">{err || poseEngine.error}</div>
              </>
            ) : (
              <>
                <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }} className="h-10 w-10 rounded-full border-4 border-gold border-t-transparent" />
                <div className="font-cond uppercase tracking-[0.3em] text-white/80">Starting camera & pose model…</div>
                <div className="text-sm text-white/50">Allow camera access when the browser asks.</div>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Btn onClick={() => go('menu')}>◂ Back</Btn>
        <Btn onClick={useKeyboard}>Play with keyboard instead</Btn>
        <Btn onClick={useSimulated}>Simulated boxer (demo)</Btn>
        <div className="font-cond text-xs uppercase tracking-widest text-white/40">
          {poseEngine.mode !== 'none' && `${poseEngine.mode} · ${poseEngine.delegate || 'cpu'} · ${Math.round(poseEngine.inferMs)} ms`}
        </div>
      </div>
    </div>
  );
}
