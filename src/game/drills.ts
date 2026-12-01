import * as THREE from 'three';
import { create } from 'zustand';
import { audio } from '../audio/AudioEngine';
import { ComboTracker } from '../pose/combos';
import { poseEngine } from '../pose/PoseEngine';
import { LM, POSE_EDGES, PUNCH_LABEL } from '../pose/types';
import type { Boxer, Side } from '../three/boxer/Boxer';
import type { BoxerAnimator, PunchKind } from '../three/boxer/animator';
import type { Gym } from '../three/Gym';
import type { HitFX } from '../three/HitFX';
import { STATE_COLORS_HEX } from './colors';
import type { DrillId, Medal } from '../state/store';

/**
 * Training-gym drills. Each drill receives the same normalised actions as a fight (punch / slip / duck /
 * weave / combo) from the webcam, keyboard or gamepad controller and scores them its own way.
 */

export interface DrillHud {
  title: string;
  time: number;
  duration: number;
  score: number;
  prompt: { id: number; text: string; color: string; sub?: string } | null;
  lines: [string, string][];
  beat: number; // 0..1 phase for rhythm drills
  streak: number;
  big: string; // large centre readout (force, punch name…)
  tip: string;
  countdown: number | null;
  finished: { score: number; medal: Medal | null; best: number; newBest: boolean; extra?: string } | null;
  set: (p: Partial<DrillHud>) => void;
}

export const useDrillHud = create<DrillHud>()((set) => ({
  title: '',
  time: 0,
  duration: 60,
  score: 0,
  prompt: null,
  lines: [],
  beat: 0,
  streak: 0,
  big: '',
  tip: '',
  countdown: null,
  finished: null,
  set: (p) => set(p),
}));

export interface DrillCtx {
  gym: Gym;
  player: { boxer: Boxer; anim: BoxerAnimator };
  coach: { boxer: Boxer; anim: BoxerAnimator } | null;
  fx: HitFX;
  input: 'webcam' | 'keyboard' | 'gamepad';
  shake: (a: number) => void;
}

export const DRILL_INFO: Record<DrillId, { title: string; sub: string; how: string; medals: [number, number, number]; unit: string }> = {
  heavyBag: { title: 'Heavy Bag', sub: 'Power & endurance', how: 'Throw hard, clean combinations for 60 s. Force is measured from your hand speed; named combos multiply it.', medals: [2500, 4500, 6500], unit: 'pts' },
  speedBag: { title: 'Speed Bag', sub: 'Rhythm & hand speed', how: 'Small fast strikes on the beat, alternating hands, to keep the bag rebounding. Stay on the metronome to build your streak.', medals: [2200, 3800, 5400], unit: 'pts' },
  doubleEnd: { title: 'Double-End Bag', sub: 'Reflex & accuracy', how: 'Hit the glowing target with the right punch (centre = straight, side = hook, low = uppercut), then SLIP the rebound.', medals: [1800, 3400, 5000], unit: 'pts' },
  mitts: { title: 'Punch Mitts', sub: 'Reaction & execution', how: 'Coach calls combos like “1-2-3!” or “Slip left, 2-3!”. Execute them fast and in order.', medals: [1500, 3000, 4500], unit: 'pts' },
  jumpRope: { title: 'Jump Rope', sub: 'Conditioning', how: 'Bounce in place with your hands low at your hips, turning the rope. Keep an even rhythm — streaks permanently boost your stamina.', medals: [40, 70, 100], unit: 'jumps' },
  shadow: { title: 'Shadowboxing', sub: 'Mirror practice + form coach', how: 'Free practice in front of the mirror with a live 3D skeleton, a punch-type readout and real-time form feedback.', medals: [40, 80, 130], unit: 'clean reps' },
  sparring: { title: 'Controlled Sparring', sub: '3 rounds · headgear · no knockouts', how: 'Points only for clean slips, blocks and technical combinations. Coaches score it, not the damage.', medals: [60, 120, 180], unit: 'pts' },
};

let promptId = 0;

export abstract class Drill {
  abstract readonly id: DrillId;
  duration = 60;
  score = 0;
  time = 0;
  running = false;
  protected combos = new ComboTracker();
  protected momentumUntil = 0;
  private clock = 0;
  private timers: { t: number; fn: () => void }[] = [];
  constructor(protected ctx: DrillCtx) {}

  /** Schedule on the drill's own clock (keeps in sync with slow frames, unlike setTimeout). */
  protected at(fn: () => void, delay: number) {
    this.timers.push({ t: this.clock + Math.max(0, delay), fn });
  }

