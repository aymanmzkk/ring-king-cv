import * as THREE from 'three';
import { Arena } from '../three/Arena';
import { GymFightEnv } from '../three/Gym';
import { Boxer } from '../three/boxer/Boxer';
import { BoxerAnimator } from '../three/boxer/animator';
import { CameraDirector } from '../three/CameraDirector';
import { HitFX } from '../three/HitFX';
import { audio } from '../audio/AudioEngine';
import { poseEngine } from '../pose/PoseEngine';
import { PUNCH_LABEL } from '../pose/types';
import { useApp, useHud, type HudFighter, type MatchConfig, type MatchResult, type Settings } from '../state/store';
import { AIController } from './ai';
import { fightSink, GamepadController, KeyboardController, KEYS_P1, KEYS_P2, PoseController, type Controller } from './controllers';
import { Fight, type FightEvent, type FighterSim } from './fight';
import { fighterById, type FighterProfile } from './roster';

/**
 * One match: builds the arena + fighters, wires controllers/AI into the Fight, and turns fight events into
 * audio, particles, camera work, the jumbotron and HUD updates. Runs outside React (mutable, 60 fps).
 */
export class FightSession {
  readonly arena: Arena | GymFightEnv;
  readonly fx = new HitFX();
  readonly director = new CameraDirector();
  fight!: Fight;
  boxers!: [Boxer, Boxer];
  anims!: [BoxerAnimator, BoxerAnimator];
  profiles!: [FighterProfile, FighterProfile];
  controllers: Controller[] = [];
  ai: AIController | null = null;
  private hudT = 0;
  private timeline: { at: number; fn: () => void }[] = [];
  private clock = 0;
  private off: (() => void) | null = null;
  private ended = false;
  private calloutId = 0;
  private bannerId = 0;
  private comboId = 0;
  private stepT = 0;
  readonly versus: boolean;
  readonly playerIndex: 0 | 1 = 0;

  constructor(
    readonly cfg: MatchConfig,
    readonly settings: Settings,
  ) {
    this.arena = cfg.mode === 'sparring' ? new GymFightEnv() : new Arena({ quality: settings.quality });
    if (cfg.mode === 'sparring') {
      this.director.craneRadius = 3.2;
      this.director.craneHeight = 2.5;
    }
    this.versus = cfg.mode === 'versus';
  }

  async load(renderer: THREE.WebGLRenderer, scene: THREE.Scene, onProgress: (p: number) => void) {
    scene.add(this.arena.group, this.fx.group);
    onProgress(0.1);
    const p1 = fighterById(this.cfg.p1);
    const p2 = fighterById(this.cfg.p2);
    this.profiles = [p1, p2];
    const gear = this.cfg.mode === 'sparring';
    const [b1, b2] = await Promise.all([Boxer.create(p1.look, gear ? { headgear: '#c81d32' } : {}), Boxer.create(p2.look, gear ? { headgear: '#1f4fbf' } : {})]);
    onProgress(0.55);
    this.boxers = [b1, b2];
    scene.add(b1.root, b2.root);
    this.anims = [new BoxerAnimator(b1), new BoxerAnimator(b2)];
    await this.arena.buildCrowd(renderer);
    onProgress(0.95);

    const profile = useApp.getState().profile;
    const human1 = true;
    const human2 = this.cfg.inputs[1] !== 'ai';
    this.fight = new Fight(this.cfg, [
      { profile: p1, anim: this.anims[0], human: human1, tier: 1, staminaBonus: profile.staminaBonus, dmgFactor: 1 },
      { profile: p2, anim: this.anims[1], human: human2, tier: this.cfg.tier, staminaBonus: human2 ? profile.staminaBonus : 0, dmgFactor: 1 },
    ]);
    const [f1, f2] = this.fight.f;
    // stances from calibration (webcam) or settings
    for (const [i, f] of [[0, f1], [1, f2]] as const) {
      const rec = poseEngine.players[i].recognizer;
      if (f.human && this.cfg.inputs[i] === 'webcam' && rec.calib) f.anim.stance = rec.state.stance;
      else if (this.settings.stance[i] === 'southpaw') f.anim.stance = -1;
    }
    this.controllers.push(this.makeController(0, f1));
    if (human2) this.controllers.push(this.makeController(1, f2));
    else this.ai = new AIController(this.fight, f2, this.cfg.tier);
    this.director.playerIndex = 0;
    this.off = this.fight.on((e) => this.onEvent(e));
    this.arena.setScreen(`${p1.name.split(' ').pop()!.toUpperCase()} vs ${p2.name.split(' ').pop()!.toUpperCase()}`, `${this.cfg.rounds} ROUNDS`, p2.color);
    this.pushHud(true);
    onProgress(1);
  }

