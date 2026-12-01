import * as THREE from 'three';
import type { PunchKind } from '../three/boxer/animator';
import type { Side } from '../three/boxer/Boxer';
import { poseEngine } from '../pose/PoseEngine';
import { ComboTracker } from '../pose/combos';
import type { GestureEvent } from '../pose/types';
import type { Fight, FighterSim } from './fight';

/**
 * Human input → fighter actions. Webcam (pose), keyboard and gamepad controllers all drive the same Fight
 * API, so every mode (career, 2-player, sparring, gym drills) supports all three.
 */

export interface Controller {
  update(dt: number): void;
  dispose(): void;
  readonly kind: 'webcam' | 'keyboard' | 'gamepad' | 'ai';
}

/** Generic sink so the gym drills can reuse the controllers without a Fight. */
export interface ActionSink {
  punch(hand: Side, kind: PunchKind, power: number): void;
  combo?(name: string): void;
  clinch?(): void;
  weave?(dir: 1 | -1): void;
  slip?(dir: 1 | -1): void;
  duck?(): void;
  stance?(s: 1 | -1): void;
  recover?(amount: number): void;
}

const NUM = (kind: PunchKind, lead: boolean) => (kind === 'jab' ? 1 : kind === 'cross' ? 2 : kind === 'hook' ? (lead ? 3 : 4) : lead ? 5 : 6);

export function fightSink(fight: Fight, me: FighterSim, trackCombos = false): ActionSink {
  const combos = new ComboTracker();
  return {
    punch: (hand, kind, power) => {
      const ok = fight.punch(me, hand, kind, { power });
      if (ok && trackCombos) {
        const c = combos.push(NUM(kind, hand === me.anim.lead()), fight.time);
        if (c) fight.combo(me, c.name);
      }
    },
    combo: (name) => fight.combo(me, name),
    clinch: () => fight.requestClinch(me),
    weave: (dir) => {
      fight.weave(me);
      me.anim.weave = dir;
    },
    stance: (s) => fight.switchStance(me, s),
    recover: (amount) => fight.recover(me, amount),
  };
}

/** Defensive state written by controllers every frame. */
export interface DefenseState {
  block: boolean;
  slipDir: -1 | 0 | 1;
  duck: boolean;
}

// ------------------------------------------------------------------------------------------------
export class PoseController implements Controller {
  readonly kind = 'webcam';
  private off: () => void;
  private twistBase = 0;
  readonly def: DefenseState = { block: false, slipDir: 0, duck: false };
  mirror = true;

  constructor(
    private player: 0 | 1,
    private me: { anim: FighterSim['anim'] } & Partial<DefenseState>,
    private sink: ActionSink,
  ) {
    this.off = poseEngine.on((p, ev) => {
      if (p === this.player) this.handle(ev);
    });
  }

  private handle(ev: GestureEvent) {
    switch (ev.type) {
      case 'strike':
        this.sink.punch(ev.side, ev.kind, ev.power);
        break;
      case 'combo':
        this.sink.combo?.(ev.name);
        break;
      case 'weave':
        this.sink.weave?.(ev.dir);
        break;
      case 'slip':
        this.sink.slip?.(ev.dir);
        break;
      case 'duck':
        this.sink.duck?.();
        break;
      case 'clinch':
        this.sink.clinch?.();
        break;
      case 'stance':
        this.sink.stance?.(ev.stance);
        break;
    }
  }

  get recognizer() {
    return poseEngine.players[this.player].recognizer;
  }