  get info() {
    return DRILL_INFO[this.id];
  }
  /** World point the avatar punches at. */
  abstract target(): THREE.Vector3;
  start() {
    this.running = true;
  }
  protected prompt(text: string, color = '#ffffff', sub?: string) {
    useDrillHud.getState().set({ prompt: { id: ++promptId, text, color, sub } });
  }
  /** Player threw a punch; `tImpact` = seconds until the glove arrives. */
  onPunch(_hand: Side, _kind: PunchKind, _power: number, _tImpact: number) {}
  onDefense(_kind: 'slip' | 'duck' | 'weave', _dir: number) {}
  onCombo(name: string) {
    this.momentumUntil = this.time + 3.5;
    this.prompt(`COMBO! ${name}`, '#f6c544', '×1.35 momentum');
    audio.voice('combo');
  }
  /** Keyboard/gamepad drills need their own combo tracking (webcam combos come from the recogniser). */
  trackCombo(hand: Side, kind: PunchKind) {
    const lead = hand === this.ctx.player.anim.lead();
    const num = kind === 'jab' ? 1 : kind === 'cross' ? 2 : kind === 'hook' ? (lead ? 3 : 4) : lead ? 5 : 6;
    const c = this.combos.push(num, this.time);
    if (c) this.onCombo(c.name);
  }
  update(dt: number) {
    if (this.running) this.time += dt;
    this.clock += dt;
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.t <= this.clock);
      if (due.length) {
        this.timers = this.timers.filter((x) => x.t > this.clock);
        due.forEach((x) => x.fn());
      }
    }
  }
  stats(): [string, string][] {
    return [];
  }
  get done() {
    return this.duration > 0 && this.time >= this.duration;
  }
  medal(): Medal | null {
    const [b, s, g] = this.info.medals;
    return this.score >= g ? 'gold' : this.score >= s ? 'silver' : this.score >= b ? 'bronze' : null;
  }
  dispose() {}
}


// ------------------------------------------------------------------ 1. heavy bag
export class HeavyBagDrill extends Drill {
  readonly id = 'heavyBag' as const;
  private punches = 0;
  private maxForce = 0;
  private sumForce = 0;
  target() {
    return this.ctx.gym.heavyBag.surface();
  }
  onPunch(hand: Side, kind: PunchKind, power: number, tImpact: number) {
    this.at(() => {
      if (!this.running) return;
      const mult = { jab: 0.7, cross: 1.05, hook: 1.1, uppercut: 1.0 }[kind];
      const mom = this.time < this.momentumUntil ? 1.35 : 1;
      const lbs = Math.round((180 + power * 900) * mult * mom);
      this.punches++;
      this.maxForce = Math.max(this.maxForce, lbs);
      this.sumForce += lbs;
      this.score += lbs / 10;
      const root = this.ctx.player.boxer.root;
      const local = kind === 'hook' ? new THREE.Vector3(hand === 0 ? -1 : 1, 0, 0.5) : kind === 'uppercut' ? new THREE.Vector3(0, 0.6, 0.7) : new THREE.Vector3(0, 0, 1);
      const dir = local.transformDirection(root.matrixWorld);
      this.ctx.gym.heavyBag.hit(dir, power * mult * mom, kind === 'hook' ? (hand === 0 ? 1 : -1) : 0);
      const p = this.ctx.gym.heavyBag.surface();
      audio.bagHit(Math.min(1, power * mult), p);
      this.ctx.fx.flash(p, power * 0.6, '#ffe2a8');
      this.ctx.shake(0.12 + power * 0.2);
      useDrillHud.getState().set({ big: `${lbs} LBS` });
    }, tImpact);
  }
  stats(): [string, string][] {
    return [
      ['Punches', `${this.punches}`],
      ['Max force', `${this.maxForce} lbs`],
      ['Avg force', `${this.punches ? Math.round(this.sumForce / this.punches) : 0} lbs`],
    ];
  }
}