  private makeController(i: 0 | 1, f: FighterSim): Controller {
    const kind = this.cfg.inputs[i];
    // the webcam recogniser detects combos itself; keyboard / gamepad punches go through a tracker here
    const sink = fightSink(this.fight, f, kind !== 'webcam');
    if (kind === 'webcam') {
      const c = new PoseController(i, f, sink);
      c.mirror = this.settings.mirrorAvatar;
      return c;
    }
    if (kind === 'gamepad') return new GamepadController(i === 0 ? 0 : this.cfg.inputs[0] === 'gamepad' ? 1 : 0, f, sink);
    return new KeyboardController(i === 0 ? KEYS_P1 : KEYS_P2, f, sink);
  }

  /** Begin the broadcast: tale of the tape, then round 1. */
  start() {
    audio.startCrowd(this.cfg.mode === 'sparring' ? 0.12 : 0.55);
    audio.voice('prepare_yourself');
    useHud.getState().set({ phase: 'intro' });
    this.director.cut('crane');
    this.at(6.5, () => this.fight.startRound());
  }

  skipIntro() {
    if (this.fight.phase !== 'intro') return;
    this.timeline = [];
    this.fight.startRound();
  }

  private at(delay: number, fn: () => void) {
    this.timeline.push({ at: this.clock + delay, fn });
  }

  private banner(text: string, sub?: string, color?: string) {
    useHud.getState().set({ banner: { id: ++this.bannerId, text, sub, color } });
  }
  private callout(text: string, player: 0 | 1, color: string) {
    useHud.getState().set({ callout: { id: ++this.calloutId, text, player, color } });
  }

  private onEvent(e: FightEvent) {
    const F = this.fight;
    const hud = useHud.getState();
    switch (e.type) {
      case 'roundStart': {
        this.director.cut(this.versus || this.settings.cameraStyle === 'broadcast' ? 'broadcast' : 'behind');
        this.banner(e.final && this.cfg.rounds > 1 ? 'FINAL ROUND' : `ROUND ${e.round}`, `${this.profiles[0].name.toUpperCase()}  vs  ${this.profiles[1].name.toUpperCase()}`);
        audio.announceRound(e.round, e.final && this.cfg.rounds > 1);
        this.arena.setScreen(`ROUND ${e.round}`, `OF ${this.cfg.rounds}`, '#f6c544');
        this.at(1.6, () => audio.bell(1));
        this.at(2.3, () => {
          audio.voice('fight');
          this.banner('FIGHT!', undefined, '#e8323c');
          this.arena.excite(0.5);
        });
        hud.set({ scorecard: null, tip: '' });
        break;
      }
      case 'punch': {
        if (!e.feint) audio.whoosh(0.25);
        break;
      }
      case 'impact': {
        const pos = e.pos;
        const att = F.f[e.attacker];
        const def = F.opp(att);
        if (e.result === 'hit') {
          audio.punchHit(Math.min(1, e.damage / 10), pos, e.body);
          const dir = def.anim.boxer.root.position.clone().sub(att.anim.boxer.root.position).setY(0.2).normalize();
          this.fx.sweat(pos, dir, Math.min(1, e.damage / 12));
          this.fx.flash(pos, Math.min(1, e.damage / 12), e.counter ? '#ffd36b' : '#ffffff');
          this.arena.ring.impact(pos, 0.2 + e.damage * 0.02);
          this.arena.excite(e.damage / 30);
          const big = e.damage > 8 || e.counter;
          const receiverIsViewer = def.index === this.director.playerIndex && this.director.shot === 'behind';
          this.director.shake((receiverIsViewer ? 0.55 : 0.2) * Math.min(1.5, e.damage / 10));
          if (big) this.director.punch(4);
          if (e.counter) this.callout('COUNTER!', att.index, '#f6c544');
          else if (e.damage > 8.5) this.callout(e.kind === 'uppercut' ? 'BIG UPPERCUT!' : 'POWER SHOT!', att.index, '#e8323c');
          else if (e.body) this.callout('BODY SHOT', att.index, '#ff8a3d');
        } else if (e.result === 'blocked') {
          audio.block(e.power, pos);
          this.director.shake(0.08);
          if (def.human) this.callout('BLOCKED', def.index, '#ffd23f');
        } else {
          audio.whoosh(0.8);
          if (def.human || this.versus) this.callout(def.duck ? 'DUCKED!' : 'SLIPPED!', def.index, '#36e07a');
          if (def.human && !this.versus) F.hitstop(0, 0.55, 0.35); // brief slow-mo counter window
        }
        void PUNCH_LABEL;
        break;
      }
      case 'combo': {
        useHud.getState().set({ combo: { id: ++this.comboId, name: e.name, player: e.fighter } });
        audio.voice('combo');
        this.arena.excite(0.4);
        break;
      }
      case 'guardBreak':
        this.callout('GUARD BROKEN!', e.fighter, '#ff5a36');
        audio.thud();
        break;
      case 'clinch':
        this.callout('CLINCH', 0, '#9fb4ff');
        break;
      case 'break':
        audio.speak('Break!', { pitch: 0.6, rate: 1.2, force: true });
        this.banner('BREAK!', 'Referee separates the fighters', '#9fb4ff');
        break;
      case 'stance': {
        const f = F.f[e.fighter];
        this.callout(f.anim.stance === 1 ? 'ORTHODOX' : 'SOUTHPAW', e.fighter, '#c9b2ff');
        break;
      }
      case 'knockdown': {
        this.director.focus = e.fighter;
        this.director.cut('knockdown');
        this.director.shake(0.9);
        this.boxers[e.fighter].setOpacity(1);
        audio.thud();
        this.at(0.5, () => this.arena.ring.shake(0.6));
        this.arena.excite(1);
        audio.cheer(1.2);
        this.banner('DOWN!', F.f[e.fighter].profile.name.toUpperCase(), '#e8323c');
        hud.set({ downPlayer: e.fighter, count: 0, getUp: 0 });
        this.arena.setScreen('KNOCKDOWN!', F.f[e.fighter].profile.name.toUpperCase(), '#e8323c');
        break;
      }
      case 'count':
        audio.count(e.n);
        hud.set({ count: e.n });
        break;
      case 'getUp':
        hud.set({ count: null, downPlayer: null });
        audio.speak('Box!', { pitch: 0.6, force: true });
        this.director.cut(this.versus || this.settings.cameraStyle === 'broadcast' ? 'broadcast' : 'behind');
        this.banner('BACK UP!', 'The fight continues', '#36e07a');
        break;
      case 'roundEnd': {
        audio.bell(3);
        this.director.cut('crane');
        this.boxers.forEach((b) => b.setOpacity(1));
        hud.set({ scorecard: { round: e.round, cards: e.cards } });
        const tip = this.cornerTip();
        hud.set({ tip });
        this.at(1.8, () => audio.speak(tip, { coach: true, pitch: 0.9, force: true }));
        this.arena.setScreen(`END OF ROUND ${e.round}`, 'SCORECARDS', '#9fb4ff');
        this.at(7, () => F.nextRoundOrDecision());
        break;
      }
      case 'result':
        this.onResult(e.result);
        break;
      case 'hitstop':
        break;
      case 'warning':
        break;
    }
  }

