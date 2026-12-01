import { ComboTracker } from './combos';
import {
  LM,
  punchNumber,
  type GestureEvent,
  type HandRole,
  type HandSide,
  type PoseColorState,
  type PoseSample,
  type PunchKind,
  type Vec3,
} from './types';

/**
 * Kinematic boxing-move recogniser for ONE tracked person.
 *
 * Works in a body frame built from MediaPipe world landmarks (metres, hip-centred) so results do not depend
 * on the distance to the camera:  X = player's left, Y = up, Z = towards the camera / opponent.
 * In-plane motion is blended with image-space motion (normalised by shoulder width) for responsiveness.
 *
 * Offence: per-hand state machine on 3-D wrist velocity relative to the shoulders, displacement direction and
 * elbow extension → jab / cross / hook / uppercut with a power estimate; combos via ComboTracker.
 * Defence: block (both wrists at face height, elbows tucked), slip (head off the hip axis by >18 % of shoulder
 * width without dropping), duck / bob-and-weave (nose below the calibrated shoulder line, U-shaped path),
 * clinch (both arms extended forward and wide, held). Stance (orthodox/southpaw) from wrist/shoulder depth.
 */

export interface RecognizerConfig {
  sensitivity: number; // 0.6 (strict) .. 1.6 (easy)
  stanceMode: 'auto' | 'orthodox' | 'southpaw';
  aspect: number; // video height / width
}

export interface Calibration {
  shoulderWidth: number;
  shoulderWidthImg: number;
  noseImgY: number;
  shoulderImgY: number;
  noseLean0: number;
  noseFwd0: number;
  armLength: number;
  stance: 1 | -1;
  guard: [Vec3, Vec3];
}

export interface LiveState {
  tracked: boolean;
  block: boolean;
  slip: number; // -1..1 continuous (+ = player's left)
  slipping: -1 | 0 | 1;
  duck: number; // 0..~1.3 continuous (1 = nose at calibrated shoulder line)
  ducking: boolean;
  clinch: boolean;
  lean: number; // forward lean -1..1
  twist: number; // shoulder-line yaw (radians, + = left shoulder back)
  guardUp: boolean;
  pump: number; // hand activity integrator (knock-down recovery)
  headSpeed: number;
  wristRel: [Vec3, Vec3]; // wrist relative to its own shoulder, body frame (metres)
  elbowAngle: [number, number];
  wristSpeed: [number, number];
  stance: 1 | -1;
  color: PoseColorState;
  lastStrike: { kind: PunchKind; role: HandRole; power: number; t: number } | null;
}

interface HandTrack {
  phase: 'ready' | 'active' | 'cooldown';
  t0: number;
  start: Vec3;
  startElbow: number;
  peakSpeed: number;
  peakT: number;
  maxElbow: number;
  minElbowDuring: number;
  cooldownUntil: number;
  maxDisp: number;
  startY: number;
  dipY: number;
  twoHanded: boolean;
}

interface Hist {
  t: number;
  rel: [Vec3, Vec3];
  nose: Vec3;
}

const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

function angleDeg(a: Vec3, b: Vec3, c: Vec3) {
  const u = sub(a, b);
  const w = sub(c, b);
  const d = (u.x * w.x + u.y * w.y + u.z * w.z) / (len(u) * len(w) + 1e-9);
  return (Math.acos(clamp(d, -1, 1)) * 180) / Math.PI;
}

export const CALIBRATION_SECONDS = 3;

export class GestureRecognizer {
  cfg: RecognizerConfig;
  calib: Calibration | null = null;
  readonly combos = new ComboTracker();
  /** Optional diagnostics hook (Pose Lab): called for every finished hand motion. */
  onMotion: ((info: { side: HandSide; d: Vec3; peak: number; maxElbow: number; minElbow: number; startY: number; dipY: number; endY: number; kind: PunchKind | null }) => void) | null = null;
  readonly state: LiveState = {
    tracked: false,
    block: false,
    slip: 0,
    slipping: 0,
    duck: 0,
    ducking: false,
    clinch: false,
    lean: 0,
    twist: 0,
    guardUp: false,
    pump: 0,
    headSpeed: 0,
    wristRel: [v3(), v3()],
    elbowAngle: [90, 90],
    wristSpeed: [0, 0],
    stance: 1,
    color: 'neutral',
    lastStrike: null,
  };

