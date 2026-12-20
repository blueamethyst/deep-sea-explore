'use client';

import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { ZONES } from '@/types/creature';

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

/** 임시 생물: 실제 GLB로 교체 전 자리표시자 (타원체 + 꼬리) */
function PlaceholderFish({ seed }: { seed: number }) {
  const g = useRef<THREE.Group>(null);
  const r = 4 + (seed % 5);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.25 + seed;
    if (!g.current) return;
    g.current.position.set(Math.cos(t) * r, Math.sin(t * 0.7) * 1.5 - 1, Math.sin(t) * r - 6);
    g.current.rotation.y = -t + Math.PI;
  });
  return (
    <group ref={g}>
      <mesh scale={[1.2, 0.5, 0.4]}>
        <sphereGeometry args={[0.6, 24, 16]} />
        <meshStandardMaterial color="#ff9f43" roughness={0.5} />
      </mesh>
      <mesh position={[-0.9, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <coneGeometry args={[0.3, 0.5, 4]} />
        <meshStandardMaterial color="#ee5253" />
      </mesh>
    </group>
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

export default function UnderwaterScene({ depth }: { depth: number }) {
  return (
    <Canvas camera={{ fov: 70, position: [0, 0, 0.01] }} dpr={[1, 2]}>
      <Rig depth={depth} />
      <MarineSnow />
      {[0, 1, 2, 3, 4].map((i) => (
        <PlaceholderFish key={i} seed={i * 1.7} />
      ))}
      {/* 드래그로 둘러보기. 줌·이동은 막아 어린이 조작 단순화 */}
      <OrbitControls enablePan={false} enableZoom={false} rotateSpeed={-0.4} target={[0, 0, 0]} />
    </Canvas>
  );
}
