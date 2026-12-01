import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Arena } from '../three/Arena';
import { Boxer } from '../three/boxer/Boxer';
import { BoxerAnimator, type PunchKind } from '../three/boxer/animator';
import { fighterById } from '../game/roster';
import { SceneSetup } from './SceneKit';

/** Live 3D backdrop for the menus: two fighters sparring in the lit arena under a slow crane shot. */
function Backdrop({ a, b }: { a: string; b: string }) {
  const { gl, scene, camera } = useThree();
  const arena = useMemo(() => new Arena({ quality: 'medium' }), []);
  const state = useRef<{ anims: BoxerAnimator[]; t: number; next: number }>({ anims: [], t: 0, next: 1 });
  useEffect(() => {
    let alive = true;
    scene.add(arena.group);
    const boxers: Boxer[] = [];
    Promise.all([Boxer.create(fighterById(a).look), Boxer.create(fighterById(b).look)]).then(async ([x, y]) => {
      if (!alive) return;
      boxers.push(x, y);
      x.root.position.set(0, 0, 0.55);
      x.root.rotation.y = Math.PI;
      y.root.position.set(0, 0, -0.55);
      scene.add(x.root, y.root);
      state.current.anims = [new BoxerAnimator(x), new BoxerAnimator(y)];
      state.current.anims[1].stance = -1;
      await arena.buildCrowd(gl);
    });
    return () => {
      alive = false;
      scene.remove(arena.group);
      boxers.forEach((bx) => scene.remove(bx.root));
    };
  }, [arena, scene, gl, a, b]);
  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 1 / 20);
    const s = state.current;
    s.t += dt;
    arena.update(dt);
    const [x, y] = s.anims;
    if (x && y) {
      x.opponentHead.copy(x.boxer.root.worldToLocal(y.boxer.headWorld(new THREE.Vector3())));
      y.opponentHead.copy(y.boxer.root.worldToLocal(x.boxer.headWorld(new THREE.Vector3())));
      if (s.t > s.next) {
        s.next = s.t + 0.7 + Math.random() * 1.2;
        const f = Math.random() < 0.5 ? x : y;
        const o = f === x ? y : x;
        const kinds: PunchKind[] = ['jab', 'jab', 'cross', 'hook', 'uppercut'];
        const k = kinds[Math.floor(Math.random() * kinds.length)];
        const hand = k === 'jab' ? f.lead() : k === 'cross' ? f.rear() : Math.random() < 0.5 ? f.lead() : f.rear();
        f.throwPunch(hand, k, { windup: 0.15 });
        const r = Math.random();
        if (r < 0.35) {
          o.slipTarget = Math.random() < 0.5 ? 0.9 : -0.9;
          setTimeout(() => (o.slipTarget = 0), 420);
        } else if (r < 0.7) {
          o.block = 1;
          setTimeout(() => (o.block = 0), 500);
        } else setTimeout(() => o.hitReact(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0, 1), 0.6), 300);
      }
      for (const an of s.anims) {
        an.moveSpeed = 0.5;
        an.update(dt);
        an.boxer.update(dt);
      }
    }
    const ang = s.t * 0.07;
    camera.position.set(Math.cos(ang) * 4.2, 1.9 + Math.sin(s.t * 0.13) * 0.3, Math.sin(ang) * 4.2);
    camera.lookAt(0, 1.25, 0);
  });
  return null;
}

export default function MenuBackdrop({ a = 'p-kid', b = 'viktor' }: { a?: string; b?: string }) {
  return (
    <div className="absolute inset-0">
      <Canvas shadows dpr={[1, 1.5]} gl={{ antialias: true, powerPreference: 'high-performance' }} camera={{ fov: 42, position: [4, 2, 4] }}>
        <SceneSetup />
        <Backdrop a={a} b={b} />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-ink via-ink/70 to-ink/10" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/90 via-transparent to-ink/40" />
    </div>
  );
}
