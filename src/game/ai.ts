import type { PunchKind } from '../three/boxer/animator';
import type { Side } from '../three/boxer/Boxer';
import type { Fight, FightEvent, FighterSim } from './fight';
import type { Tier } from './roster';

/**
 * AI opponent. Four tiers share one state machine (guard → telegraphed attack / combo → reaction defence →
 * counter) and differ in timing and intelligence:
 *  1 Amateur    – long telegraphs, slow reactions, rare combos.
 *  2 Contender  – crisp 1-2s, shells up (high block) under pressure, counters after a slip.
 *  3 Champion   – reads your patterns (spam the jab → it slips and fires an overhand right), manages
 *                 stamina, clinches when hurt.
 *  4 Mandatory  – feints, switches stance, punishes predictable defence (slip-happy → hooks, duck-happy →
 *                 uppercuts, turtle → body shots), fastest hands.
 */

interface TierParams {
  windup: number;
  reaction: number; // seconds needed to react
  reactProb: number;
  comboProb: number;
  interval: [number, number];
  shellProb: number;
  readPatterns: boolean;
  clinchWhenHurt: boolean;
  feintProb: number;
  switchStance: boolean;
  punish: boolean;
  counterProb: number;
  dmg: number;
  combos: number[][];
}

export const TIERS: Record<Tier, TierParams> = {
  1: { windup: 0.62, reaction: 0.22, reactProb: 0.14, comboProb: 0.06, interval: [2.1, 3.4], shellProb: 0.1, readPatterns: false, clinchWhenHurt: false, feintProb: 0, switchStance: false, punish: false, counterProb: 0.1, dmg: 0.72, combos: [[1, 2]] },
  2: { windup: 0.46, reaction: 0.17, reactProb: 0.27, comboProb: 0.38, interval: [1.4, 2.4], shellProb: 0.5, readPatterns: false, clinchWhenHurt: false, feintProb: 0, switchStance: false, punish: false, counterProb: 0.4, dmg: 0.9, combos: [[1, 2], [1, 1, 2], [1, 2, 1]] },
  3: { windup: 0.36, reaction: 0.13, reactProb: 0.36, comboProb: 0.45, interval: [1.05, 1.9], shellProb: 0.55, readPatterns: true, clinchWhenHurt: true, feintProb: 0.05, switchStance: false, punish: false, counterProb: 0.6, dmg: 1.05, combos: [[1, 2], [1, 2, 3], [2, 3, 2], [3, 2], [1, 6]] },
  4: { windup: 0.28, reaction: 0.1, reactProb: 0.46, comboProb: 0.55, interval: [0.8, 1.5], shellProb: 0.55, readPatterns: true, clinchWhenHurt: true, feintProb: 0.25, switchStance: true, punish: true, counterProb: 0.75, dmg: 1.22, combos: [[1, 2, 3, 2], [1, 6, 3], [5, 4], [2, 3, 2], [1, 1, 2], [3, 6, 3]] },
};