// ------------------------------------------------------------------ 2. speed bag
export class SpeedBagDrill extends Drill {
  readonly id = 'speedBag' as const;
  duration = 45;
  private bpm = 132;
  private lastBeat = -1;
  private streak = 0;
  private best = 0;
  private lastHand: Side | null = null;
  private hits = { perfect: 0, good: 0, miss: 0 };
  private wasFast: [boolean, boolean] = [false, false];
  target() {
    return this.ctx.gym.speedBag.surface();
  }
  // rhythm drill: alternating hands is the point, not a named combination
  onCombo() {}
  trackCombo() {}
  private beatLen() {
    return 60 / this.bpm;
  }
  tap(hand: Side) {
    if (!this.running) return;
    const bl = this.beatLen();
    const phase = this.time % bl;
    const off = Math.min(phase, bl - phase);
    const q = off < 0.075 ? 'perfect' : off < 0.15 ? 'good' : 'miss';
    this.hits[q]++;
    if (q === 'miss') {
      this.streak = 0;
      this.prompt('OFF BEAT', '#ff5a36');
    } else {
      this.streak++;
      this.best = Math.max(this.best, this.streak);
      const alt = this.lastHand !== null && this.lastHand !== hand ? 1.2 : 1;
      this.score += (q === 'perfect' ? 100 : 60) * (1 + this.streak * 0.04) * alt;
      if (q === 'perfect' && this.streak % 8 === 0) this.prompt(`${this.streak} STREAK!`, '#36e07a');
    }
    this.lastHand = hand;
    this.ctx.gym.speedBag.hit(0.5 + Math.random() * 0.3);
    audio.speedBagTap(this.target());
    this.bpm = Math.min(176, 132 + Math.floor(this.time / 8) * 8);
    useDrillHud.getState().set({ streak: this.streak, big: q.toUpperCase() });
  }
  onPunch(hand: Side, _k: PunchKind, _p: number, tImpact: number) {
    this.at(() => this.tap(hand), Math.min(0.08, tImpact));
  }
  update(dt: number) {
    super.update(dt);
    if (!this.running) return;
    const bl = this.beatLen();
    const beat = Math.floor(this.time / bl);
    if (beat !== this.lastBeat) {
      this.lastBeat = beat;
      audio.click(beat % 4 === 0);
    }
    useDrillHud.getState().set({ beat: (this.time % bl) / bl });
    // webcam: small fast hand flicks near the face also count as taps (not only full punches)
    if (this.ctx.input === 'webcam') {
      const st = poseEngine.players[0].recognizer.state;
      for (const s of [0, 1] as const) {
        const fast = st.wristSpeed[s] > 1.0 && st.wristRel[s].y > -0.12;
        if (fast && !this.wasFast[s]) {
          this.ctx.player.anim.throwPunch(s, 'jab', { speed: 1.6 });
          this.tap(s);
        }
        this.wasFast[s] = st.wristSpeed[s] > 0.6;
      }
    }
  }
  stats(): [string, string][] {
    return [
      ['Perfect', `${this.hits.perfect}`],
      ['Good', `${this.hits.good}`],
      ['Off beat', `${this.hits.miss}`],
      ['Best streak', `${this.best}`],
      ['Tempo', `${this.bpm} bpm`],
    ];
  }
}

