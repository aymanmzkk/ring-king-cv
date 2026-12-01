import type { PoseColorState } from '../pose/types';

/** Skeleton colour code: Blue = neutral, Green = slip/evade, Yellow = block, Red = power strike. */
export const STATE_COLORS_HEX: Record<PoseColorState, string> = {
  neutral: '#3f8cff',
  evade: '#36e07a',
  block: '#ffd23f',
  strike: '#ff3b3b',
};
