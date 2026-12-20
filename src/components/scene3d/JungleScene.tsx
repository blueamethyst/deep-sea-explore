'use client';

import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { JUNGLE_ZONES, type JungleZone } from '@/types/jungle';
import { allAnimals } from '@/data/animals';
import CreatureField from './CreatureField';
import Particles from './Particles';
import { JUNGLE_SPAWN_MS, junglePicker } from './spawn3d';

const MAX_KM = JUNGLE_ZONES[JUNGLE_ZONES.length - 1].distance_max;
const EYE_H = 1.6; // 눈높이(바닥 위)
const CLIMB_M = 30; // 전체 진행 동안 올라가는 높이(m)

/** 진행 거리(km)에 따른 하늘색: 존 배경색 사이를 보간 */
function skyColor(km: number): THREE.Color {
  const z = JUNGLE_ZONES.find((x) => km <= x.distance_max) ?? JUNGLE_ZONES[JUNGLE_ZONES.length - 1];
  const t = THREE.MathUtils.clamp((km - z.distance_min) / (z.distance_max - z.distance_min), 0, 1);
  return new THREE.Color(z.bg_color_start).lerp(new THREE.Color(z.bg_color_end), t);
}

/** 초록 안개 + 햇살(방향광) + 올라갈수록 바닥이 아래로 멀어지는 진행 */
function Rig({ km, groundYRef }: { km: number; groundYRef: React.RefObject<number> }) {
  const floor = useRef<THREE.Mesh>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const zone = JUNGLE_ZONES.find((x) => km <= x.distance_max) ?? JUNGLE_ZONES[JUNGLE_ZONES.length - 1];
  useFrame(({ scene: s }) => {
    const c = skyColor(km);
    s.background = c;
    (s.fog as THREE.FogExp2).color.copy(c);
    (s.fog as THREE.FogExp2).density = 0.045 - (km / MAX_KM) * 0.02; // 올라갈수록 시야가 트인다
    groundYRef.current = -EYE_H - (km / MAX_KM) * CLIMB_M;
    if (floor.current) floor.current.position.y = groundYRef.current;
    if (sun.current) sun.current.intensity = THREE.MathUtils.lerp(sun.current.intensity, zone.has_sunbeams ? 3.2 : 1.2, 0.05);
  });
  return (
    <>
      <fogExp2 attach="fog" args={['#2E7D32', 0.045]} />
      <hemisphereLight args={['#dff5c8', '#2b4a1f', 1.1]} />
      <directionalLight ref={sun} position={[6, 12, 4]} color="#fff2b8" intensity={1.2} />
      <mesh ref={floor} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#2f5d27" roughness={1} />
      </mesh>
    </>
  );
}

interface SceneProps {
  km: number;
  zone: JungleZone;
  collectedIds: Set<string>;
  onDiscover: (id: string) => void;
}

export default function JungleScene({ km, zone, collectedIds, onDiscover }: SceneProps) {
  const groundYRef = useRef(-EYE_H);
  const picker = useMemo(() => junglePicker(allAnimals, zone, collectedIds), [zone, collectedIds]);
  return (
    <Canvas camera={{ fov: 70, position: [0, 0, 0.01] }} dpr={[1, 2]}>
      <Rig km={km} groundYRef={groundYRef} />
      <Particles count={300} size={0.12} color="#c8e06a" opacity={0.8} speed={-0.4} /> {/* 떨어지는 나뭇잎 */}
      <CreatureField key={zone} picker={picker} onDiscover={onDiscover} spawnMs={JUNGLE_SPAWN_MS} getGroundY={() => groundYRef.current} />
      <OrbitControls enablePan={false} enableZoom={false} rotateSpeed={-0.4} target={[0, 0, 0]} />
    </Canvas>
  );
}