// ------------------------------------------------------------------ 3. double-end bag
type Zone = 'centre' | 'left' | 'right' | 'low';
export class DoubleEndDrill extends Drill {
  readonly id = 'doubleEnd' as const;
  private zone: Zone = 'centre';
  private zoneT = 0;
  private state: 'target' | 'rebound' | 'wait' = 'wait';
  private reboundAt = 0;
  private slipped = false;
  private hits = 0;
  private wrong = 0;
  private tagged = 0;
  private slips = 0;
  private reactSum = 0;
  target() {
    const p = this.ctx.gym.doubleEnd.surface();
    if (this.zone === 'low') p.y -= 0.12;
    return p;
  }
  start() {
    super.start();
    this.nextTarget(0.6);
  }
  private nextTarget(delay: number) {
    this.state = 'wait';
    this.at(() => {
      if (!this.running) return;
      const zones: Zone[] = ['centre', 'centre', 'left', 'right', 'low'];
      this.zone = zones[Math.floor(Math.random() * zones.length)];
      this.zoneT = this.time;
      this.state = 'target';
      const need = { centre: 'STRAIGHT', left: 'LEFT HOOK', right: 'RIGHT HOOK', low: 'UPPERCUT' }[this.zone];
      this.prompt(need, '#36e07a', 'hit the glowing target');
      // nudge the bag toward the zone
      const root = this.ctx.player.boxer.root;
      const side = this.zone === 'left' ? new THREE.Vector3(0.6, 0, 0) : this.zone === 'right' ? new THREE.Vector3(-0.6, 0, 0) : new THREE.Vector3(0, this.zone === 'low' ? -0.4 : 0, 0);
      this.ctx.gym.doubleEnd.hit(side.transformDirection(root.matrixWorld), 0.15);
    }, delay);
  }
  onPunch(hand: Side, kind: PunchKind, power: number, tImpact: number) {
    if (this.state !== 'target') return;
    this.at(() => {
      if (!this.running || this.state !== 'target') return;
      // player's left hand hooks to the bag's right side from the player's view
      const ok =
        (this.zone === 'centre' && (kind === 'jab' || kind === 'cross')) ||
        (this.zone === 'low' && kind === 'uppercut') ||
        (this.zone === 'left' && kind === 'hook' && hand === 0) ||
        (this.zone === 'right' && kind === 'hook' && hand === 1);
      const p = this.ctx.gym.doubleEnd.surface();
      const root = this.ctx.player.boxer.root;
      const fwd = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
      if (!ok) {
        this.wrong++;
        this.score = Math.max(0, this.score - 20);
        audio.block(0.3, p);
        this.prompt('WRONG PUNCH', '#ff5a36', `needed: ${{ centre: 'jab / cross', left: 'left hook', right: 'right hook', low: 'uppercut' }[this.zone]}`);
        return;
      }
      const react = this.time - this.zoneT;
      this.hits++;
      this.reactSum += react;
      this.score += Math.round(100 + Math.max(0, 1.5 - react) * 80 + power * 40);
      this.ctx.gym.doubleEnd.hit(fwd, 0.7 + power);
      audio.bagHit(0.4 + power * 0.4, p);
      this.ctx.fx.flash(p, 0.4, '#b8ffd0');
      useDrillHud.getState().set({ big: `${Math.round(react * 1000)} ms` });
      // the bag snaps back — slip it!
      this.state = 'rebound';
      this.slipped = false;
      this.reboundAt = this.time + 0.42 + Math.random() * 0.2;
      this.at(() => this.prompt('SLIP!', '#f6c544', 'move your head off the line'), 0.12);
    }, tImpact);
  }
  onDefense(kind: 'slip' | 'duck' | 'weave') {
    if (this.state === 'rebound' && this.time > this.reboundAt - 0.4) {
      this.slipped = true;
      void kind;
    }
  }
  update(dt: number) {
    super.update(dt);
    const ring = this.ctx.gym.doubleEnd.ring;
    const m = ring.material as THREE.MeshBasicMaterial;
    m.opacity = this.state === 'target' ? 0.6 + Math.sin(this.time * 12) * 0.3 : 0;
    m.color.set(this.state === 'target' ? '#36e07a' : '#f6c544');
    ring.lookAt(this.ctx.player.boxer.headWorld());
    if (!this.running) return;
    // continuous slip state also counts (keyboard hold / webcam lean)
    const a = this.ctx.player.anim;
    if (this.state === 'rebound' && (Math.abs(a.slipTarget) > 0.5 || a.duckTarget > 0.5) && this.time > this.reboundAt - 0.4) this.slipped = true;
    if (this.state === 'rebound' && this.time >= this.reboundAt) {
      if (this.slipped) {
        this.slips++;
        this.score += 60;
        this.prompt('SLIPPED!', '#36e07a', '+60');
        audio.whoosh(0.7);
      } else {
        this.tagged++;
        this.score = Math.max(0, this.score - 50);
        this.prompt('TAGGED!', '#ff3b3b', 'keep your head moving');
        audio.punchHit(0.4);
        this.ctx.shake(0.5);
        a.hitReact(new THREE.Vector3(0, 0, 1), 0.6);
      }
      this.nextTarget(this.slipped ? 0.25 : 0.6);
    }
    if (this.state === 'target' && this.time - this.zoneT > 2.6) this.nextTarget(0.1);
  }
  stats(): [string, string][] {
    return [
      ['Clean hits', `${this.hits}`],
      ['Avg reaction', `${this.hits ? Math.round((this.reactSum / this.hits) * 1000) : 0} ms`],
      ['Rebounds slipped', `${this.slips}`],
      ['Tagged', `${this.tagged}`],
      ['Wrong punch', `${this.wrong}`],
    ];
  }
}

// ------------------------------------------------------------------ 4. punch mitts
type Step = { t: 'p'; n: number } | { t: 'slip'; dir: 1 | -1 | 0 } | { t: 'duck' };
const CALLS: { say: string; text: string; steps: Step[] }[] = [
  { say: 'One, two!', text: '1-2', steps: [{ t: 'p', n: 1 }, { t: 'p', n: 2 }] },
  { say: 'One, two, three!', text: '1-2-3', steps: [{ t: 'p', n: 1 }, { t: 'p', n: 2 }, { t: 'p', n: 3 }] },
  { say: 'Double jab, cross!', text: '1-1-2', steps: [{ t: 'p', n: 1 }, { t: 'p', n: 1 }, { t: 'p', n: 2 }] },
  { say: 'Two, three, two!', text: '2-3-2', steps: [{ t: 'p', n: 2 }, { t: 'p', n: 3 }, { t: 'p', n: 2 }] },
  { say: 'Slip left, two, three!', text: 'SLIP LEFT, 2-3', steps: [{ t: 'slip', dir: 1 }, { t: 'p', n: 2 }, { t: 'p', n: 3 }] },
  { say: 'Slip right, three, two!', text: 'SLIP RIGHT, 3-2', steps: [{ t: 'slip', dir: -1 }, { t: 'p', n: 3 }, { t: 'p', n: 2 }] },
  { say: 'Duck, three, two!', text: 'DUCK, 3-2', steps: [{ t: 'duck' }, { t: 'p', n: 3 }, { t: 'p', n: 2 }] },
  { say: 'Jab, uppercut, hook!', text: '1-6-3', steps: [{ t: 'p', n: 1 }, { t: 'p', n: 6 }, { t: 'p', n: 3 }] },
  { say: 'Uppercut, hook!', text: '5-4', steps: [{ t: 'p', n: 5 }, { t: 'p', n: 4 }] },
];

