'use client';

import { Suspense, useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { useGLTF } from '@react-three/drei';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LoadBoundary } from './CreatureModel';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SUB } from './subConfig';
import type { EnvState } from './envState';

type EnvRef = { current: EnvState };
const FLOOR_Y = -SUB.FLOOR_DEPTH / SUB.DEPTH_SCALE; // 잠수정이 닿는 최저 높이
const GROUND_Y = FLOOR_Y - 4; // 실제 해저 면: 잠수정 4m 아래라 바닥에 닿아도 지면이 보인다
const seeded = (seed: number) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const wrap = (o: number, c: number, L: number) => {
  const lo = c - L / 2; // o(0..L 기준 고정 위치)를 카메라 주변 [lo, lo+L) 로 접어 넣는다
  return lo + ((((o - lo) % L) + L) % L);
};

// ---------- 빔 (빛줄기·헤드라이트 공용): 가산혼합 + 가장자리 페이드 ----------
const BEAM_V = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const BEAM_F = `uniform vec3 uColor; uniform float uOpacity, uPow; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ float f = abs(dot(normalize(vN), normalize(vV)));
    float a = uOpacity * pow(f, 1.0) * pow(vUv.y, uPow) * smoothstep(0.5, 4., length(vV));
    gl_FragColor = vec4(uColor, a); }`;

function BeamMat({ color, power, ref }: { color: string; power: number; ref?: Ref<THREE.ShaderMaterial> }) {
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.2 }, uPow: { value: power } }), [color, power]);
  return (
    <shaderMaterial ref={ref} uniforms={uniforms} vertexShader={BEAM_V} fragmentShader={BEAM_F}
      transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
  );
}

function ceilingCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(150,225,255,0.55)';
  g.fillRect(0, 0, 256, 256);
  let s = 99;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 70; i++) {
    const x = r() * 256, y = r() * 256, rad = 12 + r() * 30;
    for (const [dx, dy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) { // 타일 이음매 방지
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.45)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
    }
  }
  return c;
}

/** 수면 위쪽의 밝은 천장 (파문 느낌의 스크롤 텍스처). 수심 따라 페이드아웃 */
export function SurfaceCeiling({ envRef }: { envRef: EnvRef }) {
  const mesh = useRef<THREE.Mesh>(null);
  const tex = useRef<THREE.CanvasTexture>(null);
  const canvas = useMemo(() => ceilingCanvas(), []);
  useFrame(({ camera, clock }) => {
    const m = mesh.current;
    if (!m) return;
    const o = Math.max(0, 1 - envRef.current.depth / SUB.CEILING_FADE_DEPTH);
    m.visible = o > 0.01;
    (m.material as THREE.MeshBasicMaterial).opacity = o;
    m.position.set(camera.position.x, 0.4, camera.position.z);
    tex.current?.offset.set(clock.elapsedTime * 0.01 + camera.position.x / 400, clock.elapsedTime * 0.007 + camera.position.z / 400);
  });
  return (
    <mesh ref={mesh} rotation-x={Math.PI / 2} renderOrder={-1}>
      <planeGeometry args={[400, 400]} />
      <meshBasicMaterial transparent depthWrite={false} toneMapped={false}>
        <canvasTexture ref={tex} attach="map" args={[canvas]} wrapS={THREE.RepeatWrapping} wrapT={THREE.RepeatWrapping} repeat={[30, 30]} colorSpace={THREE.SRGBColorSpace} />
      </meshBasicMaterial>
    </mesh>
  );
}

/** 수면에서 내려오는 빛줄기 (월드에 고정, 카메라 주변에서 순환). ~300m 에서 소멸 */
export function SurfaceRays({ envRef }: { envRef: EnvRef }) {
  const group = useRef<THREE.Group>(null);
  const mats = useRef<THREE.ShaderMaterial[]>([]);
  const rays = useMemo(() => {
    const r = seeded(31337);
    return Array.from({ length: SUB.RAYS_COUNT }, () => ({ x: r() * 70, z: r() * 70, w: 1 + r() * 2, tilt: 0.12 + r() * 0.1, ph: r() * 6 }));
  }, []);
  useFrame(({ camera, clock }) => {
    const g = group.current;
    if (!g) return;
    const o = Math.max(0, 1 - envRef.current.depth / SUB.RAYS_FADE_DEPTH);
    g.visible = o > 0.01;
    mats.current.forEach((m) => { m.uniforms.uOpacity.value = 0.14 * o; });
    g.children.forEach((c, i) => {
      const r = rays[i];
      c.position.set(wrap(r.x, camera.position.x, 70), -22, wrap(r.z, camera.position.z, 70));
      c.rotation.z = r.tilt + Math.sin(clock.elapsedTime * 0.2 + r.ph) * 0.03;
    });
  });
  return (
    <group ref={group}>
      {rays.map((r, i) => (
        <mesh key={i} scale={[r.w, 1, r.w]} renderOrder={2}>
          <cylinderGeometry args={[1.5, 3.2, 45, 12, 1, true]} />
          <BeamMat color="#bfeaff" power={1.4} ref={(m) => { if (m) mats.current[i] = m; }} />
        </mesh>
      ))}
    </group>
  );
}

