'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ZONES } from '@/types/creature';
import { SUB } from './subConfig';
import type { SubInput } from './useSubControls';
import type { EnvState } from './envState';

const MAX_DEPTH = ZONES[ZONES.length - 1].depth_max;

export interface SubState {
  depth: number; // 표시 수심(m)
  vspeed: number; // 표시 수직 속도(m/s), + = 하강
  pitchDeg: number; // 입력 기울기 게이지(도)
  rollDeg: number;
  pressure: number; // atm
  heading: number; // 선체 방향(도, 0~360, 시계방향 증가)
}

/** 수심(m)에 따른 물 색: 존 배경색 사이를 보간 */
function waterColor(depth: number, out: THREE.Color): THREE.Color {
  const i = ZONES.findIndex((z) => depth <= z.depth_max);
  const z = ZONES[i === -1 ? ZONES.length - 1 : i];
  const t = THREE.MathUtils.clamp((depth - z.depth_min) / (z.depth_max - z.depth_min), 0, 1);
  return out.set(z.bg_color_start).lerp(_c2.set(z.bg_color_end), t);
}
const _c2 = new THREE.Color();
const _bg = new THREE.Color();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');


interface Props {
  inputRef: { current: SubInput };
  running: boolean;
  /** 환경 컴포넌트(입자·빔·빌보드)가 읽는 공유 상태를 매 프레임 갱신 */
  envRef: { current: EnvState };
  onState?: (s: SubState) => void; // 약 10Hz
}