export class MittsDrill extends Drill {
  readonly id = 'mitts' as const;
  private call: (typeof CALLS)[number] | null = null;
  private step = 0;
  private callT = 0;
  private done_ = 0;
  private failed = 0;
  private reactSum = 0;
  private waitUntil = 0;
  target() {
    const coach = this.ctx.coach!;
    const n = this.expected();
    // punch the mitt the coach is presenting
    const side: Side = n === 1 || n === 3 || n === 5 ? 0 : 1;
    return coach.boxer.gloves[side === 0 ? 1 : 0].getWorldPosition(new THREE.Vector3());
  }
  private expected(): number {
    const s = this.call?.steps[this.step];
    return s && s.t === 'p' ? s.n : 1;
  }
  start() {
    super.start();
    this.waitUntil = this.time + 0.8;
  }
  private nextCall() {
    let c = CALLS[Math.floor(Math.random() * CALLS.length)];
    if (this.done_ < 2) c = CALLS[Math.floor(Math.random() * 3)];
    this.call = c;
    this.step = 0;
    this.callT = this.time;
    this.prompt(c.text, '#f6c544', 'coach calls it — execute!');
    audio.speak(c.say, { pitch: 1.0, rate: 1.15, force: true });
  }
  private advance(ok: boolean) {
    if (!this.call) return;
    if (!ok) {
      this.failed++;
      this.prompt('AGAIN!', '#ff5a36', this.call.text);
      this.step = 0;
      this.callT = this.time;
      return;
    }
    this.step++;
    audio.play('punch_medium_' + Math.floor(Math.random() * 5), { vol: 0.5, rate: 1.2 });
    if (this.step >= this.call.steps.length) {
      const t = this.time - this.callT;
      this.reactSum += t;
      this.done_++;
      const pts = Math.round(this.call.steps.length * 100 * Math.max(0.6, 2.2 - t * 0.5));
      this.score += pts;
      this.prompt('GOOD!', '#36e07a', `+${pts} · ${t.toFixed(2)} s`);
      useDrillHud.getState().set({ big: `${t.toFixed(2)} s` });
      this.call = null;
      this.waitUntil = this.time + 0.7;
    }
  }
  onPunch(hand: Side, kind: PunchKind, power: number, tImpact: number) {
    const lead = hand === this.ctx.player.anim.lead();
    const num = kind === 'jab' ? 1 : kind === 'cross' ? 2 : kind === 'hook' ? (lead ? 3 : 4) : lead ? 5 : 6;
    this.at(() => {
      if (!this.running || !this.call) return;
      const s = this.call.steps[this.step];
      if (!s || s.t !== 'p') return;
      // a jab thrown for "2" etc. is wrong; hooks/uppercuts accept either hand's number pair loosely for 3/4 and 5/6
      const ok = s.n === num || (s.n >= 3 && Math.ceil(s.n / 2) === Math.ceil(num / 2) && Math.abs(s.n - num) === 1 && this.done_ < 1);
      const mitt = this.target();
      this.ctx.fx.flash(mitt, 0.35 + power * 0.3, '#ffe2a8');
      audio.punchHit(0.3 + power * 0.4, mitt);
      this.advance(ok);
    }, tImpact);
  }
  onDefense(kind: 'slip' | 'duck' | 'weave', dir: number) {
    if (!this.call) return;
    const s = this.call.steps[this.step];
    if (!s) return;
    if (s.t === 'slip' && (kind === 'slip' || kind === 'weave') && (s.dir === 0 || Math.sign(dir) === s.dir)) this.advance(true);
    else if (s.t === 'duck' && (kind === 'duck' || kind === 'weave')) this.advance(true);
  }
  update(dt: number) {
    super.update(dt);
    const coach = this.ctx.coach;
    if (coach) {
      // coach presents the mitts for the next expected punch
      const a = coach.anim;
      const h = coach.boxer.pelvisHeight;
      const n = this.expected();
      const s = this.call?.steps[this.step];
      const hands: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0.2, h + 0.5, 0.32), new THREE.Vector3(-0.2, h + 0.5, 0.32)];
      if (this.call && s?.t === 'p') {
        // coach's hands mirror the punch: jab → coach's right mitt (player's left hand lands on it)
        const coachSide: Side = n === 1 || n === 3 || n === 5 ? 1 : 0;
        const sx = coachSide === 0 ? 1 : -1;
        if (n <= 2) hands[coachSide] = new THREE.Vector3(sx * 0.12, h + 0.62, 0.45);
        else if (n <= 4) hands[coachSide] = new THREE.Vector3(sx * 0.32, h + 0.6, 0.38);
        else hands[coachSide] = new THREE.Vector3(sx * 0.1, h + 0.35, 0.42);
      }
      if (this.call && s && s.t !== 'p') {
        // swipe at the player so they have something to slip / duck
        if (!a.isPunching()) a.throwPunch(s.t === 'duck' ? 0 : 1, s.t === 'duck' ? 'hook' : 'jab', { windup: 0.25, speed: 0.6 });
      }
      a.mocap = { hands, slip: 0, duck: 0, lean: 0, twist: 0 };
      a.mocapWeight = 1;
    }
    if (!this.running) return;
    if (!this.call && this.time >= this.waitUntil) this.nextCall();
    if (this.call && this.time - this.callT > 2.4 + this.call.steps.length * 0.7) {
      this.failed++;
      this.prompt('TOO SLOW!', '#ff5a36', this.call.text);
      this.call = null;
      this.waitUntil = this.time + 0.8;
    }
  }
  stats(): [string, string][] {
    return [
      ['Calls completed', `${this.done_}`],
      ['Avg time', `${this.done_ ? (this.reactSum / this.done_).toFixed(2) : '–'} s`],
      ['Misses', `${this.failed}`],
    ];
  }
}