  private hands: [HandTrack, HandTrack] = [this.newTrack(), this.newTrack()];
  private hist: Hist[] = [];
  private calSamples: { t: number; s: PoseSample }[] = [];
  private calibrating = false;
  private calTime = 0;
  private lastT = 0;
  private blockSince = 0;
  private blockOffSince = 0;
  private clinchSince = -1;
  private clinchFired = false;
  private duckEpisode: { xs: number[]; fired: boolean } | null = null;
  private stanceScore = 0;
  private stanceFlipSince = -1;
  private strikeColorUntil = 0;

  constructor(cfg: Partial<RecognizerConfig> = {}) {
    this.cfg = { sensitivity: 1, stanceMode: 'auto', aspect: 9 / 16, ...cfg };
  }

  private newTrack(): HandTrack {
    return {
      phase: 'ready',
      t0: 0,
      start: v3(),
      startElbow: 0,
      peakSpeed: 0,
      peakT: 0,
      maxElbow: 0,
      minElbowDuring: 180,
      cooldownUntil: 0,
      maxDisp: 0,
      startY: 0,
      dipY: 0,
      twoHanded: false,
    };
  }

  // ---------------- calibration ----------------
  beginCalibration() {
    this.calibrating = true;
    this.calSamples = [];
    this.calTime = 0;
  }
  get calibrationProgress() {
    return clamp(this.calTime / CALIBRATION_SECONDS, 0, 1);
  }
  get isCalibrating() {
    return this.calibrating;
  }

  /** Accept the default body model when calibration is skipped (keyboard testing, demo). */
  setDefaultCalibration(stance: 1 | -1 = 1) {
    this.calib = {
      shoulderWidth: 0.36,
      shoulderWidthImg: 0.12,
      noseImgY: 0.3,
      shoulderImgY: 0.4,
      noseLean0: 0,
      noseFwd0: 0,
      armLength: 0.55,
      stance,
      guard: [v3(-0.1, 0.0, 0.25), v3(0.1, 0.0, 0.2)],
    };
    this.state.stance = stance;
  }

  private finishCalibration() {
    const ss = this.calSamples.map((c) => c.s);
    const sw: number[] = [];
    const swi: number[] = [];
    const ny: number[] = [];
    const sy: number[] = [];
    const lean: number[] = [];
    const fwd: number[] = [];
    const arm: number[] = [];
    const lead: number[] = [];
    const gl: Vec3[] = [];
    const gr: Vec3[] = [];
    for (const s of ss) {
      const B = (i: number) => this.bodyW(s, i);
      const ls = B(LM.leftShoulder);
      const rs = B(LM.rightShoulder);
      const lh = B(LM.leftHip);
      const rh = B(LM.rightHip);
      const nose = B(LM.nose);
      sw.push(len(sub(ls, rs)));
      swi.push(Math.abs(s.image[LM.leftShoulder * 4] - s.image[LM.rightShoulder * 4]));
      ny.push(s.image[LM.nose * 4 + 1]);
      sy.push((s.image[LM.leftShoulder * 4 + 1] + s.image[LM.rightShoulder * 4 + 1]) / 2);
      lean.push(nose.x - (lh.x + rh.x) / 2);
      fwd.push(nose.z - (lh.z + rh.z) / 2);
      const le = B(LM.leftElbow);
      const lw = B(LM.leftWrist);
      const re = B(LM.rightElbow);
      const rw = B(LM.rightWrist);
      arm.push((len(sub(ls, le)) + len(sub(le, lw)) + len(sub(rs, re)) + len(sub(re, rw))) / 2);
      lead.push(lw.z - rw.z + 0.6 * (ls.z - rs.z));
      gl.push(sub(lw, ls));
      gr.push(sub(rw, rs));
    }
    const leadScore = median(lead);
    let stance: 1 | -1 = leadScore >= 0 ? 1 : -1;
    if (this.cfg.stanceMode === 'orthodox') stance = 1;
    if (this.cfg.stanceMode === 'southpaw') stance = -1;
    const med3 = (xs: Vec3[]) => v3(median(xs.map((p) => p.x)), median(xs.map((p) => p.y)), median(xs.map((p) => p.z)));
    this.calib = {
      shoulderWidth: clamp(median(sw), 0.22, 0.6),
      shoulderWidthImg: Math.max(0.02, median(swi)),
      noseImgY: median(ny),
      shoulderImgY: median(sy),
      noseLean0: median(lean),
      noseFwd0: median(fwd),
      armLength: clamp(median(arm), 0.35, 0.8),
      stance,
      guard: [med3(gl), med3(gr)],
    };
    this.state.stance = stance;
    this.stanceScore = leadScore;
    this.calibrating = false;
  }

