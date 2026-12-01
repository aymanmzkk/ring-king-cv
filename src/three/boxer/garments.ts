import * as THREE from 'three';
import { bootTexture, leatherNormal, trunksTexture, weaveNormal } from '../textures';

/**
 * Skinned "shrink-wrap" garments: we copy the body's own triangles for a region (picked by the bone that
 * dominates each vertex plus a height band), push them out along the normals and keep the original skin
 * weights. The result is boxing trunks and high-top boots that deform perfectly with the rig.
 */

interface Region {
  bones: Set<string>;
  minY: number;
  maxY: number;
  exclude?: (p: THREE.Vector3) => boolean;
}

function bindBoneY(skel: THREE.Skeleton, name: string): THREE.Vector3 {
  const i = skel.bones.findIndex((b) => b.name === name);
  const m = new THREE.Matrix4().copy(skel.boneInverses[i]).invert();
  return new THREE.Vector3().setFromMatrixPosition(m);
}

function dominantBones(geo: THREE.BufferGeometry): Int32Array {
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const out = new Int32Array(si.count);
  for (let i = 0; i < si.count; i++) {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        best = si.getComponent(i, k);
      }
    }
    out[i] = best;
  }
  return out;
}

function buildShell(
  body: THREE.SkinnedMesh,
  region: Region,
  offset: (y01: number) => number,
  uvOf: (p: THREE.Vector3, side: number) => [number, number],
): THREE.BufferGeometry {
  const geo = body.geometry;
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const index = geo.index!;
  const dom = dominantBones(geo);
  const names = body.skeleton.bones.map((b) => b.name);
  const inRegion = new Uint8Array(pos.count);
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    inRegion[i] = region.bones.has(names[dom[i]]) && y >= region.minY && y <= region.maxY ? 1 : 0;
    if (inRegion[i] && region.exclude && region.exclude(tmp.fromBufferAttribute(pos, i))) inRegion[i] = 0;
  }
  const P: number[] = [];
  const N: number[] = [];
  const U: number[] = [];
  const SI: number[] = [];
  const SW: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    if (!inRegion[a] || !inRegion[b] || !inRegion[c]) continue;
    const tri = [a, b, c];
    const uvs: [number, number][] = [];
    for (const i of tri) {
      v.fromBufferAttribute(pos, i);
      const side = names[dom[i]].endsWith('_l') ? 1 : names[dom[i]].endsWith('_r') ? -1 : 0;
      uvs.push(uvOf(v, side));
    }
    // fix the cylindrical seam
    const us = uvs.map((q) => q[0]);
    if (Math.max(...us) - Math.min(...us) > 0.5) for (const q of uvs) if (q[0] < 0.5) q[0] += 1;
    tri.forEach((i, k) => {
      v.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i);
      const y01 = (v.y - region.minY) / (region.maxY - region.minY);
      v.addScaledVector(n, offset(y01));
      P.push(v.x, v.y, v.z);
      N.push(n.x, n.y, n.z);
      U.push(uvs[k][0], uvs[k][1]);
      SI.push(si.getComponent(i, 0), si.getComponent(i, 1), si.getComponent(i, 2), si.getComponent(i, 3));
      SW.push(sw.getComponent(i, 0), sw.getComponent(i, 1), sw.getComponent(i, 2), sw.getComponent(i, 3));
    });
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  return out;
}

export interface GarmentColors {
  trunks: string;
  trim: string;
  label: string;
  boots: string;
  bootTrim: string;
}

