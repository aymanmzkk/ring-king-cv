// One-time asset pipeline for RING KING CV.
//
// 1. Packs Quaternius "Universal Base Characters" / "Universal Animation Library" parts (CC0) — stored as
//    glTF JSON + WebP textures in the sibling Lanternfall project — into self-contained binary .glb files
//    under public/assets/models (WebP images embedded via EXT_texture_webp).
// 2. Copies the selected Kenney CC0 audio (Impact Sounds, Voiceover Pack: Fighter, Voiceover Pack) into
//    public/assets/audio with clean names.
//
// Usage: node scripts/build-assets.mjs <castDir> <kenneyImpactDir> <kenneyFighterDir> <kenneyVoiceDir>
// The generated files are committed, so the game never needs this script at runtime.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [castDir, impactDir, fighterDir, voiceDir] = process.argv.slice(2).map((p) => resolve(p));
if (!castDir) {
  console.error('usage: node scripts/build-assets.mjs <castDir> <impactDir> <fighterDir> <voiceDir>');
  process.exit(1);
}

const align4 = (n) => (n + 3) & ~3;

/** Convert a glTF JSON (base64 data-URI buffers, relative image URIs) into a GLB buffer. */
function packGlb(jsonPath, { dropMeshes = [] } = {}) {
  const gltf = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const baseDir = dirname(jsonPath);
  const chunks = [];
  let offset = 0;
  const push = (buf) => {
    const start = offset;
    chunks.push(buf);
    offset += buf.length;
    const pad = align4(offset) - offset;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    return start;
  };
  // 1) existing buffers -> one BIN chunk
  const bufferStarts = (gltf.buffers || []).map((b) => {
    const m = /^data:.*?;base64,(.*)$/.exec(b.uri || '');
    const data = m ? Buffer.from(m[1], 'base64') : readFileSync(join(baseDir, b.uri));
    return push(data);
  });
  for (const bv of gltf.bufferViews || []) {
    bv.byteOffset = (bv.byteOffset || 0) + bufferStarts[bv.buffer || 0];
    bv.buffer = 0;
  }
  // 2) images -> bufferViews
  let webp = false;
  for (const img of gltf.images || []) {
    if (!img.uri) continue;
    let uri = img.uri;
    let file = join(baseDir, uri);
    const asWebp = file.replace(/\.(png|jpe?g)$/i, '.webp');
    if (existsSync(asWebp)) file = asWebp;
    const data = readFileSync(file);
    const mime = file.endsWith('.webp') ? 'image/webp' : file.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const start = push(data);
    gltf.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: data.length });
    img.bufferView = gltf.bufferViews.length - 1;
    img.mimeType = mime;
    delete img.uri;
    if (mime === 'image/webp') webp = true;
  }
  if (webp) {
    for (const tex of gltf.textures || []) {
      const img = gltf.images[tex.source];
      if (img && img.mimeType === 'image/webp') {
        tex.extensions = { ...(tex.extensions || {}), EXT_texture_webp: { source: tex.source } };
        delete tex.source;
      }
    }
    gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed || []), 'EXT_texture_webp'])];
    gltf.extensionsRequired = [...new Set([...(gltf.extensionsRequired || []), 'EXT_texture_webp'])];
  }
  if (dropMeshes.length) {
    for (const n of gltf.nodes) {
      if (n.mesh !== undefined && dropMeshes.some((d) => (n.name || '').includes(d))) delete n.mesh, delete n.skin;
    }
  }
  const bin = Buffer.concat(chunks);
  gltf.buffers = [{ byteLength: bin.length }];
  gltf.asset = { ...(gltf.asset || {}), generator: 'ring-king-cv build-assets', copyright: 'Quaternius (CC0 1.0)' };
  let json = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = align4(json.length) - json.length;
  if (jsonPad) json = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);
  const header = Buffer.alloc(12);
  const total = 12 + 8 + json.length + 8 + bin.length;
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, json, bh, bin]);
}

const modelsOut = join(root, 'public', 'assets', 'models');
mkdirSync(modelsOut, { recursive: true });
const models = {
  'boxer_male.glb': 'head_m.json',
  'boxer_female.glb': 'head_f_light.json',
  'hair_beard.glb': 'hair_beard.json',
  'hair_parted.glb': 'hair_parted.json',
  'hair_long.glb': 'hair_long.json',
  'hair_buns.glb': 'hair_buns.json',
  'boots_male.glb': 'outfit_ranger_m.json',
  'anims.glb': 'anims.json',
};
for (const [out, src] of Object.entries(models)) {
  const glb = packGlb(join(castDir, src));
  writeFileSync(join(modelsOut, out), glb);
  console.log(`model ${out.padEnd(18)} ${(glb.length / 1e6).toFixed(2)} MB  <- ${src}`);
}

// ---------------- audio ----------------
const audioOut = join(root, 'public', 'assets', 'audio');
mkdirSync(audioOut, { recursive: true });
const copy = (from, to) => { copyFileSync(from, join(audioOut, to)); };
const n3 = (i) => String(i).padStart(3, '0');
if (impactDir) {
  for (let i = 0; i < 5; i++) {
    copy(join(impactDir, `impactPunch_heavy_${n3(i)}.ogg`), `punch_heavy_${i}.ogg`);
    copy(join(impactDir, `impactPunch_medium_${n3(i)}.ogg`), `punch_medium_${i}.ogg`);
    copy(join(impactDir, `impactSoft_heavy_${n3(i)}.ogg`), `soft_heavy_${i}.ogg`);
    copy(join(impactDir, `impactSoft_medium_${n3(i)}.ogg`), `soft_medium_${i}.ogg`);
    copy(join(impactDir, `impactBell_heavy_${n3(i)}.ogg`), `bell_${i}.ogg`);
    copy(join(impactDir, `impactMetal_light_${n3(i)}.ogg`), `metal_light_${i}.ogg`);
    copy(join(impactDir, `footstep_carpet_${n3(i)}.ogg`), `step_canvas_${i}.ogg`);
    copy(join(impactDir, `footstep_wood_${n3(i)}.ogg`), `step_wood_${i}.ogg`);
    copy(join(impactDir, `impactPlank_medium_${n3(i)}.ogg`), `plank_${i}.ogg`);
  }
  console.log('audio: impact sounds copied');
}
if (fighterDir) {
  const words = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'fight', 'round_1', 'round_2', 'round_3',
    'round_4', 'round_5', 'final_round', 'winner', 'you_win', 'you_lose', 'ready', 'combo', 'player_1', 'player_2',
    'prepare_yourself', 'time', 'tie', 'begin', 'game_over', 'flawless_victory', 'championship_mode'];
  for (const w of words) copy(join(fighterDir, `${w}.ogg`), `vo_${w}.ogg`);
  console.log('audio: fighter voice-over copied');
}
if (voiceDir) {
  const male = join(voiceDir, 'Male');
  for (const w of ['go', 'set', 'round', 'new_highscore', 'congratulations', 'correct', 'wrong', 'time_over', 'hurry_up', 'level_up', 'hold']) {
    const f = join(male, `${w}.ogg`);
    if (existsSync(f)) copy(f, `vm_${w}.ogg`);
  }
  for (let i = 6; i <= 10; i++) copy(join(male, `${i}.ogg`), `vm_${i}.ogg`);
  console.log('audio: coach voice copied');
}