  // ---------------- helpers ----------------
  /** World landmark i in the body frame (X = player's left, Y = up, Z = towards camera). */
  private bodyW(s: PoseSample, i: number): Vec3 {
    return v3(s.world[i * 3], -s.world[i * 3 + 1], -s.world[i * 3 + 2]);
  }
  private vis(s: PoseSample, i: number) {
    return s.image[i * 4 + 3];
  }

  /** Blend of world and image-space position for a wrist relative to its shoulder (metres). */
  private wristRel(s: PoseSample, side: HandSide): Vec3 {
    const sh = side === 0 ? LM.leftShoulder : LM.rightShoulder;
    const wr = side === 0 ? LM.leftWrist : LM.rightWrist;
    const w = sub(this.bodyW(s, wr), this.bodyW(s, sh));
    const c = this.calib!;
    const swImg = Math.max(0.02, Math.abs(s.image[LM.leftShoulder * 4] - s.image[LM.rightShoulder * 4]));
    const k = c.shoulderWidth / swImg;
    const ix = (s.image[wr * 4] - s.image[sh * 4]) * k;
    const iy = -((s.image[wr * 4 + 1] - s.image[sh * 4 + 1]) * k) * this.cfg.aspect;
    return v3(w.x * 0.5 + ix * 0.5, w.y * 0.5 + iy * 0.5, w.z);
  }

  private velocity(side: HandSide, now: Hist): number[] {
    // find the sample ~50–90 ms ago
    for (let i = this.hist.length - 2; i >= 0; i--) {
      const h = this.hist[i];
      const dt = now.t - h.t;
      if (dt >= 0.045 || i === 0) {
        if (dt <= 0) return [0, 0, 0];
        const a = h.rel[side];
        const b = now.rel[side];
        return [(b.x - a.x) / dt, (b.y - a.y) / dt, (b.z - a.z) / dt];
      }
    }
    return [0, 0, 0];
  }