  update(dt: number) {
    const rec = this.recognizer;
    const st = rec.state;
    const a = this.me.anim;
    const tracked = st.tracked && !!rec.calib;
    this.def.block = tracked && st.block;
    this.def.slipDir = tracked ? st.slipping : 0;
    this.def.duck = tracked && st.ducking;
    Object.assign(this.me, this.def);
    a.block = this.def.block ? 1 : 0;
    a.slipTarget = tracked ? st.slip * 0.95 : 0;
    a.duckTarget = tracked ? Math.min(1, st.duck * 0.9) : 0;
    if (tracked && this.mirror && rec.calib) {
      if (!a.isPunching()) this.twistBase += (st.twist - this.twistBase) * Math.min(1, dt * 0.5);
      const scale = a.boxer.armLength / rec.calib.armLength;
      const hands: [THREE.Vector3, THREE.Vector3] = [0, 1].map((s) => {
        const sh = a.boxer.shoulderLocal(s as Side);
        const w = st.wristRel[s];
        return new THREE.Vector3(sh.x + w.x * scale, sh.y + w.y * scale, sh.z + w.z * scale + 0.04);
      }) as [THREE.Vector3, THREE.Vector3];
      a.mocap = { hands, slip: st.slip * 0.95, duck: Math.min(1, st.duck * 0.9), lean: st.lean, twist: -(st.twist - this.twistBase) * 0.8 };
      a.mocapWeight = THREE.MathUtils.damp(a.mocapWeight, 1, 6, dt);
    } else {
      a.mocapWeight = THREE.MathUtils.damp(a.mocapWeight, 0, 6, dt);
    }
    // knock-down recovery: pump the hands, keep the head steady
    if (tracked) {
      const pumpRate = (st.wristSpeed[0] + st.wristSpeed[1]) * 0.11 + (st.headSpeed < 0.25 ? 0.05 : 0);
      this.sink.recover?.(pumpRate * dt);
    }
  }

  dispose() {
    this.off();
  }
}

// ------------------------------------------------------------------------------------------------
export interface KeyMap {
  jab: string;
  cross: string;
  leadHook: string;
  rearHook: string;
  leadUpper: string;
  rearUpper: string;
  block: string[];
  slipLeft: string[];
  slipRight: string[];
  duck: string[];
  clinch: string;
  stance: string;
}

export const KEYS_P1: KeyMap = {
  jab: 'KeyQ',
  cross: 'KeyW',
  leadHook: 'KeyE',
  rearHook: 'KeyR',
  leadUpper: 'KeyA',
  rearUpper: 'KeyS',
  block: ['KeyD', 'ArrowUp'],
  slipLeft: ['KeyZ', 'ArrowLeft'],
  slipRight: ['KeyC', 'ArrowRight'],
  duck: ['KeyX', 'ArrowDown'],
  clinch: 'KeyV',
  stance: 'KeyF',
};

export const KEYS_P2: KeyMap = {
  jab: 'KeyU',
  cross: 'KeyI',
  leadHook: 'KeyO',
  rearHook: 'KeyP',
  leadUpper: 'KeyJ',
  rearUpper: 'KeyK',
  block: ['KeyL', 'Numpad8'],
  slipLeft: ['KeyM', 'Numpad4'],
  slipRight: ['Period', 'Numpad6'],
  duck: ['Comma', 'Numpad5'],
  clinch: 'Slash',
  stance: 'Semicolon',
};

export const KEY_LABELS = (m: KeyMap) => ({
  '1 Jab': m.jab,
  '2 Cross': m.cross,
  '3 Lead hook': m.leadHook,
  '4 Rear hook': m.rearHook,
  '5 Lead uppercut': m.leadUpper,
  '6 Rear uppercut': m.rearUpper,
  Block: m.block.join(' / '),
  'Slip L': m.slipLeft.join(' / '),
  'Slip R': m.slipRight.join(' / '),
  Duck: m.duck.join(' / '),
  Clinch: m.clinch,
});

export class KeyboardController implements Controller {
  readonly kind = 'keyboard';
  private held = new Set<string>();
  private slipUntil = 0;
  private slipDir: -1 | 1 = 1;
  private time = 0;
  readonly def: DefenseState = { block: false, slipDir: 0, duck: false };
  private down = (e: KeyboardEvent) => this.onDown(e);
  private up = (e: KeyboardEvent) => this.held.delete(e.code);

  constructor(
    private map: KeyMap,
    private me: { anim: FighterSim['anim'] } & Partial<DefenseState>,
    private sink: ActionSink,
  ) {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
  }

