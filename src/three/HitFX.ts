import * as THREE from 'three';
import { glowSprite } from './textures';

/** Juice: sweat-spray particle bursts and impact flashes (pooled, additive). */
export class HitFX {
  readonly group = new THREE.Group();
  private N = 600;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private size: Float32Array;
  private points: THREE.Points;
  private cursor = 0;
  private flashes: { s: THREE.Sprite; t: number; max: number }[] = [];

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 3);
    this.vel = new Float32Array(this.N * 3);
    this.life = new Float32Array(this.N);
    this.size = new Float32Array(this.N);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uTex: { value: glowSprite() } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `attribute float aLife; attribute float aSize; varying float vL;
          void main(){ vL = aLife; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = aSize * 260.0 * clamp(aLife*2.0,0.0,1.0) / -mv.z; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform sampler2D uTex; varying float vL;
          void main(){ vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vec3(0.75,0.88,1.0)*t.a*min(1.0,vL*1.6), 1.0); }`,
      }),
    );
    this.points.frustumCulled = false;
    this.group.add(this.points);
  }

  /** Sweat spray flying away from the punch direction. */
  sweat(at: THREE.Vector3, dir: THREE.Vector3, power: number) {
    const n = Math.floor(10 + power * 40);
    for (let i = 0; i < n; i++) {
      const k = this.cursor++ % this.N;
      this.pos.set([at.x + (Math.random() - 0.5) * 0.12, at.y + (Math.random() - 0.5) * 0.12, at.z + (Math.random() - 0.5) * 0.12], k * 3);
      const sp = 1.2 + Math.random() * 3 * (0.5 + power);
      this.vel.set(
        [dir.x * sp + (Math.random() - 0.5) * 2, dir.y * sp + Math.random() * 1.8, dir.z * sp + (Math.random() - 0.5) * 2],
        k * 3,
      );
      this.life[k] = 0.6 + Math.random() * 0.5;
      this.size[k] = 0.04 + Math.random() * 0.06;
    }
  }

  flash(at: THREE.Vector3, power: number, color = '#fff1c4') {
    const mat = new THREE.SpriteMaterial({ map: glowSprite(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    const s = new THREE.Sprite(mat);
    s.position.copy(at);
    this.group.add(s);
    this.flashes.push({ s, t: 0, max: 0.35 + power * 0.9 });
  }

  update(dt: number) {
    for (let k = 0; k < this.N; k++) {
      if (this.life[k] <= 0) continue;
      this.life[k] -= dt;
      this.vel[k * 3 + 1] -= 9.8 * dt;
      this.pos[k * 3] += this.vel[k * 3] * dt;
      this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt;
      this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
      if (this.life[k] < 0) this.life[k] = 0;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLife.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    this.flashes = this.flashes.filter((f) => {
      f.t += dt;
      const u = f.t / 0.16;
      f.s.scale.setScalar(f.max * Math.min(1, u * 2));
      (f.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - u);
      if (u >= 1) {
        this.group.remove(f.s);
        f.s.material.dispose();
        return false;
      }
      return true;
    });
  }
}
