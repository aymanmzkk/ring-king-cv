import * as THREE from 'three';
import type { Boxer, Side } from './Boxer';

/**
 * Turns high-level fighter actions (guard, punches, slips, weaves, blocks, clinch, hit reactions, knock-downs)
 * and optional live motion-capture targets into the per-frame BoxerPose consumed by the IK rig.
 */

export type PunchKind = 'jab' | 'cross' | 'hook' | 'uppercut';

interface PunchAnim {
  hand: Side;
  kind: PunchKind;
  t: number;
  windup: number; // telegraph seconds before the punch starts
  ext: number; // extension seconds
  ret: number; // retraction seconds
  target: THREE.Vector3;
  body: boolean;
  feint: boolean;
  speed: number;
}

export interface MocapFrame {
  hands: [THREE.Vector3 | null, THREE.Vector3 | null]; // fighter-space wrist targets
  slip: number; // -1..1 (+ = fighter's left)
  duck: number; // 0..1
  lean: number; // -1..1 forward
  twist: number; // radians
}

const ease = {
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outBack: (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
};
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const damp = (cur: number, target: number, lambda: number, dt: number) => THREE.MathUtils.damp(cur, target, lambda, dt);

const PUNCH_TIMING: Record<PunchKind, { ext: number; ret: number }> = {
  jab: { ext: 0.085, ret: 0.17 },
  cross: { ext: 0.12, ret: 0.22 },
  hook: { ext: 0.15, ret: 0.24 },
  uppercut: { ext: 0.15, ret: 0.25 },
};

export class BoxerAnimator {
  readonly boxer: Boxer;
  stance: 1 | -1 = 1;
  /** Opponent head position in this fighter's space. */
  readonly opponentHead = new THREE.Vector3(0, 1.6, 1.05);
  // continuous state (targets) — set by game logic
  block = 0;
  slipTarget = 0;
  duckTarget = 0;
  weave = 0; // -1/1 direction while weaving, 0 none
  clinch = 0;
  hurt = 0;
  tired = 0;
  guardDrop = 0;
  moveSpeed = 0;
  taunt = 0;
  down = 0; // 0..1 knocked down (clip driven)
  mocap: MocapFrame | null = null;
  mocapWeight = 0;
  // internal smoothed values
  private slip = 0;
  private duck = 0;
  private blockS = 0;
  private clinchS = 0;
  private weaveT = 0;
  private time = Math.random() * 10;
  private punches: (PunchAnim | null)[] = [null, null];
  private react = { t: 1, dir: new THREE.Vector3(), power: 0 };
  private handS: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private moc = { slip: 0, duck: 0, lean: 0, twist: 0 };
  private initialized = false;

  constructor(boxer: Boxer) {
    this.boxer = boxer;
  }

  lead(): Side {
    return this.stance === 1 ? 0 : 1;
  }
  rear(): Side {
    return this.stance === 1 ? 1 : 0;
  }

  /** Start a punch. Returns seconds until the moment of impact. */
  throwPunch(hand: Side, kind: PunchKind, opts: { windup?: number; body?: boolean; feint?: boolean; speed?: number } = {}) {
    const tm = PUNCH_TIMING[kind];
    const speed = opts.speed ?? 1;
    const p: PunchAnim = {
      hand,
      kind,
      t: 0,
      windup: opts.windup ?? 0,
      ext: tm.ext / speed,
      ret: tm.ret / speed,
      target: this.opponentHead.clone(),
      body: !!opts.body,
      feint: !!opts.feint,
      speed,
    };
    if (p.body) p.target.y -= 0.42;
    this.punches[hand] = p;
    return p.windup + p.ext;
  }

  isPunching(hand?: Side) {
    return hand === undefined ? !!(this.punches[0] || this.punches[1]) : !!this.punches[hand];
  }

  /** Telegraph progress 0..1 of the current AI wind-up (for the "tell" glow). */
  telegraph(): number {
    for (const p of this.punches) if (p && p.windup > 0 && p.t < p.windup) return p.t / p.windup;
    return 0;
  }

  hitReact(dir: THREE.Vector3, power: number) {
    this.react.t = 0;
    this.react.dir.copy(dir);
    this.react.power = power;
  }

  cancelPunches() {
    this.punches = [null, null];
  }

  private guardPos(side: Side, out: THREE.Vector3) {
    const isLead = side === this.lead();
    const sx = side === 0 ? 1 : -1;
    const h = this.boxer.pelvisHeight;
    const drop = Math.max(this.tired * 0.12, this.guardDrop * 0.3) + this.hurt * 0.06;
    if (isLead) out.set(sx * 0.06, h + 0.56 - drop, 0.33);
    else out.set(sx * 0.1, h + 0.6 - drop, 0.19);
    // high cover
    const b = this.blockS;
    out.x = THREE.MathUtils.lerp(out.x, sx * 0.075, b);
    out.y = THREE.MathUtils.lerp(out.y, h + 0.66, b);
    out.z = THREE.MathUtils.lerp(out.z, 0.2, b);
    // clinch: arms wrap forward around the opponent
    const c = this.clinchS;
    out.x = THREE.MathUtils.lerp(out.x, sx * 0.2, c);
    out.y = THREE.MathUtils.lerp(out.y, h + 0.42, c);
    out.z = THREE.MathUtils.lerp(out.z, 0.62, c);
    return out;
  }

  update(dt: number) {
    const B = this.boxer;
    const pose = B.pose;
    this.time += dt;
    const h = B.pelvisHeight;
    pose.stance = this.stance;

    // ---- smooth continuous states
    let slipT = this.slipTarget;
    let duckT = this.duckTarget;
    if (this.weave !== 0) {
      this.weaveT += dt / 0.55;
      if (this.weaveT >= 1) {
        this.weaveT = 0;
        this.weave = 0;
      } else {
        duckT = Math.max(duckT, Math.sin(this.weaveT * Math.PI) * 1.0);
        slipT = this.weave * Math.sin(this.weaveT * Math.PI) * 0.7 + this.weave * (this.weaveT - 0.5) * 0.8;
      }
    }
    if (this.mocap && this.mocapWeight > 0) {
      const m = this.mocap;
      this.moc.slip = damp(this.moc.slip, m.slip, 18, dt);
      this.moc.duck = damp(this.moc.duck, m.duck, 18, dt);
      this.moc.lean = damp(this.moc.lean, m.lean, 14, dt);
      this.moc.twist = damp(this.moc.twist, m.twist, 14, dt);
      slipT = THREE.MathUtils.lerp(slipT, this.moc.slip, this.mocapWeight);
      duckT = THREE.MathUtils.lerp(duckT, this.moc.duck, this.mocapWeight);
    }
    this.slip = damp(this.slip, slipT, 16, dt);
    this.duck = damp(this.duck, duckT, 14, dt);
    this.blockS = damp(this.blockS, this.block, 20, dt);
    this.clinchS = damp(this.clinchS, this.clinch, 8, dt);

    // ---- body baseline: bounce, slip, duck, hurt wobble
    const bounceAmp = 0.012 * (1 - this.duck) * (1 - this.clinchS) * (1 - this.tired * 0.6);
    const bob = Math.sin(this.time * 2 * Math.PI * 1.7) * bounceAmp;
    pose.pelvis.set(this.slip * 0.13, -this.duck * 0.24 + bob - this.blockS * 0.02, this.clinchS * 0.16);
    pose.pitch = this.duck * 0.38 + this.blockS * 0.08 + this.clinchS * 0.32 + 0.06;
    pose.roll = this.slip * 0.26;
    pose.yaw = 0;
    pose.hipYaw = 0;
    pose.headRoll = this.slip * 0.15;
    pose.shrug = 0.65 * (1 - this.tired * 0.5) + this.blockS * 0.3;
    if (this.mocap && this.mocapWeight > 0) {
      pose.pitch += this.moc.lean * 0.25 * this.mocapWeight;
      pose.yaw += this.moc.twist * this.mocapWeight;
      pose.pelvis.z += this.moc.lean * 0.06 * this.mocapWeight;
    }
    if (this.hurt > 0) {
      pose.roll += Math.sin(this.time * 3.1) * 0.08 * this.hurt;
      pose.yaw += Math.sin(this.time * 2.3) * 0.1 * this.hurt;
      pose.pelvis.x += Math.sin(this.time * 2.7) * 0.03 * this.hurt;
    }
    if (this.taunt > 0) {
      pose.pitch -= 0.15 * this.taunt;
    }

    // ---- feet
    const st = this.stance;
    const step = Math.sin(this.time * 2 * Math.PI * 1.7);
    const lift = (s: number) => Math.max(0, s) * 0.025 * Math.min(1, this.moveSpeed * 1.5);
    const leadFoot = st === 1 ? 0 : 1;
    const rearFoot = 1 - leadFoot;
    const fx = (side: number) => (side === 0 ? 1 : -1);
    pose.feet[leadFoot].set(fx(leadFoot) * 0.13, 0.085 + lift(step), 0.2);
    pose.feet[rearFoot].set(fx(rearFoot) * 0.16, 0.085 + lift(-step), -0.18);
    pose.footYaw[leadFoot] = st === 1 ? 0.25 : -0.25;
    pose.footYaw[rearFoot] = st === 1 ? -0.55 : 0.55;
    // feet follow the slip slightly so the body does not over-reach
    for (const f of pose.feet) f.x += this.slip * 0.03;

    // ---- head look
    pose.look = this.opponentHead.clone();
    pose.look.y -= 0.05;

    // ---- hands
    for (const side of [0, 1] as const) {
      const hp = pose.hands[side];
      const sx = side === 0 ? 1 : -1;
      const guard = this.guardPos(side, new THREE.Vector3());
      // live mocap replaces the guard when available
      const mh = this.mocap?.hands[side];
      if (mh && this.mocapWeight > 0) guard.lerp(mh, this.mocapWeight);
      // slip / duck carry the hands with the body
      guard.x += this.slip * 0.1;
      guard.y -= this.duck * 0.2;
      const pole = new THREE.Vector3(sx * 0.32, h + 0.05, -0.05 + this.clinchS * 0.2);
      const aim = new THREE.Vector3(0, 0.85, 0.5).normalize();
      const dorsal = new THREE.Vector3(sx * 0.75, 0.1, 0.65).normalize();
      if (this.blockS > 0.01) {
        aim.lerp(new THREE.Vector3(0, 1, 0.15), this.blockS).normalize();
        dorsal.lerp(new THREE.Vector3(sx * 0.2, 0, 1), this.blockS).normalize();
        pole.lerp(new THREE.Vector3(sx * 0.14, h + 0.1, 0.25), this.blockS);
      }
      if (this.clinchS > 0.01) {
        aim.lerp(new THREE.Vector3(-sx * 0.7, 0, 0.7), this.clinchS).normalize();
        dorsal.lerp(new THREE.Vector3(0, 1, 0), this.clinchS).normalize();
      }
      const target = guard.clone();
      const p = this.punches[side];
      if (p) {
        p.t += dt;
        this.animatePunch(p, guard, target, pole, aim, dorsal);
        if (p.t >= p.windup + p.ext + p.ret) this.punches[side] = null;
      }
      // smooth hand target (mocap jitter), but keep punches snappy
      if (!this.initialized) this.handS[side].copy(target);
      const lambda = p ? 60 : 26;
      this.handS[side].x = damp(this.handS[side].x, target.x, lambda, dt);
      this.handS[side].y = damp(this.handS[side].y, target.y, lambda, dt);
      this.handS[side].z = damp(this.handS[side].z, target.z, lambda, dt);
      hp.target.copy(this.handS[side]);
      hp.pole.copy(pole);
      hp.aim.copy(aim);
      hp.dorsal.copy(dorsal);
    }
    this.initialized = true;

    // ---- hit reaction (head snap + stagger)
    if (this.react.t < 1) {
      this.react.t += dt / 0.4;
      const k = Math.sin(clamp01(this.react.t) * Math.PI) * this.react.power;
      pose.pitch -= k * 0.28 * Math.max(0.2, this.react.dir.z);
      pose.roll += k * 0.3 * this.react.dir.x;
      pose.yaw += k * 0.25 * this.react.dir.x;
      pose.pelvis.z -= k * 0.06;
      pose.headRoll += k * 0.3 * this.react.dir.x;
      if (pose.look) pose.look.y += k * 0.5 * this.react.dir.y;
    }
    pose.clipWeight = damp(pose.clipWeight, this.down, 9, dt);
  }

  private animatePunch(p: PunchAnim, guard: THREE.Vector3, out: THREE.Vector3, pole: THREE.Vector3, aim: THREE.Vector3, dorsal: THREE.Vector3) {
    const B = this.boxer;
    const pose = B.pose;
    const sx = p.hand === 0 ? 1 : -1;
    const shoulderYaw = p.hand === 0 ? -1 : 1; // yaw that brings this hand's shoulder forward
    const h = B.pelvisHeight;
    const tw = p.t - p.windup;
    // telegraph: AI cocks the punch back
    if (tw < 0) {
      const k = ease.inOut(clamp01(p.t / Math.max(0.001, p.windup)));
      const back = new THREE.Vector3(sx * 0.04, -0.03, -0.08);
      if (p.kind === 'hook') back.set(sx * 0.12, 0, -0.06);
      if (p.kind === 'uppercut') back.set(sx * 0.02, -0.16, -0.02);
      out.copy(guard).addScaledVector(back, k);
      pose.yaw -= shoulderYaw * 0.18 * k;
      if (p.kind === 'uppercut') pose.pelvis.y -= 0.06 * k;
      return;
    }
    // extension then retraction weights
    let e: number;
    if (tw < p.ext) e = ease.outCubic(tw / p.ext);
    else e = 1 - ease.inOut(clamp01((tw - p.ext) / p.ret));
    if (p.feint) e *= 0.35;
    const tgt = p.target.clone();
    // clamp to arm reach from the (forward-shifting) shoulder
    const sh = B.shoulderLocal(p.hand, new THREE.Vector3());
    sh.z += 0.12;
    const reach = B.armLength * 0.97;
    const strike = tgt.clone();
    switch (p.kind) {
      case 'jab':
      case 'cross': {
        const d = strike.clone().sub(sh);
        if (d.length() > reach + 0.18) strike.copy(sh).addScaledVector(d.normalize(), reach + 0.18);
        out.lerpVectors(guard, strike, e);
        aim.lerp(strike.clone().sub(guard).normalize(), e).normalize();
        dorsal.lerp(new THREE.Vector3(0, 1, 0), e).normalize();
        pole.lerp(new THREE.Vector3(sx * 0.45, h + 0.2, -0.2), e * 0.8);
        const twist = p.kind === 'jab' ? 0.16 : 0.62;
        pose.yaw += shoulderYaw * twist * e;
        pose.hipYaw += shoulderYaw * (p.kind === 'cross' ? 0.28 : 0.05) * e;
        pose.pitch += (p.kind === 'cross' ? 0.14 : 0.08) * e;
        pose.pelvis.z += 0.07 * e;
        break;
      }
      case 'hook': {
        // arc in from the side at shoulder height, elbow up
        const side = strike.clone();
        side.x += sx * 0.06;
        side.z -= 0.08;
        const d = side.clone().sub(sh);
        if (d.length() > reach) side.copy(sh).addScaledVector(d.normalize(), reach);
        const ctrl = new THREE.Vector3(sx * 0.5, h + 0.55, (guard.z + side.z) * 0.5);
        const u = e;
        out.set(0, 0, 0)
          .addScaledVector(guard, (1 - u) * (1 - u))
          .addScaledVector(ctrl, 2 * u * (1 - u))
          .addScaledVector(side, u * u);
        aim.lerp(new THREE.Vector3(-sx * 0.85, 0.05, 0.5).normalize(), e).normalize();
        dorsal.lerp(new THREE.Vector3(0, 1, 0), e).normalize();
        pole.lerp(new THREE.Vector3(sx * 0.7, h + 0.62, 0.0), e);
        pose.yaw += shoulderYaw * 0.7 * e;
        pose.hipYaw += shoulderYaw * 0.3 * e;
        pose.roll -= sx * 0.08 * e;
        pose.pelvis.y -= 0.03 * e;
        break;
      }
      case 'uppercut': {
        const chin = strike.clone();
        chin.y -= 0.12;
        chin.z -= 0.1;
        chin.x = THREE.MathUtils.lerp(chin.x, sh.x * 0.3, 0.5);
        const d = chin.clone().sub(sh);
        if (d.length() > reach) chin.copy(sh).addScaledVector(d.normalize(), reach);
        const dip = new THREE.Vector3(sx * 0.14, h + 0.15, 0.3);
        const u = e;
        out.set(0, 0, 0)
          .addScaledVector(guard, (1 - u) * (1 - u))
          .addScaledVector(dip, 2 * u * (1 - u))
          .addScaledVector(chin, u * u);
        aim.lerp(new THREE.Vector3(0, 1, 0.35).normalize(), e).normalize();
        dorsal.lerp(new THREE.Vector3(sx * 0.1, -0.2, 1).normalize(), e).normalize();
        pole.lerp(new THREE.Vector3(sx * 0.35, h - 0.2, 0.05), e);
        pose.yaw += shoulderYaw * 0.35 * e;
        pose.pelvis.y += -0.05 * (1 - e) + 0.03 * e;
        pose.pitch -= 0.05 * e;
        break;
      }
    }
  }
}
