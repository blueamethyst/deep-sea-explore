import * as THREE from 'three';
import type { Creature, Zone } from '@/types/creature';
import { RARITY_WEIGHTS } from '@/types/creature';
import { JUNGLE_RARITY_WEIGHTS, type JungleAnimal, type JungleZone } from '@/types/jungle';
import { getAvailableCreatures } from '@/lib/creatures';
import { getAvailableAnimals } from '@/lib/animals';
import {
  JUNGLE_ANIMAL_COOLDOWN_MS,
  JUNGLE_SPAWN_INTERVAL_MAX_MS,
  JUNGLE_SPAWN_INTERVAL_MIN_MS,
  JUNGLE_UNCOLLECTED_WEIGHT_BONUS,
} from '@/lib/jungle-constants';
import {
  CREATURE_COOLDOWN_MS,
  SPAWN_INTERVAL_MAX_MS,
  SPAWN_INTERVAL_MIN_MS,
  UNCOLLECTED_WEIGHT_BONUS,
} from '@/lib/constants';
import { isGrounded, sizeToMeters } from '@/lib/models3d';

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

/** 바다 생물(Creature)·정글 동물(JungleAnimal) 공통으로 3D 장면이 쓰는 최소 필드 */
export interface Subject3D {
  id: string;
  size_cm: number;
  animation_type: string;
  photo_url?: string;
}

/** 후보 선택 함수: 화면에 이미 있는 개체·최근 등장 시각을 받아 다음 개체를 고른다 */
export type Picker = (onScreen: Spawn3D[], lastSpawnMs: Map<string, number>, nowMs: number) => Subject3D | null;

export interface Spawn3D {
  key: string;
  creature: Subject3D;
  grounded: boolean;
  sizeM: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3; // m/s, 수평 이동
  phase: number;
}

const SPEED_FACTOR: Record<string, number> = {
  swim_wiggle: 1, swim_glide: 1.2, jet: 1.8, float: 0.25, pulse: 0.3, crawl: 0.12, climb: 0.1,
  walk: 0.35, hop: 0.45, fly: 1.6, swing: 0.5,
};

export function nextSpawnDelayS(currentCount: number, minMs = SPAWN_INTERVAL_MIN_MS, maxMs = SPAWN_INTERVAL_MAX_MS): number {
  const ms = minMs + Math.random() * (maxMs - minMs);
  return (currentCount < 4 ? ms / 4 : ms) / 1000; // 처음엔 빨리 채운다
}

/** 규칙 공통부: 쿨다운·중복 금지 후 희귀도 가중치 × 미수집 보너스 추첨 */
function weighted<T extends Subject3D & { rarity: string }>(
  cands: T[], weightOf: (c: T) => number, collected: Set<string>, bonus: number,
  onScreen: Spawn3D[], last: Map<string, number>, now: number, cooldownMs: number,
): T | null {
  const on = new Set(onScreen.map((x) => x.creature.id));
  const w = cands
    .filter((c) => !on.has(c.id) && now - (last.get(c.id) ?? -Infinity) >= cooldownMs)
    .map((c) => ({ c, w: weightOf(c) * (collected.has(c.id) ? 1 : bonus) }));
  let r = Math.random() * w.reduce((t, x) => t + x.w, 0);
  for (const x of w) if ((r -= x.w) <= 0) return x.c;
  return w.length ? w[w.length - 1].c : null;
}

export const oceanPicker = (all: Creature[], zone: Zone, oceanId: string, season: string, collected: Set<string>): Picker =>
  (on, last, now) => weighted(getAvailableCreatures(all, zone, oceanId, season), (c) => RARITY_WEIGHTS[zone][c.rarity] || 1,
    collected, UNCOLLECTED_WEIGHT_BONUS, on, last, now, CREATURE_COOLDOWN_MS);

export const junglePicker = (all: JungleAnimal[], zone: JungleZone, collected: Set<string>): Picker =>
  (on, last, now) => weighted(getAvailableAnimals(all, zone), (a) => JUNGLE_RARITY_WEIGHTS[zone][a.rarity] || 1,
    collected, JUNGLE_UNCOLLECTED_WEIGHT_BONUS, on, last, now, JUNGLE_ANIMAL_COOLDOWN_MS);

export const JUNGLE_SPAWN_MS = [JUNGLE_SPAWN_INTERVAL_MIN_MS, JUNGLE_SPAWN_INTERVAL_MAX_MS] as const;

/** 카메라 정면 원뿔 안, 최소 2m(큰 생물은 몸길이 이상) 떨어진 곳에 배치 */
export function makeSpawn(creature: Subject3D, camPos: THREE.Vector3, camQuat: THREE.Quaternion, key: string, groundY?: number): Spawn3D {
  const sizeM = sizeToMeters(creature.size_cm);
  const minD = THREE.MathUtils.clamp(sizeM * 1.2, MIN_SPAWN_DIST, SPOT_RANGE);
  // 작은 생물일수록 가까이(몸길이의 약 6배), 큰 생물은 멀리 배치해 무슨 생물인지 알아볼 수 있게 한다
  const dist = Math.max(minD + 1, THREE.MathUtils.clamp(sizeM * 6, 3, 14) * (0.8 + Math.random() * 0.4));
  const a = Math.sqrt(Math.random()) * CONE_HALF_ANGLE; // 원뿔 내 균일 분포
  const b = Math.random() * Math.PI * 2;
  const dir = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)).applyQuaternion(camQuat);
  const pos = camPos.clone().addScaledVector(dir, dist);
  const grounded = groundY !== undefined && isGrounded(creature.animation_type);
  if (grounded) pos.y = groundY; // 지상 동물은 바닥에 붙인다
  // 시선에 수직인 수평 방향으로 가로지르며 헤엄 (+-40도 흔들림)
  const lateral = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
  if (Math.random() < 0.5) lateral.negate();
  lateral.applyAxisAngle(THREE.Object3D.DEFAULT_UP, (Math.random() - 0.5) * 1.4);
  const speed = THREE.MathUtils.clamp(sizeM * 0.8, 0.3, 4) * (SPEED_FACTOR[creature.animation_type] ?? 1);
  return { key, creature, grounded, sizeM, pos, vel: lateral.multiplyScalar(speed), phase: Math.random() * 6.28 };
}

/** 소형 어류는 같은 종 3~8마리 무리. 위치·속도는 조금씩 다르고 위상차를 둬 미세하게 엇갈려 헤엄친다 */
export function makeSchool(
  creature: Subject3D, camPos: THREE.Vector3, camQuat: THREE.Quaternion, key: string, groundY: number | undefined,
  min: number, max: number, maxSizeCm: number,
): Spawn3D[] {
  const lead = makeSpawn(creature, camPos, camQuat, key, groundY);
  const swims = creature.animation_type === 'swim_wiggle' || creature.animation_type === 'swim_glide';
  if (!swims || creature.size_cm > maxSizeCm || lead.grounded) return [lead];
  const n = min + Math.floor(Math.random() * (max - min + 1));
  const out = [lead];
  const r = Math.max(0.6, lead.sizeM * 4);
  for (let i = 1; i < n; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.7, Math.random() - 0.5).multiplyScalar(2 * r);
    out.push({ ...lead, key: `${key}_${i}`, pos: lead.pos.clone().add(off), vel: lead.vel.clone().multiplyScalar(0.92 + Math.random() * 0.16), phase: Math.random() * 6.28 });
  }
  return out;
}
