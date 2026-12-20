import * as THREE from 'three';
import type { Creature, Zone } from '@/types/creature';
import { RARITY_WEIGHTS } from '@/types/creature';
import { getAvailableCreatures } from '@/lib/creatures';
import {
  CREATURE_COOLDOWN_MS,
  SPAWN_INTERVAL_MAX_MS,
  SPAWN_INTERVAL_MIN_MS,
  UNCOLLECTED_WEIGHT_BONUS,
} from '@/lib/constants';
import { sizeToMeters } from '@/lib/models3d';

// useCreatureSpawn(2D, React 상태+x/y%)은 수정하지 않고, 같은 규칙(존×바다×계절 필터,
// 희귀도 가중치, 미수집 보너스, 쿨다운, 동시 중복 금지)을 3D용으로 재사용하는 어댑터.
// 필터·상수는 기존 lib 를 그대로 import 하므로 규칙이 바뀌면 같이 바뀐다.

export const MAX_CREATURES_3D = 12;
export const MIN_SPAWN_DIST = 2;
export const CONE_HALF_ANGLE = THREE.MathUtils.degToRad(35);
export const SPOT_HALF_ANGLE = 0.45; // UnderwaterScene 탐조등 angle(0.5)보다 약간 안쪽
export const SPOT_RANGE = 30;
export const DESPAWN_DIST = 45;
export const MAX_AGE_S = 60;

export interface Spawn3D {
  key: string;
  creature: Creature;
  sizeM: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3; // m/s, 수평 이동
  phase: number;
}

const SPEED_FACTOR: Record<string, number> = {
  swim_wiggle: 1, swim_glide: 1.2, jet: 1.8, float: 0.25, pulse: 0.3, crawl: 0.12, climb: 0.1,
};

export function nextSpawnDelayS(currentCount: number): number {
  const ms = SPAWN_INTERVAL_MIN_MS + Math.random() * (SPAWN_INTERVAL_MAX_MS - SPAWN_INTERVAL_MIN_MS);
  return (currentCount < 4 ? ms / 4 : ms) / 1000; // 처음엔 빨리 채운다
}

export function pickCreature(
  all: Creature[], zone: Zone, oceanId: string, season: string,
  collected: Set<string>, onScreen: Spawn3D[], lastSpawnMs: Map<string, number>, nowMs: number,
): Creature | null {
  const onIds = new Set(onScreen.map((s) => s.creature.id));
  const cands = getAvailableCreatures(all, zone, oceanId, season)
    .filter((c) => !onIds.has(c.id) && nowMs - (lastSpawnMs.get(c.id) ?? -Infinity) >= CREATURE_COOLDOWN_MS)
    .map((c) => ({ c, w: (RARITY_WEIGHTS[zone][c.rarity] || 1) * (collected.has(c.id) ? 1 : UNCOLLECTED_WEIGHT_BONUS) }));
  let r = Math.random() * cands.reduce((a, x) => a + x.w, 0);
  for (const x of cands) if ((r -= x.w) <= 0) return x.c;
  return cands.length ? cands[cands.length - 1].c : null;
}

/** 카메라 정면 원뿔 안, 최소 2m(큰 생물은 몸길이 이상) 떨어진 곳에 배치 */
export function makeSpawn(creature: Creature, camPos: THREE.Vector3, camQuat: THREE.Quaternion, key: string): Spawn3D {
  const sizeM = sizeToMeters(creature.size_cm);
  const minD = THREE.MathUtils.clamp(sizeM * 1.2, MIN_SPAWN_DIST, SPOT_RANGE);
  const dist = minD + 2 + Math.random() * 10;
  const a = Math.sqrt(Math.random()) * CONE_HALF_ANGLE; // 원뿔 내 균일 분포
  const b = Math.random() * Math.PI * 2;
  const dir = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)).applyQuaternion(camQuat);
  const pos = camPos.clone().addScaledVector(dir, dist);
  // 시선에 수직인 수평 방향으로 가로지르며 헤엄 (+-40도 흔들림)
  const lateral = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
  if (Math.random() < 0.5) lateral.negate();
  lateral.applyAxisAngle(THREE.Object3D.DEFAULT_UP, (Math.random() - 0.5) * 1.4);
  const speed = THREE.MathUtils.clamp(sizeM * 0.8, 0.3, 4) * (SPEED_FACTOR[creature.animation_type] ?? 1);
  return { key, creature, sizeM, pos, vel: lateral.multiplyScalar(speed), phase: Math.random() * 6.28 };
}
