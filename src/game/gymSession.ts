import * as THREE from 'three';
import { audio } from '../audio/AudioEngine';
import { Gym, type StationId } from '../three/Gym';
import { Boxer } from '../three/boxer/Boxer';
import { BoxerAnimator } from '../three/boxer/animator';
import { HitFX } from '../three/HitFX';
import { poseEngine } from '../pose/PoseEngine';
import { useApp, type DrillId, type InputKind, type Settings } from '../state/store';
import { GamepadController, KeyboardController, KEYS_P1, PoseController, type ActionSink, type Controller } from './controllers';
import { JumpRopeDrill, makeDrill, ShadowDrill, useDrillHud, type Drill } from './drills';
import { fighterById, type FighterLook } from './roster';

const COACH: FighterLook = {
  body: 'male',
  skin: '#a8714c',
  trunks: '#222',
  trim: '#fff',
  label: '',
  gloves: '#c81d32',
  gloveTrim: '#fff',
  boots: '#111',
  bootTrim: '#fff',
  hair: 'beard',
  hairColor: '#d8d8d8',
  height: 0.97,
};

/** Runs one training drill at its gym station: avatar, controller, drill logic, camera and HUD. */
export class GymSession {
  readonly gym: Gym;
  readonly fx = new HitFX();
  drill!: Drill;
  player!: { boxer: Boxer; anim: BoxerAnimator };
  coach: { boxer: Boxer; anim: BoxerAnimator } | null = null;
  controller!: Controller;
  phase: 'intro' | 'countdown' | 'running' | 'finished' = 'intro';
  private countT = 0;
  private trauma = 0;
  private t = 0;
  private hudT = 0;
  readonly station: StationId;
  readonly input: InputKind;

  constructor(
    readonly drillId: DrillId,
    readonly settings: Settings,
  ) {
    this.gym = new Gym({ quality: settings.quality, mirror: drillId === 'shadow' });
    this.station = drillId === 'sparring' ? 'ring' : (drillId as StationId);
    this.input = settings.p1Input;
  }

  async load(scene: THREE.Scene, onProgress: (p: number) => void) {
    scene.add(this.gym.group, this.fx.group);
    onProgress(0.2);
    const look = fighterById(useApp.getState().profile.look).look;
    const boxer = await Boxer.create(look);
    onProgress(0.6);
    const anim = new BoxerAnimator(boxer);
    const st = this.gym.stations[this.station];
    boxer.root.position.copy(st.player);
    boxer.root.rotation.y = st.yaw;
    scene.add(boxer.root);
    this.player = { boxer, anim };
    if (this.input === 'webcam') {
      const rec = poseEngine.players[0].recognizer;
      if (rec.calib) anim.stance = rec.state.stance;
    } else if (this.settings.stance[0] === 'southpaw') anim.stance = -1;
    if (this.drillId === 'mitts') {
      const cb = await Boxer.create(COACH, { civilian: { shirt: '#1b1b22', pants: '#2b2b30', shoes: '#e9e9e9' }, handgear: 'mitts' });
      cb.root.position.set(st.player.x, 0, st.player.z - 1.05);
      cb.root.rotation.y = 0;
      scene.add(cb.root);
      this.coach = { boxer: cb, anim: new BoxerAnimator(cb) };
    }
    this.drill = makeDrill(this.drillId, {
      gym: this.gym,
      player: this.player,
      coach: this.coach,
      fx: this.fx,
      input: this.input,
      shake: (a) => (this.trauma = Math.min(1, this.trauma + a)),
    });
    if (this.drill instanceof JumpRopeDrill) scene.add(this.drill.rope);
    if (this.drill instanceof ShadowDrill) scene.add(this.drill.skeleton);
    const sink: ActionSink = {
      punch: (hand, kind, power) => {
        if (this.phase !== 'running' || anim.isPunching(hand)) return;
        const tImpact = anim.throwPunch(hand, kind, { speed: 1.05 });
        this.drill.onPunch(hand, kind, power, tImpact);
        if (this.input !== 'webcam') this.drill.trackCombo(hand, kind);
      },
      combo: (name) => this.phase === 'running' && this.drill.onCombo(name),
      slip: (dir) => this.drill.onDefense('slip', dir),
      duck: () => this.drill.onDefense('duck', 0),
      weave: (dir) => {
        anim.weave = dir;
        this.drill.onDefense('weave', dir);
      },
      stance: (s) => (anim.stance = s),
    };
    const me = { anim };
    if (this.input === 'webcam') {
      const c = new PoseController(0, me, sink);
      // the jump rope / mitts drills drive the hands themselves
      c.mirror = this.settings.mirrorAvatar && this.drillId !== 'jumpRope';
      this.controller = c;
    } else if (this.input === 'gamepad') this.controller = new GamepadController(0, me, sink);
    else this.controller = new KeyboardController(KEYS_P1, me, sink);
    const info = this.drill.info;
    useDrillHud.getState().set({
      title: info.title,
      time: 0,
      duration: this.drill.duration,
      score: 0,
      prompt: null,
      lines: [],
      beat: 0,
      streak: 0,
      big: '',
      tip: '',
      countdown: null,
      finished: null,
    });
    onProgress(1);
  }