  // ---------------- main update ----------------
  update(s: PoseSample | null): GestureEvent[] {
    const ev: GestureEvent[] = [];
    if (!s) {
      this.state.tracked = false;
      return ev;
    }
    const t = s.t;
    const dt = this.lastT ? clamp(t - this.lastT, 0.001, 0.2) : 1 / 30;
    this.lastT = t;
    const visOK = this.vis(s, LM.nose) > 0.4 && this.vis(s, LM.leftShoulder) > 0.4 && this.vis(s, LM.rightShoulder) > 0.4;
    this.state.tracked = visOK;
    if (!visOK) return ev;

    if (this.calibrating) {
      const B = (i: number) => this.bodyW(s, i);
      const handsUp =
        this.vis(s, LM.leftWrist) > 0.4 &&
        this.vis(s, LM.rightWrist) > 0.4 &&
        B(LM.leftWrist).y > B(LM.leftShoulder).y - 0.18 &&
        B(LM.rightWrist).y > B(LM.rightShoulder).y - 0.18;
      this.state.guardUp = handsUp;
      if (handsUp) {
        this.calTime += dt;
        this.calSamples.push({ t, s });
      }
      if (this.calTime >= CALIBRATION_SECONDS) this.finishCalibration();
      return ev;
    }
    if (!this.calib) return ev;
    const c = this.calib;
    const sens = this.cfg.sensitivity;
    const B = (i: number) => this.bodyW(s, i);
    const ls = B(LM.leftShoulder);
    const rs = B(LM.rightShoulder);
    const lh = B(LM.leftHip);
    const rh = B(LM.rightHip);
    const nose = B(LM.nose);
    const shMid = v3((ls.x + rs.x) / 2, (ls.y + rs.y) / 2, (ls.z + rs.z) / 2);
    const hipMid = v3((lh.x + rh.x) / 2, (lh.y + rh.y) / 2, (lh.z + rh.z) / 2);
    const SW = c.shoulderWidth;

    const rel: [Vec3, Vec3] = [this.wristRel(s, 0), this.wristRel(s, 1)];
    const elbows: [number, number] = [
      angleDeg(ls, B(LM.leftElbow), B(LM.leftWrist)),
      angleDeg(rs, B(LM.rightElbow), B(LM.rightWrist)),
    ];
    const h: Hist = { t, rel, nose };
    this.hist.push(h);
    while (this.hist.length > 2 && t - this.hist[0].t > 0.4) this.hist.shift();

    const st = this.state;
    st.wristRel = rel;
    st.elbowAngle = elbows;
    st.twist = Math.atan2(ls.z - rs.z, ls.x - rs.x);

    // ---------- defence: block ----------
    const lw = B(LM.leftWrist);
    const rw = B(LM.rightWrist);
    const le = B(LM.leftElbow);
    const re = B(LM.rightElbow);
    const handsVisible = this.vis(s, LM.leftWrist) > 0.35 && this.vis(s, LM.rightWrist) > 0.35;
    // high cover: both gloves at face height, pulled in close to the face, elbows tucked
    const wristsHigh = lw.y >= nose.y - 0.1 && rw.y >= nose.y - 0.1;
    const wristsCentral = Math.abs(lw.x - nose.x) < SW * 0.6 && Math.abs(rw.x - nose.x) < SW * 0.6;
    const wristsClose = lw.z - nose.z < 0.21 && rw.z - nose.z < 0.21;
    const elbowsTucked = Math.abs(le.x - shMid.x) < SW * 0.85 && Math.abs(re.x - shMid.x) < SW * 0.85;
    const armsBent = elbows[0] < 120 && elbows[1] < 120;
    const blockNow = handsVisible && wristsHigh && wristsCentral && wristsClose && elbowsTucked && armsBent;
    st.guardUp = handsVisible && lw.y > shMid.y - 0.12 && rw.y > shMid.y - 0.12;
    if (blockNow) {
      this.blockOffSince = 0;
      if (!this.blockSince) this.blockSince = t;
      if (!st.block && t - this.blockSince > 0.06) {
        st.block = true;
        ev.push({ type: 'blockStart', t });
      }
    } else {
      this.blockSince = 0;
      if (!this.blockOffSince) this.blockOffSince = t;
      if (st.block && t - this.blockOffSince > 0.1) {
        st.block = false;
        ev.push({ type: 'blockEnd', t });
      }
    }

    // ---------- defence: duck / bob-and-weave (image space, vs calibrated shoulder line) ----------
    const noseImgY = s.image[LM.nose * 4 + 1];
    const span = Math.max(0.02, c.shoulderImgY - c.noseImgY);
    st.duck = clamp((noseImgY - c.noseImgY) / span, 0, 1.5);
    const duckIn = 0.8 / Math.sqrt(sens);
    const duckOut = 0.45;
    const noseXm = ((s.image[LM.nose * 4] - 0.5) / c.shoulderWidthImg) * SW; // + = player's left
    if (!st.ducking && st.duck >= duckIn) {
      st.ducking = true;
      this.duckEpisode = { xs: [noseXm], fired: false };
      ev.push({ type: 'duck', t });
    } else if (st.ducking) {
      this.duckEpisode!.xs.push(noseXm);
      const xs = this.duckEpisode!.xs;
      const travel = xs[xs.length - 1] - xs[0];
      if (!this.duckEpisode!.fired && Math.abs(travel) > SW * 0.32) {
        this.duckEpisode!.fired = true;
        ev.push({ type: 'weave', t, dir: travel > 0 ? 1 : -1 });
      }
      if (st.duck < duckOut) {
        st.ducking = false;
        this.duckEpisode = null;
      }
    }

    // ---------- defence: slip (head off the hip axis) ----------
    const lean = nose.x - hipMid.x - c.noseLean0;
    st.slip = clamp(lean / (SW * 0.45), -1, 1);
    st.lean = clamp((nose.z - hipMid.z - c.noseFwd0) / 0.25, -1, 1);
    const slipIn = (0.18 * SW) / sens;
    const slipOut = 0.11 * SW;
    if (st.slipping === 0) {
      if (Math.abs(lean) > slipIn && st.duck < 0.6) {
        st.slipping = lean > 0 ? 1 : -1;
        ev.push({ type: 'slip', t, dir: st.slipping });
      }
    } else if (Math.abs(lean) < slipOut || Math.sign(lean) !== st.slipping) {
      st.slipping = 0;
    }

    // head speed (knock-down "steady your head")
    if (this.hist.length > 1) {
      const p = this.hist[this.hist.length - 2];
      const hs = len(sub(nose, p.nose)) / Math.max(1e-3, t - p.t);
      st.headSpeed = st.headSpeed * 0.8 + hs * 0.2;
    }

    // ---------- clinch: both arms extended forward + wide, held ----------
    const fwdL = rel[0].z;
    const fwdR = rel[1].z;
    const clinchPose =
      handsVisible &&
      elbows[0] > 120 &&
      elbows[1] > 120 &&
      fwdL > 0.2 &&
      fwdR > 0.2 &&
      Math.abs(lw.x - rw.x) > SW * 0.9 &&
      lw.y < nose.y &&
      rw.y < nose.y;
    if (clinchPose) {
      if (this.clinchSince < 0) this.clinchSince = t;
      if (!this.clinchFired && t - this.clinchSince > 0.35) {
        this.clinchFired = true;
        st.clinch = true;
        ev.push({ type: 'clinch', t });
      }
    } else {
      this.clinchSince = -1;
      this.clinchFired = false;
      st.clinch = false;
    }

    // ---------- stance (auto) ----------
    const anyActive = this.hands[0].phase !== 'ready' || this.hands[1].phase !== 'ready';
    if (this.cfg.stanceMode === 'auto' && st.guardUp && !anyActive && !st.ducking) {
      const score = lw.z - rw.z + 0.6 * (ls.z - rs.z);
      this.stanceScore += (score - this.stanceScore) * Math.min(1, dt / 0.8);
      const want: 1 | -1 = this.stanceScore >= 0 ? 1 : -1;
      if (want !== st.stance && Math.abs(this.stanceScore) > 0.07) {
        if (this.stanceFlipSince < 0) this.stanceFlipSince = t;
        if (t - this.stanceFlipSince > 1.2) {
          st.stance = want;
          c.stance = want;
          this.stanceFlipSince = -1;
          ev.push({ type: 'stance', t, stance: want });
        }
      } else this.stanceFlipSince = -1;
    } else if (this.cfg.stanceMode !== 'auto') {
      st.stance = this.cfg.stanceMode === 'orthodox' ? 1 : -1;
    }

    // ---------- offence ----------
    let pumpRate = 0;
    const vels: number[][] = [this.velocity(0, h), this.velocity(1, h)];
    for (const side of [0, 1] as HandSide[]) {
      const [vx, vy, vz] = vels[side];
      const speed = Math.hypot(vx, vy, vz);
      st.wristSpeed[side] = speed;
      pumpRate += speed;
      const wrVis = this.vis(s, side === 0 ? LM.leftWrist : LM.rightWrist) > 0.3;
      const hand = this.hands[side];
      const r = rel[side];
      const role: HandRole = (st.stance === 1 ? side === 0 : side === 1) ? 'lead' : 'rear';
      const startSpeed = 1.25 / sens;
      if (hand.phase === 'cooldown') {
        if (t >= hand.cooldownUntil && speed < 1.0) hand.phase = 'ready';
        else continue;
      }
      if (!wrVis || st.clinch) {
        hand.phase = 'ready';
        continue;
      }
      if (hand.phase === 'ready') {
        if (speed > startSpeed) {
          hand.phase = 'active';
          hand.t0 = t;
          // use the position from ~one sample ago as the motion start
          const prev = this.hist.length > 1 ? this.hist[Math.max(0, this.hist.length - 3)].rel[side] : r;
          hand.start = { ...prev };
          hand.startElbow = elbows[side];
          hand.peakSpeed = speed;
          hand.peakT = t;
          hand.maxElbow = elbows[side];
          hand.minElbowDuring = elbows[side];
          hand.maxDisp = 0;
          hand.startY = prev.y;
          hand.dipY = Math.min(prev.y, r.y);
          hand.twoHanded = false;
        }
        continue;
      }
      // both hands driving the same way at once = clinch wrap / raising the guard, not a punch
      const ov = vels[1 - side];
      const oSpeed = Math.hypot(ov[0], ov[1], ov[2]);
      if (oSpeed > speed * 0.6 && oSpeed > 0.9 && (ov[2] * vz > 0.4 || ov[1] * vy > 0.4)) hand.twoHanded = true;
      // active
      if (speed > hand.peakSpeed) {
        hand.peakSpeed = speed;
        hand.peakT = t;
      }
      hand.maxElbow = Math.max(hand.maxElbow, elbows[side]);
      hand.minElbowDuring = Math.min(hand.minElbowDuring, elbows[side]);
      hand.dipY = Math.min(hand.dipY, r.y);
      const d = sub(r, hand.start);
      hand.maxDisp = Math.max(hand.maxDisp, len(d));
      const elapsed = t - hand.t0;
      const straightNow = hand.maxElbow > 150 && d.z > 0.15;
      const decel = speed < hand.peakSpeed * 0.45 && t > hand.peakT;
      if (!(straightNow || decel || elapsed > 0.34)) continue;

      let kind = this.classify(side, role, hand, d, r, vels[1 - side], elbows[side]);
      if (hand.twoHanded) kind = null;
      if (!kind && decel && !straightNow && elapsed < 0.3 && !hand.twoHanded) {
        // two-stage motion (hook swing-out, uppercut dip): keep tracking from the same start
        hand.peakSpeed = speed;
        hand.peakT = t;
        continue;
      }
      this.onMotion?.({ side, d, peak: hand.peakSpeed, maxElbow: hand.maxElbow, minElbow: hand.minElbowDuring, startY: hand.startY, dipY: hand.dipY, endY: r.y, kind });
      if (!kind) {
        hand.phase = 'ready';
        continue;
      }
      hand.phase = 'cooldown';
      hand.cooldownUntil = t + 0.16;
      const power = clamp((hand.peakSpeed - 1.1) / 3.6, 0.12, 1);
      const num = punchNumber(kind, role);
      ev.push({ type: 'strike', t, side, role, kind, num, power, speed: hand.peakSpeed });
      st.lastStrike = { kind, role, power, t };
      this.strikeColorUntil = t + 0.3;
      const combo = this.combos.push(num, t);
      if (combo) ev.push({ type: 'combo', t, name: combo.name, seq: combo.seq, multiplier: combo.multiplier });
    }
    st.pump = st.pump * Math.exp(-dt / 0.9) + pumpRate * dt;

    st.color = t < this.strikeColorUntil ? 'strike' : st.slipping || st.ducking ? 'evade' : st.block ? 'block' : 'neutral';
    return ev;
  }

