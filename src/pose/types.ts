/** MediaPipe Pose landmark indices (33-point BlazePose topology). */
export const LM = {
  nose: 0,
  leftEye: 2,
  rightEye: 5,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftThumb: 21,
  rightThumb: 22,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

export const NUM_LANDMARKS = 33;

/** Skeleton edges drawn in the PiP feed / pose lab. */
export const POSE_EDGES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [15, 17], [15, 19], [17, 19], [16, 18], [16, 20], [18, 20],
  [0, 2], [0, 5], [2, 7], [5, 8], [9, 10],
];

/**
 * One detected person for one video frame.
 * image: 33 × (x, y, z, visibility), raw normalised camera coords (NOT mirrored; x→image right, y→down).
 * world: 33 × (x, y, z) metres, hip-centred MediaPipe world coords (x→image right, y→down, z→away from camera).
 */
export interface PoseSample {
  t: number; // seconds
  image: Float32Array;
  world: Float32Array;
}

export type PunchKind = 'jab' | 'cross' | 'hook' | 'uppercut';
export type HandRole = 'lead' | 'rear';
/** 0 = player's left hand, 1 = player's right hand. */
export type HandSide = 0 | 1;

export type GestureEvent =
  | { type: 'strike'; t: number; side: HandSide; role: HandRole; kind: PunchKind; num: number; power: number; speed: number }
  | { type: 'combo'; t: number; name: string; seq: number[]; multiplier: number }
  | { type: 'slip'; t: number; dir: -1 | 1 }
  | { type: 'duck'; t: number }
  | { type: 'weave'; t: number; dir: -1 | 1 }
  | { type: 'blockStart'; t: number }
  | { type: 'blockEnd'; t: number }
  | { type: 'clinch'; t: number }
  | { type: 'stance'; t: number; stance: 1 | -1 };

/** Visual state for the colour-coded skeleton (Blue neutral, Green evade, Yellow block, Red power strike). */
export type PoseColorState = 'neutral' | 'evade' | 'block' | 'strike';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const punchNumber = (kind: PunchKind, role: HandRole): number => {
  switch (kind) {
    case 'jab':
      return 1;
    case 'cross':
      return 2;
    case 'hook':
      return role === 'lead' ? 3 : 4;
    case 'uppercut':
      return role === 'lead' ? 5 : 6;
  }
};

export const PUNCH_LABEL: Record<number, string> = {
  1: 'JAB',
  2: 'CROSS',
  3: 'LEAD HOOK',
  4: 'REAR HOOK',
  5: 'LEAD UPPERCUT',
  6: 'REAR UPPERCUT',
};