  private onDown(e: KeyboardEvent) {
    if (e.repeat) return;
    const m = this.map;
    const a = this.me.anim;
    const k = e.code;
    this.held.add(k);
    const punch = (hand: Side, kind: PunchKind) => {
      this.sink.punch(hand, kind, 0.55 + Math.random() * 0.35);
      this.sink.recover?.(0.075);
    };
    if (k === m.jab) punch(a.lead(), 'jab');
    else if (k === m.cross) punch(a.rear(), 'cross');
    else if (k === m.leadHook) punch(a.lead(), 'hook');
    else if (k === m.rearHook) punch(a.rear(), 'hook');
    else if (k === m.leadUpper) punch(a.lead(), 'uppercut');
    else if (k === m.rearUpper) punch(a.rear(), 'uppercut');
    else if (m.slipLeft.includes(k) || m.slipRight.includes(k)) {
      this.slipDir = m.slipLeft.includes(k) ? 1 : -1;
      this.slipUntil = this.time + 0.45;
      if (this.held.has(m.duck[0]) || this.held.has(m.duck[1])) this.sink.weave?.(this.slipDir);
      else this.sink.slip?.(this.slipDir);
    } else if (m.duck.includes(k)) this.sink.duck?.();
    else if (k === m.clinch) this.sink.clinch?.();
    else if (k === m.stance) this.sink.stance?.(a.stance === 1 ? -1 : 1);
    else return;
    e.preventDefault();
  }

  update(dt: number) {
    this.time += dt;
    const m = this.map;
    const has = (ks: string[]) => ks.some((k) => this.held.has(k));
    const slipHeld = has(m.slipLeft) ? 1 : has(m.slipRight) ? -1 : 0;
    const slip: -1 | 0 | 1 = slipHeld ? (slipHeld as 1 | -1) : this.time < this.slipUntil ? this.slipDir : 0;
    this.def.block = has(m.block);
    this.def.slipDir = slip;
    this.def.duck = has(m.duck);
    Object.assign(this.me, this.def);
    const a = this.me.anim;
    a.block = this.def.block ? 1 : 0;
    a.slipTarget = slip * 0.9;
    a.duckTarget = this.def.duck ? 0.9 : 0;
    a.mocapWeight = 0;
  }

  dispose() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
  }
}

// ------------------------------------------------------------------------------------------------
export class GamepadController implements Controller {
  readonly kind = 'gamepad';
  private prev: boolean[] = [];
  readonly def: DefenseState = { block: false, slipDir: 0, duck: false };
  private lastSlip = 0;

  constructor(
    private padIndex: number,
    private me: { anim: FighterSim['anim'] } & Partial<DefenseState>,
    private sink: ActionSink,
  ) {}

  update() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].filter(Boolean)[this.padIndex] ?? null;
    const a = this.me.anim;
    if (!pad) return;
    const b = pad.buttons.map((x) => x.pressed);
    const edge = (i: number) => b[i] && !this.prev[i];
    const punch = (hand: Side, kind: PunchKind) => {
      this.sink.punch(hand, kind, 0.55 + Math.random() * 0.35);
      this.sink.recover?.(0.075);
    };
    if (edge(2)) punch(a.lead(), 'jab'); // X / Square
    if (edge(3)) punch(a.rear(), 'cross'); // Y / Triangle
    if (edge(1)) punch(a.lead(), 'hook'); // B / Circle
    if (edge(5)) punch(a.rear(), 'hook'); // RB
    if (edge(0)) punch(a.rear(), 'uppercut'); // A / Cross
    if (edge(7)) punch(a.lead(), 'uppercut'); // RT
    if (edge(10) || edge(11)) this.sink.clinch?.();
    if (edge(9)) this.sink.stance?.(a.stance === 1 ? -1 : 1);
    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    const slip: -1 | 0 | 1 = lx < -0.5 || b[14] ? 1 : lx > 0.5 || b[15] ? -1 : 0;
    const duck = ly > 0.55 || b[13];
    if (slip && slip !== this.lastSlip) duck ? this.sink.weave?.(slip as 1 | -1) : this.sink.slip?.(slip as 1 | -1);
    if (duck && !this.def.duck) this.sink.duck?.();
    this.lastSlip = slip;
    this.def.block = b[4] || b[6];
    this.def.slipDir = slip;
    this.def.duck = duck;
    Object.assign(this.me, this.def);
    a.block = this.def.block ? 1 : 0;
    a.slipTarget = slip * 0.9;
    a.duckTarget = duck ? 0.9 : 0;
    a.mocapWeight = 0;
    this.prev = b;
  }

  dispose() {}
}
