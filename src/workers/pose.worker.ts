/**
 * MediaPipe PoseLandmarker running in a module worker. The web Tasks API exposes IMAGE/VIDEO running modes
 * only, so this worker gives us the LIVE_STREAM behaviour: the main thread posts the newest camera frame as a
 * transferable ImageBitmap whenever the worker is idle, inference never blocks rendering, and stale frames
 * are simply never sent (lowest possible latency).
 */
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

type InitMsg = { type: 'init'; wasmBase: string; modelUrl: string; fallbackModelUrl: string; numPoses: number; delegate: 'GPU' | 'CPU' };
type FrameMsg = { type: 'frame'; bitmap: ImageBitmap; ts: number; t: number };
type PosesMsg = { type: 'numPoses'; numPoses: number };

interface WorkerScope {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent) => void) | null;
}
const ctx = self as unknown as WorkerScope;
let landmarker: PoseLandmarker | null = null;
let lastTs = 0;

async function create(m: InitMsg, delegate: 'GPU' | 'CPU', modelUrl: string) {
  const fileset = await FilesetResolver.forVisionTasks(m.wasmBase, true);
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelUrl, delegate },
    runningMode: 'VIDEO',
    numPoses: m.numPoses,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}

ctx.onmessage = async (e: MessageEvent<InitMsg | FrameMsg | PosesMsg>) => {
  const m = e.data;
  if (m.type === 'init') {
    const attempts: ['GPU' | 'CPU', string][] = [
      [m.delegate, m.modelUrl],
      ['CPU', m.modelUrl],
      [m.delegate, m.fallbackModelUrl],
    ];
    let lastErr = '';
    for (const [d, url] of attempts) {
      try {
        landmarker = await create(m, d, url);
        ctx.postMessage({ type: 'ready', delegate: d });
        return;
      } catch (err) {
        lastErr = String((err as Error)?.message ?? err);
      }
    }
    ctx.postMessage({ type: 'error', error: lastErr });
    return;
  }
  if (m.type === 'numPoses') {
    await landmarker?.setOptions({ numPoses: m.numPoses });
    return;
  }
  if (m.type === 'frame') {
    if (!landmarker) {
      m.bitmap.close();
      return;
    }
    const t0 = performance.now();
    const ts = Math.max(m.ts, lastTs + 1);
    lastTs = ts;
    try {
      const res = landmarker.detectForVideo(m.bitmap, ts);
      const poses = res.landmarks.map((lms, i) => {
        const image = new Float32Array(33 * 4);
        const world = new Float32Array(33 * 3);
        const w = res.worldLandmarks[i];
        for (let k = 0; k < 33; k++) {
          image[k * 4] = lms[k].x;
          image[k * 4 + 1] = lms[k].y;
          image[k * 4 + 2] = lms[k].z;
          image[k * 4 + 3] = lms[k].visibility ?? 1;
          world[k * 3] = w[k].x;
          world[k * 3 + 1] = w[k].y;
          world[k * 3 + 2] = w[k].z;
        }
        return { image, world };
      });
      const transfer = poses.flatMap((p) => [p.image.buffer, p.world.buffer]);
      ctx.postMessage({ type: 'result', t: m.t, poses, ms: performance.now() - t0 }, transfer);
    } catch (err) {
      ctx.postMessage({ type: 'result', t: m.t, poses: [], ms: 0, error: String(err) });
    } finally {
      m.bitmap.close();
    }
  }
};
