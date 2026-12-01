import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Ring } from './Ring';
import { brick, hardwood, leatherNormal, mulberry32 } from './textures';
import { gloveMaterial } from './boxer/glove';

/**
 * Sunlit old-school boxing gym: hardwood floor, red-brick walls, tall windows with light shafts, a mirror
 * wall, a training ring and the drill stations (heavy bag, speed bag, double-end bag, mitt corner,
 * jump-rope spot, shadowboxing mirror). Bags are simulated (pendulum / swivel / spring) and react to hits.
 */

export type StationId = 'heavyBag' | 'speedBag' | 'doubleEnd' | 'mitts' | 'jumpRope' | 'shadow' | 'ring';

export interface Station {
  player: THREE.Vector3; // feet position
  yaw: number; // player facing (radians, 0 = +Z)
  target: THREE.Vector3; // what the player punches / looks at (world)
  cam: THREE.Vector3; // camera position
  camLook: THREE.Vector3;
}

function poster(title: string, sub: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(title.length * 31);
  ctx.fillStyle = '#efe4c8';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = color;
  ctx.fillRect(10, 10, 236, 120);
  ctx.fillStyle = '#1a1410';
  ctx.font = 'bold 54px "Bebas Neue", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 92);
  ctx.font = 'bold 30px "Bebas Neue", Impact, sans-serif';
  ctx.fillText(sub, 128, 180);
  ctx.font = '22px "Barlow Condensed", sans-serif';
  ctx.fillText('LIVE · 10 ROUNDS', 128, 220);
  ctx.fillText('CHAMPIONSHIP BOUT', 128, 248);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(90,60,30,${rnd() * 0.08})`;
    ctx.fillRect(rnd() * 256, rnd() * 384, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class HeavyBag {
  readonly pivot = new THREE.Group();
  readonly bag: THREE.Mesh;
  private ang = new THREE.Vector2(); // x: swing about X (forward/back), y: swing about Z (sideways)
  private vel = new THREE.Vector2();
  private spin = 0;
  private spinVel = 0;
  readonly len = 1.65;

  constructor(color = '#7a1018') {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const r = 0.19 * Math.min(1, Math.sin(Math.min(1, t * 1.15) * Math.PI) * 4) * (1 - 0.04 * Math.sin(t * Math.PI));
      pts.push(new THREE.Vector2(Math.max(0.02, Math.min(0.19, r)), -t * 1.08));
    }
    const geo = new THREE.LatheGeometry(pts, 40);
    const mat = gloveMaterial(color);
    mat.roughness = 0.42;
    this.bag = new THREE.Mesh(geo, mat);
    this.bag.position.y = -0.56;
    this.bag.castShadow = true;
    const chain = new THREE.MeshStandardMaterial({ color: '#9aa0aa', metalness: 1, roughness: 0.35 });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 6), chain);
      c.position.set(Math.cos(a) * 0.08, -0.27, Math.sin(a) * 0.08);
      c.lookAt(Math.cos(a) * 0.17, -0.56, Math.sin(a) * 0.17);
      c.rotateX(Math.PI / 2);
      this.pivot.add(c);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.186, 0.012, 8, 40), new THREE.MeshStandardMaterial({ color: '#f6c544', roughness: 0.4 }));
    band.rotation.x = Math.PI / 2;
    band.position.y = -0.62;
    this.pivot.add(this.bag, band);
  }

  hit(dir: THREE.Vector3, power: number, twist = 0) {
    // dir in world; pivot rotation: x tilts the bag along Z, z tilts along X
    this.vel.x += dir.z * power * 0.75;
    this.vel.y += -dir.x * power * 0.75;
    this.vel.clampLength(0, 1.4);
    this.spinVel += twist * power * 1.5;
  }

  update(dt: number) {
    const g = 9.8 / this.len;
    for (let i = 0; i < 2; i++) {
      const h = dt / 2;
      this.vel.x += -g * Math.sin(this.ang.x) * h;
      this.vel.y += -g * Math.sin(this.ang.y) * h;
      this.vel.multiplyScalar(Math.exp(-1.4 * h));
      this.ang.addScaledVector(this.vel, h);
      this.ang.clampLength(0, 0.45);
    }
    this.spinVel *= Math.exp(-2 * dt);
    this.spinVel += -this.spin * 6 * dt;
    this.spin += this.spinVel * dt;
    this.pivot.rotation.set(this.ang.x, this.spin, this.ang.y);
  }

  /** World position of the punch surface at shoulder height. */
  surface(out = new THREE.Vector3()) {
    return this.bag.localToWorld(out.set(0, -0.15, 0));
  }
}

export class SpeedBag {
  readonly group = new THREE.Group();
  private swivel = new THREE.Group();
  private ang = 0;
  private vel = 0;
  readonly bagMesh: THREE.Mesh;

  constructor() {
    const wood = new THREE.MeshStandardMaterial({ color: '#7a5230', roughness: 0.5 });
    const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 40), wood);
    platform.castShadow = true;
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.7), new THREE.MeshStandardMaterial({ color: '#2a2a2e', metalness: 0.8, roughness: 0.3 }));
    bracket.position.set(0, 0.05, -0.35);
    this.group.add(platform, bracket);
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const r = 0.12 * Math.pow(Math.sin(t * Math.PI), 0.7) * (0.55 + 0.45 * t);
      pts.push(new THREE.Vector2(Math.max(0.012, r), -0.03 - t * 0.3));
    }
    this.bagMesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), gloveMaterial('#b8892e'));
    this.bagMesh.castShadow = true;
    this.swivel.add(this.bagMesh);
    this.swivel.position.y = -0.03;
    this.group.add(this.swivel);
  }

  hit(power: number) {
    this.vel = -(10 + power * 12);
  }

  update(dt: number) {
    // rebounds off the platform: angle oscillates fast between front and back of the platform
    this.vel += -this.ang * 90 * dt;
    this.vel *= Math.exp(-2.5 * dt);
    this.ang += this.vel * dt;
    this.ang = Math.max(-2.6, Math.min(2.6, this.ang));
    this.swivel.rotation.x = this.ang;
  }

  surface(out = new THREE.Vector3()) {
    return this.bagMesh.localToWorld(out.set(0, -0.2, 0.06));
  }
}

export class DoubleEndBag {
  readonly group = new THREE.Group();
  readonly ball: THREE.Mesh;
  readonly rest = new THREE.Vector3();
  private off = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private cordTop: THREE.Mesh;
  private cordBot: THREE.Mesh;
  readonly ring: THREE.Mesh;

  constructor(height = 1.48) {
    this.rest.set(0, height, 0);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 32, 24), gloveMaterial('#c81d32'));
    this.ball.scale.set(1, 1.12, 1);
    this.ball.castShadow = true;
    const cord = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.6 });
    this.cordTop = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 6), cord);
    this.cordBot = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 6), cord);
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.012, 8, 48),
      new THREE.MeshBasicMaterial({ color: '#36e07a', transparent: true, opacity: 0.0, toneMapped: false }),
    );
    this.group.add(this.ball, this.cordTop, this.cordBot, this.ring);
    this.update(0);
  }

  hit(dir: THREE.Vector3, power: number) {
    this.vel.addScaledVector(dir, 2 + power * 3.5);
  }

  update(dt: number) {
    this.vel.addScaledVector(this.off, -70 * dt);
    this.vel.multiplyScalar(Math.exp(-2.2 * dt));
    this.off.addScaledVector(this.vel, dt);
    this.off.clampLength(0, 0.6);
    this.ball.position.copy(this.rest).add(this.off);
    const top = new THREE.Vector3(0, 3.6, 0);
    const bot = new THREE.Vector3(0, 0, 0);
    const place = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.scale.set(1, a.distanceTo(b), 1);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    };
    place(this.cordTop, this.ball.position.clone().add(new THREE.Vector3(0, 0.14, 0)), top);
    place(this.cordBot, bot, this.ball.position.clone().add(new THREE.Vector3(0, -0.14, 0)));
    this.ring.position.copy(this.ball.position);
  }

  /** Current offset of the ball from rest (local). */
  get offset() {
    return this.off;
  }
  get velocity() {
    return this.vel;
  }

  surface(out = new THREE.Vector3()) {
    return this.ball.getWorldPosition(out);
  }
}

export class Gym {
  readonly group = new THREE.Group();
  readonly heavyBag = new HeavyBag();
  readonly speedBag = new SpeedBag();
  readonly doubleEnd = new DoubleEndBag();
  readonly ring: Ring;
  readonly stations: Record<StationId, Station>;
  readonly ringCenter = new THREE.Vector3(5.5, 0.55, 3.2);
  private mirror: Reflector | null = null;
  readonly sun: THREE.DirectionalLight;

  constructor(opts: { mirror?: boolean; quality?: 'high' | 'medium' } = {}) {
    const W = 20;
    const D = 14;
    const H = 6;
    const wood = hardwood();
    const w = wood.map.clone();
    w.repeat.set(5, 3.5);
    w.needsUpdate = true;
    const wr = wood.rough.clone();
    wr.repeat.set(5, 3.5);
    wr.needsUpdate = true;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(W, D),
      new THREE.MeshStandardMaterial({ map: w, roughnessMap: wr, roughness: 0.75, metalness: 0.05 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // brick walls
    const br = brick();
    const wallMat = (rx: number) => {
      const m = br.map.clone();
      m.repeat.set(rx, H / 4);
      m.needsUpdate = true;
      const n = br.normal.clone();
      n.repeat.set(rx, H / 4);
      n.needsUpdate = true;
      return new THREE.MeshStandardMaterial({ map: m, normalMap: n, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.92 });
    };
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat(W / 4));
    back.position.set(0, H / 2, -D / 2);
    back.receiveShadow = true;
    const left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat(D / 4));
    left.position.set(-W / 2, H / 2, 0);
    left.rotation.y = Math.PI / 2;
    left.receiveShadow = true;
    const right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat(D / 4));
    right.position.set(W / 2, H / 2, 0);
    right.rotation.y = -Math.PI / 2;
    right.receiveShadow = true;
    const front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat(W / 4));
    front.position.set(0, H / 2, D / 2);
    front.rotation.y = Math.PI;
    this.group.add(back, left, right, front);
    // ceiling + steel beams
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: '#3a332c', roughness: 0.9 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    this.group.add(ceil);
    const steel = new THREE.MeshStandardMaterial({ color: '#30343c', metalness: 0.7, roughness: 0.45 });
    for (let x = -8; x <= 8; x += 4) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, D), steel);
      beam.position.set(x, H - 0.4, 0);
      this.group.add(beam);
    }

    // tall windows on the back wall with sunlight
    const glass = new THREE.MeshBasicMaterial({ color: '#fff3d6', toneMapped: false });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.5, metalness: 0.5 });
    for (const x of [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.6), glass);
      win.position.set(x, 3.6, -D / 2 + 0.02);
      this.group.add(win);
      for (const [fx, fy, fw, fh] of [
        [0, 0, 0.06, 2.6],
        [0, 0, 1.8, 0.06],
        [0, 0.65, 1.8, 0.05],
        [0, -0.65, 1.8, 0.05],
      ]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.05), frameMat);
        bar.position.set(x + fx, 3.6 + fy, -D / 2 + 0.04);
        this.group.add(bar);
      }
      // light shaft
      const shaft = new THREE.Mesh(
        new THREE.PlaneGeometry(2.2, 7),
        new THREE.MeshBasicMaterial({
          color: '#ffe3a8',
          transparent: true,
          opacity: 0.06,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      shaft.position.set(x + 0.6, 2.2, -D / 2 + 2.4);
      shaft.rotation.set(-0.85, 0.15, 0);
      this.group.add(shaft);
    }

    // lighting: sun through the windows + warm interior
    this.group.add(new THREE.HemisphereLight('#ffe9cc', '#4a3426', 0.9));
    const sun = new THREE.DirectionalLight('#ffe0b0', 3.2);
    sun.position.set(-3, 9, -12);
    sun.target.position.set(0, 0, 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(opts.quality === 'medium' ? 1024 : 2048, opts.quality === 'medium' ? 1024 : 2048);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -12;
    sc.right = 12;
    sc.top = 10;
    sc.bottom = -10;
    sc.near = 1;
    sc.far = 40;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.group.add(sun, sun.target);
    const lampMat = new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false });
    for (const [x, z] of [[-5, -2], [0, -2], [5, -2], [-5, 3], [0, 3], [5, 3]]) {
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.3, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#1f3a2a', side: THREE.DoubleSide, roughness: 0.5 }));
      shade.position.set(x, H - 1.2, z);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 8), lampMat);
      bulb.position.set(x, H - 1.3, z);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.1, 4), steel);
      cord.position.set(x, H - 0.6, z);
      const pl = new THREE.PointLight('#ffcf8a', 6, 7, 1.6);
      pl.position.set(x, H - 1.45, z);
      this.group.add(shade, bulb, cord, pl);
    }

    // posters
    const posters: [string, string, string][] = [
      ['KANE', 'vs HALVORSEN', '#c81d32'],
      ['DELGADO', 'RETURNS', '#1f4fbf'],
      ['RING KING', 'GOLDEN GLOVES', '#f6c544'],
      ['MOREAU', 'FIGHT NIGHT', '#2a7f62'],
    ];
    posters.forEach(([t, s, c], i) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.35), new THREE.MeshStandardMaterial({ map: poster(t, s, c), roughness: 0.8 }));
      p.position.set(W / 2 - 0.02, 2.4, -4 + i * 1.6);
      p.rotation.y = -Math.PI / 2;
      this.group.add(p);
    });
    // painted gym name on the back wall
    const sign = document.createElement('canvas');
    sign.width = 1024;
    sign.height = 160;
    const sctx = sign.getContext('2d')!;
    sctx.fillStyle = 'rgba(245,235,210,0.85)';
    sctx.font = 'bold 130px "Bebas Neue", Impact, sans-serif';
    sctx.textAlign = 'center';
    sctx.fillText("KING'S BOXING CLUB · EST. 1962", 512, 130);
    const signTex = new THREE.CanvasTexture(sign);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.4), new THREE.MeshStandardMaterial({ map: signTex, transparent: true, roughness: 0.9 }));
    signMesh.position.set(0, 5.35, -D / 2 + 0.03);
    this.group.add(signMesh);

    // benches, dumbbell rack, tyres
    const benchMat = new THREE.MeshStandardMaterial({ color: '#5b3a22', roughness: 0.7 });
    for (const [x, z, r] of [[-8.6, -4.5, Math.PI / 2], [9, 0.5, -Math.PI / 2], [-1, 5.8, 0]] as const) {
      const bench = new THREE.Mesh(new RoundedBoxGeometry(2, 0.12, 0.42, 2, 0.03), benchMat);
      bench.position.set(x, 0.46, z);
      bench.rotation.y = r;
      bench.castShadow = true;
      this.group.add(bench);
      for (const s of [-0.8, 0.8]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.36), steel);
        leg.position.set(x + Math.cos(r) * s, 0.21, z - Math.sin(r) * s);
        leg.rotation.y = r;
        this.group.add(leg);
      }
    }
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.17, 16, 40), new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.85 }));
    tyre.rotation.x = Math.PI / 2;
    tyre.position.set(8.4, 0.17, -5.6);
    this.group.add(tyre);
    const tyre2 = tyre.clone();
    tyre2.position.set(8.5, 0.5, -5.5);
    tyre2.rotation.z = 0.2;
    this.group.add(tyre2);
    const rack = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const db = new THREE.Mesh(new THREE.CylinderGeometry(0.07 + i * 0.006, 0.07 + i * 0.006, 0.3, 16), steel);
      db.rotation.z = Math.PI / 2;
      db.position.set(i * 0.38 - 1, 0.62, 0);
      rack.add(db);
    }
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 0.5), steel);
    shelf.position.y = 0.52;
    rack.add(shelf);
    rack.position.set(1.5, 0, 6.6);
    this.group.add(rack);
    // hanging gloves on the wall
    const glovePegMat = gloveMaterial('#c81d32');
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), i % 2 ? gloveMaterial('#1f4fbf') : glovePegMat);
      g.scale.set(0.9, 1.25, 0.75);
      g.position.set(W / 2 - 0.12, 1.55, 3.2 + i * 0.35);
      this.group.add(g);
    }

    // stations
    // heavy bag hangs from a beam
    this.heavyBag.pivot.position.set(-6.5, 2.75, -4.0);
    this.group.add(this.heavyBag.pivot);
    // speed bag platform on the back wall
    this.speedBag.group.position.set(-3.2, 2.08, -6.62);
    this.speedBag.group.translateZ(0.62);
    this.group.add(this.speedBag.group);
    // double-end bag between floor and ceiling
    this.doubleEnd.group.position.set(0.2, 0, -4.2);
    this.group.add(this.doubleEnd.group);
    // training ring
    this.ring = new Ring({ size: 4.6, platform: 0.55, apron: '#4a1414', apronText: "KING'S BOXING CLUB", logo: '#1f4fbf', mat: '#a39a88' });
    this.ring.group.position.copy(this.ringCenter);
    this.group.add(this.ring.group);
    // mirror wall (shadowboxing)
    if (opts.mirror !== false) {
      const mirror = new Reflector(new THREE.PlaneGeometry(5.2, 2.6), { color: 0xb9c2cc, textureWidth: 1024, textureHeight: 512 });
      mirror.position.set(-W / 2 + 0.06, 1.45, 2.2);
      mirror.rotation.y = Math.PI / 2;
      this.mirror = mirror;
      this.group.add(mirror);
      const mframe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.75, 5.35), steel);
      mframe.position.set(-W / 2 + 0.01, 1.45, 2.2);
      this.group.add(mframe);
    }
    // rubber mat under the jump-rope spot
    const matMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshStandardMaterial({ color: '#1d2230', roughness: 0.95, normalMap: leatherNormal() }));
    matMesh.rotation.x = -Math.PI / 2;
    matMesh.position.set(-3.5, 0.005, 2.5);
    matMesh.receiveShadow = true;
    this.group.add(matMesh);

    const st = (player: [number, number, number], yaw: number, target: THREE.Vector3, cam: [number, number, number], look?: THREE.Vector3): Station => ({
      player: new THREE.Vector3(...player),
      yaw,
      target,
      cam: new THREE.Vector3(...cam),
      camLook: look ?? target,
    });
    this.stations = {
      heavyBag: st([-6.5, 0, -3.05], Math.PI, new THREE.Vector3(-6.5, 1.35, -4.0), [-5.2, 2.0, -0.9]),
      speedBag: st([-3.2, 0, -5.55], Math.PI, new THREE.Vector3(-3.2, 1.7, -6.0), [-1.75, 1.9, -4.45], new THREE.Vector3(-3.25, 1.72, -5.85)),
      doubleEnd: st([0.2, 0, -3.25], Math.PI, new THREE.Vector3(0.2, 1.48, -4.2), [1.35, 1.95, -1.3]),
      mitts: st([3.6, 0, -3.0], Math.PI, new THREE.Vector3(3.6, 1.45, -4.1), [4.85, 2.0, -0.95]),
      jumpRope: st([-3.5, 0, 2.5], 0, new THREE.Vector3(-3.5, 1.1, 2.5), [-3.5, 1.6, 6.2], new THREE.Vector3(-3.5, 1.0, 2.5)),
      shadow: st([-8.4, 0, 2.2], -Math.PI / 2, new THREE.Vector3(-9.9, 1.5, 2.2), [-6.0, 1.9, 3.1], new THREE.Vector3(-9.6, 1.25, 2.0)),
      ring: st([5.5, 0.55, 3.2], 0, new THREE.Vector3(5.5, 2, 3.2), [9, 3, 7]),
    };
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m.material as THREE.Material).transparent) m.receiveShadow = true;
    });
  }

  setMirror(on: boolean) {
    if (this.mirror) this.mirror.visible = on;
  }

  update(dt: number) {
    this.heavyBag.update(dt);
    this.speedBag.update(dt);
    this.doubleEnd.update(dt);
    this.ring.update(dt);
  }
}

/** The gym used as a fight venue (controlled sparring): ring canvas centred at the world origin. */
export class GymFightEnv {
  readonly gym = new Gym({ mirror: false });
  readonly group = new THREE.Group();
  constructor() {
    this.group.add(this.gym.group);
    this.gym.group.position.copy(this.gym.ringCenter).negate();
  }
  get ring() {
    return this.gym.ring;
  }
  excite(_a: number) {}
  setScreen(_t: string, _s: string, _c?: string) {}
  async buildCrowd(_r: THREE.WebGLRenderer) {}
  update(dt: number) {
    this.gym.update(dt);
  }
}
