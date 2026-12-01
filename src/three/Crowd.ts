import * as THREE from 'three';
import { Boxer } from './boxer/Boxer';
import type { FighterLook } from '../game/roster';
import { mulberry32 } from './textures';

/**
 * Arena crowd built from the real rigged characters: a handful of dressed spectators are posed (seated
 * idle / on-their-feet cheering) and rendered once into an impostor atlas; ~1,200 instanced billboards then
 * sample it, bouncing and raising their arms with the crowd excitement.
 */

const COLS = 8;
const CELL_W = 256;
const CELL_H = 512;

const SKINS = ['#f1c7a5', '#d9a27c', '#b97c55', '#8d5a3b', '#6a4430', '#e8b896', '#c68863', '#5a3826'];
const SHIRTS = ['#c81d32', '#1f4fbf', '#f2f2f2', '#1b1b22', '#f6c544', '#2a7f62', '#7a3fb0', '#d86a22'];
const PANTS = ['#1c2333', '#2b2b30', '#3d3a34', '#1a2a4a', '#4a3a2a', '#222', '#30303a', '#14161c'];
const HAIR: FighterLook['hair'][] = ['parted', 'long', 'beard', 'buns', 'parted', 'none', 'long', 'parted'];

async function buildAtlas(renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const rt = new THREE.WebGLRenderTarget(COLS * CELL_W, 2 * CELL_H, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#d8e2ff', '#3a2a20', 1.1));
  const key = new THREE.DirectionalLight('#fff2dd', 2.6);
  key.position.set(0.5, 3, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#8fb0ff', 2.0);
  rim.position.set(-2, 2, -3);
  scene.add(rim);
  const cam = new THREE.OrthographicCamera(-0.55, 0.55, 2.05, -0.15, 0.1, 10);
  cam.position.set(0, 0, 4);
  cam.lookAt(0, 0.95, 0);
  const looks: FighterLook[] = [];
  for (let i = 0; i < COLS; i++) {
    const female = i % 3 === 1;
    const look: FighterLook = {
      body: female ? 'female' : 'male',
      skin: SKINS[i],
      trunks: PANTS[i],
      trim: '#fff',
      label: '',
      gloves: '#000',
      gloveTrim: '#000',
      boots: '#000',
      bootTrim: '#000',
      hair: female ? (i % 2 ? 'long' : 'buns') : HAIR[i] === 'long' || HAIR[i] === 'buns' ? 'parted' : HAIR[i],
      hairColor: ['#2a1a12', '#4b3424', '#c9a26b', '#1a120d', '#7a4426', '#111', '#3a2316', '#8a6a4a'][i],
      height: 1,
    };
    looks.push(look);
  }
  // load every spectator first (async), then render the atlas in ONE synchronous pass so the app's own
  // render loop can never draw into our render target between awaits
  const boxers = await Promise.all(looks.map((look, i) => Boxer.create(look, { civilian: { shirt: SHIRTS[i], pants: PANTS[(i + 3) % 8], shoes: '#e9e9e9' } })));
  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearAlpha();
  const prevColor = renderer.getClearColor(new THREE.Color());
  const prevAutoClear = renderer.autoClear;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.autoClear = false;
  for (let i = 0; i < COLS; i++) {
    const b = boxers[i];
    scene.add(b.root);
    for (const row of [0, 1]) {
      const p = b.pose;
      const h = b.pelvisHeight;
      p.look = new THREE.Vector3(0, 1.6, 3);
      p.shrug = row ? 0.2 : 0;
      p.feet[0].set(0.12, 0.085, 0.02);
      p.feet[1].set(-0.12, 0.085, -0.02);
      p.footYaw = [0.1, -0.1];
      for (const s of [0, 1] as const) {
        const sx = s === 0 ? 1 : -1;
        const hp = p.hands[s];
        if (row === 0) {
          // relaxed: hands low by the hips / crossed
          hp.target.set(sx * 0.25, h - 0.05, 0.08);
          hp.pole.set(sx * 0.6, h + 0.3, -0.4);
          hp.aim.set(0, -1, 0);
          hp.dorsal.set(sx, 0, 0);
        } else {
          // cheering: fists in the air
          hp.target.set(sx * (0.25 + (i % 2) * 0.08), h + 1.0 - (i % 3) * 0.08, 0.1);
          hp.pole.set(sx * 0.9, h + 0.5, -0.2);
          hp.aim.set(0, 1, 0);
          hp.dorsal.set(0, 0, -1);
        }
      }
      b.update(0);
      b.root.updateMatrixWorld(true);
      const x = i * CELL_W;
      const y = (1 - row) * CELL_H;
      renderer.setViewport(x, y, CELL_W, CELL_H);
      renderer.setScissor(x, y, CELL_W, CELL_H);
      renderer.setScissorTest(true);
      renderer.render(scene, cam);
    }
    scene.remove(b.root);
  }
  renderer.setScissorTest(false);
  renderer.autoClear = prevAutoClear;
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevClear);
  const size = renderer.getSize(new THREE.Vector2());
  renderer.setViewport(0, 0, size.x, size.y);
  return rt.texture;
}

export class Crowd {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial | null = null;
  excitement = 0.2;
  private time = 0;

  /** Seats: rows of instances on four stands around the ring. */
  async build(renderer: THREE.WebGLRenderer, opts: { inner?: number; rows?: number; floorY?: number } = {}) {
    const atlas = await buildAtlas(renderer);
    const inner = opts.inner ?? 6.4;
    const rows = opts.rows ?? 11;
    const floorY = opts.floorY ?? -1.2;
    const rnd = mulberry32(99);
    const offsets: number[] = [];
    const variants: number[] = [];
    const tints: number[] = [];
    const phases: number[] = [];
    const yaws: number[] = [];
    for (let side = 0; side < 4; side++) {
      for (let r = 0; r < rows; r++) {
        const dist = inner + r * 0.85;
        const y = floorY + r * 0.42;
        const halfLen = dist + 0.5;
        for (let x = -halfLen; x <= halfLen; x += 0.62 + rnd() * 0.12) {
          if (rnd() < 0.06) continue; // empty seat
          const local = new THREE.Vector3(x + (rnd() - 0.5) * 0.12, y, dist + (rnd() - 0.5) * 0.1);
          local.applyAxisAngle(new THREE.Vector3(0, 1, 0), (side * Math.PI) / 2);
          offsets.push(local.x, local.y, local.z);
          variants.push(Math.floor(rnd() * COLS));
          const tone = 0.75 + rnd() * 0.35;
          tints.push(tone, tone * (0.95 + rnd() * 0.08), tone * (0.95 + rnd() * 0.1));
          phases.push(rnd() * Math.PI * 2);
          yaws.push(Math.atan2(-local.x, -local.z));
        }
      }
    }
    const n = variants.length;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1.1, 2.2);
    quad.translate(0, 0.95, 0);
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 3));
    geo.setAttribute('aVariant', new THREE.InstancedBufferAttribute(new Float32Array(variants), 1));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(phases), 1));
    geo.setAttribute('aYaw', new THREE.InstancedBufferAttribute(new Float32Array(yaws), 1));
    geo.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: atlas },
        uTime: { value: 0 },
        uExcite: { value: 0.2 },
        uFogColor: { value: new THREE.Color('#05060a') },
      },
      transparent: false,
      alphaTest: 0.5,
      vertexShader: /* glsl */ `
        attribute vec3 aOffset; attribute float aVariant; attribute vec3 aTint; attribute float aPhase; attribute float aYaw;
        uniform float uTime; uniform float uExcite;
        varying vec2 vUv; varying vec3 vTint; varying float vRow; varying float vDepth;
        void main(){
          float wave = sin(uTime * (3.0 + uExcite * 4.0) + aPhase);
          float cheer = step(0.55 - uExcite * 0.9, wave * 0.5 + 0.5 + (fract(aPhase * 7.13) - 0.5) * 0.4);
          vRow = cheer;
          float bounce = max(0.0, wave) * (0.04 + uExcite * 0.16) * cheer;
          vec3 p = position;
          float c = cos(aYaw), s = sin(aYaw);
          p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
          vec4 mv = modelViewMatrix * vec4(p + aOffset + vec3(0.0, bounce - 0.35 * (1.0 - cheer), 0.0), 1.0);
          vDepth = -mv.z;
          vUv = vec2((uv.x + aVariant) / ${COLS}.0, uv.y * 0.5 + 0.5 * (1.0 - cheer));
          vTint = aTint;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas; uniform vec3 uFogColor; uniform float uExcite;
        varying vec2 vUv; varying vec3 vTint; varying float vRow; varying float vDepth;
        void main(){
          vec4 c = texture2D(uAtlas, vUv);
          if (c.a < 0.5) discard;
          vec3 col = c.rgb * vTint * (0.42 + uExcite * 0.18);
          float fog = smoothstep(8.0, 22.0, vDepth);
          gl_FragColor = vec4(mix(col, uFogColor, fog * 0.85), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.frustumCulled = false;
    this.group.add(mesh);

    // stands (stepped risers) under the crowd
    const riserMat = new THREE.MeshStandardMaterial({ color: '#0c0e15', roughness: 0.9 });
    for (let side = 0; side < 4; side++) {
      for (let r = 0; r < rows; r++) {
        const dist = inner + r * 0.85;
        const len = (dist + 0.8) * 2;
        const step = new THREE.Mesh(new THREE.BoxGeometry(len, 0.42 * (r + 1), 0.85), riserMat);
        step.position.set(0, floorY + (0.42 * (r + 1)) / 2 - 0.42, dist + 0.2);
        step.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (side * Math.PI) / 2);
        step.rotation.y = (side * Math.PI) / 2;
        step.receiveShadow = true;
        this.group.add(step);
      }
    }
  }

  update(dt: number) {
    this.time += dt;
    this.excitement = Math.max(0.15, this.excitement - dt * 0.12);
    if (this.mat) {
      this.mat.uniforms.uTime.value = this.time;
      this.mat.uniforms.uExcite.value = THREE.MathUtils.damp(this.mat.uniforms.uExcite.value, this.excitement, 4, dt);
    }
  }

  cheer(amount: number) {
    this.excitement = Math.min(1, this.excitement + amount);
  }
}
