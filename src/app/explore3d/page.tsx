'use client';

import dynamic from 'next/dynamic';
import { useCallback, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ZONES } from '@/types/creature';
import Joystick from '@/components/scene3d/Joystick';
import { useSubControls } from '@/components/scene3d/useSubControls';
import type { SubState } from '@/components/scene3d/SubRig';

const UnderwaterScene = dynamic(() => import('@/components/scene3d/UnderwaterScene'), { ssr: false });

const INIT: SubState = { depth: 0, vspeed: 0, pitchDeg: 0, rollDeg: 0, pressure: 1, heading: 0 };
const zoneOf = (depth: number) => ZONES.find((z) => depth <= z.depth_max) ?? ZONES[ZONES.length - 1];

export default function Explore3DPage() {
  const { input, mode, start, setStick, speed, stepSpeed } = useSubControls();
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState<SubState>(INIT);
  const [banner, setBanner] = useState<{ id: string; name: string } | null>(null);
  const [pulse, setPulse] = useState(0); // 구역 진입 비네트
  const [found, setFound] = useState<Set<string>>(() => new Set());
  const shown = useRef(new Set<string>()); // 배너는 구역당 1회
  const lastZone = useRef('');
  const runningRef = useRef(false); // 출발 전에는 배너를 띄우지 않는다
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // 시제품: 발견만 기록 (도감 저장 연결은 useCollection 으로 교체 예정)
  const onDiscover = useCallback((id: string) => setFound((f) => (f.has(id) ? f : new Set(f).add(id))), []);

  const onState = useCallback((s: SubState) => {
    setHud(s);
    if (!runningRef.current) return;
    const z = zoneOf(s.depth);
    if (z.id === lastZone.current) return;
    lastZone.current = z.id;
    if (shown.current.has(z.id)) return;
    shown.current.add(z.id);
    setBanner({ id: z.id, name: z.name_ko });
    setPulse((p) => p + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setBanner(null), 3000);
  }, []);

  const zone = zoneOf(hud.depth);
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const go = async () => {
    await start();
    runningRef.current = true;
    setRunning(true);
  };

  return (
    <div className="fixed inset-0 select-none">
      <UnderwaterScene zone={zone.id} inputRef={input} running={running} onState={onState} collectedIds={found} onDiscover={onDiscover} />

      {/* 구역 진입 비네트 */}
      <motion.div
        key={pulse}
        className="pointer-events-none absolute inset-0"
        style={{ boxShadow: 'inset 0 0 160px 60px rgba(0,0,0,0.9)' }}
        initial={{ opacity: pulse ? 1 : 0.25 }}
        animate={{ opacity: 0.25 }}
        transition={{ duration: 1.5 }}
      />

      {/* 계기판 */}
      <div data-testid="hud" className="pointer-events-none absolute left-4 top-4 rounded-xl bg-black/40 px-4 py-2 text-white">
        <div className="text-2xl font-bold">{Math.max(0, Math.round(hud.depth)).toLocaleString()} m</div>
        <div className="text-sm">{zone.name_ko} · 발견 {found.size}종</div>
        <div className="mt-1 text-xs opacity-90">
          수직 {hud.vspeed >= 0 ? '▼' : '▲'} {Math.abs(hud.vspeed).toFixed(0)} m/s · 수압 {hud.pressure.toFixed(0)} atm
        </div>
        <div className="text-xs opacity-90">
          기울기 앞뒤 {hud.pitchDeg.toFixed(0)}° · 좌우 {hud.rollDeg.toFixed(0)}° · 방위 {hud.heading.toFixed(0)}°
        </div>
      </div>

      <AnimatePresence>
        {banner && (
          <motion.div
            key={banner.id}
            data-testid="zone-banner"
            className="pointer-events-none absolute left-1/2 top-24 -translate-x-1/2 rounded-2xl bg-black/50 px-8 py-3 text-3xl font-bold text-white"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {banner.name}
          </motion.div>
        )}
      </AnimatePresence>

      {running && (
        <div className="absolute right-4 top-4 flex items-center gap-2 rounded-full bg-black/40 px-2 py-1 text-white">
          <button aria-label="느리게" onClick={() => stepSpeed(-1)} className="h-11 w-11 rounded-full bg-white/20 text-2xl active:scale-90">−</button>
          <div className="w-16 text-center text-sm">속도 ×{speed}</div>
          <button aria-label="빠르게" onClick={() => stepSpeed(1)} className="h-11 w-11 rounded-full bg-white/20 text-2xl active:scale-90">+</button>
        </div>
      )}

      {running && mode === 'stick' && coarse && <Joystick onChange={setStick} />}
      {running && !coarse && (
        <div className="pointer-events-none absolute bottom-4 left-4 text-sm text-white/80">방향키/WASD: ↑ 하강 · ↓ 상승 · ←→ 회전 · +/− 속도</div>
      )}

      {!running && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <button onClick={go} className="rounded-full bg-sky-500 px-12 py-5 text-2xl font-bold text-white shadow-lg active:scale-95">
            출발
          </button>
        </div>
      )}
    </div>
  );
}
