import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getClips, loadPart, type PartName } from './assets';
import { recolorBody } from './recolor';
import { makeCivilian, makeGarments, makeHeadgear } from './garments';
import { makeGlove, makeMitt } from './glove';
import type { FighterLook } from '../../game/roster';

/**
 * A rigged Quaternius fighter driven by procedural, orientation-agnostic IK:
 * every frame the bones are reset to bind pose, then pelvis/spine/head are rotated in fighter space and the
 * arms and legs are solved with two-bone IK toward targets supplied by the animator (AI authoring, keyboard
 * moves or live webcam motion capture). Animation clips (knock-down, victory) blend on top via `clipWeight`.
 *
 * Fighter space: origin on the canvas between the feet, +Z towards the opponent, +Y up, +X = fighter's left.
 */

export type Side = 0 | 1; // 0 = left hand/leg, 1 = right

export interface BoxerOptions {
  civilian?: { shirt: string; pants: string; shoes: string };
  handgear?: 'gloves' | 'mitts' | 'none';
  headgear?: string; // colour → sparring headgear
}

export interface HandPose {
  target: THREE.Vector3; // wrist position, fighter space
  pole: THREE.Vector3; // elbow hint point, fighter space
  aim: THREE.Vector3; // wrist→knuckle direction
  dorsal: THREE.Vector3; // back-of-hand direction
}

export interface BoxerPose {
  hands: [HandPose, HandPose];
  pelvis: THREE.Vector3; // offset from the stance pelvis (x slip, y duck, z lean)
  yaw: number; // torso twist (+ = turn to fighter's left)
  pitch: number; // + = lean forward
  roll: number; // + = bend to fighter's left
  hipYaw: number;
  look: THREE.Vector3 | null; // fighter-space point to look at
  headRoll: number;
  stance: 1 | -1; // 1 orthodox (left foot forward), -1 southpaw
  feet: [THREE.Vector3, THREE.Vector3]; // foot targets (ankle), fighter space
  footYaw: [number, number];
  shrug: number; // 0..1 shoulders up (guard)
  clipWeight: number;
}

export function makePose(): BoxerPose {
  const hp = (): HandPose => ({
    target: new THREE.Vector3(),
    pole: new THREE.Vector3(),
    aim: new THREE.Vector3(0, 1, 0),
    dorsal: new THREE.Vector3(0, 0, 1),
  });
  return {
    hands: [hp(), hp()],
    pelvis: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    roll: 0,
    hipYaw: 0,
    look: null,
    headRoll: 0,
    stance: 1,
    feet: [new THREE.Vector3(0.16, 0.08, 0.18), new THREE.Vector3(-0.16, 0.08, -0.16)],
    footYaw: [0.2, -0.45],
    shrug: 0.6,
    clipWeight: 0,
  };
}

interface Chain {
  a: THREE.Bone;
  b: THREE.Bone;
  c: THREE.Bone;
  la: number;
  lb: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();
const _s = new THREE.Vector3();

function worldQ(o: THREE.Object3D, out: THREE.Quaternion) {
  o.matrixWorld.decompose(_v4, out, _s);
  return out;
}
function worldP(o: THREE.Object3D, out: THREE.Vector3) {
  return out.setFromMatrixPosition(o.matrixWorld);
}

/** Pre-multiply a world-space rotation onto a bone and refresh its subtree. */
function rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion) {
  const parent = bone.parent!;
  worldQ(parent, _q2);
  worldQ(bone, _q3);
  _q3.premultiply(q);
  bone.quaternion.copy(_q2.invert().multiply(_q3));
  bone.updateMatrixWorld(true);
}

function setWorldQ(bone: THREE.Object3D, q: THREE.Quaternion) {
  worldQ(bone.parent!, _q2);
  bone.quaternion.copy(_q2.invert().multiply(q));
  bone.updateMatrixWorld(true);
}

