import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { leatherNormal } from '../textures';

/**
 * Sculpted boxing glove. Glove frame: +Y runs from the wrist to the knuckles, +Z is the back of the hand,
 * +X = Y × Z. `thumbSide` (+1/-1) says on which X side the thumb sits, so one function builds both hands.
 * Built from deformed high-resolution primitives with smooth normals, shaded as glossy clear-coated leather.
 */

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function fistGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 64, 48);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // sphere is built around Y; map to glove axes
    let x = v.x * 0.06;
    let y = v.y * 0.088;
    let z = v.z * 0.056;
    const front = Math.max(0, v.y);
    x *= 1 + 0.16 * front;
    z *= 1 + 0.1 * front;
    if (v.z < 0) z *= 0.78; // flatter palm side
    if (v.z > 0) z *= 1 + 0.12 * (1 - Math.abs(v.y)); // padded knuckle hump
    // curl the finger section toward the palm (-Z)
    const th = -0.85 * smooth(-0.1, 1.0, v.y);
    const py = 0.0;
    const pz = -0.018;
    const yy = y - py;
    const zz = z - pz;
    y = py + yy * Math.cos(th) - zz * Math.sin(th);
    z = pz + yy * Math.sin(th) + zz * Math.cos(th);
    p.setXYZ(i, x, y + 0.1, z);
  }
  g.computeVertexNormals();
  return g;
}

function thumbGeometry(side: number): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(0.021, 0.07, 12, 24);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // taper toward the tip and bend toward the fist
    const t = (v.y + 0.056) / 0.112;
    v.x *= 1 - 0.18 * t;
    v.z *= 1 - 0.1 * t;
    v.z -= 0.02 * t * t;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const m = new THREE.Matrix4()
    .makeTranslation(side * 0.054, 0.072, -0.012)
    .multiply(new THREE.Matrix4().makeRotationZ(side * 0.32))
    .multiply(new THREE.Matrix4().makeRotationX(-0.38));
  g.applyMatrix4(m);
  g.computeVertexNormals();
  return g;
}

function cuffGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const y = -0.105 + t * 0.15;
    let r = 0.047 + 0.004 * (1 - t) + 0.01 * smooth(0.65, 1, t);
    if (t < 0.04) r -= 0.004 * (1 - t / 0.04); // rolled open end
    pts.push(new THREE.Vector2(r, y));
  }
  const g = new THREE.LatheGeometry(pts, 48);
  g.scale(1, 1, 0.9);
  g.computeVertexNormals();
  return g;
}

function strapGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.0525, 0.0535, 0.034, 48, 1, true);
  g.scale(1, 1, 0.9);
  g.translate(0, -0.058, 0);
  return g;
}

let logoTex: THREE.Texture | null = null;
function strapTexture(): THREE.Texture {
  if (logoTex) return logoTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = '#16161a';
  ctx.font = 'bold 44px "Bebas Neue", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RING KING', 128, 34);
  ctx.fillText('RING KING', 384, 34);
  logoTex = new THREE.CanvasTexture(c);
  logoTex.colorSpace = THREE.SRGBColorSpace;
  return logoTex;
}

const geoCache = new Map<number, { shell: THREE.BufferGeometry; cuff: THREE.BufferGeometry; strap: THREE.BufferGeometry }>();

function gloveGeometries(side: number) {
  let g = geoCache.get(side);
  if (!g) {
    const fist = fistGeometry();
    const thumb = thumbGeometry(side);
    // index-free merge so both pieces can share one material
    const shell = mergeGeometries([fist.toNonIndexed(), thumb.toNonIndexed()].map((x) => {
      x.deleteAttribute('uv');
      return x;
    }))!;
    const merged = mergeVertices(shell, 1e-5);
    // spherical UVs for the leather grain
    const p = merged.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      uv[i * 2] = Math.atan2(p.getX(i), p.getZ(i)) / Math.PI;
      uv[i * 2 + 1] = p.getY(i) * 6;
    }
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g = { shell: merged, cuff: cuffGeometry(), strap: strapGeometry() };
    geoCache.set(side, g);
  }
  return g;
}

export function gloveMaterial(color: string): THREE.MeshPhysicalMaterial {
  const n = leatherNormal().clone();
  n.repeat.set(3, 3);
  n.needsUpdate = true;
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.34,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
    normalMap: n,
    normalScale: new THREE.Vector2(0.18, 0.18),
    sheen: 0.4,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.4),
  });
}

export function makeGlove(side: number, color: string, trim: string): THREE.Group {
  const geos = gloveGeometries(side);
  const g = new THREE.Group();
  g.name = 'Glove';
  const main = gloveMaterial(color);
  const shell = new THREE.Mesh(geos.shell, main);
  const cuff = new THREE.Mesh(geos.cuff, main);
  const strap = new THREE.Mesh(
    geos.strap,
    new THREE.MeshPhysicalMaterial({
      color: trim,
      map: strapTexture(),
      roughness: 0.4,
      clearcoat: 0.6,
      clearcoatRoughness: 0.3,
      side: THREE.DoubleSide,
    }),
  );
  for (const m of [shell, cuff, strap]) {
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** Focus mitt (pad) for the coach in the training gym. Frame: +Z = pad face. */
export function makeMitt(color: string): THREE.Group {
  const g = new THREE.Group();
  const pad = new THREE.SphereGeometry(1, 48, 32);
  const p = pad.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 0.1;
    const y = p.getY(i) * 0.12;
    let z = p.getZ(i) * 0.045;
    if (z > 0) z *= 1 - 0.35 * (x * x + y * y) * 40; // slightly concave strike face
    p.setXYZ(i, x, y, z);
  }
  pad.computeVertexNormals();
  const mat = gloveMaterial(color);
  const face = new THREE.Mesh(pad, mat);
  const target = new THREE.Mesh(
    new THREE.CircleGeometry(0.05, 40),
    new THREE.MeshStandardMaterial({ color: '#f6c544', roughness: 0.5, emissive: '#3a2a00' }),
  );
  target.position.z = 0.046;
  target.name = 'MittTarget';
  face.castShadow = true;
  // pad face points out of the palm (-Z in the hand frame), centred over the palm
  const inner = new THREE.Group();
  inner.add(face, target);
  inner.rotation.y = Math.PI;
  inner.position.set(0, 0.07, -0.02);
  g.add(inner);
  return g;
}
