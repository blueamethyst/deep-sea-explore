'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { ZONES } from '@/types/creature';

const UnderwaterScene = dynamic(() => import('@/components/scene3d/UnderwaterScene'), { ssr: false });

export default function Explore3DPage() {
  const [depth, setDepth] = useState(0);
  const [found, setFound] = useState<Set<string>>(() => new Set());
  // 시제품: 발견만 기록 (도감 저장 연결은 useCollection 으로 교체 예정)
  const onDiscover = useCallback((id: string) => setFound((f) => (f.has(id) ? f : new Set(f).add(id))), []);
  const max = ZONES[ZONES.length - 1].depth_max;
  // 시제품: 자동 하강 (조작 방식은 시험 후 결정)
  useEffect(() => {
    const id = setInterval(() => setDepth((d) => Math.min(max, d + 20)), 100);
    return () => clearInterval(id);
  }, [max]);
  const zone = ZONES.find((z) => depth <= z.depth_max) ?? ZONES[ZONES.length - 1];
  return (
    <div className="fixed inset-0">
      <UnderwaterScene depth={depth} zone={zone.id} collectedIds={found} onDiscover={onDiscover} />
      <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-black/40 px-4 py-2 text-white">
        <div className="text-2xl font-bold">{depth.toLocaleString()} m</div>
        <div className="text-sm">{zone.name_ko} · 발견 {found.size}종</div>
      </div>
    </div>
  );
}
