'use client';

import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Creature, Zone } from '@/types/creature';
import CreatureModel from './CreatureModel';
import { MAX_CREATURES_3D, makeSpawn, nextSpawnDelayS, pickCreature, type Spawn3D } from './spawn3d';

interface Props {
  creatures: Creature[];
  zone: Zone;
  oceanId: string;
  season: string;
  collectedIds: Set<string>;
  /** 탐조등에 처음 잡힌 순간(개체당 1회). 도감 수집 연결용 */
  onDiscover: (creatureId: string) => void;
  maxCount?: number; // 동시 생물 수 상한 (iPad 30fps 고려)
}

export default function CreatureField({ creatures, zone, oceanId, season, collectedIds, onDiscover, maxCount = MAX_CREATURES_3D }: Props) {
  const { camera } = useThree();
  const [list, setList] = useState<Spawn3D[]>([]);
  const listRef = useRef(list);
  const nextAt = useRef(0);
  const seq = useRef(0);
  const last = useRef(new Map<string, number>());
  const opts = useRef({ creatures, zone, oceanId, season, collectedIds, maxCount });
  useEffect(() => {
    opts.current = { creatures, zone, oceanId, season, collectedIds, maxCount };
  });
  useEffect(() => {
    listRef.current = list;
  }, [list]);

  useFrame(({ clock }) => {
    if (clock.elapsedTime < nextAt.current) return;
    const o = opts.current;
    nextAt.current = clock.elapsedTime + nextSpawnDelayS(listRef.current.length);
    if (listRef.current.length >= o.maxCount) return;
    const now = Date.now();
    const c = pickCreature(o.creatures, o.zone, o.oceanId, o.season, o.collectedIds, listRef.current, last.current, now);
    if (!c) return;
    last.current.set(c.id, now);
    const s = makeSpawn(c, camera.position, camera.quaternion, `${c.id}_${++seq.current}`);
    listRef.current = [...listRef.current, s];
    setList(listRef.current);
  });

  const onGone = (key: string) => {
    listRef.current = listRef.current.filter((s) => s.key !== key);
    setList(listRef.current);
  };

  return (
    <>
      {list.map((s) => (
        <CreatureModel key={s.key} spawn={s} onDiscover={onDiscover} onGone={onGone} />
      ))}
    </>
  );
}
