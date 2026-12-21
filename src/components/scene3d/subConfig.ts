// 잠수정 조작·하강 연출 수치 (docs/3d-sub-control-design.md). 시험하며 여기서만 조정한다.
export const SUB = {
  // 입력 (도)
  DEAD_DEG: 5,
  MAX_DEG: 30,
  LPF_ALPHA: 0.15,
  SENSOR_WAIT_MS: 1500, // 이 시간 안에 센서 이벤트가 없으면 조이스틱으로 대체
  // 이동 (월드: 1 unit = 1 m)
  CRUISE: 0.8,
  MAX_DESCENT: 1.6,
  MAX_ASCENT: 1.2,
  MAX_TURN_DEG: 28, // 도/초
  SMOOTH_TAU: 0.4, // 입력 변화에 대한 지수 보간 시간상수(초)
  DEPTH_SCALE: 25, // 표시 수심 = 월드 깊이 * 25
  SURFACE_Y: 0,
  FLOOR_DEPTH: 11000, // 표시 수심(m)
  // 연출
  HEADLIGHT_SURFACE: 40,
  HEADLIGHT_DEEP: 18,
  HEADLIGHT_POWER_SURFACE: 60,
  HEADLIGHT_POWER_DEEP: 400,
  HEADLIGHT_FULL_DEPTH: 4000, // 이 수심에서 사거리가 최단
  FOG_BASE: 0.03,
  FOG_DEPTH_GAIN: 0.08,
  FOG_SPEED_GAIN: 0.01,
  SHAKE_S: 0.6,
  SHAKE_AMP: 0.06,
  PRESSURE_JITTER: 0.004, // 수압 최대일 때 미세 진동 진폭(m)
  BANK_MAX: 0.25, // 라디안
  PITCH_MAX: 0.7, // 라디안(40°). 시선이 진행 방향(속도 벡터)을 따라 위아래로 기운다
  SURFACE_WAVE: 0.15,
  SNOW_BASE_SPEED: 0.15,
  // 수중 환경 (실감 1차). 개수는 iPad 기준 상한
  DPR_MAX: 1.5,
  SNOW_COUNT: 1200,
  BIO_COUNT: 400,
  PARTICLE_BOX: 20, // 입자가 카메라 주변에서 순환하는 정육면체 한 변(m)
  BIO_START_DEPTH: 700,
  ROCK_COUNT: 40, // 절차적 바위(폴백)
  GROUND_OFFSET: 4, // 해저 면은 최저 잠수 높이보다 이만큼(m) 아래
  FLOOR_TILES: 200, // 600m 평면에 모래 텍스처 반복 횟수
  KELP_COUNT: 120,
  REEF_BOX: 60, // 바위·해초가 카메라 주변에서 순환하는 상자 한 변(m)
  KELP_MAX_DEPTH: 250,
  RAYS_COUNT: 18,
  RAYS_FADE_DEPTH: 220,
  CEILING_FADE_DEPTH: 450,
  TINT_RED_M: 80, // 색 흡수: 채널별 e-폴딩 깊이(m). 빨강이 먼저, 파랑이 마지막
  TINT_GREEN_M: 350,
  TINT_BLUE_M: 1200,
  BEAM_START_DEPTH: 50,
  BEAM_FULL_DEPTH: 1500,
  BEAM_MIN: 0.05,
  BEAM_MAX: 0.6,
  // 생물 밀도 (UnderwaterScene 에서만 적용, 정글은 기본값 유지)
  MAX_CREATURES: 24,
  SPAWN_MS: [700, 1400] as readonly [number, number],
  SCHOOL_MIN: 3,
  SCHOOL_MAX: 8,
  SCHOOL_MAX_SIZE_CM: 30,
  // 촬영 (docs/3d-capture-design.md)
  CAPTURE_RANGE_M: 20,
  CAPTURE_TOL_DEG: 5, // 조준 허용각. 생물의 시각 반지름 atan((크기/2)/거리) 를 더한다
  CAPTURE_LOCK_S: 0.25,
  CAPTURE_UNLOCK_S: 0.2,
  CAPTURE_COOLDOWN_S: 0.8,
  CAPTURE_HZ: 10,
} as const;