/** Rotate `bone` so the direction to `child` points at `target` (minimal rotation). */
function aim(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3, weight = 1) {
  worldP(bone, _v1);
  worldP(child, _v2);
  const cur = _v2.sub(_v1).normalize();
  const des = _v3.copy(target).sub(_v1).normalize();
  _q1.setFromUnitVectors(cur, des);
  if (weight < 1) _q1.slerp(new THREE.Quaternion(), 1 - weight);
  rotateWorld(bone, _q1);
}

function basis(y: THREE.Vector3, z: THREE.Vector3, out: THREE.Matrix4) {
  const Y = _v1.copy(y).normalize();
  const X = _v2.crossVectors(Y, z).normalize();
  const Z = _v3.crossVectors(X, Y).normalize();
  return out.makeBasis(X, Y, Z);
}

export class Boxer {
  readonly root = new THREE.Group();
  readonly pose = makePose();
  readonly look: FighterLook;
  model!: THREE.Object3D;
  private bones = new Map<string, THREE.Bone>();
  private rest = new Map<THREE.Bone, THREE.Quaternion>();
  private restPelvisPos = new THREE.Vector3();
  private arms!: [Chain, Chain];
  private legs!: [Chain, Chain];
  private handBasis: [THREE.Matrix4, THREE.Matrix4] = [new THREE.Matrix4(), new THREE.Matrix4()];
  private handFrameQ: [THREE.Quaternion, THREE.Quaternion] = [new THREE.Quaternion(), new THREE.Quaternion()];
  private footRestQ: [THREE.Quaternion, THREE.Quaternion] = [new THREE.Quaternion(), new THREE.Quaternion()];
  private headFwdLocal = new THREE.Vector3();
  readonly gloves: [THREE.Group, THREE.Group];
  private clips: Record<string, THREE.AnimationClip> = {};
  /**
   * Clips are sampled directly (not through AnimationMixer): the rig rebuilds the pose from bind pose every
   * frame, and the mixer only re-applies a property when its value changes, so a held or finished clip
   * (knock-down, clamped last frame) would otherwise snap back to the procedural pose.
   */
  private clip: {
    name: string;
    tracks: { bone: THREE.Bone; prop: 'quaternion' | 'position'; interp: THREE.Interpolant }[];
    duration: number;
    time: number;
    loop: boolean;
    timeScale: number;
    holdAt: number;
  } | null = null;
  private trackCache = new Map<string, { bone: THREE.Bone; prop: 'quaternion' | 'position'; interp: THREE.Interpolant }[]>();
  private bodyMat!: THREE.MeshPhysicalMaterial;
  private materials: THREE.Material[] = [];
  /** Stance pelvis height (model units) once legs are slightly bent. */
  pelvisHeight = 0.95;
  shoulderWidth = 0.36;
  armLength = 0.5;

  readonly civilian: { shirt: string; pants: string; shoes: string } | null;
  readonly handgear: 'gloves' | 'mitts' | 'none';
  readonly headgear: string | null;

  private constructor(look: FighterLook, opts: BoxerOptions) {
    this.look = look;
    this.civilian = opts.civilian ?? null;
    this.handgear = opts.handgear ?? (opts.civilian ? 'none' : 'gloves');
    this.headgear = opts.headgear ?? null;
    this.gloves = [new THREE.Group(), new THREE.Group()];
  }

  static async create(look: FighterLook, opts: BoxerOptions = {}): Promise<Boxer> {
    const b = new Boxer(look, opts);
    await b.build();
    return b;
  }

  bone(name: string): THREE.Bone {
    const b = this.bones.get(name);
    if (!b) throw new Error(`missing bone ${name}`);
    return b;
  }

