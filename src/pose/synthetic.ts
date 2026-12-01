import { LM, NUM_LANDMARKS, type PoseSample, type Vec3 } from './types';

/**
 * Synthetic BlazePose generator: a parametric boxer skeleton projected through a virtual webcam.
 * Produces the same world + image landmark arrays as MediaPipe, so the recogniser can be unit-tested and
 * the Pose Lab can demo every move without a camera.
 */

export interface SynthBody {
  stance: 1 | -1; // 1 = orthodox (left lead)
  offsetX: number; // body position across the camera frame, metres (+ = image right)
  dist: number; // metres from the camera
  wrist: [Vec3, Vec3]; // wrist relative to its own shoulder (body frame: X player's left, Y up, Z to camera)
  slip: number; // lateral head offset in metres (+ = player's left)
  duck: number; // 0..1 (1 = deep duck)
  lean: number; // forward lean metres
  jitter: number; // landmark noise (metres)
}

export const UPPER = 0.28;
export const FORE = 0.26;

export function guardWrists(stance: 1 | -1): [Vec3, Vec3] {
  const lead = { x: -0.12, y: 0.08, z: 0.28 };
  const rear = { x: 0.12, y: 0.1, z: 0.16 };
  // left hand is lead for orthodox
  return stance === 1 ? [lead, { ...rear }] : [{ x: -0.12, y: 0.1, z: 0.16 }, { x: 0.12, y: 0.08, z: 0.28 }];
}

export function makeBody(stance: 1 | -1 = 1, offsetX = 0): SynthBody {
  return { stance, offsetX, dist: 2.3, wrist: guardWrists(stance), slip: 0, duck: 0, lean: 0, jitter: 0 };
}

const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const norm = (a: Vec3) => scale(a, 1 / (len(a) || 1));
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

function elbowFor(sh: Vec3, wr: Vec3, pole: Vec3): { elbow: Vec3; wrist: Vec3 } {
  let d = sub(wr, sh);
  let dl = len(d);
  const max = UPPER + FORE - 1e-3;
  if (dl > max) {
    d = scale(d, max / dl);
    dl = max;
  }
  const n = norm(d);
  const cosA = (UPPER * UPPER + dl * dl - FORE * FORE) / (2 * UPPER * dl);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  let p = sub(pole, sh);
  p = sub(p, scale(n, p.x * n.x + p.y * n.y + p.z * n.z));
  if (len(p) < 1e-6) p = norm(cross(n, { x: 1, y: 0, z: 0 }));
  p = norm(p);
  return { elbow: add(sh, add(scale(n, UPPER * cosA), scale(p, UPPER * sinA))), wrist: add(sh, d) };
}

