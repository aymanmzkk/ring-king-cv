import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Boxer } from '../three/boxer/Boxer';
import { BoxerAnimator, type PunchKind } from '../three/boxer/animator';
import { Ring } from '../three/Ring';
import { OPPONENTS, PLAYER_LOOKS } from '../game/roster';

function Scene() {
  const ring = useMemo(() => new Ring(), []);
  const [fighters, setFighters] = useState<BoxerAnimator[]>([]);
  useEffect(() => {
    let alive = true;
    Promise.all([Boxer.create(PLAYER_LOOKS[0].look), Boxer.create(OPPONENTS[2].look)]).then(([a, b]) => {
      if (!alive) return;
      a.root.position.set(0, 0, 0.55);
      a.root.rotation.y = Math.PI;
      b.root.position.set(0, 0, -0.55);
      const aa = new BoxerAnimator(a);
      const bb = new BoxerAnimator(b);
      (window as any).lab = { a: aa, b: bb };
      setFighters([aa, bb]);
    });
    return () => {
      alive = false;
    };
  }, []);
  const { camera } = useThree();
  (window as any).labCam = camera;
  useFrame((_, rdt) => {
    const dt = rdt * ((window as any).labTimeScale ?? 1);
    ring.update(dt);
    for (const f of fighters) {
      f.update(dt);
      f.boxer.update(dt);
    }
  });
  useEffect(() => {
    if (fighters.length < 2) return;
    const kinds: PunchKind[] = ['jab', 'cross', 'hook', 'uppercut'];
    let i = 0;
    if ((window as any).labNoAuto) return;
    const id = setInterval(() => {
      const f = fighters[i % 2];
      const k = kinds[Math.floor(i / 2) % 4];
      f.throwPunch(k === 'jab' ? f.lead() : k === 'cross' ? f.rear() : (i % 4 < 2 ? f.lead() : f.rear()), k, { windup: 0.25 });
      i++;
    }, 900);
    return () => clearInterval(id);
  }, [fighters]);
  return (
    <>
      <primitive object={ring.group} />
      {fighters.map((f, i) => (
        <primitive key={i} object={f.boxer.root} />
      ))}
    </>
  );
}

export default function ModelLab() {
  return (
    <div className="h-full w-full">
      <Canvas
        shadows
        camera={{ position: [2.2, 1.7, 2.4], fov: 40 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
        onCreated={({ scene }) => {
          scene.background = new THREE.Color('#0b0d14');
        }}
      >
        <hemisphereLight args={['#bcc8ff', '#2a1a10', 0.6]} />
        <directionalLight position={[3, 6, 2]} intensity={2.2} castShadow shadow-mapSize={[2048, 2048]} />
        <spotLight position={[-3, 5, -2]} intensity={40} angle={0.6} penumbra={0.6} color="#9fb4ff" />
        <Scene />
        <OrbitControls target={[0, 1.2, 0]} />
      </Canvas>
    </div>
  );
}