function floorCanvas() {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  const h = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  const vn = (u: number, v: number, m: number) => { // m 칸 주기로 타일링되는 값 노이즈
    const fx = u * m, fy = v * m, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const a = h(x0 % m, y0 % m), b = h((x0 + 1) % m, y0 % m), c2 = h(x0 % m, (y0 + 1) % m), d = h((x0 + 1) % m, (y0 + 1) % m);
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return a + (b - a) * sx + (c2 - a) * sy + (a - b - c2 + d) * sx * sy;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    const k = 0.55 + (0.5 * vn(u, v, 4) + 0.3 * vn(u, v, 8) + 0.2 * vn(u, v, 16)) * 0.6, i = (y * N + x) * 4;
    img.data[i] = 120 * k; img.data[i + 1] = 105 * k; img.data[i + 2] = 88 * k; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** 해저: 카메라 xz 를 따라다니는 평면 + 월드 고정 텍스처. 안개 때문에 근접해야만 보인다 */
export function SeaFloor() {
  const mesh = useRef<THREE.Mesh>(null);
  const proc = useRef<THREE.CanvasTexture>(null);
  const sand = useRef<THREE.Texture[]>([]);
  const [ready, setReady] = useState<THREE.Texture[] | null>(null);
  const canvas = useMemo(() => floorCanvas(), []);
  // Poly Haven CC0 모래 텍스처(public/env/textures). 로드 전·실패 시 절차적 텍스처 유지
  useEffect(() => {
    const loader = new THREE.TextureLoader();
    const load = (n: string, srgb: boolean) =>
      loader.loadAsync(`/env/textures/sand_damp_${n}.webp`).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(SUB.FLOOR_TILES, SUB.FLOOR_TILES);
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
      });
    let dead = false;
    Promise.all([load('diff', true), load('nor', false), load('rough', false)])
      .then((t) => { if (dead) return t.forEach((x) => x.dispose()); sand.current = t; setReady(t); })
      .catch(() => {});
    return () => { dead = true; sand.current.forEach((x) => x.dispose()); };
  }, []);
  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m) return;
    m.visible = camera.position.y - GROUND_Y < 60; // 멀면 그리지 않음
    m.position.set(camera.position.x, GROUND_Y, camera.position.z);
    const k = SUB.FLOOR_TILES / 600; // 월드 고정: 평면 이동량만큼 UV 오프셋
    proc.current?.offset.set(camera.position.x / 4, -camera.position.z / 4);
    sand.current.forEach((t) => t.offset.set(camera.position.x * k, -camera.position.z * k));
  });
  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[600, 600]} />
      {ready ? (
        <meshStandardMaterial key="sand" map={ready[0]} normalMap={ready[1]} roughnessMap={ready[2]} emissive="#2a2218" />
      ) : (
        <meshStandardMaterial key="proc" roughness={1} emissive="#3a2e22">
          <canvasTexture ref={proc} attach="map" args={[canvas]} wrapS={THREE.RepeatWrapping} wrapT={THREE.RepeatWrapping} repeat={[150, 150]} colorSpace={THREE.SRGBColorSpace} />
        </meshStandardMaterial>
      )}
    </mesh>
  );
}

// ---------- 암초: 바위(InstancedMesh) + 해초(리본, 셰이더 흔들림) ----------
function makeRockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 3.1 + 1.3) * Math.cos(v.y * 2.7) + Math.sin(v.z * 4.3 + v.x * 1.7) * 0.6;
    v.multiplyScalar(1 + n * 0.18);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