type Defense = 'block' | 'slipL' | 'slipR' | 'duck' | 'weave';
interface Planned {
  at: number;
  num: number;
  body: boolean;
  feint: boolean;
  power: number;
  windup: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class AIController {
  readonly p: TierParams;
  private nextAttack: number;
  private plan: Planned[] = [];
  private defense: { kind: Defense; from: number; until: number } | null = null;
  private playerNums: number[] = [];
  private playerPunchTimes: number[] = [];
  private playerDefense: ('block' | 'slip' | 'duck')[] = [];
  private nextStanceSwitch: number;
  private off: () => void;

  constructor(
    private fight: Fight,
    private me: FighterSim,
    tier: Tier,
  ) {
    this.p = TIERS[tier];
    me.dmgFactor = this.p.dmg;
    this.nextAttack = 2;
    this.nextStanceSwitch = rnd(18, 28);
    this.off = fight.on((e) => this.onEvent(e));
  }

  dispose() {
    this.off();
  }

  private opp() {
    return this.fight.opp(this.me);
  }

  private numToPunch(num: number): { hand: Side; kind: PunchKind } {
    const a = this.me.anim;
    switch (num) {
      case 1:
        return { hand: a.lead(), kind: 'jab' };
      case 2:
        return { hand: a.rear(), kind: 'cross' };
      case 3:
        return { hand: a.lead(), kind: 'hook' };
      case 4:
        return { hand: a.rear(), kind: 'hook' };
      case 5:
        return { hand: a.lead(), kind: 'uppercut' };
      default:
        return { hand: a.rear(), kind: 'uppercut' };
    }
  }

  private predicted(): number | null {
    if (!this.p.readPatterns || this.playerNums.length < 4) return null;
    const last = this.playerNums.slice(-5);
    const counts = new Map<number, number>();
    for (const n of last) counts.set(n, (counts.get(n) ?? 0) + 1);
    let best: number | null = null;
    let bc = 0;
    for (const [n, c] of counts) if (c > bc) [best, bc] = [n, c];
    return bc >= 3 ? best : null;
  }

  private onEvent(e: FightEvent) {
    const t = this.fight.time;
    const me = this.me;
    if (e.type === 'punch' && e.attacker !== me.index && !e.feint) {
      const num = e.kind === 'jab' ? 1 : e.kind === 'cross' ? 2 : e.kind === 'hook' ? 3 : 5;
      const pred = this.predicted();
      this.playerNums.push(num);
      if (this.playerNums.length > 10) this.playerNums.shift();
      this.playerPunchTimes.push(t);
      // react?
      const read = pred !== null && (pred === num || (pred <= 2 && num <= 2));
      let prob = this.p.reactProb + (read ? 0.45 : 0);
      if (me.stamina < 20) prob *= 0.6;
      if (t < me.hurtUntil) prob *= 0.5;
      if (e.tImpact < this.p.reaction * 0.6 && !read) prob *= 0.4;
      if (me.down || Math.random() > prob || this.defense) return;
      let kind: Defense;
      if (e.kind === 'jab' || e.kind === 'cross') kind = Math.random() < (this.p === TIERS[1] ? 0.3 : 0.65) ? (Math.random() < 0.5 ? 'slipL' : 'slipR') : 'block';
      else if (e.kind === 'hook') kind = Math.random() < 0.6 ? (this.p.punish ? 'weave' : 'duck') : 'block';
      else kind = Math.random() < 0.5 ? (Math.random() < 0.5 ? 'slipL' : 'slipR') : 'block';
      const from = t + Math.min(this.p.reaction, Math.max(0, e.tImpact - 0.06));
      this.defense = { kind, from, until: from + (kind === 'weave' ? 0.6 : 0.45) };
      // champion+: when the pattern was read, line up the overhand right counter
      if (read && kind !== 'block' && Math.random() < this.p.counterProb) {
        this.plan = [{ at: this.defense.until - 0.08, num: 2, body: false, feint: false, power: 1, windup: 0.08 }];
      }
    }
    if (e.type === 'impact' && e.attacker !== me.index) {
      if (e.result === 'evaded' && this.plan.length === 0 && Math.random() < this.p.counterProb) {
        const num = Math.random() < 0.5 ? 2 : Math.random() < 0.5 ? 3 : 6;
        this.plan = [{ at: t + 0.12, num, body: false, feint: false, power: 0.85, windup: 0.05 }];
      }
    }
    if (e.type === 'impact' && e.attacker === me.index) {
      // learn the player's defensive habits
      const o = this.opp();
      if (e.result === 'blocked') this.playerDefense.push('block');
      else if (e.result === 'evaded') this.playerDefense.push(o.duck ? 'duck' : 'slip');
      if (this.playerDefense.length > 12) this.playerDefense.shift();
    }
    if (e.type === 'roundStart' || e.type === 'break' || e.type === 'getUp') {
      this.plan = [];
      this.defense = null;
      this.nextAttack = t + rnd(1, 2);
    }
  }

  private habit(): 'block' | 'slip' | 'duck' | null {
    if (!this.p.punish || this.playerDefense.length < 5) return null;
    const c = { block: 0, slip: 0, duck: 0 };
    for (const d of this.playerDefense) c[d]++;
    const best = (Object.keys(c) as (keyof typeof c)[]).sort((a, b) => c[b] - c[a])[0];
    return c[best] >= this.playerDefense.length * 0.5 ? best : null;
  }

  private choosePlan(t: number) {
    const p = this.p;
    const me = this.me;
    const opp = this.opp();
    let seq: number[];
    if (Math.random() < p.comboProb * (me.stamina > 40 ? 1 : 0.4)) seq = [...p.combos[Math.floor(Math.random() * p.combos.length)]];
    else {
      const r = Math.random();
      seq = [r < 0.45 ? 1 : r < 0.7 ? 2 : r < 0.88 ? 3 : 6];
    }
    let body = false;
    const habit = this.habit();
    if (habit === 'slip') seq = seq.map((n) => (n <= 2 && Math.random() < 0.5 ? (n === 1 ? 3 : 4) : n));
    if (habit === 'duck') seq = seq.map((n) => (n >= 3 && n <= 4 && Math.random() < 0.6 ? n + 2 : n));
    if (habit === 'block' || (opp.block && p.punish)) body = Math.random() < 0.6;
    let at = t;
    this.plan = [];
    if (Math.random() < p.feintProb) {
      this.plan.push({ at, num: 1, body: false, feint: true, power: 0.3, windup: 0.05 });
      at += 0.32;
    }
    seq.forEach((num, i) => {
      this.plan.push({
        at,
        num,
        body: body && (num === 3 || num === 4) && i > 0,
        feint: false,
        power: 0.45 + Math.random() * 0.5,
        windup: i === 0 ? p.windup : p.windup * 0.35,
      });
      at += rnd(0.3, 0.42) + (i === 0 ? p.windup : p.windup * 0.35);
    });
  }

  update() {
    const f = this.fight;
    const me = this.me;
    const t = f.time;
    const a = me.anim;
    // ---- defence visuals + state
    let block = false;
    let slip: -1 | 0 | 1 = 0;
    let duck = false;
    if (this.defense && t >= this.defense.from) {
      const d = this.defense.kind;
      block = d === 'block';
      slip = d === 'slipL' ? 1 : d === 'slipR' ? -1 : 0;
      duck = d === 'duck' || d === 'weave';
      if (d === 'weave' && a.weave === 0) {
        a.weave = Math.random() < 0.5 ? 1 : -1;
        f.weave(me);
      }
      if (t > this.defense.until) this.defense = null;
    }
    // shell up under pressure
    this.playerPunchTimes = this.playerPunchTimes.filter((x) => t - x < 1.6);
    if (this.playerPunchTimes.length >= 3 && !this.defense && Math.random() < this.p.shellProb * 0.08) {
      this.defense = { kind: 'block', from: t, until: t + rnd(0.9, 1.4) };
    }
    // tired fighters keep the high guard more often (stamina management)
    if (this.p.readPatterns && me.stamina < 30 && !this.defense && Math.random() < 0.01) this.defense = { kind: 'block', from: t, until: t + 1.2 };
    if (me.down || !f.active) {
      block = false;
      slip = 0;
      duck = false;
    }
    me.block = block;
    me.slipDir = slip;
    me.duck = duck;
    a.block = block ? 1 : 0;
    a.slipTarget = slip * 0.9;
    a.duckTarget = duck ? 0.9 : 0;
    a.moveSpeed = 0.4;
    if (!f.active || me.down) return;

    // ---- stance switching (mandatory challenger)
    if (this.p.switchStance && t > this.nextStanceSwitch) {
      this.nextStanceSwitch = t + rnd(18, 30);
      f.switchStance(me, me.anim.stance === 1 ? -1 : 1);
    }
    // ---- clinch when hurt
    if (this.p.clinchWhenHurt && me.health < 28 && t < me.hurtUntil && Math.random() < 0.02) {
      if (f.requestClinch(me)) return;
    }
    // ---- attack plan
    if (this.plan.length) {
      const next = this.plan[0];
      if (t >= next.at && !this.defense) {
        const { hand, kind } = this.numToPunch(next.num);
        if (!a.isPunching(hand) && f.canPunch(me)) {
          f.punch(me, hand, kind, { power: next.power, windup: next.windup, body: next.body, feint: next.feint });
          this.plan.shift();
          if (!this.plan.length) this.nextAttack = t + rnd(...this.p.interval) * (me.stamina < 35 ? 1.5 : 1) * (this.opp().health < 30 ? 0.7 : 1);
        } else if (t > next.at + 0.8) this.plan.shift();
      }
      return;
    }
    if (t >= this.nextAttack && !this.defense && f.canPunch(me)) {
      // champion+ waits to recover instead of gassing out
      if (this.p.readPatterns && me.stamina < 22) {
        this.nextAttack = t + 0.8;
        return;
      }
      this.choosePlan(t);
    }
  }
}
