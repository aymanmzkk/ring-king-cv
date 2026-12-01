import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { apronTexture, leatherNormal, ringMatTexture, weaveNormal } from './textures';

/**
 * Boxing ring: raised platform with branded apron, logo canvas, chrome posts, padded turnbuckles and
 * 4 ropes per side that flex on impact (damped springs fed into a vertex-shader displacement).
 */

interface Rope {
  mat: THREE.MeshPhysicalMaterial;
  uniforms: { uOffset: { value: THREE.Vector3 } };
  disp: THREE.Vector3;
  vel: THREE.Vector3;
  normal: THREE.Vector3; // outward direction of this side
  height: number;
  side: number;
}

export interface RingOptions {
  size?: number; // inner rope square
  platform?: number; // platform height
  logo?: string;
  apron?: string;
  apronText?: string;
  ropeColors?: string[];
  mat?: string;
}

export class Ring {
  readonly group = new THREE.Group();
  readonly half: number;
  private ropes: Rope[] = [];

  constructor(opts: RingOptions = {}) {
    const size = opts.size ?? 6.2;
    const H = opts.platform ?? 1.15;
    const half = size / 2;
    this.half = half;
    const edge = half + 0.45;

    // platform + apron skirt
    const apronMat = new THREE.MeshStandardMaterial({
      map: apronTexture(opts.apron ?? '#141a2e', opts.apronText ?? 'RING KING  •  CHAMPIONSHIP BOXING'),
      roughness: 0.55,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#0d0f16', roughness: 0.8 });
    const platform = new THREE.Mesh(new THREE.BoxGeometry(edge * 2, H, edge * 2), [apronMat, apronMat, darkMat, darkMat, apronMat, apronMat]);
    platform.position.y = -H / 2 - 0.06;
    platform.receiveShadow = true;
    this.group.add(platform);

    // padded canvas (slightly domed edges)
    const matTex = ringMatTexture(opts.logo ?? '#b8202a', opts.mat ?? '#a8a196');
    const wn = weaveNormal().clone();
    wn.repeat.set(30, 30);
    wn.needsUpdate = true;
    const canvasGeo = new RoundedBoxGeometry(edge * 2 - 0.02, 0.12, edge * 2 - 0.02, 4, 0.05);
    const canvasMat = new THREE.MeshPhysicalMaterial({
      map: matTex,
      normalMap: wn,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.88,
      sheen: 0.12,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#ffffff'),
    });
    const canvasMesh = new THREE.Mesh(canvasGeo, canvasMat);
    canvasMesh.position.y = -0.06;
    canvasMesh.receiveShadow = true;
    this.group.add(canvasMesh);

    // corner posts + turnbuckle pads
    const chrome = new THREE.MeshStandardMaterial({ color: '#d8dde6', metalness: 1, roughness: 0.18 });
    const padN = leatherNormal();
    const cornerColors = ['#c81d32', '#f2f2f2', '#1f4fbf', '#f2f2f2'];
    const corners = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ];
    const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.75, 24);
    const padGeo = new RoundedBoxGeometry(0.26, 1.42, 0.26, 4, 0.08);
    corners.forEach(([cx, cz], i) => {
      const post = new THREE.Mesh(postGeo, chrome);
      post.position.set(cx * (half + 0.18), 0.82, cz * (half + 0.18));
      post.castShadow = true;
      this.group.add(post);
      const pad = new THREE.Mesh(
        padGeo,
        new THREE.MeshPhysicalMaterial({
          color: cornerColors[i],
          roughness: 0.35,
          clearcoat: 0.8,
          clearcoatRoughness: 0.2,
          normalMap: padN,
          normalScale: new THREE.Vector2(0.2, 0.2),
        }),
      );
      pad.position.set(cx * (half + 0.06), 0.98, cz * (half + 0.06));
      pad.rotation.y = Math.PI / 4;
      pad.castShadow = true;
      this.group.add(pad);
      // chrome cap
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 12), chrome);
      cap.position.set(post.position.x, 1.72, post.position.z);
      this.group.add(cap);
    });

    // ropes
    const ropeColors = opts.ropeColors ?? ['#c81d32', '#f2f2f2', '#1f4fbf', '#f2f2f2'];
    const heights = [0.42, 0.78, 1.14, 1.5];
    const span = size + 0.36;
    const ropeGeo = new THREE.CylinderGeometry(0.03, 0.03, span, 14, 40, true);
    ropeGeo.rotateZ(Math.PI / 2); // along X, u from the vertex x
    const sides: { pos: THREE.Vector3; rotY: number; normal: THREE.Vector3 }[] = [
      { pos: new THREE.Vector3(0, 0, half + 0.1), rotY: 0, normal: new THREE.Vector3(0, 0, 1) },
      { pos: new THREE.Vector3(0, 0, -half - 0.1), rotY: 0, normal: new THREE.Vector3(0, 0, -1) },
      { pos: new THREE.Vector3(half + 0.1, 0, 0), rotY: Math.PI / 2, normal: new THREE.Vector3(1, 0, 0) },
      { pos: new THREE.Vector3(-half - 0.1, 0, 0), rotY: Math.PI / 2, normal: new THREE.Vector3(-1, 0, 0) },
    ];
    sides.forEach((sd, si) => {
      heights.forEach((hgt, ri) => {
        const uniforms = { uOffset: { value: new THREE.Vector3() }, uSpan: { value: span } };
        const mat = new THREE.MeshPhysicalMaterial({
          color: ropeColors[ri],
          roughness: 0.3,
          clearcoat: 0.9,
          clearcoatRoughness: 0.15,
        });
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uOffset = uniforms.uOffset;
          sh.uniforms.uSpan = uniforms.uSpan;
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uOffset;\nuniform float uSpan;')
            .replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\nfloat uu = position.x / uSpan + 0.5;\ntransformed += uOffset * sin(3.14159265 * clamp(uu, 0.0, 1.0));',
            );
        };
        const rope = new THREE.Mesh(ropeGeo, mat);
        rope.position.copy(sd.pos);
        rope.position.y = hgt;
        rope.rotation.y = sd.rotY;
        rope.castShadow = true;
        rope.frustumCulled = false;
        this.group.add(rope);
        this.ropes.push({
          mat,
          uniforms,
          disp: new THREE.Vector3(),
          vel: new THREE.Vector3(),
          normal: sd.normal.clone(),
          height: hgt,
          side: si,
        });
      });
      // vertical rope ties at thirds
      for (const t of [-1 / 3, 1 / 3]) {
        const tie = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 1.12, 0.07),
          new THREE.MeshStandardMaterial({ color: '#e9e9e9', roughness: 0.7 }),
        );
        const along = new THREE.Vector3(t * span, 0.96, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), sd.rotY);
        tie.position.copy(sd.pos).add(along);
        tie.rotation.y = sd.rotY;
        this.group.add(tie);
      }
    });

    // corner stools + water buckets (ring dressing)
    const stoolMat = new THREE.MeshStandardMaterial({ color: '#1a1a1f', roughness: 0.6, metalness: 0.3 });
    for (const [cx, cz] of [[-1, 1], [1, -1]]) {
      const stool = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 24), stoolMat);
      seat.position.y = 0.55;
      stool.add(seat);
      for (let k = 0; k < 3; k++) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.55, 8), chrome);
        const a = (k / 3) * Math.PI * 2;
        leg.position.set(Math.cos(a) * 0.13, 0.27, Math.sin(a) * 0.13);
        stool.add(leg);
      }
      stool.position.set(cx * (half + 0.75), -0.06, cz * (half + 0.75));
      this.group.add(stool);
    }
    this.group.traverse((o) => {
      (o as THREE.Mesh).receiveShadow = true;
    });
  }

  /** Push the nearest ropes outward (a fighter driven into the ropes, or a big punch nearby). */
  impact(worldPos: THREE.Vector3, strength: number) {
    const p = this.group.worldToLocal(worldPos.clone());
    for (const r of this.ropes) {
      const distSide = Math.abs(r.normal.x !== 0 ? p.x - r.normal.x * this.half : p.z - r.normal.z * this.half);
      const distH = Math.abs(p.y - r.height);
      const k = Math.max(0, 1 - distSide / 1.6) * Math.max(0, 1 - distH / 1.2);
      if (k <= 0) continue;
      r.vel.addScaledVector(r.normal, strength * k * 1.6);
    }
  }

  /** Global shake for all ropes (knock-down, body hitting the canvas). */
  shake(strength: number) {
    for (const r of this.ropes) r.vel.y -= strength * (0.6 + Math.random() * 0.4);
  }

  update(dt: number) {
    const k = 120;
    const c = 7;
    const step = Math.min(dt, 1 / 30);
    for (const r of this.ropes) {
      // damped spring toward rest
      r.vel.addScaledVector(r.disp, -k * step);
      r.vel.multiplyScalar(Math.exp(-c * step));
      r.disp.addScaledVector(r.vel, step);
      r.disp.clampLength(0, 0.22);
      // shader expects rope-local offset
      const local = r.disp.clone();
      const rotY = r.normal.x !== 0 ? Math.PI / 2 : 0;
      local.applyAxisAngle(new THREE.Vector3(0, 1, 0), -rotY);
      r.uniforms.uOffset.value.copy(local);
    }
  }
}
