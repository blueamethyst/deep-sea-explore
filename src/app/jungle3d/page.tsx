'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { JUNGLE_ZONES } from '@/types/jungle';

const JungleScene = dynamic(() => import('@/components/scene3d/JungleScene'), { ssr: false });

export default function Jungle3DPage() {
  const [km, setKm] = useState(0);
  const [found, setFound] = useState<Set<string>>(() => new Set());
  const onDiscover = useCallback((id: string) => setFound((f) => (f.has(id) ? f : new Set(f).add(id))), []);
  const max = JUNGLE_ZONES[JUNGLE_ZONES.length - 1].distance_max;
  // 시제품: 자동 전진(위로 올라감). 조작 방식은 시험 후 결정
  useEffect(() => {
    const id = setInterval(() => setKm((d) => Math.min(max, d + 0.02)), 100);
    return () => clearInterval(id);
  }, [max]);
  const zone = JUNGLE_ZONES.find((z) => km <= z.distance_max) ?? JUNGLE_ZONES[JUNGLE_ZONES.length - 1];
  return (
    <div className="fixed inset-0">
      <JungleScene km={km} zone={zone.id} collectedIds={found} onDiscover={onDiscover} />
      <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-black/40 px-4 py-2 text-white">
        <div className="text-2xl font-bold">{km.toFixed(1)} km</div>
        <div className="text-sm">{zone.name_ko} · 발견 {found.size}종</div>
      </div>
    </div>
  );
}
