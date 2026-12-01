import * as THREE from 'three';

/**
 * Broadcast camera director. Shots:
 *  - behind:    over-the-shoulder "first person" view behind the player (1P)
 *  - broadcast: ringside TV side angle with both fighters in profile (2P / option)
 *  - knockdown: low dramatic orbit around the fallen fighter
 *  - crane:     wide orbit for intros, between rounds and results
 * Adds trauma-based shake and FOV punch on big hits.
 */
export type Shot = 'behind' | 'broadcast' | 'knockdown' | 'crane' | 'winner';

export class CameraDirector {
  shot: Shot = 'crane';
  private pos = new THREE.Vector3(6, 4, 6);
  private look = new THREE.Vector3(0, 1.2, 0);
  private trauma = 0;
  private fovKick = 0;
  private t = 0;
  baseFov = 50;
  /** Fighter feet positions / yaw and heads (world), refreshed by the session each frame. */
  readonly a = new THREE.Vector3();
  readonly b = new THREE.Vector3();
  readonly headA = new THREE.Vector3();
  readonly headB = new THREE.Vector3();
  focus: 0 | 1 = 0;
  craneRadius = 7.2;
  craneHeight = 3.6; // fighter used by knockdown/winner shots
  playerIndex: 0 | 1 = 0;

  get traumaLevel() {
    return this.trauma;
  }

  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }
  punch(amount: number) {
    this.fovKick = Math.min(8, this.fovKick + amount);
  }

  cut(shot: Shot) {
    this.shot = shot;
  }

  update(cam: THREE.PerspectiveCamera, dt: number, snap = false) {
    this.t += dt;
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    const mid = this.a.clone().add(this.b).multiplyScalar(0.5);
    const axis = this.b.clone().sub(this.a);
    axis.y = 0;
    if (axis.lengthSq() < 1e-6) axis.set(0, 0, 1);
    axis.normalize();
    const side = new THREE.Vector3(axis.z, 0, -axis.x);
    let lambda = 4;
    switch (this.shot) {
      case 'behind': {
        const me = this.playerIndex === 0 ? this.a : this.b;
        const them = this.playerIndex === 0 ? this.headB : this.headA;
        const fwd = this.playerIndex === 0 ? axis : axis.clone().negate();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x); // fighter's right
        desiredPos.copy(me).addScaledVector(fwd, -1.95).addScaledVector(right, 0.95).setY(2.0);
        desiredLook.copy(them).addScaledVector(fwd, 0.1).addScaledVector(right, 0.05).setY(them.y - 0.3);
        lambda = 6;
        break;
      }
      case 'broadcast': {
        const swing = Math.sin(this.t * 0.15) * 0.6;
        // camera on the side that puts the red corner (fighter A) on screen-left, matching the HUD
        desiredPos.copy(mid).addScaledVector(side, -3.6).addScaledVector(axis, swing).setY(1.75);
        desiredLook.copy(mid).setY(1.3);
        lambda = 3;
        break;
      }
      case 'knockdown': {
        const f = this.focus === 0 ? this.a : this.b;
        const ang = this.t * 0.35;
        desiredPos.set(f.x + Math.cos(ang) * 2.3, 0.45, f.z + Math.sin(ang) * 2.3);
        desiredLook.copy(f).setY(0.35);
        lambda = 2.5;
        break;
      }
      case 'winner': {
        const f = this.focus === 0 ? this.a : this.b;
        const ang = this.t * 0.25;
        desiredPos.set(f.x + Math.cos(ang) * 2.6, 1.5, f.z + Math.sin(ang) * 2.6);
        desiredLook.copy(f).setY(1.4);
        lambda = 2;
        break;
      }
      case 'crane':
      default: {
        const ang = this.t * 0.12;
        desiredPos.set(Math.cos(ang) * this.craneRadius, this.craneHeight + Math.sin(this.t * 0.2) * 0.4, Math.sin(ang) * this.craneRadius);
        desiredLook.copy(mid).setY(1.0);
        lambda = 1.5;
        break;
      }
    }
    if (snap) {
      this.pos.copy(desiredPos);
      this.look.copy(desiredLook);
    } else {
      this.pos.x = THREE.MathUtils.damp(this.pos.x, desiredPos.x, lambda, dt);
      this.pos.y = THREE.MathUtils.damp(this.pos.y, desiredPos.y, lambda, dt);
      this.pos.z = THREE.MathUtils.damp(this.pos.z, desiredPos.z, lambda, dt);
      this.look.x = THREE.MathUtils.damp(this.look.x, desiredLook.x, lambda * 1.4, dt);
      this.look.y = THREE.MathUtils.damp(this.look.y, desiredLook.y, lambda * 1.4, dt);
      this.look.z = THREE.MathUtils.damp(this.look.z, desiredLook.z, lambda * 1.4, dt);
    }
    // trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma;
    const n = (k: number) => Math.sin(this.t * (37 + k * 11) + k) * Math.cos(this.t * (23 + k * 7));
    cam.position.set(this.pos.x + n(1) * s * 0.08, this.pos.y + n(2) * s * 0.06, this.pos.z + n(3) * s * 0.08);
    cam.lookAt(this.look);
    cam.rotateZ(n(4) * s * 0.04);
    this.fovKick = Math.max(0, this.fovKick - dt * 22);
    const fov = this.baseFov - this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