/** Body-frame landmark positions (origin = hip midpoint). */
export function bodyLandmarks(b: SynthBody): Vec3[] {
  const P: Vec3[] = Array.from({ length: NUM_LANDMARKS }, () => ({ x: 0, y: 0, z: 0 }));
  const leadZ = 0.06 * b.stance;
  const bend = b.duck * 0.15;
  P[LM.leftHip] = { x: 0.14, y: 0, z: 0.02 * b.stance };
  P[LM.rightHip] = { x: -0.14, y: 0, z: -0.02 * b.stance };
  P[LM.leftShoulder] = { x: 0.19 + b.slip * 0.6, y: 0.5 - bend - Math.max(0, b.slip) * 0.1, z: leadZ + bend * 0.6 + b.lean * 0.6 };
  P[LM.rightShoulder] = { x: -0.19 + b.slip * 0.6, y: 0.5 - bend - Math.max(0, -b.slip) * 0.1, z: -leadZ + bend * 0.6 + b.lean * 0.6 };
  const nose = { x: b.slip, y: 0.68 - bend * 1.4, z: 0.08 + bend + b.lean };
  P[LM.nose] = nose;
  P[1] = add(nose, { x: 0.015, y: 0.03, z: -0.01 });
  P[LM.leftEye] = add(nose, { x: 0.03, y: 0.03, z: -0.015 });
  P[3] = add(nose, { x: 0.045, y: 0.03, z: -0.02 });
  P[4] = add(nose, { x: -0.015, y: 0.03, z: -0.01 });
  P[LM.rightEye] = add(nose, { x: -0.03, y: 0.03, z: -0.015 });
  P[6] = add(nose, { x: -0.045, y: 0.03, z: -0.02 });
  P[LM.leftEar] = add(nose, { x: 0.07, y: 0.01, z: -0.08 });
  P[LM.rightEar] = add(nose, { x: -0.07, y: 0.01, z: -0.08 });
  P[LM.mouthLeft] = add(nose, { x: 0.025, y: -0.04, z: -0.01 });
  P[LM.mouthRight] = add(nose, { x: -0.025, y: -0.04, z: -0.01 });
  for (const side of [0, 1] as const) {
    const sh = side === 0 ? P[LM.leftShoulder] : P[LM.rightShoulder];
    const sx = side === 0 ? 1 : -1;
    const pole = add(sh, { x: sx * 0.25, y: -0.6, z: -0.05 });
    const { elbow, wrist } = elbowFor(sh, add(sh, b.wrist[side]), pole);
    P[side === 0 ? LM.leftElbow : LM.rightElbow] = elbow;
    P[side === 0 ? LM.leftWrist : LM.rightWrist] = wrist;
    const fd = norm(sub(wrist, elbow));
    const tip = add(wrist, scale(fd, 0.07));
    P[side === 0 ? LM.leftIndex : LM.rightIndex] = add(tip, { x: -sx * 0.02, y: 0, z: 0 });
    P[side === 0 ? LM.leftPinky : LM.rightPinky] = add(tip, { x: sx * 0.02, y: 0, z: 0 });
    P[side === 0 ? LM.leftThumb : LM.rightThumb] = add(wrist, { x: -sx * 0.03, y: 0.02, z: 0.02 });
  }
  const kneeDrop = b.duck * 0.12;
  P[LM.leftKnee] = { x: 0.15, y: -0.45 + kneeDrop, z: 0.08 + kneeDrop };
  P[LM.rightKnee] = { x: -0.15, y: -0.45 + kneeDrop, z: 0.02 + kneeDrop };
  P[LM.leftAnkle] = { x: 0.16, y: -0.88 + kneeDrop * 1.6, z: 0.1 * b.stance };
  P[LM.rightAnkle] = { x: -0.16, y: -0.88 + kneeDrop * 1.6, z: -0.1 * b.stance };
  for (let i = 29; i < NUM_LANDMARKS; i++) P[i] = { ...P[i % 2 ? LM.leftAnkle : LM.rightAnkle] };
  return P;
}

let seed = 1;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647 - 0.5;
};

/** Project the synthetic body into a MediaPipe-style sample. aspect = height / width. */
export function synthSample(b: SynthBody, t: number, aspect = 9 / 16): PoseSample {
  const P = bodyLandmarks(b);
  const image = new Float32Array(NUM_LANDMARKS * 4);
  const world = new Float32Array(NUM_LANDMARKS * 3);
  const drop = b.duck * 0.26; // knees bend: the whole body goes down in the image
  const f = 0.9;
  for (let i = 0; i < NUM_LANDMARKS; i++) {
    const p = P[i];
    const j = b.jitter;
    const x = p.x + (j ? rnd() * j : 0);
    const y = p.y + (j ? rnd() * j : 0);
    const z = p.z + (j ? rnd() * j * 2 : 0);
    world[i * 3] = x;
    world[i * 3 + 1] = -y;
    world[i * 3 + 2] = -z;
    const Xc = x + b.offsetX;
    const Yc = y - 0.35 - drop;
    const Zd = b.dist - z;
    image[i * 4] = 0.5 + (f * Xc) / Zd;
    image[i * 4 + 1] = 0.5 - ((f / aspect) * Yc) / Zd;
    image[i * 4 + 2] = -z * 0.5;
    image[i * 4 + 3] = 0.98;
  }
  return { t, image, world };
}

// ---------------------------------------------------------------------------------------------
// Scripted move library (shared by tests and the Pose Lab demo)
// ---------------------------------------------------------------------------------------------

export type SynthMove =
  | 'guard'
  | 'jab'
  | 'cross'
  | 'leadHook'
  | 'rearHook'
  | 'leadUppercut'
  | 'rearUppercut'
  | 'slipLeft'
  | 'slipRight'
  | 'duck'
  | 'weave'
  | 'block'
  | 'clinch'
  | 'switchStance';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Piecewise keyframe interpolation: keys = [time, value][] */
function keys<T>(k: [number, T][], t: number, mix: (a: T, b: T, u: number) => T): T {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const u = (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
      return mix(k[i - 1][1], k[i][1], smooth(u));
    }
  }
  return k[k.length - 1][1];
}

