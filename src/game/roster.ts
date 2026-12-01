/** Fighter looks and tale-of-the-tape profiles. All names and characters are original to RING KING CV. */

export type HairStyle = 'parted' | 'beard' | 'long' | 'buns' | 'none';
export type Tier = 1 | 2 | 3 | 4;

export interface FighterLook {
  body: 'male' | 'female';
  skin: string;
  trunks: string;
  trim: string;
  label: string;
  gloves: string;
  gloveTrim: string;
  boots: string;
  bootTrim: string;
  hair: HairStyle;
  hairColor: string;
  height: number; // uniform scale
}

export interface FighterProfile {
  id: string;
  name: string;
  nickname: string;
  hometown: string;
  record: string;
  heightCm: number;
  reachCm: number;
  weightKg: number;
  age: number;
  tier: Tier;
  style: string;
  bio: string;
  color: string;
  look: FighterLook;
}

export const OPPONENTS: FighterProfile[] = [
  {
    id: 'benny',
    name: 'Benny Moreau',
    nickname: 'The Heavy Bag',
    hometown: 'Lyon, France',
    record: '6-9-1',
    heightCm: 176,
    reachCm: 178,
    weightKg: 79,
    age: 34,
    tier: 1,
    style: 'Sparring partner — telegraphs everything',
    bio: 'Has absorbed more punches for other people than anyone alive. Slow to recover, never quits.',
    color: '#d9a441',
    look: {
      body: 'male', skin: '#e0ac86', trunks: '#c98b2c', trim: '#2b2b2b', label: 'BENNY',
      gloves: '#6b4a2b', gloveTrim: '#e8dcc4', boots: '#2b2b2b', bootTrim: '#c98b2c',
      hair: 'parted', hairColor: '#4b3424', height: 0.98,
    },
  },
  {
    id: 'rosa',
    name: 'Rosa Delgado',
    nickname: 'Razor',
    hometown: 'Valencia, Spain',
    record: '14-3-0',
    heightCm: 170,
    reachCm: 172,
    weightKg: 63,
    age: 27,
    tier: 2,
    style: 'Club fighter — crisp 1-2s, shells up under pressure',
    bio: 'Former kickboxing champ who switched to the sweet science. Her one-two arrives before you blink.',
    color: '#e8323c',
    look: {
      body: 'female', skin: '#b97c55', trunks: '#c81d32', trim: '#f4f1ea', label: 'RAZOR',
      gloves: '#c81d32', gloveTrim: '#f4f1ea', boots: '#f4f1ea', bootTrim: '#c81d32',
      hair: 'buns', hairColor: '#1d1410', height: 0.95,
    },
  },
  {
    id: 'viktor',
    name: 'Viktor Halvorsen',
    nickname: 'Iron Tide',
    hometown: 'Bergen, Norway',
    record: '27-1-0',
    heightCm: 191,
    reachCm: 196,
    weightKg: 98,
    age: 31,
    tier: 3,
    style: 'Title holder — reads patterns, counters the overhand right',
    bio: 'The reigning champion. Studies tape for six hours a day and remembers every punch you throw.',
    color: '#3f7fe0',
    look: {
      body: 'male', skin: '#f0c7a8', trunks: '#173f8c', trim: '#f6c544', label: 'IRON',
      gloves: '#173f8c', gloveTrim: '#f6c544', boots: '#173f8c', bootTrim: '#f6c544',
      hair: 'beard', hairColor: '#c9a26b', height: 1.05,
    },
  },
  {
    id: 'marcus',
    name: 'Marcus Kane',
    nickname: 'Midnight',
    hometown: 'Detroit, USA',
    record: '31-0-0',
    heightCm: 185,
    reachCm: 193,
    weightKg: 90,
    age: 29,
    tier: 4,
    style: 'Undisputed boss — feints, switches stance, punishes habits',
    bio: 'Unbeaten. Unbothered. Fights out of both stances and turns your favourite move into his.',
    color: '#9b59ff',
    look: {
      body: 'male', skin: '#6a4430', trunks: '#16121f', trim: '#9b59ff', label: 'MIDNIGHT',
      gloves: '#16121f', gloveTrim: '#9b59ff', boots: '#16121f', bootTrim: '#9b59ff',
      hair: 'none', hairColor: '#120d0a', height: 1.02,
    },
  },
];

/** Selectable player kits (local 2P / career avatar). */
export const PLAYER_LOOKS: FighterProfile[] = [
  {
    id: 'p-kid',
    name: 'You',
    nickname: 'The Kid',
    hometown: 'Your Living Room',
    record: '0-0-0',
    heightCm: 180,
    reachCm: 183,
    weightKg: 80,
    age: 22,
    tier: 1,
    style: 'Webcam warrior',
    bio: 'A nobody with a webcam and a dream.',
    color: '#f6c544',
    look: {
      body: 'male', skin: '#c68863', trunks: '#f2f2f2', trim: '#f6c544', label: 'KING',
      gloves: '#d8262f', gloveTrim: '#ffffff', boots: '#f2f2f2', bootTrim: '#f6c544',
      hair: 'parted', hairColor: '#2a1a12', height: 1.0,
    },
  },
  {
    id: 'p-queen',
    name: 'You',
    nickname: 'The Queen',
    hometown: 'Your Living Room',
    record: '0-0-0',
    heightCm: 172,
    reachCm: 175,
    weightKg: 64,
    age: 22,
    tier: 1,
    style: 'Webcam warrior',
    bio: 'Fast hands, faster feet, zero fear.',
    color: '#2ec4b6',
    look: {
      body: 'female', skin: '#d9a27c', trunks: '#0f8f86', trim: '#ffffff', label: 'QUEEN',
      gloves: '#0f8f86', gloveTrim: '#ffffff', boots: '#ffffff', bootTrim: '#0f8f86',
      hair: 'long', hairColor: '#3a2316', height: 0.96,
    },
  },
  {
    id: 'p-blue',
    name: 'Player 2',
    nickname: 'Blue Corner',
    hometown: 'The Couch',
    record: '0-0-0',
    heightCm: 183,
    reachCm: 185,
    weightKg: 84,
    age: 24,
    tier: 1,
    style: 'Webcam warrior',
    bio: 'Shares the camera, not the belt.',
    color: '#3f7fe0',
    look: {
      body: 'male', skin: '#8d5a3b', trunks: '#1f4fbf', trim: '#ffffff', label: 'BLUE',
      gloves: '#1f4fbf', gloveTrim: '#ffffff', boots: '#1f4fbf', bootTrim: '#ffffff',
      hair: 'beard', hairColor: '#1a120d', height: 1.01,
    },
  },
];

export const ALL_FIGHTERS = [...PLAYER_LOOKS, ...OPPONENTS];
export const fighterById = (id: string) => ALL_FIGHTERS.find((f) => f.id === id) ?? PLAYER_LOOKS[0];