// ------------------------------------------------------------------ 5. jump rope
export class JumpRopeDrill extends Drill {
  readonly id = 'jumpRope' as const;
  duration = 45;
  readonly rope = new THREE.Group();
  private ropeMesh: THREE.Mesh;
  private angle = 0;
  private jumps = 0;
  private streak = 0;
  private best = 0;
  private air = 0; // current jump height
  private airVel = 0;
  private lastJump = -10;
  private intervals: number[] = [];
  private ySig: { t: number; y: number }[] = [];
  private nextRopeT = 0.6;
  private trips = 0;
  private keyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.code === 'KeyQ' || e.code === 'KeyW') {
      e.preventDefault();
      this.jump();
    }
  };
  constructor(ctx: DrillCtx) {
    super(ctx);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI;
      // superellipse loop: the rope keeps its width beside the body and passes under the feet
      const c = Math.cos(a);
      const sn = Math.sin(a);
      pts.push(new THREE.Vector3(-0.44 * Math.sign(c) * Math.pow(Math.abs(c), 0.35), -1.02 * Math.pow(sn, 0.7), -sn * 0.05));
    }
    this.ropeMesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.017, 8), new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.4, emissive: '#5a4200' }));
    this.ropeMesh.castShadow = true;
    this.rope.add(this.ropeMesh);
    window.addEventListener('keydown', this.keyDown);
  }
  target() {
    return this.ctx.player.boxer.headWorld().add(new THREE.Vector3(0, 0, 1));
  }
  private jump() {
    if (!this.running || this.air > 0.02) return;
    this.airVel = 1.6;
    const t = this.time;
    const iv = t - this.lastJump;
    this.lastJump = t;
    // keyboard: the rope must be near the feet when you jump
    if (this.ctx.input !== 'webcam') {
      const off = Math.abs(t - this.nextRopeT);
      if (off > 0.18) {
        this.trip();
        return;
      }
      this.nextRopeT = t + 0.5;
    }
    this.count(iv);
  }
  private count(iv: number) {
    this.jumps++;
    if (iv > 0.2 && iv < 1.0) {
      this.intervals.push(iv);
      if (this.intervals.length > 6) this.intervals.shift();
    }
    const avg = this.intervals.reduce((a, b) => a + b, 0) / Math.max(1, this.intervals.length);
    const even = this.intervals.length < 3 || Math.abs(iv - avg) < 0.16;
    this.streak = even ? this.streak + 1 : 1;
    this.best = Math.max(this.best, this.streak);
    this.score = this.jumps;
    if (this.streak > 0 && this.streak % 10 === 0) this.prompt(`${this.streak} IN A ROW!`, '#36e07a');
    audio.step(true);
    useDrillHud.getState().set({ streak: this.streak, big: `${this.jumps}` });
  }
  private trip() {
    this.trips++;
    this.streak = 0;
    this.prompt('TRIPPED!', '#ff5a36', 'jump when the rope reaches your feet');
    this.nextRopeT = this.time + 0.9;
    useDrillHud.getState().set({ streak: 0 });
  }
  update(dt: number) {
    super.update(dt);
    const B = this.ctx.player.boxer;
    const a = this.ctx.player.anim;
    // physics of the hop
    this.airVel -= 9.8 * dt;
    this.air = Math.max(0, this.air + this.airVel * dt);
    if (this.air === 0) this.airVel = 0;
    B.root.position.y = this.ctx.gym.stations.jumpRope.player.y + this.air;
    // webcam jump detection: bounce of the hips in the image while the hands stay at hip level
    if (this.running && this.ctx.input === 'webcam') {
      const s = poseEngine.players[0].sample;
      const st = poseEngine.players[0].recognizer.state;
      if (s) {
        const y = (s.image[LM.leftHip * 4 + 1] + s.image[LM.rightHip * 4 + 1] + s.image[LM.nose * 4 + 1]) / 3;
        this.ySig.push({ t: this.time, y });
        while (this.ySig.length && this.time - this.ySig[0].t > 0.7) this.ySig.shift();
        const ys = this.ySig.map((p) => p.y);
        const amp = Math.max(...ys) - Math.min(...ys);
        const n = this.ySig.length;
        const handsLow = st.wristRel[0].y < -0.18 && st.wristRel[1].y < -0.18;
        if (n > 4 && amp > 0.012 && handsLow) {
          const mid = this.ySig[n - 2].y;
          // local minimum in image y = top of the jump
          if (mid < this.ySig[n - 3].y && mid <= this.ySig[n - 1].y && this.time - this.lastJump > 0.22) {
            const iv = this.time - this.lastJump;
            this.lastJump = this.time;
            this.airVel = 1.4;
            this.count(iv);
            this.angle = Math.PI * 0.9; // phase-lock the rope under the feet
          }
        }
      }
    }
    // rope turns once per jump cycle
    const period = this.ctx.input === 'webcam' ? Math.max(0.35, this.intervals.length ? this.intervals[this.intervals.length - 1] : 0.5) : 0.5;
    if (this.running) {
      if (this.ctx.input !== 'webcam') {
        const ph = 1 - (this.nextRopeT - this.time) / 0.5;
        this.angle = Math.PI * (ph * 2 - 0.1);
        if (this.time > this.nextRopeT + 0.2) this.trip();
      } else this.angle += (dt / period) * Math.PI * 2;
    }
    const hipY = B.pelvisHeight - 0.02;
    this.rope.position.set(0, hipY + this.air, 0.12).applyMatrix4(new THREE.Matrix4().makeRotationY(B.root.rotation.y)).add(new THREE.Vector3(B.root.position.x, 0, B.root.position.z));
    this.rope.rotation.set(-this.angle, B.root.rotation.y, 0, 'YXZ');
    // hands low at the hips, circling with the rope
    const c = Math.cos(this.angle) * 0.04;
    const s2 = Math.sin(this.angle) * 0.04;
    a.mocap = {
      hands: [new THREE.Vector3(0.38, hipY + 0.02 + s2, 0.12 + c), new THREE.Vector3(-0.38, hipY + 0.02 + s2, 0.12 + c)],
      slip: 0,
      duck: 0,
      lean: 0.1,
      twist: 0,
    };
    a.mocapWeight = 1;
    a.moveSpeed = 0;
  }
  stats(): [string, string][] {
    return [
      ['Jumps', `${this.jumps}`],
      ['Best streak', `${this.best}`],
      ['Trips', `${this.trips}`],
    ];
  }
  /** Permanent stamina boost earned this session (0..0.03). */
  staminaReward() {
    return Math.min(0.03, this.best * 0.0006 + this.jumps * 0.0002);
  }
  dispose() {
    window.removeEventListener('keydown', this.keyDown);
  }
}

