import * as THREE from 'three';
import { createContext } from 'react';
import { SUB } from './subConfig';

/** SubRig 가 매 프레임 갱신하고, 환경·빌보드 컴포넌트가 읽는 공유 상태 */
export interface EnvState {
  depth: number; // 표시 수심(m)
  vy: number; // 월드 수직속도(m/s, 아래가 -)
  ambient: number; // 환경광 세기
  tint: THREE.Color; // 색 흡수 (빨강 -> 초록 -> 파랑 순으로 감소)
  headlightDist: number; // 헤드라이트 사거리(m)
  camY: number; // 카메라 월드 y
  lampTilt: number; // 램프를 아래로 기울인 각(rad, 해저 근처에서만 0 아님)
}

export const makeEnv = (): EnvState => ({
  depth: 0, vy: 0, ambient: 1, tint: new THREE.Color(1, 1, 1), headlightDist: SUB.HEADLIGHT_SURFACE, camY: 0, lampTilt: 0,
});

/** 빌보드 등이 수심 색조를 읽기 위한 컨텍스트 (없으면 보정 안 함: 정글 장면) */
export const EnvContext = createContext<{ current: EnvState } | null>(null);
