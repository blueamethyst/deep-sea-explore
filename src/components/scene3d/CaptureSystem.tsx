'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SUB } from './subConfig';
import type { LiveRef, TargetRef } from './captureState';

interface Props {
  liveRef: LiveRef;
  targetRef: TargetRef;
  /** 대상 종이 바뀔 때만 호출 (null = 없음) */
  onTarget: (id: string | null) => void;
}

const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();

/** 매 프레임(10Hz) 화면 중앙 조준 판정. 후보 중 시선과 각도가 가장 작은 한 마리를 고정한다 */
export default function CaptureSystem({ liveRef, targetRef, onTarget }: Props) {
  const acc = useRef(0);
  const st = useRef({ cand: '', candSince: 0, lostAt: -1, shown: null as string | null });

  useFrame(({ camera, clock }, dt) => {
    acc.current += dt;
    if (acc.current < 1 / SUB.CAPTURE_HZ) return;
    acc.current = 0;
    const now = clock.elapsedTime;
    const s = st.current;
    camera.getWorldDirection(_fwd);
    let best: { key: string; id: string; sizeM: number; dist: number } | null = null;
    let bestAng = Infinity;
    for (const c of liveRef.current) {
      _to.copy(c.pos).sub(camera.position);
      const dist = _to.length();
      if (dist > SUB.CAPTURE_RANGE_M || dist < 0.01) continue;
      const ang = _fwd.angleTo(_to.divideScalar(dist));
      const tol = THREE.MathUtils.degToRad(SUB.CAPTURE_TOL_DEG) + Math.atan(c.sizeM / 2 / dist);
      if (ang < tol && ang < bestAng) {
        bestAng = ang;
        best = { key: c.key, id: c.creature.id, sizeM: c.sizeM, dist };
      }
    }
    const cur = targetRef.current;
    if (best) {
      s.lostAt = -1;
      if (cur && cur.key === best.key) {
        targetRef.current = best; // 같은 개체: 거리만 갱신
      } else {
        if (s.cand !== best.key) { s.cand = best.key; s.candSince = now; }
        // 고정 지연: 새 후보가 일정 시간 유지돼야 잠근다 (현재 대상이 있으면 교체도 같은 규칙)
        if (now - s.candSince >= SUB.CAPTURE_LOCK_S) targetRef.current = best;
      }
    } else {
      s.cand = '';
      if (cur) {
        if (s.lostAt < 0) s.lostAt = now;
        if (now - s.lostAt >= SUB.CAPTURE_UNLOCK_S) targetRef.current = null; // 해제 유예
      }
    }
    const id = targetRef.current?.id ?? null;
    if (id !== s.shown) {
      s.shown = id;
      onTarget(id);
    }
  });
  return null;
}