export function makeGarments(body: THREE.SkinnedMesh, female: boolean, col: GarmentColors): THREE.SkinnedMesh[] {
  const skel = body.skeleton;
  const pelvis = bindBoneY(skel, 'pelvis');
  const thigh = bindBoneY(skel, 'thigh_l');
  const calf = bindBoneY(skel, 'calf_l');
  const foot = bindBoneY(skel, 'foot_l');
  const footR = bindBoneY(skel, 'foot_r');

  // ---- trunks ----
  const top = pelvis.y + (female ? 0.075 : 0.095);
  const bottom = calf.y + (thigh.y - calf.y) * 0.5;
  const trunksGeo = buildShell(
    body,
    { bones: new Set(['pelvis', 'spine_01', 'thigh_l', 'thigh_r', 'thigh_twist_01_l', 'thigh_twist_01_r']), minY: bottom, maxY: top },
    (y01) => 0.011 + 0.026 * Math.pow(1 - y01, 1.6),
    (p) => [0.5 + Math.atan2(p.x - pelvis.x, p.z - pelvis.z) / (Math.PI * 2), (top - p.y) / (top - bottom)],
  );
  const trunksMat = new THREE.MeshPhysicalMaterial({
    map: trunksTexture(col.trunks, col.trim, col.label),
    normalMap: weaveNormal(),
    normalScale: new THREE.Vector2(0.15, 0.15),
    roughness: 0.38,
    sheen: 1,
    sheenRoughness: 0.32,
    sheenColor: new THREE.Color(col.trim).lerp(new THREE.Color('#ffffff'), 0.5),
    clearcoat: 0.25,
    clearcoatRoughness: 0.4,
    side: THREE.DoubleSide,
  });
  const trunks = new THREE.SkinnedMesh(trunksGeo, trunksMat);
  trunks.name = 'Trunks';

  // ---- boots ----
  const bootTop = foot.y + 0.13;
  const bootsGeo = buildShell(
    body,
    { bones: new Set(['foot_l', 'foot_r', 'ball_l', 'ball_r', 'calf_l', 'calf_r']), minY: -1, maxY: bootTop },
    (y01) => 0.0065 + (y01 > 0.97 ? 0.002 : 0),
    (p, side) => {
      const c = side >= 0 ? foot : footR;
      return [0.5 + Math.atan2(p.x - c.x, p.z - c.z) / (Math.PI * 2), Math.min(1, Math.max(0, (bootTop - p.y) / bootTop))];
    },
  );
  const bootsMat = new THREE.MeshPhysicalMaterial({
    map: bootTexture(col.boots, col.bootTrim),
    normalMap: leatherNormal(),
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.42,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
  });
  const boots = new THREE.SkinnedMesh(bootsGeo, bootsMat);
  boots.name = 'Boots';

  for (const m of [trunks, boots]) {
    m.bind(skel, body.bindMatrix);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
  }
  return [trunks, boots];
}

/** Spectator / coach clothing: T-shirt, trousers and shoes as skinned shells. */
export function makeCivilian(body: THREE.SkinnedMesh, col: { shirt: string; pants: string; shoes: string }): THREE.SkinnedMesh[] {
  const skel = body.skeleton;
  const pelvis = bindBoneY(skel, 'pelvis');
  const foot = bindBoneY(skel, 'foot_l');
  const neck = bindBoneY(skel, 'neck_01');
  const fabric = (color: string) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.3, 0.3), side: THREE.DoubleSide });
  const cyl = (p: THREE.Vector3): [number, number] => [0.5 + Math.atan2(p.x - pelvis.x, p.z - pelvis.z) / (Math.PI * 2), p.y * 4];
  const shirt = buildShell(
    body,
    { bones: new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r']), minY: pelvis.y + 0.02, maxY: neck.y - 0.02 },
    () => 0.012,
    cyl,
  );
  const pants = buildShell(
    body,
    { bones: new Set(['pelvis', 'spine_01', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r']), minY: foot.y + 0.02, maxY: pelvis.y + 0.04 },
    () => 0.01,
    cyl,
  );
  const shoes = buildShell(body, { bones: new Set(['foot_l', 'foot_r', 'ball_l', 'ball_r', 'calf_l', 'calf_r']), minY: -1, maxY: foot.y + 0.04 }, () => 0.008, cyl);
  const out = [new THREE.SkinnedMesh(shirt, fabric(col.shirt)), new THREE.SkinnedMesh(pants, fabric(col.pants)), new THREE.SkinnedMesh(shoes, fabric(col.shoes))];
  for (const m of out) {
    m.bind(skel, body.bindMatrix);
    m.frustumCulled = false;
    m.castShadow = true;
  }
  return out;
}

/** Sparring headgear: padded shell over the crown, ears and cheeks with the face left open. */
export function makeHeadgear(body: THREE.SkinnedMesh, color: string): THREE.SkinnedMesh {
  const skel = body.skeleton;
  const head = bindBoneY(skel, 'Head');
  const top = head.y + 0.3;
  const geo = buildShell(
    body,
    {
      bones: new Set(['Head']),
      minY: head.y + 0.02,
      maxY: top,
      exclude: (p) => p.z > head.z + 0.035 && p.y < head.y + 0.165 && Math.abs(p.x - head.x) < 0.062,
    },
    (y01) => 0.022 + 0.006 * y01,
    (p) => [0.5 + Math.atan2(p.x - head.x, p.z - head.z) / (Math.PI * 2), (top - p.y) * 3],
  );
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.38,
    clearcoat: 0.8,
    clearcoatRoughness: 0.25,
    normalMap: leatherNormal(),
    normalScale: new THREE.Vector2(0.2, 0.2),
    side: THREE.DoubleSide,
  });
  const m = new THREE.SkinnedMesh(geo, mat);
  m.name = 'Headgear';
  m.bind(skel, body.bindMatrix);
  m.frustumCulled = false;
  m.castShadow = true;
  return m;
}
