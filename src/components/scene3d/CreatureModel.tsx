'use client';

import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getModelEntry, isGrounded, normalizeModel } from '@/lib/models3d';
import PhotoBillboard from './PhotoBillboard';
import { DESPAWN_DIST, MAX_AGE_S, SPOT_HALF_ANGLE, SPOT_RANGE, type Spawn3D } from './spawn3d';

/** 사진도 없을 때의 최종 자리표시자: 길이 sizeM 의 물고기 모양 (+Z 가 정면) */
function PlaceholderFish({ sizeM, id }: { sizeM: number; id: string }) {
  const color = useMemo(() => {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return new THREE.Color().setHSL(h / 360, 0.65, 0.55);
  }, [id]);
  return (
    <group scale={sizeM}>
      <mesh scale={[0.2, 0.25, 0.5]}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshStandardMaterial color={color} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0, -0.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.15, 0.25, 4]} />
        <meshStandardMaterial color={color} />
      </mesh>
    </group>
  );
}

const extendLoader = (l: { setMeshoptDecoder: (d: unknown) => unknown }) => {
  l.setMeshoptDecoder(MeshoptDecoder);
};

function GlbBody({ url, yaw, sizeM, grounded }: { url: string; yaw: number; sizeM: number; grounded: boolean }) {
  // Draco 금지(iPad 메모리): useDraco=false, meshopt 는 three 예제 디코더 사용
  const gltf = useGLTF(url, false, true, extendLoader);
  const root = useMemo(() => {
    const r = cloneSkinned(gltf.scene);
    // TRELLIS GLB는 metallicFactor 기본값(1)이라 환경맵 없이 검게 나옴 → 비금속으로 고정
    r.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && 'metalness' in m) { m.metalness = 0; m.roughness = Math.max(m.roughness, 0.6); }
    });
    return r;
  }, [gltf.scene]);
  const { scale, offset } = useMemo(() => normalizeModel(root, sizeM, grounded), [root, sizeM, grounded]);
  const ref = useRef<THREE.Group>(null);
  const { actions, names } = useAnimations(gltf.animations, ref);
  useEffect(() => {
    const n = names.find((x) => /swim|idle|fly|walk/i.test(x)) ?? names[0];
    const a = n ? actions[n] : null;
    a?.reset().fadeIn(0.3).play();
    return () => void a?.fadeOut(0.2);
  }, [actions, names]);
  return (
    <group rotation-y={yaw}>
      <group position={offset} scale={scale} ref={ref}>
        <primitive object={root} />
      </group>
    </group>
  );
}

export class LoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

interface Props {
  spawn: Spawn3D;
  onDiscover?: (creatureId: string) => void; // 정글(자동 발견) 전용. 바다는 촬영으로 대체
  onGone: (key: string) => void;
}

const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();

/** 한 마리: 이동·유영 애니메이션 + 탐조등 발견 판정 + 이탈 시 제거 */
export default function CreatureModel({ spawn, onDiscover, onGone }: Props) {
  const g = useRef<THREE.Group>(null);
  const age = useRef(0);
  const found = useRef(false);
  const { creature, sizeM } = spawn;
  const entry = getModelEntry(creature.id);
  // 폴백 순서: GLB -> 사진 빌보드 -> 도형 자리표시자
  const placeholder = <PlaceholderFish sizeM={sizeM} id={creature.id} />;
  const noModel = creature.photo_url ? (
    <PhotoBillboard photoUrl={creature.photo_url} sizeM={sizeM} fallback={placeholder} />
  ) : (
    placeholder
  );

  useFrame(({ camera }, dt) => {
    const o = g.current;
    if (!o) return;
    dt = Math.min(dt, 0.1);
    age.current += dt;
    spawn.pos.addScaledVector(spawn.vel, dt);
    const t = age.current + spawn.phase;
    const wob = creature.animation_type === 'swim_wiggle' ? 0.5 : 0.15;
    o.position.set(spawn.pos.x, spawn.pos.y + (spawn.grounded ? 0 : Math.sin(t * 0.8) * sizeM * 0.15), spawn.pos.z);
    o.rotation.set(0, Math.atan2(spawn.vel.x, spawn.vel.z) + Math.sin(t * 3) * wob * 0.15, Math.sin(t * 1.5) * 0.05);

    _to.copy(o.position).sub(camera.position);
    const d = _to.length();
    if (d > DESPAWN_DIST || age.current > MAX_AGE_S) return onGone(spawn.key);
    o.visible = d < DESPAWN_DIST - 5; // 가시거리 컬링 (프러스텀 컬링은 three 기본)
    if (onDiscover && !found.current && d - sizeM / 2 < SPOT_RANGE) {
      camera.getWorldDirection(_fwd);
      if (_fwd.angleTo(_to.divideScalar(d || 1)) < SPOT_HALF_ANGLE) {
        found.current = true;
        onDiscover(creature.id);
      }
    }
  });

  return (
    <group ref={g}>
      {entry ? (
        <LoadBoundary fallback={noModel}>
          <Suspense fallback={noModel}>
            <GlbBody url={entry.url} yaw={entry.yaw} sizeM={sizeM} grounded={isGrounded(creature.animation_type)} />
          </Suspense>
        </LoadBoundary>
      ) : (
        noModel
      )}
    </group>
  );
}
