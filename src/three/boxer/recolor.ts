import * as THREE from 'three';

/**
 * Re-tints the Quaternius base-body texture per fighter: skin pixels are shifted to a target skin tone
 * (keeping their relative hue/lightness detail, so lips, shading and stubble survive), and the low-
 * saturation underwear pixels become the fighter's kit colour.
 */

type Img = CanvasImageSource & { width: number; height: number };
const statsCache = new WeakMap<object, { mh: number; ms: number; ml: number; cl: number }>();
const texCache = new Map<string, THREE.Texture>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hue2rgb(p: number, q: number, t: number) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

const CLOTH_SAT = 0.13;

export function recolorBody(src: THREE.Texture, key: string, skin: string, kit: string): THREE.Texture {
  const cacheKey = `${key}|${skin}|${kit}`;
  const hit = texCache.get(cacheKey);
  if (hit) return hit;
  const img = src.image as Img;
  const w = img.width;
  const h = img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;

  let stats = statsCache.get(img);
  if (!stats) {
    let sh = 0, ss = 0, sl = 0, n = 0, cl = 0, cn = 0;
    for (let i = 0; i < px.length; i += 16) {
      const [hh, s, l] = rgbToHsl(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255);
      if (s < CLOTH_SAT) {
        cl += l;
        cn++;
      } else {
        sh += hh;
        ss += s;
        sl += l;
        n++;
      }
    }
    stats = { mh: sh / n, ms: ss / n, ml: sl / n, cl: cn ? cl / cn : 0.5 };
    statsCache.set(img, stats);
  }
  const sc = new THREE.Color(skin);
  const [th, ts, tl] = rgbToHsl(...(sc.convertLinearToSRGB().toArray() as [number, number, number]));
  const kc = new THREE.Color(kit).convertLinearToSRGB();
  const kr = kc.r, kg = kc.g, kb = kc.b;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255;
    const g = px[i + 1] / 255;
    const b = px[i + 2] / 255;
    const [hh, s, l] = rgbToHsl(r, g, b);
    if (s < CLOTH_SAT) {
      const k = Math.min(1.6, (l / stats.cl) * 0.9);
      px[i] = Math.min(255, kr * k * 255);
      px[i + 1] = Math.min(255, kg * k * 255);
      px[i + 2] = Math.min(255, kb * k * 255);
      continue;
    }
    let nh = th + (hh - stats.mh) * 0.8;
    nh = ((nh % 1) + 1) % 1;
    const ns = Math.min(1, s * (ts / stats.ms));
    // lightness: scale contrast around the mean so dark tones keep detail
    const nl = Math.min(1, Math.max(0, tl + (l - stats.ml) * (0.55 + tl * 0.9)));
    const [nr, ng, nb] = hslToRgb(nh, ns, nl);
    px[i] = nr * 255;
    px[i + 1] = ng * 255;
    px[i + 2] = nb * 255;
  }
  ctx.putImageData(data, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = src.flipY;
  t.wrapS = src.wrapS;
  t.wrapT = src.wrapT;
  t.anisotropy = 8;
  texCache.set(cacheKey, t);
  return t;
}
