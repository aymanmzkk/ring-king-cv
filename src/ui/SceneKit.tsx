import { useThree } from '@react-three/fiber';
import { Bloom, ChromaticAberration, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Shared renderer setup: tone mapping, soft shadows, a procedural (offline) PBR environment and fog. */
export function SceneSetup({ background = '#05060a', fog = [14, 42] as [number, number], envIntensity = 0.35 }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 0.95;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = envIntensity;
    scene.background = new THREE.Color(background);
    scene.fog = new THREE.Fog(background, fog[0], fog[1]);
    return () => {
      env.dispose();
      pmrem.dispose();
      scene.environment = null;
      scene.fog = null;
    };
  }, [gl, scene, background, fog, envIntensity]);
  return null;
}

/** Bloom on lights/flashes, vignette, and a chromatic-aberration pulse driven by `pulse.value`. */
export function PostFX({ pulse, quality }: { pulse: { value: number }; quality: 'high' | 'medium' }) {
  const offset = useMemo(() => new THREE.Vector2(0.0004, 0.0004), []);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = 0.0004 + pulse.value * 0.006;
      offset.set(v, v * 0.6);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [offset, pulse]);
  return (
    <EffectComposer multisampling={quality === 'high' ? 4 : 0}>
      <Bloom mipmapBlur intensity={0.7} luminanceThreshold={0.92} luminanceSmoothing={0.2} />
      <ChromaticAberration offset={offset} radialModulation={false} modulationOffset={0} />
      <Vignette offset={0.28} darkness={0.72} />
    </EffectComposer>
  );
}