function makeKelpGeometry() {
  const g = new THREE.PlaneGeometry(0.6, 1, 1, 10);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) * 0.65));
  return g;
}
type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string };
function makeKelpMaterial(onShader: (s: Shader) => void) {
  const m = new THREE.MeshLambertMaterial({ color: '#3f7a3a', side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = { value: 0 };
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = vec3(position);
      float hh = position.y;
      transformed.x += sin(uTime*1.3 + hh*3. + instanceMatrix[3][0]*0.5) * 0.7 * hh * hh;
      transformed.z += cos(uTime*1.1 + hh*2.5 + instanceMatrix[3][2]*0.5) * 0.4 * hh * hh;`);
    onShader(sh);
  };
  return m;
}

interface Work { dummy: THREE.Object3D; m: THREE.Matrix4; color: THREE.Color; x: Float32Array; y: Float32Array; z: Float32Array; top: Float32Array; on: Uint8Array }
/** 바위 한 종류: 지오메트리·재질과, 지오메트리를 단위 구(반지름 1, 중심 원점)로 맞추는 기준 행렬 */
export interface RockVariant { geo: THREE.BufferGeometry; mat: THREE.Material | null; base: THREE.Matrix4 | null }

/**
 * 속도 기준물. 카메라 주변 상자에 월드 고정 해시 위치로 바위·해초를 순환 배치(스트리밍).
 * 수심이 깊을수록 줄고(해초는 ~250m 까지), 해저 근처에서는 바위가 바닥에 앉는다.
 * variants 가 있으면 GLB 바위(변종별 InstancedMesh), null 이면 절차적 변형 구체.
 */
export function ReefField({ envRef, variants }: { envRef: EnvRef; variants: RockVariant[] | null }) {
  const glb = !!variants;
  const V = variants?.length ?? 1;
  const N = glb ? SUB.ROCK_GLB_COUNT : SUB.ROCK_COUNT;
  const perV = Math.ceil(N / V);
  const rocks = useRef<(THREE.InstancedMesh | null)[]>([]);
  const kelp = useRef<THREE.InstancedMesh>(null);
  const shader = useRef<Shader | null>(null);
  const work = useRef<Work | null>(null);
  const procGeo = useMemo(() => makeRockGeometry(), []);
  const kelpGeo = useMemo(() => makeKelpGeometry(), []);
  const kelpMat = useMemo(() => makeKelpMaterial((s) => { shader.current = s; }), []);
  const data = useMemo(() => {
    const r = seeded(2024);
    const L = SUB.REEF_BOX;
    return {
      rock: Array.from({ length: SUB.ROCK_COUNT }, () => ({ x: r() * L, y: r() * L, z: r() * L, s: 1 + r() * 2.5, h: 0.8 + r() * 2.2, rot: r() * 6.28, sh: 0.7 + r() * 0.5 })),
      kelp: Array.from({ length: SUB.KELP_COUNT }, () => ({ jx: r() - 0.5, jz: r() - 0.5, h: 2 + r() * 5, rot: r() * 6.28 })),
    };
  }, []);

  useFrame(({ camera, clock }) => {
    const K = kelp.current;
    if (!K) return;
    const w = (work.current ??= {
      dummy: new THREE.Object3D(), m: new THREE.Matrix4(), color: new THREE.Color(),
      x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), top: new Float32Array(N), on: new Uint8Array(N),
    });
    if (shader.current) shader.current.uniforms.uTime.value = clock.elapsedTime;
    const e = envRef.current, L = SUB.REEF_BOX, cp = camera.position;
    const nearFloor = THREE.MathUtils.clamp(1 - (cp.y - GROUND_Y) / 80, 0, 1);
    const dens = Math.max(THREE.MathUtils.lerp(1, 0.15, Math.min(1, e.depth / 1500)), nearFloor);
    const kdens = Math.max(0, 1 - e.depth / SUB.KELP_MAX_DEPTH);
    for (let i = 0; i < N; i++) {
      const d = data.rock[i];
      const x = wrap(d.x, cp.x, L), z = wrap(d.z, cp.z, L);
      let y = wrap(d.y, cp.y, L);
      const hh = glb ? Math.min(d.h, 1.5) : d.h; // GLB 는 텍스처가 늘어나지 않게 높이 비율 제한
      const sy = d.s * hh;
      if (nearFloor > 0.3 && i % 2 === 0) y = GROUND_Y + sy * 0.4; // 해저에선 바닥에 앉힌다
      const near = Math.hypot(x - cp.x, z - cp.z) < d.s + 6; // 카메라 바로 옆 바위는 시야를 막으므로 숨김
      const on = (i + 0.5) / N < dens && !near && y + sy < -1 && y - sy > GROUND_Y - 1;
      w.on[i] = on ? 1 : 0; w.x[i] = x; w.y[i] = y; w.z[i] = z; w.top[i] = y + sy * 0.8;
      w.dummy.position.set(x, y, z);
      w.dummy.rotation.set(0, d.rot, 0);
      w.dummy.scale.set(on ? d.s : 0, on ? sy : 0, on ? d.s : 0);
      w.dummy.updateMatrix();
      const v = i % V, mesh = rocks.current[v];
      if (!mesh) continue;
      const base = variants?.[v].base;
      mesh.setMatrixAt(Math.floor(i / V), base ? w.m.multiplyMatrices(w.dummy.matrix, base) : w.dummy.matrix);
      if (!glb) mesh.setColorAt(i, w.color.setRGB(0.32 * d.sh, 0.3 * d.sh, 0.27 * d.sh));
    }
    for (const mesh of rocks.current) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (let k = 0; k < SUB.KELP_COUNT; k++) {
      const d = data.kelp[k], i = k % N;
      const on = w.on[i] === 1 && (k + 0.5) / SUB.KELP_COUNT < kdens && w.top[i] > GROUND_Y;
      const rs = data.rock[i].s;
      w.dummy.position.set(w.x[i] + d.jx * rs * 0.8, w.top[i] - 0.3, w.z[i] + d.jz * rs * 0.8);
      w.dummy.rotation.set(0, d.rot, 0);
      w.dummy.scale.set(on ? 1 : 0, on ? d.h : 0, 1);
      w.dummy.updateMatrix();
      K.setMatrixAt(k, w.dummy.matrix);
    }
    K.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      {Array.from({ length: V }, (_, v) => (
        <instancedMesh
          key={v}
          ref={(m) => { rocks.current[v] = m; }}
          args={[variants?.[v].geo ?? procGeo, variants?.[v].mat ?? undefined, perV]}
          frustumCulled={false}
        >
          {!glb && <meshStandardMaterial roughness={1} flatShading />}
        </instancedMesh>
      ))}
      <instancedMesh ref={kelp} args={[kelpGeo, kelpMat, SUB.KELP_COUNT]} frustumCulled={false} />
    </>
  );
}

const meshoptLoader = (l: { setMeshoptDecoder: (d: unknown) => unknown }) => { l.setMeshoptDecoder(MeshoptDecoder); };
const ROCK_URL = '/env/rocks/rock_moss_set_02.glb'; // Poly Haven CC0, 변종 7개(각 ~8k 삼각형)

function GlbReef({ envRef }: { envRef: EnvRef }) {
  const gltf = useGLTF(ROCK_URL, false, true, meshoptLoader);
  const variants = useMemo(() => {
    gltf.scene.updateMatrixWorld(true);
    const out: RockVariant[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const box = new THREE.Box3().setFromObject(m);
      const c = box.getCenter(new THREE.Vector3()), half = Math.max(...box.getSize(new THREE.Vector3()).toArray()) / 2 || 1;
      // 정규화(중심 원점·반지름 1) × 노드 월드행렬. 양자화 복원 변환이 노드에 있으므로 geometry 는 건드리지 않는다
      const base = new THREE.Matrix4().makeScale(1 / half, 1 / half, 1 / half)
        .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z))
        .multiply(m.matrixWorld);
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.metalness = 0; mat.roughness = Math.max(mat.roughness, 0.7);
      out.push({ geo: m.geometry, mat, base });
    });
    return out;
  }, [gltf.scene]);
  return <ReefField envRef={envRef} variants={variants.length ? variants : null} />;
}

/** 암초: GLB 바위가 로드되면 교체, 로딩 중·실패 시 절차적 바위 */
export function Reef({ envRef }: { envRef: EnvRef }) {
  const fallback = <ReefField envRef={envRef} variants={null} />;
  return (
    <LoadBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <GlbReef envRef={envRef} />
      </Suspense>
    </LoadBoundary>
  );
}

const coneGeo = () => new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0);

/** 눈에 보이는 헤드라이트 볼류메트릭 빔 (가산혼합 원뿔). 깊을수록 선명, 사거리 연동 */
export function HeadlightBeam({ envRef }: { envRef: EnvRef }) {
  const g = useRef<THREE.Group>(null);
  const mat = useRef<THREE.ShaderMaterial>(null);
  const geo = useMemo(() => coneGeo(), []);
  useFrame(({ camera }) => {
    const grp = g.current, m = mat.current;
    if (!grp || !m) return;
    const e = envRef.current;
    const len = e.headlightDist;
    grp.position.copy(camera.position);
    grp.quaternion.copy(camera.quaternion);
    grp.children[0].position.set(0, -0.5, 0); // 램프를 카메라 약간 아래에
    grp.children[0].scale.set(len * Math.tan(0.5), len, len * Math.tan(0.5));
    m.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      SUB.BEAM_MIN, SUB.BEAM_MAX, THREE.MathUtils.smoothstep(e.depth, SUB.BEAM_START_DEPTH, SUB.BEAM_FULL_DEPTH),
    );
  });
  return (
    <group ref={g}>
      <mesh geometry={geo} rotation-x={Math.PI / 2} renderOrder={3}>
        <BeamMat color="#fff3cf" power={1.2} ref={mat} />
      </mesh>
    </group>
  );
}
