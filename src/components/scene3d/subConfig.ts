// 잠수정 조작·하강 연출 수치 (docs/3d-sub-control-design.md). 시험하며 여기서만 조정한다.
export const SUB = {
  // 입력 (도)
  DEAD_DEG: 5,
  MAX_DEG: 30,
  LPF_ALPHA: 0.15,
  SENSOR_WAIT_MS: 1500, // 이 시간 안에 센서 이벤트가 없으면 조이스틱으로 대체
  // 이동 (월드: 1 unit = 1 m)
  CRUISE: 2.0,
  MAX_DESCENT: 4.0,
  MAX_ASCENT: 2.5,
  MAX_TURN_DEG: 40, // 도/초
  SMOOTH_TAU: 0.4, // 입력 변화에 대한 지수 보간 시간상수(초)
  DEPTH_SCALE: 25, // 표시 수심 = 월드 깊이 * 25
  SURFACE_Y: 0,
  FLOOR_DEPTH: 11000, // 표시 수심(m)
  // 연출
  HEADLIGHT_SURFACE: 40,
  HEADLIGHT_DEEP: 18,
  HEADLIGHT_FULL_DEPTH: 4000, // 이 수심에서 사거리가 최단
  FOG_BASE: 0.03,
  FOG_DEPTH_GAIN: 0.08,
  FOG_SPEED_GAIN: 0.01,
  SHAKE_S: 0.6,
  SHAKE_AMP: 0.06,
  PRESSURE_JITTER: 0.004, // 수압 최대일 때 미세 진동 진폭(m)
  BANK_MAX: 0.25, // 라디안
  PITCH_VISUAL: 0.12,
  SURFACE_WAVE: 0.15,
  SNOW_BASE_SPEED: 0.15,
} as const;
