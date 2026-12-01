/**
 * Named combination detector. Punch numbers: 1 jab, 2 cross, 3 lead hook, 4 rear hook, 5 lead uppercut,
 * 6 rear uppercut. A combo counts when its punches land in sequence inside the time window
 * (1.2 s for 2–3 punch combos, scaled for longer ones). Completing one grants the momentum multiplier.
 */

export interface ComboDef {
  name: string;
  seq: number[];
}

export const COMBO_MULTIPLIER = 1.35;

export const COMBOS: ComboDef[] = [
  { name: 'THE FULL HOUSE', seq: [1, 2, 3, 2] },
  { name: 'BREAD & BUTTER', seq: [1, 2, 3] },
  { name: 'DOUBLE JAB CROSS', seq: [1, 1, 2] },
  { name: 'CROSS HOOK CROSS', seq: [2, 3, 2] },
  { name: 'UPSTAIRS SPECIAL', seq: [6, 3, 2] },
  { name: 'UPPERCUT HOOK', seq: [5, 4] },
  { name: 'JAB UPPERCUT', seq: [1, 6] },
  { name: 'HOOK CROSS', seq: [3, 2] },
  { name: 'ONE-TWO', seq: [1, 2] },
];

export function comboWindow(n: number) {
  return 1.2 * Math.max(1, (n - 1) / 2);
}

export class ComboTracker {
  private hist: { n: number; t: number }[] = [];
  private consumedUntil = -1;
  private lastLen = 0;

  reset() {
    this.hist = [];
    this.consumedUntil = -1;
    this.lastLen = 0;
  }

  /** Register a punch; returns a completed combo (longest match first) or null. */
  push(num: number, t: number): { name: string; seq: number[]; multiplier: number } | null {
    this.hist.push({ n: num, t });
    while (this.hist.length > 8) this.hist.shift();
    for (const c of COMBOS) {
      const k = c.seq.length;
      if (this.hist.length < k) continue;
      const tail = this.hist.slice(-k);
      // punches of a finished combo may only be reused by a longer combo that extends it
      if (tail[0].t <= this.consumedUntil && k <= this.lastLen) continue;
      if (!tail.every((h, i) => h.n === c.seq[i])) continue;
      if (tail[k - 1].t - tail[0].t > comboWindow(k)) continue;
      this.consumedUntil = t;
      this.lastLen = k;
      return { name: c.name, seq: c.seq, multiplier: COMBO_MULTIPLIER };
    }
    return null;
  }
}
