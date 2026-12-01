import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Loads the packed Quaternius CC0 character parts (.glb) once and caches them.
 * All parts share the same 65-bone humanoid skeleton, so hair and clips bind to any body.
 */
const base = `${import.meta.env.BASE_URL}assets/models/`;
const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

export type PartName = 'boxer_male' | 'boxer_female' | 'hair_beard' | 'hair_parted' | 'hair_long' | 'hair_buns' | 'anims';

export function loadPart(name: PartName): Promise<GLTF> {
  let p = cache.get(name);
  if (!p) {
    p = loader.loadAsync(`${base}${name}.glb`);
    cache.set(name, p);
  }
  return p;
}

export async function preloadBoxers(onProgress?: (done: number, total: number) => void) {
  const names: PartName[] = ['boxer_male', 'boxer_female', 'hair_beard', 'hair_parted', 'hair_long', 'hair_buns', 'anims'];
  let done = 0;
  await Promise.all(
    names.map((n) =>
      loadPart(n).then(() => {
        done++;
        onProgress?.(done, names.length);
      }),
    ),
  );
}

export async function getClips(): Promise<Record<string, THREE.AnimationClip>> {
  const g = await loadPart('anims');
  const out: Record<string, THREE.AnimationClip> = {};
  for (const c of g.animations) out[c.name] = c;
  return out;
}
