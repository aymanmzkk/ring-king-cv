import { Howl, Howler } from 'howler';

/**
 * Audio: Kenney CC0 samples via Howler (spatialised with HRTF panning), procedural Web Audio for the arena
 * crowd bed, cheer swells, punch whooshes and the speed-bag metronome, plus SpeechSynthesis for the referee
 * ("Break!") and corner coaching cues.
 */

const BASE = `${import.meta.env.BASE_URL}assets/audio/`;

type Vec = { x: number; y: number; z: number };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

class AudioEngineImpl {
  private sounds = new Map<string, Howl>();
  private loaded = false;
  private crowd: { master: GainNode; bed: GainNode; roar: GainNode; formants: BiquadFilterNode[] } | null = null;
  private vol = { master: 0.9, sfx: 1, crowd: 0.7, voice: 1 };
  coachVoice = true;
  private excitement = 0;
  private lastSpeak = 0;

  get ctx(): AudioContext | null {
    return (Howler.ctx as AudioContext) ?? null;
  }

  setVolumes(v: { master: number; sfx: number; crowd: number; voice: number }) {
    this.vol = v;
    Howler.volume(v.master);
    if (this.crowd) this.crowd.master.gain.value = v.crowd * 0.5;
  }

  load() {
    if (this.loaded) return;
    this.loaded = true;
    const files: string[] = [];
    for (let i = 0; i < 5; i++)
      files.push(`punch_heavy_${i}`, `punch_medium_${i}`, `soft_heavy_${i}`, `soft_medium_${i}`, `bell_${i}`, `metal_light_${i}`, `step_canvas_${i}`, `step_wood_${i}`, `plank_${i}`);
    const vo = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'fight', 'round_1', 'round_2', 'round_3', 'round_4', 'round_5', 'final_round', 'winner', 'you_win', 'you_lose', 'ready', 'combo', 'player_1', 'player_2', 'prepare_yourself', 'time', 'tie', 'begin', 'game_over', 'flawless_victory', 'championship_mode'];
    for (const v of vo) files.push(`vo_${v}`);
    for (const v of ['go', 'set', 'round', 'new_highscore', 'congratulations', 'correct', 'wrong', 'time_over', 'hurry_up', 'level_up', '6', '7', '8', '9', '10']) files.push(`vm_${v}`);
    for (const f of files) this.sounds.set(f, new Howl({ src: [`${BASE}${f}.ogg`], preload: true }));
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock() {
    this.load();
    const c = this.ctx;
    if (c && c.state === 'suspended') void c.resume();
  }

  play(name: string, opts: { vol?: number; rate?: number; pos?: Vec; voice?: boolean } = {}) {
    const h = this.sounds.get(name);
    if (!h) return;
    const id = h.play();
    const vol = (opts.vol ?? 1) * (opts.voice ? this.vol.voice : this.vol.sfx);
    h.volume(Math.min(1, vol), id);
    if (opts.rate) h.rate(opts.rate, id);
    if (opts.pos) {
      h.pannerAttr({ panningModel: 'HRTF', refDistance: 2, rolloffFactor: 0.6, distanceModel: 'inverse' }, id);
      h.pos(opts.pos.x, opts.pos.y, opts.pos.z, id);
    }
  }

  /** Listener follows the active camera. */
  listener(pos: Vec, forward: Vec) {
    Howler.pos(pos.x, pos.y, pos.z);
    Howler.orientation(forward.x, forward.y, forward.z, 0, 1, 0);
  }

  // ---------------- boxing SFX ----------------
  punchHit(power: number, pos?: Vec, body = false) {
    const heavy = power > 0.55;
    this.play(`${heavy ? 'punch_heavy' : 'punch_medium'}_${Math.floor(Math.random() * 5)}`, {
      vol: 0.45 + power * 0.55,
      rate: (body ? 0.82 : 1.0) * rnd(0.94, 1.06) * (1.08 - power * 0.18),
      pos,
    });
    if (heavy) this.play(`soft_heavy_${Math.floor(Math.random() * 5)}`, { vol: 0.5 * power, rate: 0.7, pos });
    this.cheer(0.25 + power * 0.6);
  }

  block(power: number, pos?: Vec) {
    this.play(`soft_medium_${Math.floor(Math.random() * 5)}`, { vol: 0.5 + power * 0.4, rate: rnd(0.85, 1.0), pos });
    this.play(`soft_heavy_${Math.floor(Math.random() * 5)}`, { vol: 0.25 + power * 0.3, rate: 1.25, pos });
  }

  bagHit(power: number, pos?: Vec) {
    this.play(`soft_heavy_${Math.floor(Math.random() * 5)}`, { vol: 0.5 + power * 0.5, rate: rnd(0.75, 0.9) - power * 0.1, pos });
    if (power > 0.6) this.play(`punch_heavy_${Math.floor(Math.random() * 5)}`, { vol: 0.35 * power, rate: 0.8, pos });
  }

  speedBagTap(pos?: Vec) {
    this.play(`plank_${Math.floor(Math.random() * 5)}`, { vol: 0.55, rate: rnd(1.5, 1.7), pos });
    this.play(`soft_medium_${Math.floor(Math.random() * 5)}`, { vol: 0.35, rate: 1.6, pos });
  }

  step(wood = false) {
    this.play(`${wood ? 'step_wood' : 'step_canvas'}_${Math.floor(Math.random() * 5)}`, { vol: rnd(0.12, 0.22), rate: rnd(0.9, 1.1) });
  }

  bell(times = 1) {
    for (let i = 0; i < times; i++) setTimeout(() => this.play(`bell_${i % 5}`, { vol: 0.9, rate: 1.0 }), i * 260);
  }

