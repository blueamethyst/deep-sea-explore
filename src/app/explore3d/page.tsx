'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { ZONES } from '@/types/creature';

const UnderwaterScene = dynamic(() => import('@/components/scene3d/UnderwaterScene'), { ssr: false });

export default function Explore3DPage() {
  const [depth, setDepth] = useState(0);
  const max = ZONES[ZONES.length - 1].depth_max;
  // 시제품: 자동 하강 (조작 방식은 시험 후 결정)
  useEffect(() => {
    const id = setInterval(() => setDepth((d) => Math.min(max, d + 20)), 100);
    return () => clearInterval(id);
  }, [max]);
  const zone = ZONES.find((z) => depth <= z.depth_max) ?? ZONES[ZONES.length - 1];
  return (
    <div className="fixed inset-0">
      <UnderwaterScene depth={depth} />
      <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-black/40 px-4 py-2 text-white">
        <div className="text-2xl font-bold">{depth.toLocaleString()} m</div>
        <div className="text-sm">{zone.name_ko}</div>
      </div>
    </div>
  );
}
