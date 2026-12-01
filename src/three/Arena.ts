import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Ring } from './Ring';
import { Crowd } from './Crowd';
import { glowSprite, mulberry32 } from './textures';

/**
 * Championship arena: raised ring under a lighting truss, jumbotron, haze cones, polished floor, press row,
 * stands full of spectators, camera flashes and hanging fighter banners.
 */

function hazeCone(color: string, height: number, radius: number): THREE.Mesh {
  const geo = new THREE.ConeGeometry(radius, height, 32, 1, true);
  geo.translate(0, -height / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uH: { value: height }, uI: { value: 0.035 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uH; uniform float uI; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float t = clamp(-vY/uH,0.0,1.0); float edge = pow(abs(dot(vN,vV)),1.5);
        gl_FragColor = vec4(uColor * uI * (1.0-t) * edge, 1.0); }`,
  });
  return new THREE.Mesh(geo, mat);
}

function screenTexture(): { tex: THREE.CanvasTexture; draw: (title: string, sub: string, color: string) => void } {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = (title: string, sub: string, color: string) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#10131f');
    g.addColorStop(1, '#05060b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 512, 10);
    ctx.fillRect(0, 246, 512, 10);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 92px "Bebas Neue", Impact, sans-serif';
    ctx.fillText(title, 256, 128);
    ctx.fillStyle = color;
    ctx.font = 'bold 44px "Barlow Condensed", Impact, sans-serif';
    ctx.fillText(sub, 256, 196);
    // LED grid
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < 256; y += 4) ctx.fillRect(0, y, 512, 1);
    for (let x = 0; x < 512; x += 4) ctx.fillRect(x, 0, 1, 256);
    tex.needsUpdate = true;
  };
  draw('RING KING', 'CHAMPIONSHIP BOXING', '#f6c544');
  return { tex, draw };
}

export class Arena {
  readonly group = new THREE.Group();
  readonly ring: Ring;
  readonly crowd = new Crowd();
  readonly floorY = -1.21;
  private flashes: THREE.Points;
  private flashLife: Float32Array;
  private flashRate = 1.5;
  private screen = screenTexture();
  private jumbo = new THREE.Group();
  private rnd = mulberry32(3);
  readonly keyLight: THREE.SpotLight;

  constructor(opts: { quality: 'high' | 'medium' } = { quality: 'high' }) {
    this.ring = new Ring();
    this.group.add(this.ring.group);
    const floorY = this.floorY;

    // polished arena floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(40, 64),
      new THREE.MeshStandardMaterial({ color: '#0a0b11', roughness: 0.32, metalness: 0.35 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = floorY;
    floor.receiveShadow = true;
    this.group.add(floor);
    // ringside carpet + barricade
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 12.5), new THREE.MeshStandardMaterial({ color: '#2a0b10', roughness: 0.95 }));
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.y = floorY + 0.005;
    carpet.receiveShadow = true;
    this.group.add(carpet);
    const barMat = new THREE.MeshStandardMaterial({ color: '#111522', roughness: 0.4, metalness: 0.4 });
    const ledMat = new THREE.MeshBasicMaterial({ color: '#f6c544' });
    for (let s = 0; s < 4; s++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.9, 0.08), barMat);
      bar.position.set(0, floorY + 0.45, 6.3);
      bar.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (s * Math.PI) / 2);
      bar.rotation.y = (s * Math.PI) / 2;
      this.group.add(bar);
      const led = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.05, 0.1), ledMat);
      led.position.copy(bar.position).setY(floorY + 0.88);
      led.rotation.y = bar.rotation.y;
      this.group.add(led);
    }
    // press tables with laptops' glow
    const tableMat = new THREE.MeshStandardMaterial({ color: '#16192a', roughness: 0.6 });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#7fb2ff' });
    for (const s of [0, 2]) {
      for (let k = -2; k <= 2; k++) {
        const t = new THREE.Mesh(new RoundedBoxGeometry(1.6, 0.75, 0.7, 2, 0.04), tableMat);
        t.position.set(k * 1.9, floorY + 0.375, 5.1);
        t.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (s * Math.PI) / 2);
        t.rotation.y = (s * Math.PI) / 2;
        this.group.add(t);
        const screenM = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), glowMat);
        screenM.position.copy(t.position).setY(floorY + 0.87);
        screenM.rotation.y = t.rotation.y + Math.PI;
        this.group.add(screenM);
      }
    }

    // ---- lighting
    const hemi = new THREE.HemisphereLight('#3a4466', '#120a08', 0.35);
    this.group.add(hemi);
    const key = new THREE.SpotLight('#fff4e6', 150, 22, 0.62, 0.6, 1.4);
    key.position.set(0, 9, 0.5);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(opts.quality === 'high' ? 2048 : 1024, opts.quality === 'high' ? 2048 : 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.camera.near = 4;
    key.shadow.camera.far = 14;
    this.keyLight = key;
    this.group.add(key, key.target);
    const corners: [number, number, string][] = [
      [-4.5, 4.5, '#ffd9b0'],
      [4.5, 4.5, '#cfe0ff'],
      [4.5, -4.5, '#ffd9b0'],
      [-4.5, -4.5, '#cfe0ff'],
    ];
    for (const [x, z, c] of corners) {
      const s = new THREE.SpotLight(c, 70, 18, 0.5, 0.7, 1.5);
      s.position.set(x, 7.2, z);
      s.target.position.set(x * 0.1, 0.8, z * 0.1);
      this.group.add(s, s.target);
    }
    // crowd wash + rim colours
    const rimA = new THREE.PointLight('#5a3cff', 40, 30, 1.6);
    rimA.position.set(-10, 5, -8);
    const rimB = new THREE.PointLight('#ff3c5a', 40, 30, 1.6);
    rimB.position.set(10, 5, 8);
    this.group.add(rimA, rimB);

    // ---- truss with light fixtures
    const truss = new THREE.Group();
    const trussMat = new THREE.MeshStandardMaterial({ color: '#2a2d36', metalness: 0.8, roughness: 0.35 });
    const lensMat = new THREE.MeshBasicMaterial({ color: '#fff6e6' });
    const H = 7.6;
    for (let s = 0; s < 4; s++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.32, 0.32), trussMat);
      beam.position.set(0, H, 4.6);
      beam.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (s * Math.PI) / 2);
      beam.rotation.y = (s * Math.PI) / 2;
      truss.add(beam);
      for (let k = -3; k <= 3; k++) {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 16), trussMat);
        const pos = new THREE.Vector3(k * 1.25, H - 0.35, 4.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), (s * Math.PI) / 2);
        can.position.copy(pos);
        can.lookAt(0, 0, 0);
        can.rotateX(Math.PI / 2);
        truss.add(can);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.15, 20), lensMat);
        lens.position.copy(pos).lerp(new THREE.Vector3(0, 0, 0), 0.03);
        lens.lookAt(0, 0, 0);
        truss.add(lens);
        if (k % 2 === 0) {
          const cone = hazeCone('#fff1dc', pos.length() * 1.05, 0.9);
          cone.position.copy(pos);
          cone.lookAt(0, 0.5, 0);
          cone.rotateX(-Math.PI / 2);
          truss.add(cone);
        }
      }
    }
    // chains to the roof
    for (const [x, z] of [[-4.6, -4.6], [4.6, -4.6], [4.6, 4.6], [-4.6, 4.6]]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 8, 6), trussMat);
      chain.position.set(x, H + 4, z);
      truss.add(chain);
    }
    this.group.add(truss);

    // ---- jumbotron
    const jMat = new THREE.MeshBasicMaterial({ map: this.screen.tex, toneMapped: false });
    const frame = new THREE.MeshStandardMaterial({ color: '#0b0c12', metalness: 0.6, roughness: 0.4 });
    for (let s = 0; s < 4; s++) {
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), jMat);
      scr.position.set(0, 0, 1.62).applyAxisAngle(new THREE.Vector3(0, 1, 0), (s * Math.PI) / 2);
      scr.rotation.y = (s * Math.PI) / 2;
      this.jumbo.add(scr);
    }
    this.jumbo.add(new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.75, 3.3), frame));
    this.jumbo.position.set(0, 10.2, 0);
    this.group.add(this.jumbo);

    // ---- hanging banners
    const bannerMat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.08 });
    for (const [x, z, c] of [[-9, -12, '#c81d32'], [9, -12, '#1f4fbf'], [-12, 9, '#f6c544'], [12, 9, '#c81d32']] as const) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 6), bannerMat(c));
      b.position.set(x, 9, z);
      b.lookAt(0, 9, 0);
      this.group.add(b);
    }

    // ---- camera flashes
    const N = 60;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) this.placeFlash(pos, i);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    fg.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.flashLife = fg.attributes.aLife.array as Float32Array;
    this.flashes = new THREE.Points(
      fg,
      new THREE.ShaderMaterial({
        uniforms: { uTex: { value: glowSprite() } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `attribute float aLife; varying float vL; void main(){ vL = aLife; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = 900.0 * aLife / -mv.z; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform sampler2D uTex; varying float vL; void main(){ vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vec3(1.0,0.97,0.9)*t.a*vL*2.5, 1.0); }`,
      }),
    );
    this.flashes.frustumCulled = false;
    this.group.add(this.flashes);
    this.group.add(this.crowd.group);
  }

  private placeFlash(pos: Float32Array, i: number) {
    const side = Math.floor(this.rnd() * 4);
    const row = this.rnd() * 10;
    const v = new THREE.Vector3((this.rnd() - 0.5) * 2 * (6.4 + row * 0.85), this.floorY + row * 0.42 + 1.2, 6.4 + row * 0.85).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      (side * Math.PI) / 2,
    );
    pos.set([v.x, v.y, v.z], i * 3);
  }

  async buildCrowd(renderer: THREE.WebGLRenderer) {
    await this.crowd.build(renderer, { floorY: this.floorY });
  }

  setScreen(title: string, sub: string, color = '#f6c544') {
    this.screen.draw(title, sub, color);
  }

  /** Big moment: crowd surges and the cameras go off. */
  excite(amount: number) {
    this.crowd.cheer(amount);
    this.flashRate = Math.min(40, this.flashRate + amount * 30);
  }

  update(dt: number) {
    this.ring.update(dt);
    this.crowd.update(dt);
    this.jumbo.rotation.y += dt * 0.08;
    this.flashRate = Math.max(1.5, this.flashRate - dt * 10);
    const life = this.flashLife;
    const posAttr = this.flashes.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < life.length; i++) {
      if (life[i] > 0) life[i] = Math.max(0, life[i] - dt * 9);
      else if (this.rnd() < (this.flashRate * dt) / life.length) {
        this.placeFlash(posAttr.array as Float32Array, i);
        life[i] = 1;
        posAttr.needsUpdate = true;
      }
    }
    this.flashes.geometry.attributes.aLife.needsUpdate = true;
  }
}