  begin() {
    if (this.phase !== 'intro') return;
    this.phase = 'countdown';
    this.countT = 3.2;
    audio.unlock();
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    if (!this.drill) return;
    this.t += dt;
    const { boxer, anim } = this.player;
    const hud = useDrillHud.getState();
    if (this.phase === 'countdown') {
      const before = Math.ceil(this.countT);
      this.countT -= dt;
      const after = Math.ceil(this.countT);
      if (after !== before && after > 0) {
        hud.set({ countdown: after });
        audio.click(false);
      }
      if (this.countT <= 0) {
        hud.set({ countdown: null });
        this.phase = 'running';
        this.drill.start();
        audio.bell(1);
        audio.voice('vm_go');
      }
    }
    this.controller.update(dt);
    if (this.drill.id !== 'jumpRope') boxer.root.position.y = this.gym.stations[this.station].player.y;
    // punch target in the fighter's own space
    anim.opponentHead.copy(boxer.root.worldToLocal(this.drill.target()));
    anim.moveSpeed = this.drill.id === 'jumpRope' ? 0 : 0.3;
    this.drill.update(dt);
    anim.update(dt);
    boxer.update(dt);
    if (this.coach) {
      this.coach.anim.opponentHead.copy(this.coach.boxer.root.worldToLocal(boxer.headWorld()));
      this.coach.anim.update(dt);
      this.coach.boxer.update(dt);
    }
    this.gym.update(dt);
    this.fx.update(dt);
    if (this.phase === 'running' && this.drill.done) this.finish();
    // camera: station framing with a gentle handheld drift + shake
    const st = this.gym.stations[this.station];
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    const s = this.trauma * this.trauma;
    const n = (k: number) => Math.sin(this.t * (31 + k * 7) + k) * s * 0.05;
    camera.position.set(st.cam.x + Math.sin(this.t * 0.3) * 0.08 + n(1), st.cam.y + Math.sin(this.t * 0.23) * 0.04 + n(2), st.cam.z + n(3));
    camera.lookAt(st.camLook);
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    audio.listener(camera.position, fwd);
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 1 / 12;
      hud.set({
        time: this.drill.time,
        score: Math.round(this.drill.score),
        lines: this.drill.id === 'shadow' ? hud.lines : this.drill.stats(),
      });
    }
  }

  private finish() {
    this.phase = 'finished';
    this.drill.running = false;
    audio.bell(3);
    const app = useApp.getState();
    const score = Math.round(this.drill.score);
    const best = app.profile.highScores[this.drillId] ?? 0;
    const medal = this.drill.medal();
    let extra: string | undefined;
    if (this.drill instanceof JumpRopeDrill) {
      const gain = this.drill.staminaReward();
      const bonus = Math.min(0.2, app.profile.staminaBonus + gain);
      app.setProfile({ staminaBonus: bonus });
      extra = `Conditioning: +${(gain * 100).toFixed(1)}% stamina (total +${(bonus * 100).toFixed(1)}%)`;
    }
    app.recordDrill(this.drillId, score, medal);
    if (score > best) setTimeout(() => audio.voice('vm_new_highscore'), 900);
    else if (medal) setTimeout(() => audio.voice('vm_congratulations'), 900);
    useDrillHud.getState().set({ finished: { score, medal, best: Math.max(best, score), newBest: score > best, extra }, lines: this.drill.stats() });
  }

  dispose(scene: THREE.Scene) {
    this.controller?.dispose();
    this.drill?.dispose();
    scene.remove(this.gym.group, this.fx.group);
    if (this.player) scene.remove(this.player.boxer.root);
    if (this.coach) scene.remove(this.coach.boxer.root);
    if (this.drill instanceof JumpRopeDrill) scene.remove(this.drill.rope);
    if (this.drill instanceof ShadowDrill) scene.remove(this.drill.skeleton);
  }
}
