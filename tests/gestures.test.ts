import { describe, expect, it } from 'vitest';
import { GestureRecognizer } from '../src/pose/GestureRecognizer';
import { PoseSmoother } from '../src/pose/smoother';
import { applyMove, makeBody, MOVE_DURATION, synthSample, type SynthMove } from '../src/pose/synthetic';
import type { GestureEvent } from '../src/pose/types';

const FPS = 30;

function setup(stance: 1 | -1 = 1, jitter = 0) {
  const rec = new GestureRecognizer({ sensitivity: 1, stanceMode: 'auto' });
  const sm = new PoseSmoother();
  const body = makeBody(stance);
  body.jitter = jitter;
  let t = 0;
  const step = (move: SynthMove, dur = MOVE_DURATION[move]) => {
    const ev: GestureEvent[] = [];
    for (let lt = 0; lt < dur; lt += 1 / FPS) {
      applyMove(body, move, lt);
      ev.push(...rec.update(sm.apply(synthSample(body, t))));
      t += 1 / FPS;
    }
    return ev;
  };
  rec.beginCalibration();
  step('guard', 3.3);
  return { rec, body, step };
}

const strikes = (ev: GestureEvent[]) => ev.filter((e) => e.type === 'strike') as Extract<GestureEvent, { type: 'strike' }>[];

describe('calibration', () => {
  it('records shoulder width and detects orthodox', () => {
    const { rec } = setup(1);
    expect(rec.calib).not.toBeNull();
    expect(rec.calib!.shoulderWidth).toBeGreaterThan(0.3);
    expect(rec.calib!.stance).toBe(1);
  });
  it('detects southpaw', () => {
    const { rec } = setup(-1);
    expect(rec.calib!.stance).toBe(-1);
  });
});

describe('offence', () => {
  it.each([
    ['jab', 'jab', 'lead'],
    ['cross', 'cross', 'rear'],
    ['leadHook', 'hook', 'lead'],
    ['rearHook', 'hook', 'rear'],
    ['leadUppercut', 'uppercut', 'lead'],
    ['rearUppercut', 'uppercut', 'rear'],
  ] as const)('%s → %s (%s hand), orthodox', (move, kind, role) => {
    const { step } = setup(1);
    step('guard');
    const s = strikes(step(move));
    expect(s.length).toBe(1);
    expect(s[0].kind).toBe(kind);
    expect(s[0].role).toBe(role);
  });

  it('maps the southpaw lead hand to the jab', () => {
    const { step } = setup(-1);
    step('guard');
    const s = strikes(step('jab'));
    expect(s.length).toBe(1);
    expect(s[0].kind).toBe('jab');
    expect(s[0].side).toBe(1); // right hand is the lead for southpaws
  });

  it('stays quiet while holding the guard (with landmark noise)', () => {
    const { step } = setup(1, 0.01);
    expect(strikes(step('guard', 3))).toHaveLength(0);
  });

  it('detects the 1-2-3 combo', () => {
    const { step } = setup(1);
    step('guard');
    const ev = [...step('jab', 0.32), ...step('cross', 0.42), ...step('leadHook', 0.6)];
    const combos = ev.filter((e) => e.type === 'combo') as Extract<GestureEvent, { type: 'combo' }>[];
    expect(strikes(ev).map((s) => s.num)).toEqual([1, 2, 3]);
    expect(combos.map((c) => c.name)).toContain('BREAD & BUTTER');
    expect(combos[combos.length - 1].multiplier).toBeCloseTo(1.35);
  });
});

describe('defence', () => {
  it('slip left / right', () => {
    const { step } = setup(1);
    const l = step('slipLeft').filter((e) => e.type === 'slip');
    const r = step('slipRight').filter((e) => e.type === 'slip');
    expect(l).toHaveLength(1);
    expect(r).toHaveLength(1);
    expect((l[0] as { dir: number }).dir).toBe(1);
    expect((r[0] as { dir: number }).dir).toBe(-1);
  });
  it('duck without weave', () => {
    const { step } = setup(1);
    const ev = step('duck');
    expect(ev.filter((e) => e.type === 'duck')).toHaveLength(1);
    expect(ev.filter((e) => e.type === 'weave')).toHaveLength(0);
    expect(strikes(ev)).toHaveLength(0);
  });
  it('bob and weave', () => {
    const { step } = setup(1);
    const ev = step('weave');
    expect(ev.filter((e) => e.type === 'weave')).toHaveLength(1);
  });
  it('block (high cover)', () => {
    const { rec, step } = setup(1);
    const ev = step('block', 0.6);
    expect(ev.some((e) => e.type === 'blockStart')).toBe(true);
    expect(rec.state.block).toBe(true);
    expect(strikes(ev)).toHaveLength(0);
    step('guard', 0.5);
    expect(rec.state.block).toBe(false);
  });
  it('clinch', () => {
    const { step } = setup(1);
    const ev = step('clinch');
    expect(ev.filter((e) => e.type === 'clinch')).toHaveLength(1);
    expect(strikes(ev)).toHaveLength(0);
  });
  it('auto-detects a stance switch', () => {
    const { rec, body, step } = setup(1);
    body.stance = -1;
    const ev = step('guard', 3);
    expect(ev.some((e) => e.type === 'stance')).toBe(true);
    expect(rec.state.stance).toBe(-1);
  });
});

describe('robustness', () => {
  it.each(['jab', 'cross', 'leadHook', 'rearUppercut'] as const)('%s still detected with 8 mm landmark noise', (move) => {
    const { step } = setup(1, 0.008);
    step('guard');
    const s = strikes(step(move));
    expect(s.length).toBe(1);
  });
  it('slow arm drift is not a punch', () => {
    const { body, rec } = setup(1);
    const sm = new PoseSmoother();
    void sm;
    let t = 10;
    const ev: GestureEvent[] = [];
    for (let i = 0; i < 60; i++) {
      body.wrist[0] = { x: -0.12, y: 0.08, z: 0.28 + i * 0.004 };
      ev.push(...rec.update(synthSample(body, t)));
      t += 1 / 30;
    }
    expect(strikes(ev)).toHaveLength(0);
  });
});