  private async build() {
    const look = this.look;
    const female = look.body === 'female';
    const bodyG = await loadPart(female ? 'boxer_female' : 'boxer_male');
    this.clips = await getClips();
    const model = skeletonClone(bodyG.scene);
    this.model = model;
    let body: THREE.SkinnedMesh | null = null;
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o as THREE.Bone);
      const sm = o as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh) {
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.frustumCulled = false;
        const mats = (Array.isArray(sm.material) ? sm.material : [sm.material]) as THREE.MeshStandardMaterial[];
        const cloned = mats.map((m) => {
          if (/Superhero/i.test(m.name)) {
            body = sm;
            const pm = new THREE.MeshPhysicalMaterial({
              name: m.name,
              map: recolorBody(m.map!, `${look.body}`, look.skin, look.trunks),
              normalMap: m.normalMap,
              roughnessMap: m.roughnessMap,
              roughness: 0.62,
              metalness: 0,
              clearcoat: 0.05,
              clearcoatRoughness: 0.45,
              sheen: 0.25,
              sheenRoughness: 0.6,
              sheenColor: new THREE.Color(look.skin).multiplyScalar(0.6),
            });
            this.bodyMat = pm;
            return pm;
          }
          const c = m.clone();
          if (/Hair/i.test(m.name)) c.color = new THREE.Color(look.hairColor);
          return c;
        });
        sm.material = Array.isArray(sm.material) ? cloned : cloned[0];
        this.materials.push(...cloned);
      }
    });
    if (!body) throw new Error('body mesh not found');
    const bodyMesh = body as THREE.SkinnedMesh;

    // hair parts re-bound to the body skeleton
    if (look.hair !== 'none' && !this.headgear) {
      const hairG = await loadPart(`hair_${look.hair}` as PartName);
      const hairScene = skeletonClone(hairG.scene);
      const hairMeshes: THREE.SkinnedMesh[] = [];
      hairScene.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (sm.isSkinnedMesh) hairMeshes.push(sm);
      });
      for (const hm of hairMeshes) {
        const bones = hm.skeleton.bones.map((bn) => this.bones.get(bn.name) ?? bn);
        hm.bind(new THREE.Skeleton(bones, hm.skeleton.boneInverses), hm.bindMatrix);
        const mat = (hm.material as THREE.MeshStandardMaterial).clone();
        mat.color = new THREE.Color(look.hairColor);
        hm.material = mat;
        this.materials.push(mat);
        hm.castShadow = true;
        hm.frustumCulled = false;
        bodyMesh.parent!.add(hm);
        hm.position.copy(bodyMesh.position);
        hm.quaternion.copy(bodyMesh.quaternion);
        hm.scale.copy(bodyMesh.scale);
      }
    }

    // trunks + boots (fighters) or street clothes (crowd, coach)
    const garments = this.civilian
      ? makeCivilian(bodyMesh, this.civilian)
      : makeGarments(bodyMesh, female, { trunks: look.trunks, trim: look.trim, label: look.label, boots: look.boots, bootTrim: look.bootTrim });
    if (this.headgear) garments.push(makeHeadgear(bodyMesh, this.headgear));
    for (const g of garments) {
      bodyMesh.parent!.add(g);
      g.position.copy(bodyMesh.position);
      g.quaternion.copy(bodyMesh.quaternion);
      this.materials.push(g.material as THREE.Material);
    }

    this.root.add(model);
    this.root.scale.setScalar(look.height);

    // rest pose + measurements (bind pose, fighter space == model space at this point)
    for (const bn of this.bones.values()) this.rest.set(bn, bn.quaternion.clone());
    const pelvis = this.bone('pelvis');
    this.restPelvisPos.copy(pelvis.position);
    this.root.updateMatrixWorld(true);
    const P = (n: string) => this.root.worldToLocal(worldP(this.bone(n), new THREE.Vector3()));
    this.pelvisHeight = P('pelvis').y;
    this.shoulderWidth = P('upperarm_l').distanceTo(P('upperarm_r'));
    const chain = (a: string, b: string, c: string): Chain => ({
      a: this.bone(a),
      b: this.bone(b),
      c: this.bone(c),
      la: P(a).distanceTo(P(b)),
      lb: P(b).distanceTo(P(c)),
    });
    this.arms = [chain('upperarm_l', 'lowerarm_l', 'hand_l'), chain('upperarm_r', 'lowerarm_r', 'hand_r')];
    this.legs = [chain('thigh_l', 'calf_l', 'foot_l'), chain('thigh_r', 'calf_r', 'foot_r')];
    this.armLength = this.arms[0].la + this.arms[0].lb;

    // hand semantic frames (in hand-local space): finger direction & back of hand
    (['l', 'r'] as const).forEach((s, i) => {
      const hand = this.bone(`hand_${s}`);
      const inv = new THREE.Matrix4().copy(hand.matrixWorld).invert();
      const toLocal = (n: string) => worldP(this.bone(n), new THREE.Vector3()).applyMatrix4(inv);
      const h0 = new THREE.Vector3();
      const mid = toLocal(`middle_01_${s}`).sub(h0);
      const thumbDir = toLocal(`index_01_${s}`).sub(toLocal(`pinky_01_${s}`));
      const F = mid.clone().normalize();
      thumbDir.addScaledVector(F, -thumbDir.dot(F)).normalize();
      const sideSign = i === 1 ? 1 : -1; // right hand: dorsal = F × thumb
      const D = new THREE.Vector3().crossVectors(F, thumbDir).multiplyScalar(sideSign).normalize();
      basis(F, D, this.handBasis[i]);
      this.handFrameQ[i].setFromRotationMatrix(this.handBasis[i]);
      // shrink the fingers inside the glove
      hand.scale.setScalar(0.78);
    });
    // glove geometry thumb side must match each hand: rebuild if needed
    const thumbSide = (i: number) => {
      const s = i === 0 ? 'l' : 'r';
      const hand = this.bone(`hand_${s}`);
      const inv = new THREE.Matrix4().copy(hand.matrixWorld).invert();
      const t = worldP(this.bone(`thumb_01_${s}`), new THREE.Vector3()).applyMatrix4(inv);
      const X = new THREE.Vector3().setFromMatrixColumn(this.handBasis[i], 0);
      return Math.sign(t.dot(X)) || 1;
    };
    for (const i of [0, 1] as const) {
      const side = thumbSide(i);
      const hand = this.bone(i === 0 ? 'hand_l' : 'hand_r');
      this.root.remove(this.gloves[i]);
      const g = this.handgear === 'gloves' ? makeGlove(side, look.gloves, look.gloveTrim) : this.handgear === 'mitts' ? makeMitt(look.gloves) : new THREE.Group();
      if (this.handgear === 'none') hand.scale.setScalar(1);
      this.gloves[i] = g;
      this.root.add(g);
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) this.materials.push(m);
      });
    }

    // feet rest orientation in fighter space
    const rootQ = worldQ(this.root, new THREE.Quaternion());
    (['l', 'r'] as const).forEach((s, i) => {
      this.footRestQ[i].copy(rootQ).invert().multiply(worldQ(this.bone(`foot_${s}`), new THREE.Quaternion()));
    });
    // head forward axis in head-local space
    const head = this.bone('Head');
    this.headFwdLocal.set(0, 0, 1).applyQuaternion(rootQ).applyQuaternion(worldQ(head, new THREE.Quaternion()).invert()).normalize();

    this.root.traverse((o) => (o.frustumCulled = false));
    // sensible starting pose
    this.pose.feet[0].set(0.15, 0.09, 0.2);
    this.pose.feet[1].set(-0.17, 0.09, -0.17);
  }

  /**
   * Play a full-body clip, blended in by `pose.clipWeight`. `holdAt` freezes a one-shot clip at that clip time
   * (e.g. the lowest point of the knock-down fall).
   */
  playClip(name: string, loop = false, timeScale = 1, holdAt = Infinity) {
    const clip = this.clips[name];
    if (!clip) return;
    let tracks = this.trackCache.get(name);
    if (!tracks) {
      tracks = [];
      for (const tr of clip.tracks) {
        const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(tr.name);
        const bone = this.bones.get(nodeName);
        if (!bone || (propertyName !== 'quaternion' && propertyName !== 'position')) continue;
        // keep the gloved fists closed
        if (bone.name.startsWith('hand_') || /_0\d_|leaf/.test(bone.name)) continue;
        tracks.push({ bone, prop: propertyName, interp: (tr as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant() });
      }
      this.trackCache.set(name, tracks);
    }
    this.clip = { name, tracks, duration: clip.duration, time: 0, loop, timeScale, holdAt };
  }

  stopClip() {
    this.clip = null;
  }

  setSweat(v: number) {
    if (this.bodyMat) {
      this.bodyMat.clearcoat = 0.05 + v * 0.75;
      this.bodyMat.clearcoatRoughness = 0.45 - v * 0.25;
    }
  }

  setOpacity(a: number) {
    for (const m of this.materials) {
      m.transparent = a < 0.999;
      m.opacity = a;
      m.depthWrite = a > 0.6;
    }
  }

  /** World position of a glove's striking surface. */
  gloveWorld(side: Side, out = new THREE.Vector3()) {
    return this.gloves[side].localToWorld(out.set(0, 0.13, 0.01));
  }

  headWorld(out = new THREE.Vector3()) {
    return worldP(this.bone('Head'), out).add(_v4.set(0, 0.08, 0));
  }

  chestWorld(out = new THREE.Vector3()) {
    return worldP(this.bone('spine_03'), out);
  }

  /** Fighter-space position of the stance shoulder (used by animators for reach). */
  shoulderLocal(side: Side, out = new THREE.Vector3()) {
    const sw = this.shoulderWidth / 2;
    return out.set(side === 0 ? sw : -sw, this.pelvisHeight + 0.47, 0.0);
  }

  update(dt: number) {
    const p = this.pose;
    const root = this.root;
    // 1) reset to bind pose
    for (const [bn, q] of this.rest) bn.quaternion.copy(q);
    const pelvis = this.bone('pelvis');
    pelvis.position.copy(this.restPelvisPos);
    root.updateMatrixWorld(true);
    const rootQ = worldQ(root, new THREE.Quaternion());
    const toWorld = (v: THREE.Vector3, out: THREE.Vector3) => root.localToWorld(out.copy(v));
    const fq = (x: number, y: number, z: number) =>
      new THREE.Quaternion().copy(rootQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'))).multiply(_q1.copy(rootQ).invert());

    // 2) pelvis translation (stance drop + offsets), expressed in the pelvis parent's space
    const parent = pelvis.parent!;
    const a = root.localToWorld(new THREE.Vector3(0, 0, 0));
    const b = root.localToWorld(new THREE.Vector3(p.pelvis.x, p.pelvis.y - 0.07, p.pelvis.z));
    parent.worldToLocal(a);
    parent.worldToLocal(b);
    pelvis.position.add(b.sub(a));
    pelvis.updateMatrixWorld(true);
    const stanceYaw = p.stance === 1 ? -0.42 : 0.42; // bladed stance
    rotateWorld(pelvis, fq(0, stanceYaw * 0.6 + p.hipYaw, 0));

    // 3) spine twist/lean distributed over three vertebrae
    const spineQ = fq(p.pitch, -stanceYaw * 0.6 + stanceYaw * 0.15 + p.yaw, -p.roll);
    const parts: [string, number][] = [['spine_01', 0.3], ['spine_02', 0.35], ['spine_03', 0.35]];
    for (const [n, w] of parts) rotateWorld(this.bone(n), _q3.identity().slerp(spineQ, w).clone());

    // shoulders: shrug up/forward in guard
    for (const [s, sign] of [['l', 1], ['r', -1]] as const) {
      const cl = this.bone(`clavicle_${s}`);
      rotateWorld(cl, fq(-0.12 * p.shrug, 0, sign * 0.1 * p.shrug));
    }

    // 4) head look
    if (p.look) {
      const head = this.bone('Head');
      const neck = this.bone('neck_01');
      const hp = worldP(head, new THREE.Vector3());
      const des = toWorld(p.look, new THREE.Vector3()).sub(hp).normalize();
      const cur = this.headFwdLocal.clone().applyQuaternion(worldQ(head, new THREE.Quaternion())).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(cur, des);
      rotateWorld(neck, new THREE.Quaternion().slerp(q, 0.4));
      const cur2 = this.headFwdLocal.clone().applyQuaternion(worldQ(head, new THREE.Quaternion())).normalize();
      rotateWorld(head, new THREE.Quaternion().setFromUnitVectors(cur2, des).slerp(new THREE.Quaternion(), 0.2));
      if (p.headRoll) rotateWorld(head, fq(0, 0, p.headRoll));
    }

    // 5) arms
    for (const i of [0, 1] as const) {
      const hp = p.hands[i];
      const ch = this.arms[i];
      const T = toWorld(hp.target, new THREE.Vector3());
      const pole = toWorld(hp.pole, new THREE.Vector3());
      this.solve(ch, T, pole);
      // hand orientation
      const R = basis(
        _v1.copy(hp.aim).applyQuaternion(rootQ).clone(),
        _v4.copy(hp.dorsal).applyQuaternion(rootQ).clone(),
        new THREE.Matrix4(),
      );
      const desired = new THREE.Quaternion().setFromRotationMatrix(R).multiply(this.handFrameQ[i].clone().invert());
      setWorldQ(ch.c, desired);
    }

    // 6) legs: feet planted on the canvas, knees out-forward
    for (const i of [0, 1] as const) {
      const ch = this.legs[i];
      const ft = p.feet[i];
      const T = toWorld(ft, new THREE.Vector3());
      const kneeHint = toWorld(new THREE.Vector3(ft.x * 1.4 + (i === 0 ? 0.05 : -0.05), 0.5, ft.z + 0.6), new THREE.Vector3());
      this.solve(ch, T, kneeHint);
      const fy = fq(0, p.footYaw[i] + stanceYaw * 0.3, 0).multiply(new THREE.Quaternion().copy(rootQ)).multiply(this.footRestQ[i]);
      setWorldQ(ch.c, fy);
    }

    // 7) clips (knock-down, celebrations) blended over the procedural result
    const c = this.clip;
    if (c && p.clipWeight > 0.001) {
      c.time += dt * c.timeScale;
      if (c.loop) c.time %= c.duration;
      else c.time = Math.min(c.time, c.duration, c.holdAt);
      const w = p.clipWeight;
      for (const t of c.tracks) {
        const v = t.interp.evaluate(c.time);
        if (t.prop === 'quaternion') t.bone.quaternion.slerp(_q1.set(v[0], v[1], v[2], v[3]), w);
        else t.bone.position.lerp(_v1.set(v[0], v[1], v[2]), w);
      }
      root.updateMatrixWorld(true);
    }

    // 8) gloves follow the hands (no scale inheritance)
    for (const i of [0, 1] as const) {
      const hand = this.arms[i].c;
      hand.matrixWorld.decompose(_v1, _q1, _s);
      const gl = this.gloves[i];
      const inv = _m1.copy(root.matrixWorld).invert();
      const pos = _v1.clone().applyMatrix4(inv);
      const q = rootQ.clone().invert().multiply(_q1).multiply(this.handFrameQ[i]);
      gl.position.copy(pos);
      gl.quaternion.copy(q);
      gl.position.add(_v2.set(0, 0.005, 0.0).applyQuaternion(q));
    }
  }

  /** Two-bone IK with pole vector. Positions in world space. */
  private solve(ch: Chain, target: THREE.Vector3, pole: THREE.Vector3) {
    const A = worldP(ch.a, new THREE.Vector3());
    const s = this.root.scale.x;
    const la = ch.la * s;
    const lb = ch.lb * s;
    const toT = target.clone().sub(A);
    let d = toT.length();
    const maxD = (la + lb) * 0.999;
    const minD = Math.abs(la - lb) + 0.01;
    d = Math.min(maxD, Math.max(minD, d));
    const n = toT.normalize();
    const cosA = (la * la + d * d - lb * lb) / (2 * la * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const pd = pole.clone().sub(A);
    pd.addScaledVector(n, -pd.dot(n));
    if (pd.lengthSq() < 1e-8) pd.set(0, -1, 0);
    pd.normalize();
    const elbow = A.clone().addScaledVector(n, la * cosA).addScaledVector(pd, la * sinA);
    const T = A.clone().addScaledVector(n, d);
    aim(ch.a, ch.b, elbow);
    aim(ch.b, ch.c, T);
  }
}
