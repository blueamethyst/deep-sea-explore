'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/** 떠다니는 입자 (마린스노우·나뭇잎 공용). speed>0 이면 위로, <0 이면 아래로 흐른다 */
export default function Particles({ count = 800, size = 0.06, color = '#cfe8ff', opacity = 0.6, speed = 0.15, speedRef }: {
  count?: number; size?: number; color?: string; opacity?: number; speed?: number;
  /** 있으면 매 프레임 이 값을 속도로 사용 (잠수정 수직속도 연동) */
  speedRef?: { current: number };
}) {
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
      let y = p.getY(i) + dt * (speedRef ? speedRef.current : speed);
      if (y > 20) y = -20;
      else if (y < -20) y = 20;
      p.setY(i, y);
    }
    p.needsUpdate = true;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={size} color={color} transparent opacity={opacity} depthWrite={false} />
    </points>
  );
}