  thud() {
    this.play(`soft_heavy_${Math.floor(Math.random() * 5)}`, { vol: 1, rate: 0.55 });
    this.play(`metal_light_${Math.floor(Math.random() * 5)}`, { vol: 0.4, rate: 0.6 });
  }

  /** Procedural air whoosh for a missed / slipped punch. */
  whoosh(power = 0.6) {
    const c = this.ctx;
    if (!c) return;
    const dur = 0.22 + power * 0.1;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(500, c.currentTime);
    bp.frequency.exponentialRampToValueAtTime(2600, c.currentTime + dur * 0.5);
    bp.frequency.exponentialRampToValueAtTime(700, c.currentTime + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.35 * this.vol.sfx * (0.5 + power), c.currentTime + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    src.connect(bp).connect(g).connect(Howler.masterGain as unknown as AudioNode);
    src.start();
  }

  click(accent = false) {
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator();
    o.frequency.value = accent ? 1800 : 1200;
    const g = c.createGain();
    g.gain.setValueAtTime(0.25 * this.vol.sfx, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.05);
    o.connect(g).connect(Howler.masterGain as unknown as AudioNode);
    o.start();
    o.stop(c.currentTime + 0.06);
  }

  // ---------------- crowd ----------------
  startCrowd(level = 0.6) {
    const c = this.ctx;
    if (!c) return;
    if (this.crowd) {
      this.crowd.bed.gain.setTargetAtTime(level, c.currentTime, 0.5);
      return;
    }
    const len = c.sampleRate * 4;
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      // pink-ish noise (Paul Kellet filter)
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
      }
    }
    const master = c.createGain();
    master.gain.value = this.vol.crowd * 0.5;
    master.connect(Howler.masterGain as unknown as AudioNode);
    // murmur bed: several band-passed noise voices with slow random amplitude modulation
    const bed = c.createGain();
    bed.gain.value = level;
    bed.connect(master);
    for (let k = 0; k < 4; k++) {
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rnd(0.85, 1.15);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = [380, 720, 1150, 2100][k];
      bp.Q.value = 1.4;
      const am = c.createGain();
      am.gain.value = 0.5;
      const lfo = c.createOscillator();
      lfo.frequency.value = rnd(0.15, 0.6);
      const lfoG = c.createGain();
      lfoG.gain.value = 0.3;
      lfo.connect(lfoG).connect(am.gain);
      src.connect(bp).connect(am).connect(bed);
      src.start(0, rnd(0, 3.5));
      lfo.start();
    }
    // roar: vowel formants, opened on big moments
    const roar = c.createGain();
    roar.gain.value = 0.0001;
    roar.connect(master);
    const formants: BiquadFilterNode[] = [];
    for (const [f, q] of [[700, 4], [1150, 5], [2500, 6]] as const) {
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rnd(0.9, 1.1);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      formants.push(bp);
      const g = c.createGain();
      g.gain.value = 2.2;
      src.connect(bp).connect(g).connect(roar);
      src.start(0, rnd(0, 3.5));
    }
    this.crowd = { master, bed, roar, formants };
  }

  /** Crowd swell, 0..1. */
  cheer(amount: number) {
    const c = this.ctx;
    if (!this.crowd || !c) return;
    this.excitement = Math.min(1.4, this.excitement * 0.6 + amount);
    const g = this.crowd.roar.gain;
    g.cancelScheduledValues(c.currentTime);
    g.setTargetAtTime(0.05 + this.excitement * 0.9, c.currentTime, 0.08);
    g.setTargetAtTime(0.0001, c.currentTime + 0.4 + amount * 1.2, 0.8);
    for (const f of this.crowd.formants) f.frequency.setTargetAtTime(f.frequency.value * rnd(0.95, 1.05), c.currentTime, 0.3);
  }

  stopCrowd() {
    const c = this.ctx;
    if (this.crowd && c) this.crowd.bed.gain.setTargetAtTime(0.0001, c.currentTime, 0.4);
  }

  // ---------------- voices ----------------
  count(n: number) {
    this.play(`vo_${Math.min(10, Math.max(1, n))}`, { voice: true, vol: 1 });
  }

  announceRound(n: number, final: boolean) {
    if (final && n > 1) this.play('vo_final_round', { voice: true });
    else if (n <= 5) this.play(`vo_round_${n}`, { voice: true });
    else {
      this.play('vm_round', { voice: true });
      setTimeout(() => this.play(n <= 10 ? (n <= 5 ? `vo_${n}` : `vm_${n}`) : 'vo_ready', { voice: true }), 520);
    }
  }

  /** Announcer / coach sample: accepts 'fight', 'vo_fight' or 'vm_go'. */
  voice(name: string) {
    this.play(this.sounds.has(name) ? name : `vo_${name}`, { voice: true });
  }

  /** Text-to-speech line (referee / corner coach). */
  speak(text: string, opts: { pitch?: number; rate?: number; coach?: boolean; force?: boolean } = {}) {
    if (opts.coach && !this.coachVoice) return;
    const now = performance.now();
    if (!opts.force && now - this.lastSpeak < 1200) return;
    this.lastSpeak = now;
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      if (opts.force) synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.pitch = opts.pitch ?? 0.8;
      u.rate = opts.rate ?? 1.08;
      u.volume = Math.min(1, this.vol.voice * this.vol.master);
      const en = synth.getVoices().filter((v) => v.lang.startsWith('en'));
      if (en.length) u.voice = pick(en.filter((v) => /male|david|mark|daniel|george|guy/i.test(v.name)).concat(en));
      synth.speak(u);
    } catch {
      /* speech not available */
    }
  }
}

export const audio = new AudioEngineImpl();
