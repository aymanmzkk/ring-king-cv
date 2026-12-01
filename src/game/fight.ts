import * as THREE from 'three';
import type { BoxerAnimator, PunchKind } from '../three/boxer/animator';
import type { Side } from '../three/boxer/Boxer';
import type { FighterProfile, Tier } from './roster';
import type { CompuBox, MatchConfig, MatchResult } from '../state/store';
import { scoreRound, decide, JUDGES, type RoundStats } from './judges';

/**
 * Fight simulation: punches are scheduled through the animator (so damage lands exactly when the glove
 * arrives), resolved against the defender's live defensive state, and fed into stamina / guard / chin,
 * combos, counters, clinches, knock-downs with a 10-count, rounds and the 10-point-must judges.
 */

export type Phase = 'intro' | 'preRound' | 'fighting' | 'clinch' | 'knockdown' | 'roundEnd' | 'result';
export type ImpactResult = 'hit' | 'blocked' | 'evaded';

export interface FighterSim {
  index: 0 | 1;
  profile: FighterProfile;
  anim: BoxerAnimator;
  human: boolean;
  tier: Tier;
  health: number;
  stamina: number;
  guard: number;
  staminaBonus: number;
  dmgFactor: number;
  // live defence (written by controllers every frame)
  block: boolean;
  slipDir: -1 | 0 | 1;
  duck: boolean;
  weaveUntil: number;
  // timers (fight time, seconds)
  counterUntil: number;
  momentumUntil: number;
  stunnedUntil: number;
  hurtUntil: number;
  guardBrokenUntil: number;
  lastHitT: number;
  lastPunchT: number;
  clinchCooldownUntil: number;
  queued: { hand: Side; kind: PunchKind; power: number; body: boolean } | null;
  down: boolean;
  knockdowns: number;
  roundKnockdowns: number;
  streak: number;
  streakT: number;
  stats: CompuBox;
  round: RoundStats;
  sparPoints: number;
  roundSparPoints: number;
}

export type FighterInit = Pick<FighterSim, 'profile' | 'anim' | 'human' | 'tier' | 'staminaBonus' | 'dmgFactor'>;

interface PendingImpact {
  t: number;
  attacker: FighterSim;
  hand: Side;
  kind: PunchKind;
  power: number;
  body: boolean;
  feint: boolean;
  counter: boolean;
  momentum: boolean;
}

export type FightEvent =
  | { type: 'punch'; attacker: 0 | 1; kind: PunchKind; hand: Side; tImpact: number; feint: boolean }
  | { type: 'impact'; attacker: 0 | 1; kind: PunchKind; result: ImpactResult; power: number; damage: number; counter: boolean; body: boolean; pos: THREE.Vector3; num: number }
  | { type: 'combo'; fighter: 0 | 1; name: string }
  | { type: 'knockdown'; fighter: 0 | 1 }
  | { type: 'count'; n: number }
  | { type: 'getUp'; fighter: 0 | 1 }
  | { type: 'clinch' }
  | { type: 'break' }
  | { type: 'roundStart'; round: number; final: boolean }
  | { type: 'roundEnd'; round: number; cards: [number, number][] }
  | { type: 'result'; result: MatchResult }
  | { type: 'guardBreak'; fighter: 0 | 1 }
  | { type: 'stance'; fighter: 0 | 1 }
  | { type: 'hitstop'; ms: number; slowmo: number }
  | { type: 'warning'; text: string };

const BASE_DAMAGE: Record<PunchKind, number> = { jab: 3.1, cross: 5.8, hook: 6.5, uppercut: 7.6 };
const STAMINA_COST: Record<PunchKind, number> = { jab: 2.6, cross: 5, hook: 6, uppercut: 6.5 };
export const isPower = (k: PunchKind) => k !== 'jab';

