'use client';

import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { ZONES, type Zone } from '@/types/creature';
import { allCreatures } from '@/data/creatures';
import CreatureField from './CreatureField';

const MAX_DEPTH = ZONES[ZONES.length - 1].depth_max;

/** 수심(m)에 따른 물 색: 존 배경색 사이를 보간 */
function waterColor(depth: number): THREE.Color {
  const i = Math.max(0, ZONES.findIndex((z) => depth <= z.depth_max));
  const z = ZONES[i === -1 ? ZONES.length - 1 : i];
  const t = THREE.MathUtils.clamp((depth - z.depth_min) / (z.depth_max - z.depth_min), 0, 1);
  return new THREE.Color(z.bg_color_start).lerp(new THREE.Color(z.bg_color_end), t);
}

function MarineSnow({ count = 800 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const a = new Float32Array(count * 3);
    let s = 12345; // 순수성 위해 시드 고정 난수
    for (let i = 0; i < a.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      a[i] = (s / 4294967296 - 0.5) * 40;
    }
    return a;
  }, [count]);
  useFrame((_, dt) => {
    const p = ref.current?.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!p) return;
    for (let i = 0; i < count; i++) {
      let y = p.getY(i) + dt * 0.15; // 잠수함이 내려가니 입자는 위로 흐름
      if (y > 20) y = -20;
      p.setY(i, y);
    }
    p.needsUpdate = true;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.06} color="#cfe8ff" transparent opacity={0.6} depthWrite={false} />
    </points>
  );
}

function Rig({ depth }: { depth: number }) {
  const light = useRef<THREE.SpotLight>(null);
  useFrame(({ scene: s, camera }) => {
    const c = waterColor(depth);
    s.background = c;
    (s.fog as THREE.FogExp2).color.copy(c);
    (s.fog as THREE.FogExp2).density = 0.03 + (depth / MAX_DEPTH) * 0.08;
    if (light.current) {
      light.current.position.copy(camera.position);
      light.current.target.position.set(0, 0, -10).applyQuaternion(camera.quaternion).add(camera.position);
      light.current.target.updateMatrixWorld();
    }
  });
  return (
    <>
      <fogExp2 attach="fog" args={['#0EA5E9', 0.03]} />
      <ambientLight intensity={Math.max(0.05, 1 - depth / 1000)} />
      <spotLight ref={light} angle={0.5} penumbra={0.6} intensity={60} distance={30} color="#fff6d8" />
    </>
  );
}

interface SceneProps {
  depth: number;
  zone: Zone;
  oceanId?: string;
  season?: string;
  collectedIds?: Set<string>;
  onDiscover?: (creatureId: string) => void;
}

const NO_IDS = new Set<string>();
const noop = () => {};

export default function UnderwaterScene({ depth, zone, oceanId = 'pacific', season = 'summer', collectedIds = NO_IDS, onDiscover = noop }: SceneProps) {
  return (
    <Canvas camera={{ fov: 70, position: [0, 0, 0.01] }} dpr={[1, 2]}>
      <Rig depth={depth} />
      <MarineSnow />
      <CreatureField key={zone} /* 존 변경 시 재마운트로 이전 생물 제거 (2D 훅과 동일) */ creatures={allCreatures} zone={zone} oceanId={oceanId} season={season} collectedIds={collectedIds} onDiscover={onDiscover} />
      {/* 드래그로 둘러보기. 줌·이동은 막아 어린이 조작 단순화 */}
      <OrbitControls enablePan={false} enableZoom={false} rotateSpeed={-0.4} target={[0, 0, 0]} />
    </Canvas>
  );
}
