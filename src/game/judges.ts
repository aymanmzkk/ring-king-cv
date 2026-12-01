/**
 * Three ringside judges scoring each round on the 10-Point Must System. Each judge weighs clean punches,
 * power shots, defence and aggression slightly differently (so split decisions can happen); knock-downs
 * cost the downed fighter an extra point.
 */

export interface RoundStats {
  landed: number;
  powerLanded: number;
  thrown: number;
  incoming: number;
  defended: number;
  knockdownsScored: number;
  combos: number;
  counters: number;
}

export interface Judge {
  name: string;
  clean: number;
  power: number;
  defense: number;
  aggression: number;
}

export const JUDGES: Judge[] = [
  { name: 'Judge Okonkwo', clean: 1, power: 1.6, defense: 4, aggression: 0.05 },
  { name: 'Judge Lindqvist', clean: 1.2, power: 1.1, defense: 9, aggression: 0.02 },
  { name: 'Judge Ferreira', clean: 0.9, power: 1.3, defense: 3, aggression: 0.12 },
];

function merit(j: Judge, s: RoundStats) {
  const defPct = s.incoming ? s.defended / s.incoming : 0.5;
  return s.landed * j.clean + s.powerLanded * j.power + defPct * j.defense + s.thrown * j.aggression + s.combos * 1.2 + s.counters * 1.5;
}

export function scoreRound(j: Judge, a: RoundStats, b: RoundStats, aDowns: number, bDowns: number): [number, number] {
  const ma = merit(j, a) + (Math.random() - 0.5) * 0.8;
  const mb = merit(j, b) + (Math.random() - 0.5) * 0.8;
  let sa = 10;
  let sb = 10;
  if (Math.abs(ma - mb) >= 1.2) {
    if (ma > mb) sb = 9;
    else sa = 9;
  }
  sa -= aDowns;
  sb -= bDowns;
  // must-system: the knock-down round winner keeps 10
  if (aDowns !== bDowns) {
    if (aDowns < bDowns) sa = 10;
    else sb = 10;
  }
  return [Math.max(6, sa), Math.max(6, sb)];
}

export function decide(cards: [number, number][][]): {
  winner: 0 | 1 | -1;
  method: 'UD' | 'SD' | 'MD' | 'DRAW';
  text: string;
  totals: [number, number][];
} {
  const totals: [number, number][] = [0, 1, 2].map((ji) =>
    cards.reduce<[number, number]>((acc, rc) => [acc[0] + rc[ji][0], acc[1] + rc[ji][1]], [0, 0]),
  );
  const votes = totals.map(([x, y]) => (x > y ? 0 : y > x ? 1 : -1));
  const v0 = votes.filter((v) => v === 0).length;
  const v1 = votes.filter((v) => v === 1).length;
  const draws = votes.filter((v) => v === -1).length;
  if (v0 === 3 || v1 === 3) return { winner: v0 === 3 ? 0 : 1, method: 'UD', text: 'UNANIMOUS DECISION', totals };
  if ((v0 === 2 && v1 === 1) || (v1 === 2 && v0 === 1)) return { winner: v0 === 2 ? 0 : 1, method: 'SD', text: 'SPLIT DECISION', totals };
  if ((v0 === 2 && draws === 1) || (v1 === 2 && draws === 1)) return { winner: v0 === 2 ? 0 : 1, method: 'MD', text: 'MAJORITY DECISION', totals };
  if (draws >= 2 && v0 === 1) return { winner: -1, method: 'DRAW', text: 'MAJORITY DRAW', totals };
  if (draws >= 2 && v1 === 1) return { winner: -1, method: 'DRAW', text: 'MAJORITY DRAW', totals };
  return { winner: -1, method: 'DRAW', text: v0 === 1 && v1 === 1 ? 'SPLIT DRAW' : 'DRAW', totals };
}
