import * as THREE from 'three';

/**
 * Procedural PBR texture generators (canvas based). Every map is generated once and cached, so the
 * game never depends on large texture downloads: leather grain, satin, ring canvas, hardwood, brick.
 */

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return { c, ctx };
}

/** Deterministic PRNG so textures look identical on every load. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise height field in [0,1]. */
function noiseField(w: number, h: number, cells: number, seed: number, octaves = 4): Float32Array {
  const out = new Float32Array(w * h);
  const rnd = mulberry32(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const grid = new Float32Array(n * n);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let y = 0; y < h; y++) {
      const gy = (y / h) * n;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < w; x++) {
        const gx = (x / w) * n;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const a = grid[(y0 % n) * n + (x0 % n)];
        const b = grid[(y0 % n) * n + ((x0 + 1) % n)];
        const c = grid[((y0 + 1) % n) * n + (x0 % n)];
        const d = grid[((y0 + 1) % n) * n + ((x0 + 1) % n)];
        out[y * w + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Converts a height field into a tangent-space normal map. */
function heightToNormal(height: Float32Array, w: number, h: number, strength: number): THREE.CanvasTexture {
  const { c, ctx } = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = height[y * w + ((x - 1 + w) % w)];
      const r = height[y * w + ((x + 1) % w)];
      const u = height[((y - 1 + h) % h) * w + x];
      const d = height[((y + 1) % h) * w + x];
      let nx = (l - r) * strength;
      let ny = (d - u) * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * w + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function remember<T extends THREE.Texture>(key: string, make: () => T): T {
  let t = cache.get(key) as T | undefined;
  if (!t) {
    t = make();
    t.anisotropy = 8;
    cache.set(key, t);
  }
  return t;
}

/** Pebbled leather grain normal map (gloves, bags, mitts, shoes). */
export function leatherNormal(): THREE.Texture {
  return remember('leatherN', () => {
    const w = 256;
    const f = noiseField(w, w, 24, 7, 3);
    // pebble cells: sharpen
    for (let i = 0; i < f.length; i++) f[i] = Math.pow(f[i], 1.6);
    return heightToNormal(f, w, w, 3.2);
  });
}

/** Fine woven fabric normal for satin trunks and the ring canvas. */
export function weaveNormal(): THREE.Texture {
  return remember('weaveN', () => {
    const w = 128;
    const f = new Float32Array(w * w);
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const a = Math.sin((x / w) * Math.PI * 64) * 0.5 + 0.5;
        const b = Math.sin((y / w) * Math.PI * 64) * 0.5 + 0.5;
        f[y * w + x] = ((x >> 1) + (y >> 1)) % 2 ? a : b;
      }
    return heightToNormal(f, w, w, 1.4);
  });
}

/** Trunks fabric: main colour, waistband, side stripes, small crest logo. */
export function trunksTexture(main: string, trim: string, label: string): THREE.Texture {
  return remember(`trunks:${main}:${trim}:${label}`, () => {
    const { c, ctx } = canvas(1024, 512);
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, main);
    g.addColorStop(1, shade(main, -0.12));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);
    // waistband (top of v = top of the canvas since we flipY=false)
    ctx.fillStyle = trim;
    ctx.fillRect(0, 0, 1024, 92);
    ctx.fillStyle = shade(trim, -0.25);
    for (let x = 0; x < 1024; x += 16) ctx.fillRect(x, 8, 2, 76); // elastic ribs
    ctx.fillStyle = main;
    ctx.fillRect(0, 36, 1024, 18);
    ctx.fillStyle = shade(trim, 0.2);
    ctx.font = 'bold 30px "Bebas Neue", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const u of [0.125, 0.375, 0.625, 0.875]) {
      ctx.fillStyle = main;
      ctx.fillText(label, u * 1024, 47);
    }
    // side stripes (u = 0.25 and 0.75 are the fighter's sides)
    for (const u of [0.25, 0.75]) {
      ctx.fillStyle = trim;
      ctx.fillRect(u * 1024 - 22, 92, 44, 420);
      ctx.fillStyle = main;
      ctx.fillRect(u * 1024 - 5, 92, 10, 420);
    }
    // hem piping
    ctx.fillStyle = trim;
    ctx.fillRect(0, 486, 1024, 26);
    // crest on the front left leg
    ctx.save();
    ctx.translate(0.56 * 1024, 230);
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(-46, -50);
    ctx.lineTo(46, -50);
    ctx.lineTo(46, 20);
    ctx.lineTo(0, 62);
    ctx.lineTo(-46, 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = main;
    ctx.font = 'bold 58px "Bebas Neue", Impact, sans-serif';
    ctx.fillText(label.slice(0, 2), 0, 0);
    ctx.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}

/** Boot leather with lace panel and sole band, mapped with v = height. */
export function bootTexture(main: string, trim: string): THREE.Texture {
  return remember(`boot:${main}:${trim}`, () => {
    const { c, ctx } = canvas(512, 256);
    ctx.fillStyle = main;
    ctx.fillRect(0, 0, 512, 256);
    // sole band near the bottom (v=1 at the bottom since flipY=false and v grows downward)
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 226, 512, 30);
    ctx.fillStyle = trim;
    ctx.fillRect(0, 0, 512, 18);
    ctx.fillRect(0, 200, 512, 10);
    // lace panel at the front (u ~ 0.5)
    ctx.fillStyle = shade(main, -0.35);
    ctx.fillRect(226, 18, 60, 190);
    ctx.strokeStyle = '#fafafa';
    ctx.lineWidth = 5;
    for (let y = 30; y < 200; y += 18) {
      ctx.beginPath();
      ctx.moveTo(230, y);
      ctx.lineTo(282, y + 12);
      ctx.moveTo(282, y);
      ctx.lineTo(230, y + 12);
      ctx.stroke();
    }
    // side swoosh
    ctx.fillStyle = trim;
    for (const cx of [128, 384]) {
      ctx.beginPath();
      ctx.ellipse(cx, 120, 70, 14, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}

/** Ring canvas mat with centre logo, corner shading and scuffs. */
export function ringMatTexture(logoColor: string, base = '#d9d3c4'): THREE.Texture {
  return remember(`mat:${logoColor}:${base}`, () => {
    const S = 1024;
    const { c, ctx } = canvas(S, S);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, S, S);
    const rnd = mulberry32(42);
    // canvas fibre speckle
    const img = ctx.getImageData(0, 0, S, S);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rnd() - 0.5) * 14;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    // scuffs / footwork marks
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = `rgba(60,50,40,${0.02 + rnd() * 0.05})`;
      ctx.beginPath();
      ctx.ellipse(S * (0.2 + rnd() * 0.6), S * (0.2 + rnd() * 0.6), 6 + rnd() * 26, 3 + rnd() * 8, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // centre logo: crown + RING KING
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = logoColor;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(0, 0, 230, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 205, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = logoColor;
    ctx.beginPath();
    ctx.moveTo(-120, 10);
    ctx.lineTo(-140, -110);
    ctx.lineTo(-60, -50);
    ctx.lineTo(0, -140);
    ctx.lineTo(60, -50);
    ctx.lineTo(140, -110);
    ctx.lineTo(120, 10);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 120px "Bebas Neue", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RING KING', 0, 95);
    ctx.restore();
    // corner pads tint (red / blue corners)
    const corner = (x: number, y: number, col: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, 220);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    };
    corner(0, 0, 'rgba(200,30,40,0.22)');
    corner(S, S, 'rgba(30,70,200,0.22)');
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Apron skirt texture with sponsor-style lettering. */
export function apronTexture(color: string, text: string): THREE.Texture {
  return remember(`apron:${color}:${text}`, () => {
    const { c, ctx } = canvas(2048, 256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, shade(color, 0.1));
    g.addColorStop(1, shade(color, -0.35));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 2048, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 150px "Bebas Neue", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 1024, 140);
    ctx.fillStyle = '#f6c544';
    ctx.fillRect(0, 0, 2048, 14);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Hardwood plank floor (albedo + roughness in one call). */
export function hardwood(): { map: THREE.Texture; rough: THREE.Texture; normal: THREE.Texture } {
  const map = remember('wood', () => {
    const W = 1024;
    const { c, ctx } = canvas(W, W);
    const rnd = mulberry32(11);
    const plankH = W / 8;
    for (let row = 0; row < 8; row++) {
      let x = -rnd() * 400;
      while (x < W) {
        const len = 300 + rnd() * 380;
        const base = 0.55 + rnd() * 0.25;
        const r = Math.round(170 * base + 30);
        const gg = Math.round(118 * base + 18);
        const b = Math.round(70 * base + 8);
        ctx.fillStyle = `rgb(${r},${gg},${b})`;
        ctx.fillRect(x, row * plankH, len, plankH);
        // grain lines
        for (let k = 0; k < 26; k++) {
          ctx.strokeStyle = `rgba(70,40,15,${0.05 + rnd() * 0.12})`;
          ctx.lineWidth = 1 + rnd() * 2;
          const yy = row * plankH + rnd() * plankH;
          ctx.beginPath();
          ctx.moveTo(x, yy);
          ctx.bezierCurveTo(x + len * 0.3, yy + (rnd() - 0.5) * 10, x + len * 0.7, yy + (rnd() - 0.5) * 10, x + len, yy);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(30,15,5,0.7)';
        ctx.fillRect(x, row * plankH, 3, plankH);
        x += len;
      }
      ctx.fillStyle = 'rgba(25,12,4,0.8)';
      ctx.fillRect(0, row * plankH, W, 3);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });
  const rough = remember('woodR', () => {
    const W = 256;
    const f = noiseField(W, W, 8, 3, 3);
    const { c, ctx } = canvas(W, W);
    const img = ctx.createImageData(W, W);
    for (let i = 0; i < f.length; i++) {
      const v = 120 + f[i] * 90;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });
  const normal = remember('woodN', () => {
    const W = 256;
    const f = new Float32Array(W * W);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) f[y * W + x] = y % 32 < 1 ? 0 : 1;
    return heightToNormal(f, W, W, 2);
  });
  return { map, rough, normal };
}

/** Old red-brick gym wall with mortar (albedo + normal). */
export function brick(): { map: THREE.Texture; normal: THREE.Texture } {
  const W = 1024;
  const bw = 128;
  const bh = 52;
  const height = new Float32Array(W * W);
  const map = remember('brick', () => {
    const { c, ctx } = canvas(W, W);
    const rnd = mulberry32(5);
    ctx.fillStyle = '#7a6f63';
    ctx.fillRect(0, 0, W, W);
    for (let row = 0; row * bh < W; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col * bw < W + bw; col++) {
        const x = col * bw + off + 3;
        const y = row * bh + 3;
        const t = rnd();
        const r = 120 + t * 60;
        const g = 52 + t * 28 + rnd() * 10;
        const b = 38 + t * 20;
        ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        ctx.fillRect(x, y, bw - 6, bh - 6);
        // wear
        for (let k = 0; k < 10; k++) {
          ctx.fillStyle = `rgba(${rnd() > 0.5 ? '40,20,15' : '210,170,140'},${0.05 + rnd() * 0.1})`;
          ctx.fillRect(x + rnd() * (bw - 20), y + rnd() * (bh - 12), 4 + rnd() * 18, 2 + rnd() * 6);
        }
      }
    }
    // soot gradient near the floor
    const g = ctx.createLinearGradient(0, W * 0.75, 0, W);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(20,14,10,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, W);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });
  const normal = remember('brickN', () => {
    const S = 256;
    const sc = S / W;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const yy = y / sc;
        const row = Math.floor(yy / bh);
        const off = row % 2 ? bw / 2 : 0;
        const xx = (x / sc - off + bw * 8) % bw;
        const ym = yy % bh;
        const edge = Math.min(xx, bw - xx, ym, bh - ym);
        height[y * S + x] = Math.min(1, edge / 8);
      }
    return heightToNormal(height.subarray(0, S * S), S, S, 2.5);
  });
  return { map, normal };
}

/** Simple vertical gradient used for skies / backdrops. */
export function gradientTexture(top: string, bottom: string): THREE.Texture {
  return remember(`grad:${top}:${bottom}`, () => {
    const { c, ctx } = canvas(4, 256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Soft radial sprite (light glows, sweat drops, camera flashes). */
export function glowSprite(): THREE.Texture {
  return remember('glow', () => {
    const { c, ctx } = canvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Lighten (+) or darken (-) a CSS hex colour. */
export function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)));
  return `#${c.getHexString()}`;
}
