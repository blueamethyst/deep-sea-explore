'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ZONES, type Season } from '@/types/creature';
import { allCreatures } from '@/data/creatures';
import { loadStorage, saveStorage } from '@/lib/storage';
import { SUB } from '@/components/scene3d/subConfig';
import { createShutter } from '@/components/scene3d/shutter';
import type { CaptureTarget } from '@/components/scene3d/captureState';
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
  // 도감: 저장된 키로 시작(스폰 가중치에 반영). 이번 세션 신규 수는 별도 집계
  const [collectedIds, setCollectedIds] = useState<Set<string>>(() => new Set(Object.keys(loadStorage().collected)));
  const [newCount, setNewCount] = useState(0);
  const [aimId, setAimId] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const [shake, setShake] = useState(0);
  const [toast, setToast] = useState<{ n: number; text: string } | null>(null);
  const [card, setCard] = useState<{ n: number; id: string; depth: number } | null>(null);
  const targetRef = useRef<CaptureTarget | null>(null);
  const capturedKeys = useRef(new Set<string>()); // 같은 개체는 count 를 한 번만 올린다
  const lastShot = useRef(0);
  const shutter = useRef<(() => void) | null>(null);
  const depthRef = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cardTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [params] = useState(() => (typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)));
  const shown = useRef(new Set<string>()); // 배너는 구역당 1회
  const lastZone = useRef('');
  const runningRef = useRef(false); // 출발 전에는 배너를 띄우지 않는다
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const oceanId = params.get('ocean') ?? 'pacific';
  const season = (params.get('season') ?? 'summer') as Season;

  const showToast = (text: string, ms: number) => {
    setToast({ n: Date.now(), text });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
  };

  const capture = () => {
    const now = performance.now();
    if (now - lastShot.current < SUB.CAPTURE_COOLDOWN_S * 1000) return;
    lastShot.current = now;
    const t = targetRef.current;
    if (!t) {
      setShake((n) => n + 1);
      showToast('대상 없음', 900);
      return;
    }
    setFlash((n) => n + 1);
    shutter.current?.();
    navigator.vibrate?.(30);
    const c = allCreatures.find((x) => x.id === t.id);
    if (!c) return;
    if (capturedKeys.current.has(t.key)) {
      showToast(`${c.name_ko} · 이미 찍은 개체`, 1200);
      return;
    }
    capturedKeys.current.add(t.key);
    // 저장은 촬영 시점에 다시 읽어 갱신한다 (오래된 상태로 덮어쓰기 방지)
    const s = loadStorage();
    const ex = s.collected[t.id];
    if (ex) {
      s.collected[t.id] = { ...ex, count: ex.count + 1 };
      showToast(`${c.name_ko} +1`, 1200);
    } else {
      s.collected[t.id] = { first_met: new Date().toISOString(), ocean: oceanId, season, count: 1 };
      setNewCount((n) => n + 1);
      setCard({ n: Date.now(), id: t.id, depth: Math.max(0, Math.round(depthRef.current)) });
      clearTimeout(cardTimer.current);
      cardTimer.current = setTimeout(() => setCard(null), 2500);
    }
    saveStorage(s);
    setCollectedIds(new Set(Object.keys(s.collected)));
  };
  const captureRef = useRef(capture);
  useEffect(() => {
    captureRef.current = capture;
  });
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) captureRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running]);

  const onState = useCallback((s: SubState) => {
    setHud(s);
    depthRef.current = s.depth;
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
    shutter.current = createShutter(); // 사용자 제스처 안에서 AudioContext 생성 (iOS)
    await start();
    runningRef.current = true;
    setRunning(true);
  };

  return (
    <div className="fixed inset-0 select-none">
      <UnderwaterScene zone={zone.id} inputRef={input} running={running} onState={onState} oceanId={oceanId} season={season} collectedIds={collectedIds} targetRef={targetRef} onTarget={setAimId} />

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
        <div className="text-sm">{zone.name_ko} · 도감 {collectedIds.size}종 (이번 +{newCount})</div>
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

      {running && (
        <>
          {/* 조준 원: 대상이 들어오면 줄어들며 초록으로 */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <motion.div
              key={shake}
              data-testid="aim"
              data-locked={aimId ? '1' : '0'}
              className="rounded-full border-2"
              style={{
                width: '12vmin',
                height: '12vmin',
                transform: aimId ? 'scale(0.75)' : 'scale(1)',
                borderColor: aimId ? 'rgb(74,222,128)' : 'rgba(255,255,255,0.6)',
                backgroundColor: aimId ? 'rgba(74,222,128,0.12)' : 'rgba(255,255,255,0.05)',
                transition: 'transform 0.25s, border-color 0.25s, background-color 0.25s',
              }}
              animate={shake ? { x: [0, -10, 10, -8, 8, 0] } : undefined}
              transition={{ duration: 0.3 }}
            />
            <div data-testid="aim-name" className="mt-2 h-7 text-lg font-bold text-white drop-shadow">
              {aimId && (
                <>
                  {allCreatures.find((c) => c.id === aimId)?.name_ko}
                  {!collectedIds.has(aimId) && <span className="ml-2 rounded bg-amber-400 px-1.5 py-0.5 text-xs text-black">NEW</span>}
                </>
              )}
            </div>
          </div>

          {flash > 0 && (
            <motion.div
              key={flash}
              className="pointer-events-none absolute inset-0 bg-white"
              initial={{ opacity: 0.85 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
            />
          )}

          <button
            data-testid="capture-btn"
            aria-label="촬영"
            onClick={(e) => {
              e.currentTarget.blur();
              capture();
            }}
            className="absolute bottom-6 right-6 flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-white/25 text-3xl active:scale-90"
          >
            📷
          </button>

          <AnimatePresence>
            {card && (
              <motion.div
                key={card.n}
                data-testid="capture-card"
                className="pointer-events-none absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-black/65 p-3 pr-5 text-white"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={allCreatures.find((c) => c.id === card.id)?.photo_url} alt="" className="h-16 w-16 rounded-lg object-cover" />
                <div>
                  <div className="text-xl font-bold">새 생물! {allCreatures.find((c) => c.id === card.id)?.name_ko}</div>
                  <div className="text-sm opacity-90">수심 {card.depth.toLocaleString()} m</div>
                </div>
              </motion.div>
            )}
            {toast && (
              <motion.div
                key={toast.n}
                data-testid="capture-toast"
                className="pointer-events-none absolute left-1/2 top-[62%] -translate-x-1/2 rounded-full bg-black/60 px-5 py-2 text-lg font-bold text-white"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {toast.text}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      {running && mode === 'stick' && coarse && <Joystick onChange={setStick} />}
      {running && !coarse && (
        <div className="pointer-events-none absolute bottom-4 left-4 text-sm text-white/80">방향키/WASD: ↑ 하강 · ↓ 상승 · ←→ 회전 · +/− 속도 · Space 촬영</div>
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