export function emptyCompuBox(): CompuBox {
  return { jabsThrown: 0, jabsLanded: 0, powerThrown: 0, powerLanded: 0, blocked: 0, evaded: 0, incoming: 0, knockdowns: 0, combos: 0, counters: 0, maxCombo: 0 };
}
function emptyRound(): RoundStats {
  return { landed: 0, powerLanded: 0, thrown: 0, incoming: 0, defended: 0, knockdownsScored: 0, combos: 0, counters: 0 };
}

const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Fight {
  readonly cfg: MatchConfig;
  readonly f: [FighterSim, FighterSim];
  phase: Phase = 'intro';
  time = 0;
  round = 1;
  clock: number;
  phaseT = 0;
  count = 0;
  getUp = 0; // human recovery progress 0..1
  timeScale = 1;
  readonly cards: [number, number][][] = []; // [round][judge] -> [p0, p1]
  readonly center = new THREE.Vector2(0, 0);
  angle = 0;
  distance = 1.08;
  private pending: PendingImpact[] = [];
  private listeners = new Set<(e: FightEvent) => void>();
  private aiGetUpAt = 11;
  private downFighter: FighterSim | null = null;
  private hitstopLeft = 0;
  private slowmoLeft = 0;
  private slowmo = 1;
  private centerVel = new THREE.Vector2();
  private orbitVel = 0;
  result: MatchResult | null = null;
  readonly knockdownsAllowed: boolean;

  constructor(cfg: MatchConfig, fighters: [FighterInit, FighterInit]) {
    this.cfg = cfg;
    this.clock = cfg.roundSeconds;
    this.knockdownsAllowed = cfg.mode !== 'sparring';
    const mk = (i: 0 | 1): FighterSim => ({
      ...fighters[i],
      index: i,
      health: 100,
      stamina: 100,
      guard: 100,
      block: false,
      slipDir: 0,
      duck: false,
      weaveUntil: 0,
      counterUntil: 0,
      momentumUntil: 0,
      stunnedUntil: 0,
      hurtUntil: 0,
      guardBrokenUntil: 0,
      lastHitT: -10,
      lastPunchT: -10,
      clinchCooldownUntil: 0,
      queued: null,
      down: false,
      knockdowns: 0,
      roundKnockdowns: 0,
      streak: 0,
      streakT: 0,
      stats: emptyCompuBox(),
      round: emptyRound(),
      sparPoints: 0,
      roundSparPoints: 0,
    });
    this.f = [mk(0), mk(1)];
  }

  on(cb: (e: FightEvent) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(e: FightEvent) {
    for (const l of this.listeners) l(e);
  }
  opp(f: FighterSim) {
    return this.f[1 - f.index];
  }
  get active() {
    return this.phase === 'fighting';
  }

  // ------------------------------------------------------------------ actions
  canPunch(f: FighterSim) {
    return this.phase === 'fighting' && !f.down && this.time >= f.stunnedUntil;
  }

  /** Throw a punch. Returns false if the fighter cannot punch right now. */
  punch(f: FighterSim, hand: Side, kind: PunchKind, opts: { power?: number; windup?: number; body?: boolean; feint?: boolean } = {}) {
    if (!this.canPunch(f)) return false;
    const power = opts.power ?? 0.6;
    if (f.anim.isPunching(hand)) {
      if (f.human) f.queued = { hand, kind, power, body: !!opts.body };
      return false;
    }
    const tired = f.stamina < 25;
    const speed = (tired ? 0.78 : 1) * (f.human ? 1.05 : 1);
    const windup = (opts.windup ?? 0) * (tired ? 1.3 : 1);
    const tImpact = f.anim.throwPunch(hand, kind, { windup, body: opts.body, feint: opts.feint, speed });
    if (!opts.feint) {
      f.stamina = Math.max(0, f.stamina - STAMINA_COST[kind] * (0.7 + power * 0.6) * (1 - f.staminaBonus));
      f.lastPunchT = this.time;
      if (kind === 'jab') f.stats.jabsThrown++;
      else f.stats.powerThrown++;
      f.round.thrown++;
      const d = this.opp(f);
      d.stats.incoming++;
      d.round.incoming++;
    }
    this.pending.push({
      t: this.time + tImpact,
      attacker: f,
      hand,
      kind,
      power,
      body: !!opts.body,
      feint: !!opts.feint,
      counter: this.time < f.counterUntil,
      momentum: this.time < f.momentumUntil,
    });
    this.emit({ type: 'punch', attacker: f.index, kind, hand, tImpact, feint: !!opts.feint });
    return true;
  }

  /** A completed named combo grants the momentum multiplier. */
  combo(f: FighterSim, name: string) {
    if (this.phase !== 'fighting') return;
    f.momentumUntil = this.time + 3.5;
    f.stats.combos++;
    f.round.combos++;
    if (this.cfg.mode === 'sparring') this.addSpar(f, 5);
    this.emit({ type: 'combo', fighter: f.index, name });
  }

  weave(f: FighterSim) {
    f.weaveUntil = this.time + 0.55;
  }

  requestClinch(f: FighterSim) {
    if (this.phase !== 'fighting' || f.down || this.time < f.clinchCooldownUntil) return false;
    this.phase = 'clinch';
    this.phaseT = 0;
    f.clinchCooldownUntil = this.time + 9;
    for (const x of this.f) {
      x.anim.cancelPunches();
      x.anim.clinch = 1;
    }
    this.pending = [];
    this.emit({ type: 'clinch' });
    return true;
  }

  /** Human knock-down recovery input (hand pumping / button mashing). */
  recover(f: FighterSim, amount: number) {
    if (this.phase !== 'knockdown' || this.downFighter !== f || !f.human) return;
    const need = f.knockdowns >= 2 ? 1.6 : 1;
    this.getUp = Math.min(1, this.getUp + amount / need);
  }

  switchStance(f: FighterSim, stance: 1 | -1) {
    if (f.anim.stance === stance) return;
    f.anim.stance = stance;
    this.emit({ type: 'stance', fighter: f.index });
  }

  // ------------------------------------------------------------------ update
  update(rawDt: number) {
    // hit-stop / slow motion
    let dt = rawDt;
    if (this.hitstopLeft > 0) {
      this.hitstopLeft -= rawDt;
      dt = 0;
    } else if (this.slowmoLeft > 0) {
      this.slowmoLeft -= rawDt;
      dt = rawDt * this.slowmo;
    }
    this.timeScale = rawDt > 0 ? dt / rawDt : 1;
    this.time += dt;
    this.phaseT += dt;
    const [a, b] = this.f;

    switch (this.phase) {
      case 'intro':
        break;
      case 'preRound':
        if (this.phaseT > 2.6) {
          this.phase = 'fighting';
          this.phaseT = 0;
        }
        break;
      case 'fighting': {
        this.clock -= dt;
        this.resolvePending();
        if ((this.phase as Phase) !== 'fighting') break; // a knock-down or stoppage happened this frame
        for (const f of this.f) this.tickFighter(f, dt);
        // queued punches (fast human combos)
        for (const f of this.f) {
          if (f.queued && !f.anim.isPunching(f.queued.hand)) {
            const q = f.queued;
            f.queued = null;
            this.punch(f, q.hand, q.kind, { power: q.power, body: q.body });
          }
        }
        if (this.clock <= 0) this.endRound();
        break;
      }
      case 'clinch':
        this.clock -= dt;
        for (const f of this.f) {
          f.stamina = Math.min(100, f.stamina + 14 * dt);
          f.guard = Math.min(100, f.guard + 20 * dt);
        }
        if (this.phaseT > 2) {
          this.phase = 'fighting';
          this.phaseT = 0;
          for (const f of this.f) f.anim.clinch = 0;
          this.distance = 1.35;
          this.emit({ type: 'break' });
        }
        if (this.clock <= 0) {
          for (const f of this.f) f.anim.clinch = 0;
          this.endRound();
        }
        break;
      case 'knockdown':
        this.tickKnockdown();
        break;
      case 'roundEnd':
        for (const f of this.f) this.tickRecovery(f, dt);
        break;
      case 'result':
        break;
    }

    // ring positions: distance & orbit
    const targetD = this.phase === 'clinch' ? 0.6 : this.phase === 'knockdown' ? 2.0 : this.phase === 'roundEnd' || this.phase === 'result' ? 3.6 : 1.08;
    this.distance = THREE.MathUtils.damp(this.distance, targetD, this.phase === 'fighting' ? 3 : 2, dt);
    this.orbitVel += (Math.random() - 0.5) * dt * 0.6;
    this.orbitVel *= Math.exp(-dt * 0.8);
    if (this.phase === 'fighting') this.angle += this.orbitVel * dt;
    this.centerVel.multiplyScalar(Math.exp(-dt * 2.5));
    this.center.addScaledVector(this.centerVel, dt);
    if (this.phase === 'fighting') this.center.multiplyScalar(Math.exp(-dt * 0.15));
    const maxR = 1.5;
    if (this.center.length() > maxR) this.center.setLength(maxR);
    void a;
    void b;
  }

  /** World placement of fighter i (feet centre) and yaw. */
  placement(i: 0 | 1, outPos: THREE.Vector3): number {
    const u = new THREE.Vector2(Math.sin(this.angle), Math.cos(this.angle));
    const s = i === 0 ? -1 : 1;
    let d = this.distance / 2;
    if (this.phase === 'knockdown' && this.downFighter) d = this.downFighter.index === i ? 0.5 : this.distance - 0.5;
    outPos.set(this.center.x + u.x * s * d, 0, this.center.y + u.y * s * d);
    return Math.atan2(-u.x * s, -u.y * s);
  }

  private tickFighter(f: FighterSim, dt: number) {
    const t = this.time;
    const idle = t - f.lastPunchT > 0.6;
    f.stamina = Math.min(100, f.stamina + (idle ? 7.5 : 2) * (1 + f.staminaBonus) * dt);
    if (!f.block || t - f.lastHitT > 1) f.guard = Math.min(100, f.guard + 9 * dt);
    if (t - f.lastHitT > 3) f.health = Math.min(100, f.health + 0.5 * dt);
    if (f.streak && t - f.streakT > 1.4) f.streak = 0;
    // animator flags
    f.anim.tired = THREE.MathUtils.clamp((35 - f.stamina) / 35, 0, 1);
    f.anim.hurt = t < f.hurtUntil ? 1 : Math.max(0, (30 - f.health) / 60);
    f.anim.guardDrop = t < f.guardBrokenUntil ? 1 : 0;
    f.anim.down = f.down ? 1 : 0;
  }

  private tickRecovery(f: FighterSim, dt: number) {
    f.stamina = Math.min(100, f.stamina + 18 * dt);
    f.guard = Math.min(100, f.guard + 30 * dt);
  }

  private resolvePending() {
    const due = this.pending.filter((p) => p.t <= this.time);
    if (!due.length) return;
    this.pending = this.pending.filter((p) => p.t > this.time);
    for (const p of due) this.resolve(p);
  }

  private resolve(p: PendingImpact) {
    const A = p.attacker;
    const D = this.opp(A);
    if (p.feint || A.down || D.down || this.phase !== 'fighting') return;
    const t = this.time;
    const num = p.kind === 'jab' ? 1 : p.kind === 'cross' ? 2 : p.kind === 'hook' ? (p.hand === (A.anim.stance === 1 ? 0 : 1) ? 3 : 4) : p.hand === (A.anim.stance === 1 ? 0 : 1) ? 5 : 6;
    const headPos = D.anim.boxer.headWorld(new THREE.Vector3());
    if (p.body) headPos.y -= 0.42;
    const weaving = t < D.weaveUntil;
    // ---- evasion
    let evaded = false;
    let duckedIntoUppercut = false;
    if (p.kind === 'jab' || p.kind === 'cross') evaded = D.slipDir !== 0 || D.duck || weaving;
    else if (p.kind === 'hook') evaded = (D.duck || weaving) && !p.body;
    else if (p.kind === 'uppercut') {
      evaded = D.slipDir !== 0 && !D.duck;
      duckedIntoUppercut = D.duck;
    }
    if (evaded) {
      D.stats.evaded++;
      D.round.defended++;
      D.counterUntil = t + 0.9;
      if (this.cfg.mode === 'sparring') this.addSpar(D, weaving ? 3 : 2);
      A.streak = 0;
      A.stamina = Math.max(0, A.stamina - 2); // missing costs more
      this.emit({ type: 'impact', attacker: A.index, kind: p.kind, result: 'evaded', power: p.power, damage: 0, counter: false, body: p.body, pos: headPos, num });
      return;
    }
    // ---- damage
    let dmg = BASE_DAMAGE[p.kind] * (0.55 + 0.75 * p.power);
    dmg *= A.dmgFactor;
    if (A.stamina < 25) dmg *= 0.7;
    if (p.momentum || t < A.momentumUntil) dmg *= 1.35;
    const counter = p.counter;
    if (counter) dmg *= 1.5;
    if (duckedIntoUppercut) dmg *= 1.3;
    if (t < D.hurtUntil) dmg *= 1.15;
    if (D.stamina < 20) dmg *= 1.15;
    const guardWorks = D.block && t >= D.guardBrokenUntil && D.guard > 0;
    if (guardWorks) {
      const reduce = (p.body ? 0.5 : 0.8) * (D.stamina < 25 ? 0.75 : 1);
      const through = dmg * (1 - reduce);
      D.health = Math.max(this.knockdownsAllowed ? 0 : 5, D.health - through);
      D.guard -= dmg * 1.6;
      D.stats.blocked++;
      D.round.defended++;
      if (this.cfg.mode === 'sparring') this.addSpar(D, 1);
      if (D.guard <= 0) {
        D.guard = 0;
        D.guardBrokenUntil = t + 1.4;
        D.stunnedUntil = t + 0.5;
        this.emit({ type: 'guardBreak', fighter: D.index });
      }
      this.emit({ type: 'impact', attacker: A.index, kind: p.kind, result: 'blocked', power: p.power, damage: through, counter: false, body: p.body, pos: headPos, num });
      if (D.health <= 0) this.knockdown(D);
      return;
    }
    // ---- clean hit
    D.health = Math.max(this.knockdownsAllowed ? 0 : 5, D.health - dmg);
    D.stamina = Math.max(0, D.stamina - dmg * (p.body ? 0.9 : 0.35));
    D.lastHitT = t;
    if (dmg > 8.5) D.hurtUntil = t + 1.6;
    D.stunnedUntil = Math.max(D.stunnedUntil, t + 0.12 + dmg * 0.012);
    A.streak = t - A.streakT < 1.4 ? A.streak + 1 : 1;
    A.streakT = t;
    A.stats.maxCombo = Math.max(A.stats.maxCombo, A.streak);
    if (p.kind === 'jab') A.stats.jabsLanded++;
    else A.stats.powerLanded++;
    A.round.landed++;
    if (isPower(p.kind)) A.round.powerLanded++;
    if (counter) {
      A.stats.counters++;
      A.round.counters++;
      if (this.cfg.mode === 'sparring') this.addSpar(A, 4);
    }
    // hit reaction direction in the defender's space
    const dir = new THREE.Vector3(p.kind === 'hook' ? (p.hand === 0 ? -1 : 1) : (Math.random() - 0.5) * 0.4, p.kind === 'uppercut' ? 1 : 0, 1);
    D.anim.hitReact(dir, Math.min(1.2, 0.35 + dmg / 14));
    // push the exchange back toward the defender
    const u = new THREE.Vector2(Math.sin(this.angle), Math.cos(this.angle)).multiplyScalar(D.index === 0 ? -1 : 1);
    this.centerVel.addScaledVector(u, 0.12 + dmg * 0.02);
    this.emit({ type: 'impact', attacker: A.index, kind: p.kind, result: 'hit', power: p.power, damage: dmg, counter, body: p.body, pos: headPos, num });
    if (counter && (p.kind === 'uppercut' || p.kind === 'cross')) this.hitstop(40, 0.35, 0.55);
    else if (dmg > 9.5) this.hitstop(25, 0.6, 0.25);
    if (D.health <= 0) this.knockdown(D);
  }

  hitstop(ms: number, slowmo: number, slowmoSeconds: number) {
    this.hitstopLeft = ms / 1000;
    this.slowmo = slowmo;
    this.slowmoLeft = slowmoSeconds;
    this.emit({ type: 'hitstop', ms, slowmo });
  }

  private addSpar(f: FighterSim, pts: number) {
    f.sparPoints += pts;
    f.roundSparPoints += pts;
  }

  // ------------------------------------------------------------------ knock-downs
  private knockdown(D: FighterSim) {
    if (!this.knockdownsAllowed) return;
    const A = this.opp(D);
    D.down = true;
    D.knockdowns++;
    D.roundKnockdowns++;
    A.stats.knockdowns++;
    A.round.knockdownsScored++;
    this.phase = 'knockdown';
    this.phaseT = 0;
    this.count = 0;
    this.getUp = 0;
    this.downFighter = D;
    this.pending = [];
    for (const f of this.f) f.anim.cancelPunches();
    D.anim.down = 1;
    D.anim.boxer.playClip('Death01', false, 0.9, 1.35); // hold the fall at its lowest point (the clip ends near standing)
    this.emit({ type: 'knockdown', fighter: D.index });
    if (D.knockdowns >= 3) {
      // three knock-downs: technical knock-out
      setTimeout(() => this.finishStoppage(A, 'TKO'), 2200);
      this.aiGetUpAt = 99;
      return;
    }
    if (!D.human) {
      const tierChance = [0, 0.9, 0.92, 0.95, 0.97][D.tier] - (D.knockdowns - 1) * 0.28;
      this.aiGetUpAt = Math.random() < tierChance ? 4 + Math.floor(Math.random() * (D.knockdowns > 1 ? 5 : 4)) : 11;
    } else this.aiGetUpAt = 11;
  }

  private tickKnockdown() {
    const D = this.downFighter!;
    if (D.knockdowns >= 3) return;
    // count starts 1.2 s after the fall, one number per second
    const n = Math.floor((this.phaseT - 1.2) / 1.0) + 1;
    if (n > this.count && n >= 1) {
      this.count = n;
      if (n <= 10) this.emit({ type: 'count', n });
      if (n >= 10 && !(D.human ? this.getUp >= 1 : this.aiGetUpAt <= 10)) {
        this.finishStoppage(this.opp(D), 'KO');
        return;
      }
    }
    const up = D.human ? this.getUp >= 1 && this.count >= 3 : this.count >= this.aiGetUpAt;
    if (up && this.count < 10) {
      D.down = false;
      D.anim.down = 0; // the held fall clip fades out via clipWeight → a smooth rise
      D.health = [0, 46, 30, 18][Math.min(3, D.knockdowns)];
      D.stamina = Math.max(D.stamina, 45);
      D.guard = 70;
      D.hurtUntil = this.time + 4;
      this.downFighter = null;
      this.phase = 'preRound';
      this.phaseT = 1.0; // short "Box!" pause
      this.emit({ type: 'getUp', fighter: D.index });
    }
  }

  private finishStoppage(winner: FighterSim, method: 'KO' | 'TKO') {
    if (this.phase === 'result') return;
    this.phase = 'result';
    this.phaseT = 0;
    const elapsed = this.cfg.roundSeconds - Math.max(0, this.clock);
    const r: MatchResult = {
      config: this.cfg,
      winner: winner.index,
      method,
      methodText: method === 'KO' ? 'KNOCKOUT' : 'TECHNICAL KNOCKOUT',
      round: this.round,
      time: fmtClock(elapsed),
      judges: JUDGES.map((j, ji) => ({ name: j.name, scores: this.cards.reduce<[number, number]>((acc, rc) => [acc[0] + rc[ji][0], acc[1] + rc[ji][1]], [0, 0]) })),
      roundCards: this.cards,
      stats: [this.f[0].stats, this.f[1].stats],
      names: [this.f[0].profile.name, this.f[1].profile.name],
    };
    this.result = r;
    this.emit({ type: 'result', result: r });
  }

  // ------------------------------------------------------------------ rounds
  startRound() {
    this.phase = 'preRound';
    this.phaseT = 0;
    this.clock = this.cfg.roundSeconds;
    for (const f of this.f) {
      f.round = emptyRound();
      f.roundKnockdowns = 0;
      f.roundSparPoints = 0;
      f.anim.clinch = 0;
    }
    this.distance = 3.6;
    this.emit({ type: 'roundStart', round: this.round, final: this.round === this.cfg.rounds });
  }

  private endRound() {
    this.phase = 'roundEnd';
    this.phaseT = 0;
    this.pending = [];
    for (const f of this.f) f.anim.cancelPunches();
    const roundCards = JUDGES.map((j) =>
      this.cfg.mode === 'sparring'
        ? ([this.f[0].roundSparPoints >= this.f[1].roundSparPoints ? 10 : 9, this.f[1].roundSparPoints > this.f[0].roundSparPoints ? 10 : 9] as [number, number])
        : scoreRound(j, this.f[0].round, this.f[1].round, this.f[0].roundKnockdowns, this.f[1].roundKnockdowns),
    );
    this.cards.push(roundCards);
    this.emit({ type: 'roundEnd', round: this.round, cards: roundCards });
  }

  /** Called by the scene after the between-rounds break. */
  nextRoundOrDecision() {
    if (this.phase === 'result') return;
    if (this.round >= this.cfg.rounds) {
      this.decision();
      return;
    }
    for (const f of this.f) {
      f.health = Math.min(100, f.health + (100 - f.health) * 0.3);
      f.stamina = Math.min(100, f.stamina + 50);
      f.guard = 100;
      f.hurtUntil = 0;
    }
    this.round++;
    this.startRound();
  }

  private decision() {
    this.phase = 'result';
    if (this.cfg.mode === 'sparring') {
      const [p0, p1] = [this.f[0].sparPoints, this.f[1].sparPoints];
      const winner = p0 === p1 ? -1 : p0 > p1 ? 0 : 1;
      this.result = {
        config: this.cfg,
        winner,
        method: 'PTS',
        methodText: winner === -1 ? 'SPARRING DRAW' : 'TECHNICAL POINTS',
        round: this.round,
        time: fmtClock(this.cfg.roundSeconds),
        judges: [{ name: 'Coach', scores: [p0, p1] }],
        roundCards: this.cards,
        stats: [this.f[0].stats, this.f[1].stats],
        names: [this.f[0].profile.name, this.f[1].profile.name],
      };
    } else {
      const d = decide(this.cards);
      this.result = {
        config: this.cfg,
        winner: d.winner,
        method: d.method,
        methodText: d.text,
        round: this.round,
        time: fmtClock(this.cfg.roundSeconds),
        judges: JUDGES.map((j, ji) => ({ name: j.name, scores: d.totals[ji] })),
        roundCards: this.cards,
        stats: [this.f[0].stats, this.f[1].stats],
        names: [this.f[0].profile.name, this.f[1].profile.name],
      };
    }
    this.emit({ type: 'result', result: this.result });
  }
}