/** 잠수정: 입력 -> 위치·방향 적분, 한계 처리, 카메라·헤드라이트·안개·환경광 연동 */
export default function SubRig({ inputRef, running, envRef, onState }: Props) {
  const light = useRef<THREE.SpotLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const s = useRef({ x: 0, y: 0, z: 0, yaw: 0, vy: 0, turn: 0, shake: 0, zone: 0, acc: 0, t: 0 });

  useFrame(({ scene, camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const st = s.current;
    st.t += dt;
    const { pitch, roll, speed } = running ? inputRef.current : { pitch: 0, roll: 0, speed: 1 };
    const k = 1 - Math.exp(-dt / SUB.SMOOTH_TAU);

    const vyTarget = (pitch > 0 ? -pitch * SUB.MAX_DESCENT : -pitch * SUB.MAX_ASCENT) * speed;
    st.vy += (vyTarget - st.vy) * k;
    st.turn += (roll * THREE.MathUtils.degToRad(SUB.MAX_TURN_DEG) - st.turn) * k;
    st.yaw -= st.turn * dt; // +y 회전은 좌회전이므로 우회전(roll+)은 yaw 감소
    if (running) {
      st.x += -Math.sin(st.yaw) * SUB.CRUISE * speed * dt;
      st.z += -Math.cos(st.yaw) * SUB.CRUISE * speed * dt;
      st.y += st.vy * dt;
    }
    // 수면 상한 / 해저 하한 (뚫고 나가지 않음)
    const floorY = -SUB.FLOOR_DEPTH / SUB.DEPTH_SCALE;
    if (st.y > SUB.SURFACE_Y) { st.y = SUB.SURFACE_Y; st.vy = Math.min(st.vy, 0); }
    if (st.y < floorY) { st.y = floorY; st.vy = Math.max(st.vy, 0); }

    const depth = -st.y * SUB.DEPTH_SCALE;
    const zi = Math.max(0, ZONES.findIndex((z) => depth <= z.depth_max));
    if (zi !== st.zone) { st.zone = zi; st.shake = SUB.SHAKE_S; }
    st.shake = Math.max(0, st.shake - dt);

    // 카메라: 위치 + 방향(yaw) + 뱅킹/피치 연출 + 진동
    const jitter = SUB.PRESSURE_JITTER * (depth / MAX_DEPTH) + (st.shake / SUB.SHAKE_S) * SUB.SHAKE_AMP;
    const wave = depth < 5 ? Math.sin(st.t * 1.5) * SUB.SURFACE_WAVE * (1 - depth / 5) : 0; // 수면 출렁임
    camera.position.set(
      st.x + Math.sin(st.t * 47) * jitter,
      st.y + wave + Math.sin(st.t * 53) * jitter,
      st.z,
    );
    _euler.set(
      THREE.MathUtils.clamp(Math.atan2(st.vy, SUB.CRUISE * speed), -SUB.PITCH_MAX, SUB.PITCH_MAX), // 시선 = 실제 진행 방향(수평 순항 + 수직 속도)
      st.yaw,
      -(st.turn / THREE.MathUtils.degToRad(SUB.MAX_TURN_DEG)) * SUB.BANK_MAX,
    );
    camera.quaternion.setFromEuler(_euler);

    // 환경: 색·안개(수심+하강속도), 환경광, 헤드라이트 사거리
    // 색 흡수: 빨강 -> 초록 -> 파랑 순으로 사라짐 (환경광·안개·빌보드 색조)
    const env = envRef.current;
    env.tint.setRGB(Math.exp(-depth / SUB.TINT_RED_M), Math.exp(-depth / SUB.TINT_GREEN_M), Math.exp(-depth / SUB.TINT_BLUE_M));
    const c = waterColor(depth, _bg);
    c.r *= 0.5 + 0.5 * env.tint.r; c.g *= 0.5 + 0.5 * env.tint.g; c.b *= 0.5 + 0.5 * env.tint.b;
    scene.background = c;
    const fog = scene.fog as THREE.FogExp2;
    fog.color.copy(c);
    fog.density = SUB.FOG_BASE + (depth / MAX_DEPTH) * SUB.FOG_DEPTH_GAIN + (Math.abs(st.vy) / SUB.MAX_DESCENT) * SUB.FOG_SPEED_GAIN;
    env.ambient = Math.max(0.05, 1 - depth / 1000);
    if (amb.current) { amb.current.intensity = env.ambient; amb.current.color.copy(env.tint); }
    const L = light.current;
    if (L) {
      L.intensity = THREE.MathUtils.lerp(SUB.HEADLIGHT_POWER_SURFACE, SUB.HEADLIGHT_POWER_DEEP, Math.min(1, depth / SUB.HEADLIGHT_FULL_DEPTH)); // 어두울수록 램프를 키워 바닥·바위가 보이게
      L.distance = THREE.MathUtils.lerp(SUB.HEADLIGHT_SURFACE, SUB.HEADLIGHT_DEEP, Math.min(1, depth / SUB.HEADLIGHT_FULL_DEPTH));
      L.position.copy(camera.position);
      camera.getWorldDirection(_fwd);
      // 해저 근처에선 램프를 아래로 기울여 바닥이 원뿔 안에 들어오게 한다
      const nf = THREE.MathUtils.clamp(1 - (camera.position.y - (-SUB.FLOOR_DEPTH / SUB.DEPTH_SCALE - SUB.GROUND_OFFSET)) / 60, 0, 1);
      env.lampTilt = 0.3 * nf;
      if (nf > 0) _fwd.applyAxisAngle(_right.set(1, 0, 0).applyQuaternion(camera.quaternion), -env.lampTilt);
      L.target.position.copy(camera.position).addScaledVector(_fwd, 10);
      L.target.updateMatrixWorld();
    }

    env.depth = depth; env.vy = st.vy; env.camY = camera.position.y; env.headlightDist = light.current?.distance ?? SUB.HEADLIGHT_SURFACE;
    st.acc += dt;
    if (onState && st.acc >= 0.1) {
      st.acc = 0;
      onState({
        depth,
        vspeed: -st.vy * SUB.DEPTH_SCALE,
        pitchDeg: pitch * SUB.MAX_DEG,
        rollDeg: roll * SUB.MAX_DEG,
        pressure: 1 + depth / 10,
        heading: (((-st.yaw * 180) / Math.PI) % 360 + 360) % 360,
      });
    }
  });

  return (
    <>
      <fogExp2 attach="fog" args={['#0EA5E9', SUB.FOG_BASE]} />
      <ambientLight ref={amb} intensity={1} />
      <spotLight ref={light} angle={0.5} penumbra={0.6} intensity={60} distance={SUB.HEADLIGHT_SURFACE} color="#fff6d8" />
    </>
  );
}
