import type { Spawn3D } from './spawn3d';

/** 장면 안의 살아 있는 생물 목록 (CreatureField 가 갱신, CaptureSystem 이 읽는다). pos 는 매 프레임 갱신되는 실제 위치 */
export interface LiveRef { current: Spawn3D[] }

/** 조준이 고정된 대상 (없으면 null) */
export interface CaptureTarget {
  key: string; // 개체 식별(스폰 키)
  id: string; // 종 id
  sizeM: number;
  dist: number;
}
export interface TargetRef { current: CaptureTarget | null }
