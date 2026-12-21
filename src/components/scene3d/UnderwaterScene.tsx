'use client';

import { useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { type Zone } from '@/types/creature';
import { allCreatures } from '@/data/creatures';
import CreatureField from './CreatureField';
import SoftParticles from './SoftParticles';
import SubRig, { type SubState } from './SubRig';
import { HeadlightBeam, Reef, SeaFloor, SurfaceCeiling, SurfaceRays } from './UnderwaterEnv';
import { EnvContext, makeEnv } from './envState';
import { SUB } from './subConfig';
import type { SubInput } from './useSubControls';
import { oceanPicker } from './spawn3d';
import CaptureSystem from './CaptureSystem';
import type { LiveRef, TargetRef } from './captureState';

interface SceneProps {
  zone: Zone;
  inputRef: { current: SubInput };
  running: boolean;
  onState?: (s: SubState) => void;
  oceanId?: string;
  season?: string;
  collectedIds?: Set<string>;
  /** 촬영: 고정된 대상(공유) 과 종 변경 알림 */
  targetRef?: TargetRef;
  onTarget?: (id: string | null) => void;
}

const NO_IDS = new Set<string>();
const noop = () => {};
const NO_TARGET: TargetRef = { current: null };

export default function UnderwaterScene({ zone, inputRef, running, onState, oceanId = 'pacific', season = 'summer', collectedIds = NO_IDS, targetRef = NO_TARGET, onTarget = noop }: SceneProps) {
  const picker = useMemo(() => oceanPicker(allCreatures, zone, oceanId, season, collectedIds), [zone, oceanId, season, collectedIds]);
  const [envRef] = useState(() => ({ current: makeEnv() }));
  const [liveRef] = useState<LiveRef>(() => ({ current: [] }));
  return (
    <Canvas camera={{ fov: 70, position: [0, 0, 0.01] }} dpr={[1, SUB.DPR_MAX]}>
      <EnvContext.Provider value={envRef}>
        <SubRig inputRef={inputRef} running={running} envRef={envRef} onState={onState} />
        <SurfaceCeiling envRef={envRef} />
        <SurfaceRays envRef={envRef} />
        <SeaFloor />
        <Reef envRef={envRef} />
        <SoftParticles kind="snow" envRef={envRef} />
        <SoftParticles kind="bio" envRef={envRef} />
        <HeadlightBeam envRef={envRef} />
        <CreatureField
          key={zone} /* 존 변경 시 재마운트로 이전 생물 제거 (2D 훅과 동일) */
          picker={picker}
          liveRef={liveRef}
          maxCount={SUB.MAX_CREATURES}
          spawnMs={SUB.SPAWN_MS}
          schooling
        />
        <CaptureSystem liveRef={liveRef} targetRef={targetRef} onTarget={onTarget} />
      </EnvContext.Provider>
    </Canvas>
  );
}
