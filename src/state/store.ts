import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Tier } from '../game/roster';

export type Screen =
  | 'title'
  | 'menu'
  | 'career'
  | 'exhibition'
  | 'versus'
  | 'gym'
  | 'settings'
  | 'poselab'
  | 'calibrate'
  | 'fight'
  | 'drill'
  | 'results';

export type InputKind = 'webcam' | 'keyboard' | 'gamepad';
export type StanceMode = 'auto' | 'orthodox' | 'southpaw';
export type DrillId = 'heavyBag' | 'speedBag' | 'doubleEnd' | 'mitts' | 'jumpRope' | 'shadow' | 'sparring';
export type Medal = 'bronze' | 'silver' | 'gold';

export interface MatchConfig {
  mode: 'career' | 'exhibition' | 'versus' | 'sparring';
  p1: string; // fighter id
  p2: string;
  tier: Tier; // AI tier (ignored in versus)
  rounds: number;
  roundSeconds: number;
  inputs: [InputKind, InputKind | 'ai'];
}

export interface Settings {
  cameraId: string;
  model: 'lite' | 'full';
  sensitivity: number;
  stance: [StanceMode, StanceMode];
  p1Input: InputKind;
  p2Input: InputKind;
  mirrorAvatar: boolean;
  showPiP: boolean;
  cameraStyle: 'behind' | 'broadcast';
  masterVol: number;
  sfxVol: number;
  crowdVol: number;
  voiceVol: number;
  coachVoice: boolean;
  rounds: number;
  roundSeconds: number;
  quality: 'high' | 'medium';
}

export interface Profile {
  look: string;
  careerBeaten: string[];
  record: { w: number; l: number; d: number; ko: number };
  staminaBonus: number; // 0..0.2 from jump-rope conditioning
  highScores: Partial<Record<DrillId, number>>;
  medals: Partial<Record<DrillId, Medal>>;
}

export interface CompuBox {
  jabsThrown: number;
  jabsLanded: number;
  powerThrown: number;
  powerLanded: number;
  blocked: number; // opponent punches this fighter blocked
  evaded: number; // opponent punches this fighter slipped/ducked
  incoming: number; // opponent punches thrown at this fighter
  knockdowns: number; // knock-downs scored
  combos: number;
  counters: number;
  maxCombo: number;
}

export interface MatchResult {
  config: MatchConfig;
  winner: 0 | 1 | -1;
  method: 'KO' | 'TKO' | 'UD' | 'SD' | 'MD' | 'DRAW' | 'PTS';
  methodText: string;
  round: number;
  time: string;
  judges: { name: string; scores: [number, number] }[];
  roundCards: [number, number][][]; // per round, per judge
  stats: [CompuBox, CompuBox];
  names: [string, string];
}

interface AppState {
  screen: Screen;
  next: Screen | null; // screen to show after calibration
  match: MatchConfig | null;
  drill: DrillId | null;
  result: MatchResult | null;
  settings: Settings;
  profile: Profile;
  go: (s: Screen) => void;
  startMatch: (m: MatchConfig) => void;
  startDrill: (d: DrillId) => void;
  setResult: (r: MatchResult | null) => void;
  setSettings: (p: Partial<Settings>) => void;
  setProfile: (p: Partial<Profile>) => void;
  recordDrill: (d: DrillId, score: number, medal: Medal | null) => void;
}

export const defaultSettings: Settings = {
  cameraId: '',
  model: 'full',
  sensitivity: 1,
  stance: ['auto', 'auto'],
  p1Input: 'webcam',
  p2Input: 'webcam',
  mirrorAvatar: true,
  showPiP: true,
  cameraStyle: 'behind',
  masterVol: 0.9,
  sfxVol: 1,
  crowdVol: 0.7,
  voiceVol: 1,
  coachVoice: true,
  rounds: 3,
  roundSeconds: 60,
  quality: 'high',
};

const medalRank = (m?: Medal | null) => (m === 'gold' ? 3 : m === 'silver' ? 2 : m === 'bronze' ? 1 : 0);

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      screen: 'title',
      next: null,
      match: null,
      drill: null,
      result: null,
      settings: defaultSettings,
      profile: {
        look: 'p-kid',
        careerBeaten: [],
        record: { w: 0, l: 0, d: 0, ko: 0 },
        staminaBonus: 0,
        highScores: {},
        medals: {},
      },
      go: (screen) => set({ screen }),
      startMatch: (match) => set({ match, result: null, next: 'fight', screen: 'calibrate' }),
      startDrill: (drill) => set({ drill, next: 'drill', screen: 'calibrate' }),
      setResult: (result) => set({ result }),
      setSettings: (p) => set({ settings: { ...get().settings, ...p } }),
      setProfile: (p) => set({ profile: { ...get().profile, ...p } }),
      recordDrill: (d, score, medal) => {
        const pr = get().profile;
        const hs = { ...pr.highScores };
        const md = { ...pr.medals };
        if (score > (hs[d] ?? 0)) hs[d] = Math.round(score);
        if (medal && medalRank(medal) > medalRank(md[d])) md[d] = medal;
        set({ profile: { ...pr, highScores: hs, medals: md } });
      },
    }),
    {
      name: 'ring-king-cv',
      version: 1,
      partialize: (s) => ({ settings: s.settings, profile: s.profile }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return {
          ...current,
          settings: { ...defaultSettings, ...(p.settings ?? {}) },
          profile: { ...current.profile, ...(p.profile ?? {}) },
        };
      },
    },
  ),
);

/** Live HUD values, updated ~15 Hz by the game loop (kept out of the persisted store). */
export interface HudFighter {
  name: string;
  nickname: string;
  color: string;
  health: number;
  stamina: number;
  guard: number;
  momentum: number; // seconds of combo momentum left
  counter: boolean;
  knockdowns: number;
  stance: 1 | -1;
  points: number | null; // sparring technical points
}

export interface HudState {
  round: number;
  rounds: number;
  clock: number;
  phase: string;
  fighters: [HudFighter, HudFighter];
  banner: { id: number; text: string; sub?: string; color?: string } | null;
  combo: { id: number; name: string; player: 0 | 1 } | null;
  callout: { id: number; text: string; player: 0 | 1; color: string } | null;
  count: number | null; // knock-down count
  getUp: number; // 0..1 recovery mini-game progress
  downPlayer: 0 | 1 | null;
  tip: string;
  scorecard: { round: number; cards: [number, number][] } | null;
  set: (p: Partial<HudState>) => void;
}

const hf = (): HudFighter => ({
  name: '',
  nickname: '',
  color: '#fff',
  health: 100,
  stamina: 100,
  guard: 100,
  momentum: 0,
  counter: false,
  knockdowns: 0,
  stance: 1,
  points: null,
});

export const useHud = create<HudState>()((set) => ({
  round: 1,
  rounds: 3,
  clock: 60,
  phase: 'intro',
  fighters: [hf(), hf()],
  banner: null,
  combo: null,
  callout: null,
  count: null,
  getUp: 0,
  downPlayer: null,
  tip: '',
  scorecard: null,
  set: (p) => set(p),
}));