// ------------------------------------------------------------------ 6. shadowboxing
export class ShadowDrill extends Drill {
  readonly id = 'shadow' as const;
  duration = 90;
  readonly skeleton: THREE.LineSegments;
  private positions: Float32Array;
  private counts: Record<string, number> = {};
  private tipCooldown = 0;
  private lowGuardT = 0;
  private wideT = 0;
  private lastHeadMove = 0;
  private punchesSinceMove = 0;
  private twistBase = 0;
  constructor(ctx: DrillCtx) {
    super(ctx);
    this.positions = new Float32Array(POSE_EDGES.length * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.skeleton = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#3f8cff', toneMapped: false }));
    this.skeleton.frustumCulled = false;
  }
  target() {
    return this.ctx.gym.stations.shadow.target.clone();
  }
  private tip(text: string) {
    if (this.time < this.tipCooldown) return;
    this.tipCooldown = this.time + 4.5;
    useDrillHud.getState().set({ tip: text });
    audio.speak(text, { coach: true, pitch: 0.95 });
  }
  onPunch(hand: Side, kind: PunchKind, power: number) {
    const lead = hand === this.ctx.player.anim.lead();
    const num = kind === 'jab' ? 1 : kind === 'cross' ? 2 : kind === 'hook' ? (lead ? 3 : 4) : lead ? 5 : 6;
    const label = PUNCH_LABEL[num];
    this.counts[label] = (this.counts[label] ?? 0) + 1;
    this.score += 1;
    this.punchesSinceMove++;
    useDrillHud.getState().set({ big: label });
    if (this.ctx.input === 'webcam') {
      const st = poseEngine.players[0].recognizer.state;
      const rear: Side = this.ctx.player.anim.rear();
      if (kind === 'jab' && (st.wristRel[rear].y < -0.14 || Math.abs(st.wristRel[rear].x) > 0.28)) this.tip('Keep your rear hand glued to your chin while jabbing!');
      else if (kind === 'cross' && Math.abs(st.twist - this.twistBase) < 0.12) this.tip('Turn your hips and shoulders into the cross!');
      else if (power > 0.75 && Math.random() < 0.3) this.tip(kind === 'jab' ? 'Sharp jab! Snap it back to your guard.' : 'That one had power behind it!');
    } else if (power > 0.8 && Math.random() < 0.2) this.tip('Good. Now put it in a combination.');
  }
  onCombo(name: string) {
    super.onCombo(name);
    this.score += 3;
  }
  onDefense(kind: 'slip' | 'duck' | 'weave') {
    this.score += 1;
    this.counts[kind.toUpperCase()] = (this.counts[kind.toUpperCase()] ?? 0) + 1;
    this.lastHeadMove = this.time;
    this.punchesSinceMove = 0;
    useDrillHud.getState().set({ big: kind === 'weave' ? 'BOB & WEAVE' : kind.toUpperCase() });
  }
  update(dt: number) {
    super.update(dt);
    const p = poseEngine.players[0];
    const st = p.recognizer.state;
    const s = p.sample;
    const B = this.ctx.player.boxer;
    // hologram skeleton next to the fighter (world landmarks, metres, body frame → fighter space)
    if (s && this.ctx.input === 'webcam') {
      const base = new THREE.Vector3(-0.95, 1.0, 0.25);
      POSE_EDGES.forEach(([a, b], i) => {
        for (const [k, idx] of [[0, a], [1, b]] as const) {
          const v = new THREE.Vector3(s.world[idx * 3], -s.world[idx * 3 + 1], -s.world[idx * 3 + 2]).add(base);
          B.root.localToWorld(v);
          this.positions.set([v.x, v.y, v.z], i * 6 + k * 3);
        }
      });
      this.skeleton.geometry.attributes.position.needsUpdate = true;
      (this.skeleton.material as THREE.LineBasicMaterial).color.set(STATE_COLORS_HEX[st.color]);
      this.skeleton.visible = true;
      if (!this.ctx.player.anim.isPunching()) this.twistBase += (st.twist - this.twistBase) * Math.min(1, dt);
      // continuous form checks
      const low = st.wristRel[0].y < -0.22 && st.wristRel[1].y < -0.22;
      this.lowGuardT = low ? this.lowGuardT + dt : 0;
      if (this.lowGuardT > 1.5) this.tip('Hands up! Protect your chin.');
      const wide = Math.abs(st.wristRel[0].x) > 0.3 || Math.abs(st.wristRel[1].x) > 0.3;
      this.wideT = wide && !this.ctx.player.anim.isPunching() ? this.wideT + dt : 0;
      if (this.wideT > 1.5) this.tip('Tuck your elbows in and keep the guard tight.');
    } else this.skeleton.visible = false;
    if (this.running && this.punchesSinceMove >= 6 && this.time - this.lastHeadMove > 5) {
      this.tip('Move your head after you punch! Slip or roll under.');
      this.punchesSinceMove = 0;
    }
    useDrillHud.getState().set({ lines: Object.entries(this.counts).map(([k, v]) => [k, `${v}`] as [string, string]) });
  }
  stats(): [string, string][] {
    return Object.entries(this.counts).map(([k, v]) => [k, `${v}`]);
  }
}

export function makeDrill(id: DrillId, ctx: DrillCtx): Drill {
  switch (id) {
    case 'heavyBag':
      return new HeavyBagDrill(ctx);
    case 'speedBag':
      return new SpeedBagDrill(ctx);
    case 'doubleEnd':
      return new DoubleEndDrill(ctx);
    case 'mitts':
      return new MittsDrill(ctx);
    case 'jumpRope':
      return new JumpRopeDrill(ctx);
    case 'shadow':
    default:
      return new ShadowDrill(ctx);
  }
}
