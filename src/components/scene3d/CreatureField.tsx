'use client';

import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import CreatureModel from './CreatureModel';
import { SUB } from './subConfig';
import type { LiveRef } from './captureState';
import { MAX_CREATURES_3D, makeSchool, makeSpawn, nextSpawnDelayS, type Picker, type Spawn3D } from './spawn3d';

interface Props {
  /** 후보 선택 규칙 (oceanPicker / junglePicker). 값이 바뀌어도 리마운트 없이 최신 것을 쓴다 */
  picker: Picker;
  /** 탐조등에 처음 잡힌 순간(개체당 1회). 도감 수집 연결용 */
  onDiscover?: (id: string) => void;
  /** 촬영 판정용: 살아 있는 생물 목록을 여기에 반영한다 */
  liveRef?: LiveRef;
  maxCount?: number; // 동시 생물 수 상한 (iPad 30fps 고려)
  spawnMs?: readonly [number, number];
  /** 지상 동물을 붙일 바닥의 월드 y (없으면 지상 동물 개념 없음) */
  getGroundY?: () => number;
  /** 소형 어류를 무리(3~8마리)로 등장시킨다 (바다 전용) */
  schooling?: boolean;
}

export default function CreatureField({ picker, onDiscover, liveRef, maxCount = MAX_CREATURES_3D, spawnMs, getGroundY, schooling }: Props) {
  const { camera } = useThree();
  const [list, setList] = useState<Spawn3D[]>([]);
  const listRef = useRef(list);
  const nextAt = useRef(0);
  const seq = useRef(0);
  const last = useRef(new Map<string, number>());
  const opts = useRef({ picker, maxCount, spawnMs, getGroundY, schooling });
  useEffect(() => {
    opts.current = { picker, maxCount, spawnMs, getGroundY, schooling };
  });

  useEffect(() => () => { if (liveRef) liveRef.current = []; }, [liveRef]); // 존 변경 재마운트 시 이전 목록 제거

  useFrame(({ clock }) => {
    if (clock.elapsedTime < nextAt.current) return;
    const o = opts.current;
    nextAt.current = clock.elapsedTime + nextSpawnDelayS(listRef.current.length, o.spawnMs?.[0], o.spawnMs?.[1]);
    if (listRef.current.length >= o.maxCount) return;
    const now = Date.now();
    const c = o.picker(listRef.current, last.current, now);
    if (!c) return;
    last.current.set(c.id, now);
    const groundY = o.getGroundY?.();
    const key = `${c.id}_${++seq.current}`;
    const room = o.maxCount - listRef.current.length;
    const group = o.schooling
      ? makeSchool(c, camera.position, camera.quaternion, key, groundY, SUB.SCHOOL_MIN, SUB.SCHOOL_MAX, SUB.SCHOOL_MAX_SIZE_CM)
      : [makeSpawn(c, camera.position, camera.quaternion, key, groundY)];
    listRef.current = [...listRef.current, ...group.slice(0, room)];
    setList(listRef.current);
    if (liveRef) liveRef.current = listRef.current;
  });

  const onGone = (key: string) => {
    listRef.current = listRef.current.filter((s) => s.key !== key);
    setList(listRef.current);
    if (liveRef) liveRef.current = listRef.current;
  };

  return (
    <>
      {list.map((s) => (
        <CreatureModel key={s.key} spawn={s} onDiscover={onDiscover} onGone={onGone} />
      ))}
    </>
  );
}