/** Duration (s) of each scripted move. */
export const MOVE_DURATION: Record<SynthMove, number> = {
  guard: 0.6,
  jab: 0.5,
  cross: 0.6,
  leadHook: 0.7,
  rearHook: 0.7,
  leadUppercut: 1.0,
  rearUppercut: 1.0,
  slipLeft: 0.8,
  slipRight: 0.8,
  duck: 1.0,
  weave: 1.2,
  block: 1.0,
  clinch: 1.3,
  switchStance: 2.6,
};

/** Mutates `b` to the state of `move` at local time `t` (seconds since the move began). */
export function applyMove(b: SynthBody, move: SynthMove, t: number) {
  const g = guardWrists(b.stance);
  b.wrist = [{ ...g[0] }, { ...g[1] }];
  b.slip = 0;
  b.duck = 0;
  b.lean = 0;
  const lead = b.stance === 1 ? 0 : 1;
  const rear = 1 - lead;
  const sx = (side: number) => (side === 0 ? 1 : -1); // outward sign for each hand
  switch (move) {
    case 'guard':
      break;
    case 'jab': {
      const tgt = { x: -sx(lead) * 0.16, y: 0.12, z: 0.53 };
      b.wrist[lead] = keys([[0.05, g[lead]], [0.15, tgt], [0.2, tgt], [0.42, g[lead]]], t, lerpV);
      break;
    }
    case 'cross': {
      const tgt = { x: -sx(rear) * 0.25, y: 0.12, z: 0.46 };
      b.wrist[rear] = keys([[0.05, g[rear]], [0.17, tgt], [0.23, tgt], [0.5, g[rear]]], t, lerpV);
      break;
    }
    case 'leadHook':
    case 'rearHook': {
      const s = move === 'leadHook' ? lead : rear;
      const out = { x: sx(s) * 0.06, y: 0.04, z: 0.24 };
      const end = { x: -sx(s) * 0.3, y: 0.03, z: 0.22 };
      b.wrist[s] = keys([[0.05, g[s]], [0.14, out], [0.27, end], [0.33, end], [0.6, g[s]]], t, lerpV);
      break;
    }
    case 'leadUppercut':
    case 'rearUppercut': {
      const s = move === 'leadUppercut' ? lead : rear;
      const dip = { x: -sx(s) * 0.08, y: -0.22, z: 0.18 };
      const end = { x: -sx(s) * 0.16, y: 0.12, z: 0.3 };
      b.wrist[s] = keys([[0.05, g[s]], [0.45, dip], [0.6, end], [0.66, end], [0.95, g[s]]], t, lerpV);
      break;
    }
    case 'slipLeft':
    case 'slipRight': {
      const d = move === 'slipLeft' ? 1 : -1;
      b.slip = keys([[0.05, 0], [0.2, d * 0.11], [0.5, d * 0.11], [0.72, 0]], t, lerp);
      break;
    }
    case 'duck':
      b.duck = keys([[0.05, 0], [0.35, 1], [0.6, 1], [0.95, 0]], t, lerp);
      break;
    case 'weave': {
      b.duck = keys([[0.05, 0], [0.4, 1], [0.75, 1], [1.1, 0]], t, lerp);
      b.slip = keys([[0.05, -0.08], [0.3, -0.12], [0.8, 0.12], [1.1, 0.04]], t, lerp);
      break;
    }
    case 'block': {
      const l = { x: -0.11, y: 0.22, z: 0.15 };
      const r = { x: 0.11, y: 0.22, z: 0.15 };
      b.wrist[0] = keys([[0.05, g[0]], [0.3, l], [0.8, l], [0.98, g[0]]], t, lerpV);
      b.wrist[1] = keys([[0.05, g[1]], [0.3, r], [0.8, r], [0.98, g[1]]], t, lerpV);
      break;
    }
    case 'clinch': {
      const l = { x: 0.08, y: -0.04, z: 0.48 };
      const r = { x: -0.08, y: -0.04, z: 0.48 };
      // arms reach forward slowly (a hug, not a punch)
      b.wrist[0] = keys([[0.05, g[0]], [0.5, l], [1.1, l], [1.3, g[0]]], t, lerpV);
      b.wrist[1] = keys([[0.05, g[1]], [0.5, r], [1.1, r], [1.3, g[1]]], t, lerpV);
      b.lean = keys([[0.05, 0], [0.5, 0.08], [1.1, 0.08], [1.3, 0]], t, lerp);
      break;
    }
    case 'switchStance':
      // handled by the caller flipping b.stance; hold the new guard
      break;
  }
}
