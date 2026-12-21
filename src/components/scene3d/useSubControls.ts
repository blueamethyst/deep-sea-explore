'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SUB } from './subConfig';

/** 정규화 입력 -1..1. pitch +1 = 하강(잠수), roll +1 = 우회전 */
export interface SubInput {
  pitch: number;
  roll: number;
  speed: number; // 속도 배율 (SPEED_STEPS 중 하나)
}
export type ControlMode = 'idle' | 'sensor' | 'stick';

export const SPEED_STEPS = [0.25, 0.5, 1, 1.5, 2] as const;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** 데드존 + 포화 + 제곱 곡선 (미세 조작이 쉽도록) */
export function shape(deg: number): number {
  const a = Math.abs(deg);
  if (a <= SUB.DEAD_DEG) return 0;
  const t = Math.min(1, (a - SUB.DEAD_DEG) / (SUB.MAX_DEG - SUB.DEAD_DEG));
  return Math.sign(deg) * t * t;
}

/**
 * deviceorientation(alpha/beta/gamma) -> 화면 기준 기울기(도).
 * 오일러각을 직접 쓰면 가로 쥐기에서 gamma≈±90 근처가 불안정하므로, 중력(월드 위쪽) 벡터를
 * 기기 좌표로 구한 뒤 screen.orientation.angle 만큼 돌린 화면 좌표계에 투영한다.
 * pitch>0: 화면 윗변이 앞(먼 쪽)으로 기울어 화면이 위를 봄 = 조종간 앞으로 밀기 = 하강
 * roll>0 : 화면 오른쪽 변이 아래로 = 우회전
 */
export function tiltFromOrientation(beta: number | null, gamma: number | null, angleDeg: number) {
  if (beta === null || gamma === null) return null;
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  const up = { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) };
  const a = (angleDeg * Math.PI) / 180; // 기기가 반시계로 돌아간 각
  const right = { x: Math.cos(a), y: -Math.sin(a) };
  const top = { x: Math.sin(a), y: Math.cos(a) };
  const ur = up.x * right.x + up.y * right.y;
  const uu = up.x * top.x + up.y * top.y;
  const toDeg = 180 / Math.PI;
  return { pitch: Math.atan2(up.z, uu) * toDeg, roll: Math.atan2(-ur, Math.hypot(uu, up.z)) * toDeg };
}

const screenAngle = () =>
  (typeof screen !== 'undefined' && screen.orientation?.angle) ||
  (typeof window !== 'undefined' ? ((window as unknown as { orientation?: number }).orientation ?? 0) : 0);

/** 센서·키보드·가상 조이스틱 입력을 {pitch, roll} 하나로 합친다 */
export function useSubControls() {
  const input = useRef<SubInput>({ pitch: 0, roll: 0, speed: 1 });
  const keys = useRef(new Set<string>());
  const stick = useRef({ x: 0, y: 0 });
  const sensor = useRef({ pitch: 0, roll: 0 });
  const stopSensor = useRef<() => void>(() => {});
  const [mode, setMode] = useState<ControlMode>('idle');
  const [speedIdx, setSpeedIdx] = useState(2);
  const stepSpeed = useCallback((dir: 1 | -1) => {
    setSpeedIdx((i) => {
      const n = clamp(i + dir, 0, SPEED_STEPS.length - 1);
      input.current.speed = SPEED_STEPS[n];
      return n;
    });
  }, []);

  const refresh = useCallback(() => {
    const k = keys.current;
    const kp = (k.has('ArrowUp') || k.has('w') ? 1 : 0) - (k.has('ArrowDown') || k.has('s') ? 1 : 0);
    const kr = (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0);
    input.current.pitch = clamp(kp + stick.current.y + sensor.current.pitch, -1, 1);
    input.current.roll = clamp(kr + stick.current.x + sensor.current.roll, -1, 1);
  }, []);

  useEffect(() => {
    const norm = (e: KeyboardEvent) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const down = (e: KeyboardEvent) => {
      const k = norm(e);
      if (k === '+' || k === '=') return stepSpeed(1);
      if (k === '-' || k === '_') return stepSpeed(-1);
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(k)) return;
      e.preventDefault();
      keys.current.add(k);
      refresh();
    };
    const up = (e: KeyboardEvent) => {
      keys.current.delete(norm(e));
      refresh();
    };
    const blur = () => {
      keys.current.clear();
      refresh();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      stopSensor.current();
    };
  }, [refresh, stepSpeed]);

  /** "출발" 버튼(사용자 동작)에서 호출: iOS 센서 권한 요청 후 센서 시작, 거부·미지원이면 조이스틱 */
  const start = useCallback(async () => {
    const DOE = (typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : undefined) as
      | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> })
      | undefined;
    let ok = !!DOE;
    if (DOE?.requestPermission) {
      try {
        ok = (await DOE.requestPermission()) === 'granted';
      } catch {
        ok = false;
      }
    }
    if (!ok) return setMode('stick');

    let neutral: { pitch: number; roll: number } | null = null; // 시작 자세 = 중립
    let lp = { pitch: 0, roll: 0 };
    let got = false;
    const onOri = (e: DeviceOrientationEvent) => {
      const t = tiltFromOrientation(e.beta, e.gamma, screenAngle());
      if (!t) return;
      got = true;
      if (!neutral) {
        neutral = t;
        lp = { pitch: 0, roll: 0 };
      }
      lp.pitch += SUB.LPF_ALPHA * (t.pitch - neutral.pitch - lp.pitch);
      lp.roll += SUB.LPF_ALPHA * (t.roll - neutral.roll - lp.roll);
      sensor.current = { pitch: shape(lp.pitch), roll: shape(lp.roll) };
      refresh();
    };
    const recenter = () => {
      neutral = null; // 화면 회전 시 새 자세를 중립으로
    };
    window.addEventListener('deviceorientation', onOri);
    screen.orientation?.addEventListener('change', recenter);
    const off = () => {
      window.removeEventListener('deviceorientation', onOri);
      screen.orientation?.removeEventListener('change', recenter);
      sensor.current = { pitch: 0, roll: 0 };
      refresh();
    };
    stopSensor.current = off;
    setMode('sensor');
    setTimeout(() => {
      if (!got) {
        off();
        setMode('stick');
      }
    }, SUB.SENSOR_WAIT_MS);
  }, [refresh]);

  /** 가상 조이스틱: x 오른쪽 +, y 위쪽 + (위 = 하강) */
  const setStick = useCallback(
    (x: number, y: number) => {
      stick.current = { x, y };
      refresh();
    },
    [refresh],
  );

  return { input, mode, start, setStick, speed: SPEED_STEPS[speedIdx], stepSpeed };
}
