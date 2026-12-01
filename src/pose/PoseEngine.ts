import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { GestureRecognizer, type RecognizerConfig } from './GestureRecognizer';
import { PoseSmoother } from './smoother';
import { applyMove, makeBody, MOVE_DURATION, synthSample, type SynthBody, type SynthMove } from './synthetic';
import { LM, type GestureEvent, type PoseSample } from './types';

/**
 * PoseEngine — camera capture, MediaPipe inference (worker first, main-thread fallback), player assignment,
 * smoothing and gesture recognition. Everything lives in mutable objects read directly by the render loops;
 * React is never re-rendered by tracking data.
 *
 * Two-player mode splits the (mirrored) frame down the middle: Player 1 = left half, Player 2 = right half.
 * A pose is assigned to a zone by the centre of its TORSO (shoulders + hips), never by the wrists, so a long
 * extended punch can never steal the other player's landmarks.
 */

export type EngineStatus = 'idle' | 'starting' | 'running' | 'error';
export type ModelQuality = 'lite' | 'full';

export interface TrackedPlayer {
  index: 0 | 1;
  recognizer: GestureRecognizer;
  smoother: PoseSmoother;
  sample: PoseSample | null; // last smoothed sample
  lastSeen: number;
  torsoX: number; // mirrored display x of the torso centre
}

type Listener = (player: 0 | 1, ev: GestureEvent) => void;

const BASE = import.meta.env.BASE_URL;
const abs = (p: string) => new URL(`${BASE}${p}`, location.href).href;

export class PoseEngine {
  status: EngineStatus = 'idle';
  error = '';
  mode: 'worker' | 'main' | 'synthetic' | 'none' = 'none';
  delegate = '';
  numPoses = 1;
  readonly video: HTMLVideoElement;
  readonly players: [TrackedPlayer, TrackedPlayer];
  fps = 0;
  inferMs = 0;
  aspect = 9 / 16;
  /** Raw (unsmoothed, unassigned) poses of the last frame, for the debug overlay. */
  rawPoses: PoseSample[] = [];

  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private main: PoseLandmarker | null = null;
  private busy = false;
  private listeners = new Set<Listener>();
  private running = false;
  private frameCount = 0;
  private fpsT = 0;
  private lastVideoTime = -1;
  private synthTimer = 0;
  private synth: { bodies: SynthBody[]; queue: SynthMove[][]; cur: (SynthMove | null)[]; t0: number[]; auto: boolean } | null = null;

  constructor() {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.autoplay = true;
    const mk = (i: 0 | 1): TrackedPlayer => ({
      index: i,
      recognizer: new GestureRecognizer(),
      smoother: new PoseSmoother(),
      sample: null,
      lastSeen: 0,
      torsoX: i === 0 ? 0.3 : 0.7,
    });
    this.players = [mk(0), mk(1)];
  }

  on(cb: Listener) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  configure(cfg: Partial<RecognizerConfig>, player?: 0 | 1) {
    for (const p of this.players) if (player === undefined || p.index === player) Object.assign(p.recognizer.cfg, cfg);
  }

