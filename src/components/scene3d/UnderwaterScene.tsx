'use client';

import { useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { type Zone } from '@/types/creature';
import { allCreatures } from '@/data/creatures';
import CreatureField from './CreatureField';
import Particles from './Particles';
import SubRig, { FollowCamera, type SubState } from './SubRig';
import type { SubInput } from './useSubControls';
import { oceanPicker } from './spawn3d';

interface SceneProps {
  zone: Zone;
  inputRef: { current: SubInput };
  running: boolean;
  onState?: (s: SubState) => void;
  oceanId?: string;
  season?: string;
  collectedIds?: Set<string>;
  onDiscover?: (creatureId: string) => void;
}

const NO_IDS = new Set<string>();
const noop = () => {};

export default function UnderwaterScene({ zone, inputRef, running, onState, oceanId = 'pacific', season = 'summer', collectedIds = NO_IDS, onDiscover = noop }: SceneProps) {
  const picker = useMemo(() => oceanPicker(allCreatures, zone, oceanId, season, collectedIds), [zone, oceanId, season, collectedIds]);
  const snowSpeedRef = useRef(0.15);
  return (
    <Canvas camera={{ fov: 70, position: [0, 0, 0.01] }} dpr={[1, 2]}>
      <SubRig inputRef={inputRef} running={running} vyRef={snowSpeedRef} onState={onState} />
      <FollowCamera>
        <Particles speedRef={snowSpeedRef} /> {/* 마린스노우: 하강 속도에 연동 */}
      </FollowCamera>
      <CreatureField key={zone} /* 존 변경 시 재마운트로 이전 생물 제거 (2D 훅과 동일) */ picker={picker} onDiscover={onDiscover} />
    </Canvas>
  );
}