  private classify(
    _side: HandSide,
    role: HandRole,
    hand: HandTrack,
    d: Vec3,
    end: Vec3,
    otherV: number[],
    elbowNow: number,
  ): PunchKind | null {
    const sens = this.cfg.sensitivity;
    const sideSign = _side === 0 ? -1 : 1; // moving toward the centreline is -X for the left hand
    const inward = d.x * sideSign;
    const forward = d.z;
    const up = d.y;
    const k = 1 / sens;
    // uppercut: wrist drops below chest level, then drives sharply up with a bent elbow
    const rise = end.y - hand.dipY;
    const startedLow = hand.startY < -0.08 || hand.dipY < hand.startY - 0.05;
    if (rise > 0.16 * k && startedLow && hand.maxElbow < 128 && rise >= Math.abs(inward) * 0.8 && rise >= forward * 0.8) {
      if (otherV[1] > Math.max(1.2, hand.peakSpeed * 0.55)) return null; // both hands rising = raising the guard
      if (end.y > 0.32) return null; // ended above the head: not a punch
      return 'uppercut';
    }
    // straight punch: arm reaches (near-)full extension moving forward
    const extended = Math.max(hand.maxElbow, elbowNow) >= 140;
    const elbowGain = hand.maxElbow - hand.startElbow;
    if (forward > 0.1 * k && (extended || (elbowGain > 30 && hand.maxElbow > 118)) && forward >= Math.abs(up) * 0.8 && forward >= inward * 0.7) {
      return role === 'lead' ? 'jab' : 'cross';
    }
    // hook: lateral arc toward the centreline at shoulder height, elbow kept bent
    const shoulderHeight = end.y > -0.3 && end.y < 0.25;
    if (inward > 0.13 * k && inward >= forward * 0.6 && shoulderHeight && hand.minElbowDuring < 128 && hand.maxElbow < 150) {
      return 'hook';
    }
    // fallback: a large forward motion even if the elbow estimate is noisy
    if (forward > 0.18 * k && forward > Math.abs(up) && forward > Math.abs(inward)) return role === 'lead' ? 'jab' : 'cross';
    return null;
  }
}