  async listCameras(): Promise<MediaDeviceInfo[]> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'videoinput');
    } catch {
      return [];
    }
  }

  get hasCamera() {
    return !!this.stream;
  }

  async start(opts: { numPoses: number; model: ModelQuality; deviceId?: string }) {
    this.numPoses = opts.numPoses;
    if (this.running && this.mode !== 'synthetic') {
      this.setNumPoses(opts.numPoses);
      return;
    }
    this.stopSynthetic();
    this.status = 'starting';
    this.error = '';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot access a webcam.');
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          deviceId: opts.deviceId ? { exact: opts.deviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 60, max: 60 },
          facingMode: 'user',
        },
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.aspect = this.video.videoHeight / Math.max(1, this.video.videoWidth) || 9 / 16;
      this.configure({ aspect: this.aspect });
    } catch (e) {
      this.status = 'error';
      this.error = (e as Error).name === 'NotAllowedError' ? 'Camera permission was denied.' : String((e as Error).message ?? e);
      return;
    }
    const model = abs(`models/pose_landmarker_${opts.model}.task`);
    const fallback = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${opts.model}/float16/1/pose_landmarker_${opts.model}.task`;
    const ok = await this.initWorker(model, fallback, opts.numPoses).catch(() => false);
    if (!ok) {
      try {
        await this.initMain(model, opts.numPoses);
      } catch (e) {
        try {
          await this.initMain(fallback, opts.numPoses);
        } catch {
          this.status = 'error';
          this.error = `Pose model failed to load: ${String((e as Error).message ?? e)}`;
          return;
        }
      }
    }
    this.status = 'running';
    this.running = true;
    this.loop();
  }

  private initWorker(modelUrl: string, fallbackModelUrl: string, numPoses: number): Promise<boolean> {
    return new Promise((resolve) => {
      let w: Worker;
      try {
        w = new Worker(new URL('../workers/pose.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        resolve(false);
        return;
      }
      const timer = setTimeout(() => {
        w.terminate();
        resolve(false);
      }, 25000);
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') {
          clearTimeout(timer);
          this.worker = w;
          this.mode = 'worker';
          this.delegate = m.delegate;
          w.onmessage = (ev) => this.onWorker(ev.data);
          resolve(true);
        } else if (m.type === 'error') {
          clearTimeout(timer);
          w.terminate();
          resolve(false);
        }
      };
      w.onerror = () => {
        clearTimeout(timer);
        w.terminate();
        resolve(false);
      };
      w.postMessage({ type: 'init', wasmBase: abs('mediapipe/wasm'), modelUrl, fallbackModelUrl, numPoses, delegate: 'GPU' });
    });
  }

  private async initMain(modelUrl: string, numPoses: number) {
    const fileset = await FilesetResolver.forVisionTasks(abs('mediapipe/wasm'));
    let delegate: 'GPU' | 'CPU' = 'GPU';
    try {
      this.main = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'VIDEO',
        numPoses,
      });
    } catch {
      delegate = 'CPU';
      this.main = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'VIDEO',
        numPoses,
      });
    }
    this.mode = 'main';
    this.delegate = delegate;
  }

  setNumPoses(n: number) {
    this.numPoses = n;
    this.worker?.postMessage({ type: 'numPoses', numPoses: n });
    void this.main?.setOptions({ numPoses: n });
    if (this.synth) {
      while (this.synth.bodies.length < n) {
        this.synth.bodies.push(makeBody(1, -0.75));
        this.synth.queue.push([]);
        this.synth.cur.push(null);
        this.synth.t0.push(0);
      }
      this.synth.bodies[0].offsetX = n === 2 ? 0.75 : 0;
    }
  }

  stop() {
    this.running = false;
    this.stopSynthetic();
    this.worker?.terminate();
    this.worker = null;
    this.main?.close();
    this.main = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.status = 'idle';
    this.mode = 'none';
  }

  private loop() {
    if (!this.running) return;
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    const next = () => this.loop();
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(next);
    else requestAnimationFrame(next);
    if (this.busy || v.readyState < 2) return;
    if (v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    const t = performance.now();
    if (this.mode === 'worker' && this.worker) {
      this.busy = true;
      createImageBitmap(v)
        .then((bitmap) => {
          this.worker?.postMessage({ type: 'frame', bitmap, ts: t, t }, [bitmap]);
          if (!this.worker) bitmap.close();
        })
        .catch(() => {
          this.busy = false;
        });
    } else if (this.mode === 'main' && this.main) {
      const t0 = performance.now();
      const res = this.main.detectForVideo(v, t);
      const poses = res.landmarks.map((lms, i) => {
        const image = new Float32Array(33 * 4);
        const world = new Float32Array(33 * 3);
        const w = res.worldLandmarks[i];
        for (let k = 0; k < 33; k++) {
          image.set([lms[k].x, lms[k].y, lms[k].z, lms[k].visibility ?? 1], k * 4);
          world.set([w[k].x, w[k].y, w[k].z], k * 3);
        }
        return { image, world };
      });
      this.inferMs = performance.now() - t0;
      this.ingest(t, poses);
    }
  }

  private onWorker(m: { type: string; t: number; poses: { image: Float32Array; world: Float32Array }[]; ms: number }) {
    if (m.type !== 'result') return;
    this.busy = false;
    this.inferMs = this.inferMs * 0.8 + m.ms * 0.2;
    this.ingest(m.t, m.poses);
  }

  /** Assign detected poses to players, smooth them and run gesture recognition. */
  private ingest(tMs: number, poses: { image: Float32Array; world: Float32Array }[]) {
    const t = tMs / 1000;
    this.frameCount++;
    if (t - this.fpsT >= 1) {
      this.fps = this.frameCount / (t - this.fpsT || 1);
      this.frameCount = 0;
      this.fpsT = t;
    }
    const samples: PoseSample[] = poses.map((p) => ({ t, image: p.image, world: p.world }));
    this.rawPoses = samples;
    const torsoX = (s: PoseSample) => {
      const ids = [LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip];
      let x = 0;
      let n = 0;
      for (const i of ids)
        if (s.image[i * 4 + 3] > 0.3) {
          x += s.image[i * 4];
          n++;
        }
      return 1 - (n ? x / n : 0.5); // mirrored display coordinates
    };
    const shoulderSpan = (s: PoseSample) => Math.abs(s.image[LM.leftShoulder * 4] - s.image[LM.rightShoulder * 4]);
    const assigned: (PoseSample | null)[] = [null, null];
    if (this.numPoses === 1) {
      let best: PoseSample | null = null;
      let bestScore = -1;
      for (const s of samples) {
        const score = shoulderSpan(s) - Math.abs(torsoX(s) - 0.5) * 0.2;
        if (score > bestScore) {
          bestScore = score;
          best = s;
        }
      }
      assigned[0] = best;
    } else {
      // strict zones: P1 = left half of the mirrored frame, P2 = right half
      for (const zone of [0, 1] as const) {
        const centre = zone === 0 ? 0.25 : 0.75;
        let best: PoseSample | null = null;
        let bestD = Infinity;
        for (const s of samples) {
          const x = torsoX(s);
          if ((zone === 0 && x >= 0.5) || (zone === 1 && x < 0.5)) continue;
          const d = Math.abs(x - centre);
          if (d < bestD) {
            bestD = d;
            best = s;
          }
        }
        assigned[zone] = best;
      }
    }
    for (const p of this.players) {
      const s = assigned[p.index];
      if (!s) {
        if (t - p.lastSeen > 0.4) {
          p.sample = null;
          p.smoother.reset();
        }
        p.recognizer.update(null);
        continue;
      }
      p.lastSeen = t;
      p.torsoX = torsoX(s);
      const sm = p.smoother.apply(s);
      p.sample = sm;
      const evs = p.recognizer.update(sm);
      for (const ev of evs) for (const l of this.listeners) l(p.index, ev);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Synthetic driver: a scripted virtual boxer feeding the exact same pipeline (no camera needed)
  // ---------------------------------------------------------------------------------------------
  startSynthetic(numPoses = 1, auto = true) {
    this.stop();
    this.numPoses = numPoses;
    this.mode = 'synthetic';
    this.status = 'running';
    this.aspect = 9 / 16;
    this.configure({ aspect: this.aspect });
    const bodies = Array.from({ length: numPoses }, (_, i) => makeBody(1, numPoses === 2 ? (i === 0 ? 0.75 : -0.75) : 0));
    this.synth = { bodies, queue: bodies.map(() => []), cur: bodies.map(() => null), t0: bodies.map(() => 0), auto };
    const start = performance.now();
    const autoMoves: SynthMove[] = ['jab', 'guard', 'cross', 'guard', 'leadHook', 'guard', 'rearUppercut', 'guard', 'slipLeft', 'slipRight', 'weave', 'block', 'guard', 'jab', 'cross', 'leadHook', 'guard', 'clinch', 'guard'];
    let autoIdx = 0;
    this.synthTimer = window.setInterval(() => {
      const now = performance.now();
      const t = (now - start) / 1000;
      const S = this.synth!;
      const poses = S.bodies.map((b, i) => {
        // synthetic bodies are laid out in camera space (+X = image right); P1 must appear on the display left
        let cur = S.cur[i];
        let lt = t - S.t0[i];
        if (!cur || lt >= MOVE_DURATION[cur]) {
          const nextMove = S.queue[i].shift() ?? (S.auto ? autoMoves[(autoIdx++ + i * 3) % autoMoves.length] : 'guard');
          S.cur[i] = cur = nextMove;
          S.t0[i] = t;
          lt = 0;
        }
        applyMove(b, cur, lt);
        b.jitter = 0.004;
        const s = synthSample(b, t, this.aspect);
        return { image: s.image, world: s.world };
      });
      this.ingest(now, poses);
    }, 1000 / 30);
  }

  /** Queue scripted moves for the synthetic player (Pose Lab buttons). */
  queueSynthetic(player: 0 | 1, ...moves: SynthMove[]) {
    if (!this.synth) return;
    const i = Math.min(player, this.synth.bodies.length - 1);
    this.synth.auto = false;
    this.synth.queue[i].push(...moves);
  }

  setSyntheticStance(player: 0 | 1, stance: 1 | -1) {
    const b = this.synth?.bodies[player];
    if (b) b.stance = stance;
  }

  get syntheticAuto() {
    return !!this.synth?.auto;
  }
  set syntheticAuto(v: boolean) {
    if (this.synth) this.synth.auto = v;
  }

  private stopSynthetic() {
    if (this.synthTimer) clearInterval(this.synthTimer);
    this.synthTimer = 0;
    this.synth = null;
    if (this.mode === 'synthetic') {
      this.mode = 'none';
      this.status = 'idle';
    }
  }
}

/** App-wide singleton. */
export const poseEngine = new PoseEngine();
