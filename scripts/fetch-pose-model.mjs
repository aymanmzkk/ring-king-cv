// Downloads the official MediaPipe Pose Landmarker models into public/models so the game
// runs fully offline. Without them the game falls back to Google's model storage at runtime.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODELS = {
  'pose_landmarker_lite.task':
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  'pose_landmarker_full.task':
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const [name, url] of Object.entries(MODELS)) {
  const dest = join(root, 'public', 'models', name);
  if (existsSync(dest)) { console.log('ok', name); continue; }
  console.log('Downloading', url);
  const res = await fetch(url);
  if (!res.ok) { console.error('Download failed:', res.status, res.statusText); process.exit(1); }
  const buf = Buffer.from(await res.arrayBuffer());
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, buf);
  console.log(`Saved ${(buf.length / 1e6).toFixed(1)} MB to public/models/${name}`);
}