  private cornerTip(): string {
    const me = this.fight.f[0];
    const opp = this.fight.f[1];
    const r = me.round;
    const defPct = r.incoming ? r.defended / r.incoming : 1;
    if (opp.round.landed > r.landed + 4) return 'Hands up! Keep your chin tucked and move your head.';
    if (defPct < 0.25) return 'Slip the jab and come back with the cross!';
    if (me.stats.jabsThrown < 4 * this.fight.round) return 'Work the jab! Set everything up behind it.';
    if (me.stamina < 35) return 'Breathe. Pick your shots, you are throwing too wild.';
    if (r.combos === 0) return 'Put punches together. One-two, then the hook!';
    return 'Good round, champ. Keep the pressure on!';
  }

  private onResult(r: MatchResult) {
    this.ended = true;
    const w = r.winner;
    if (w !== -1) {
      this.director.focus = w;
      this.at(r.method === 'KO' || r.method === 'TKO' ? 2.5 : 0.5, () => {
        this.director.cut('winner');
        this.boxers[w].setOpacity(1);
        this.boxers[w].playClip('Dance_Loop', true);
        this.anims[w].down = 0.85;
      });
    }
    const human = w === 0 || (this.versus && w === 1);
    audio.bell(5);
    if (r.method === 'KO' || r.method === 'TKO') this.banner(r.method === 'KO' ? 'K.O.!' : 'T.K.O.!', r.methodText, '#e8323c');
    else this.banner(r.methodText, w === -1 ? 'IT IS A DRAW' : `WINNER: ${r.names[w].toUpperCase()}`, '#f6c544');
    this.at(2.2, () => {
      if (w === -1) audio.voice('tie');
      else if (this.versus) audio.voice(w === 0 ? 'player_1' : 'player_2');
      else audio.voice(human ? 'you_win' : 'you_lose');
      if (this.versus && w !== -1) setTimeout(() => audio.voice('winner'), 700);
    });
    this.arena.excite(1);
    audio.cheer(1.3);
    this.arena.setScreen(w === -1 ? 'DRAW' : r.names[w].split(' ').pop()!.toUpperCase(), r.methodText, '#f6c544');
    // career bookkeeping
    const app = useApp.getState();
    if (this.cfg.mode === 'career' || this.cfg.mode === 'exhibition') {
      const rec = { ...app.profile.record };
      if (w === 0) rec.w++;
      else if (w === 1) rec.l++;
      else rec.d++;
      if (w === 0 && (r.method === 'KO' || r.method === 'TKO')) rec.ko++;
      const beaten = [...app.profile.careerBeaten];
      if (this.cfg.mode === 'career' && w === 0 && !beaten.includes(this.cfg.p2)) beaten.push(this.cfg.p2);
      app.setProfile({ record: rec, careerBeaten: beaten });
    }
    app.setResult(r);
    this.at(8, () => app.go('results'));
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    if (!this.fight) return;
    this.clock += dt;
    const due = this.timeline.filter((x) => x.at <= this.clock);
    if (due.length) {
      this.timeline = this.timeline.filter((x) => x.at > this.clock);
      due.forEach((x) => x.fn());
    }
    for (const c of this.controllers) c.update(dt);
    this.ai?.update();
    this.fight.update(dt);
    const sdt = dt * this.fight.timeScale;
    // place fighters
    const tmp = new THREE.Vector3();
    for (const i of [0, 1] as const) {
      const yaw = this.fight.placement(i, tmp);
      const root = this.boxers[i].root;
      root.position.lerp(tmp, 1 - Math.exp(-dt * 10));
      root.rotation.y = yaw;
    }
    // opponents' heads in each fighter's local space (punch targets + look-at)
    const heads = this.boxers.map((b) => b.headWorld(new THREE.Vector3()));
    for (const i of [0, 1] as const) {
      const other = heads[1 - i];
      this.anims[i].opponentHead.copy(this.boxers[i].root.worldToLocal(other.clone()));
      this.anims[i].moveSpeed = this.fight.phase === 'fighting' ? 0.5 : 0;
      this.anims[i].update(sdt);
      this.boxers[i].update(sdt);
      this.boxers[i].setSweat(Math.min(1, (this.fight.round - 1) * 0.3 + (100 - this.fight.f[i].stamina) / 160));
    }
    // ghost the player's own fighter in the over-the-shoulder view
    if (this.director.shot === 'behind') this.boxers[this.director.playerIndex].setOpacity(0.36);
    // footsteps
    this.stepT -= dt;
    if (this.fight.phase === 'fighting' && this.stepT <= 0) {
      audio.step();
      this.stepT = 0.28 + Math.random() * 0.25;
    }
    this.arena.update(sdt);
    this.fx.update(sdt);
    // camera
    this.director.a.copy(this.boxers[0].root.position);
    this.director.b.copy(this.boxers[1].root.position);
    this.director.headA.copy(heads[0]);
    this.director.headB.copy(heads[1]);
    this.director.update(camera, dt);
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    audio.listener(camera.position, fwd);
    // knock-down HUD progress
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 1 / 15;
      this.pushHud(false);
    }
  }

  private pushHud(init: boolean) {
    const F = this.fight;
    const hud = useHud.getState();
    const t = F.time;
    const fighters = F.f.map((f): HudFighter => ({
      name: f.profile.name,
      nickname: f.profile.nickname,
      color: f.profile.color,
      health: f.health,
      stamina: f.stamina,
      guard: f.guard,
      momentum: Math.max(0, f.momentumUntil - t),
      counter: t < f.counterUntil,
      knockdowns: f.knockdowns,
      stance: f.anim.stance,
      points: this.cfg.mode === 'sparring' ? f.sparPoints : null,
    })) as [HudFighter, HudFighter];
    hud.set({
      round: F.round,
      rounds: this.cfg.rounds,
      clock: Math.max(0, F.clock),
      phase: F.phase,
      fighters,
      getUp: F.getUp,
      ...(init ? { banner: null, combo: null, callout: null, count: null, downPlayer: null, scorecard: null, tip: '' } : {}),
    });
  }

  get finished() {
    return this.ended;
  }

  dispose(scene: THREE.Scene) {
    this.off?.();
    this.controllers.forEach((c) => c.dispose());
    this.ai?.dispose();
    audio.stopCrowd();
    scene.remove(this.arena.group, this.fx.group);
    this.boxers?.forEach((b) => scene.remove(b.root));
  }
}
