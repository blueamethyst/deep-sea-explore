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
const GROUND_Y = FLOOR_Y - SUB.GROUND_OFFSET; // 실제 해저 면: 잠수정 4m 아래라 바닥에 닿아도 지면이 보인다
const seeded = (seed: number) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const wrap = (o: number, c: number, L: number) => {
  const lo = c - L / 2; // o(0..L 기준 고정 위치)를 카메라 주변 [lo, lo+L) 로 접어 넣는다
  return lo + ((((o - lo) % L) + L) % L);
};

// ---------- 빔 (빛줄기·헤드라이트 공용): 가산혼합 + 가장자리 페이드 ----------
const BEAM_V = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const BEAM_F = `uniform vec3 uColor; uniform float uOpacity, uPow, uEdge, uTop; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ float f = abs(dot(normalize(vN), normalize(vV)));
    float a = uOpacity * pow(f, uEdge) * pow(vUv.y, uPow) * (1. - uTop * smoothstep(0.82, 1., vUv.y)) * smoothstep(0.5, 4., length(vV));
    gl_FragColor = vec4(uColor, a); }`;

function BeamMat({ color, power, edge = 1, topFade = 0, ref }: { color: string; power: number; edge?: number; topFade?: number; ref?: Ref<THREE.ShaderMaterial> }) {
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.2 }, uPow: { value: power }, uEdge: { value: edge }, uTop: { value: topFade } }), [color, power, edge, topFade]);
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
    return Array.from({ length: SUB.RAYS_COUNT }, () => ({ x: r() * 70, z: r() * 70, w: 0.7 + r() * 1.3, tilt: 0.12 + r() * 0.1, ph: r() * 6 }));
  }, []);
  useFrame(({ camera, clock }) => {
    const g = group.current;
    if (!g) return;
    const o = Math.max(0, 1 - envRef.current.depth / SUB.RAYS_FADE_DEPTH);
    g.visible = o > 0.01;
    mats.current.forEach((m) => { m.uniforms.uOpacity.value = 0.1 * o * o; }); // 제곱으로 더 빨리 사라짐
    g.children.forEach((c, i) => {
      const r = rays[i];
      c.position.set(wrap(r.x, camera.position.x, 70), -30, wrap(r.z, camera.position.z, 70));
      c.rotation.z = r.tilt + Math.sin(clock.elapsedTime * 0.25 + r.ph) * 0.05;
      c.rotation.x = Math.sin(clock.elapsedTime * 0.18 + r.ph * 2) * 0.03;
    });
  });
  return (
    <group ref={group}>
      {rays.map((r, i) => (
        <mesh key={i} scale={[r.w, 1, r.w]} renderOrder={2}>
          <cylinderGeometry args={[0.5, 1.1, 60, 16, 1, true]} />
          <BeamMat color="#dff0ff" power={1.2} edge={2.6} topFade={1} ref={(m) => { if (m) mats.current[i] = m; }} />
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

function patchCanvas() {
  // 저해상도 랜덤 -> 부드럽게 확대 -> 문턱값으로 얼룩(자갈 패치) 마스크. alphaMap 은 녹색 채널을 쓴다
  const lo = document.createElement('canvas'); lo.width = lo.height = 8;
  const g0 = lo.getContext('2d')!;
  const r = seeded(555);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = Math.floor(r() * 255); g0.fillStyle = `rgb(${v},${v},${v})`; g0.fillRect(x, y, 1, 1); }
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(lo, 0, 0, 128, 128);
  const img = g.getImageData(0, 0, 128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const t = THREE.MathUtils.smoothstep(img.data[i] / 255, 0.42, 0.6) * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = t; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** 해저: 카메라 xz 를 따라다니는 평면 + 월드 고정 텍스처(모래 PBR) 위에 자갈·산호 패치(gravel_coral)를 얼룩으로 섞어 변주 */
export function SeaFloor() {
  const mesh = useRef<THREE.Mesh>(null);
  const proc = useRef<THREE.CanvasTexture>(null);
  const patch = useRef<THREE.CanvasTexture>(null);
  const loaded = useRef<{ t: THREE.Texture; k: number }[]>([]);
  const [ready, setReady] = useState<THREE.Texture[] | null>(null);
  const canvas = useMemo(() => floorCanvas(), []);
  const mask = useMemo(() => patchCanvas(), []);
  // Poly Haven CC0 텍스처(public/env/textures). 로드 전·실패 시 절차적 텍스처 유지
  useEffect(() => {
    const loader = new THREE.TextureLoader();
    const load = (name: string, srgb: boolean, tiles: number) =>
      loader.loadAsync(`/env/textures/${name}.webp`).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(tiles, tiles);
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        loaded.current.push({ t, k: tiles / 600 });
        return t;
      });
    let dead = false;
    const T = SUB.FLOOR_TILES;
    Promise.all([
      load('sand_damp_diff', true, T), load('sand_damp_nor', false, T), load('sand_damp_rough', false, T),
      load('gravel_coral_diff', true, T * 1.3), load('gravel_coral_nor', false, T * 1.3), load('gravel_coral_rough', false, T * 1.3),
    ])
      .then((t) => { if (dead) return t.forEach((x) => x.dispose()); setReady(t); })
      .catch(() => {});
    return () => { dead = true; loaded.current.forEach((x) => x.t.dispose()); loaded.current = []; };
  }, []);
  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m) return;
    m.visible = camera.position.y - GROUND_Y < 60; // 멀면 그리지 않음
    m.position.set(camera.position.x, GROUND_Y, camera.position.z);
    proc.current?.offset.set(camera.position.x / 4, -camera.position.z / 4);
    patch.current?.offset.set(camera.position.x / 40, -camera.position.z / 40);
    loaded.current.forEach(({ t, k }) => t.offset.set(camera.position.x * k, -camera.position.z * k)); // 월드 고정
  });
  return (
    <group>
      <mesh ref={mesh} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[600, 600]} />
        {ready ? (
          <meshStandardMaterial key="sand" map={ready[0]} normalMap={ready[1]} roughnessMap={ready[2]} emissive="#2a2218" />
        ) : (
          <meshStandardMaterial key="proc" roughness={1} emissive="#3a2e22">
            <canvasTexture ref={proc} attach="map" args={[canvas]} wrapS={THREE.RepeatWrapping} wrapT={THREE.RepeatWrapping} repeat={[150, 150]} colorSpace={THREE.SRGBColorSpace} />
          </meshStandardMaterial>
        )}
        {ready && (
          <mesh position={[0, 0, 0.03]}>
            <planeGeometry args={[600, 600]} />
            <meshStandardMaterial map={ready[3]} normalMap={ready[4]} roughnessMap={ready[5]} emissive="#262018" transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2}>
              <canvasTexture ref={patch} attach="alphaMap" args={[mask]} wrapS={THREE.RepeatWrapping} wrapT={THREE.RepeatWrapping} repeat={[15, 15]} />
            </meshStandardMaterial>
          </mesh>
        )}
      </mesh>
    </group>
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

type Affinity = 'proc' | 'shallow' | 'mid' | 'floor';
/** 바위 한 종류. base: 지오메트리를 반지름 1 구로 맞추는 행렬, hy: 정규화 뒤 반높이 비율, count: 인스턴스 수, [smin,smax]: 반지름(m) 범위 */
export interface RockVariant {
  geo: THREE.BufferGeometry | null; mat: THREE.Material | null; base: THREE.Matrix4 | null;
  hy: number; count: number; smin: number; smax: number; aff: Affinity;
}
interface Inst { v: number; local: number; x: number; y: number; z: number; s: number; hv: number; rot: number; sh: number }
interface Work { dummy: THREE.Object3D; m: THREE.Matrix4; color: THREE.Color; x: Float32Array; y: Float32Array; z: Float32Array; top: Float32Array; on: Uint8Array }

const PROC: RockVariant[] = [{ geo: null, mat: null, base: null, hy: 1, count: SUB.ROCK_COUNT, smin: 1, smax: 3.5, aff: 'proc' }];

/**
 * 속도 기준물. 카메라 주변 상자에 월드 고정 해시 위치로 바위·해초를 순환 배치(스트리밍).
 * 변종마다 수심 친화도가 다르다: 이끼 바위(shallow)는 얕은 곳, 바위(mid)는 전 수심, 모래 바위·조개(floor)는 해저 근처만.
 * variants 가 PROC 이면 절차적 변형 구체(로드 실패 폴백).
 */
export function ReefField({ envRef, variants }: { envRef: EnvRef; variants: RockVariant[] }) {
  const rocks = useRef<(THREE.InstancedMesh | null)[]>([]);
  const kelp = useRef<THREE.InstancedMesh>(null);
  const shader = useRef<Shader | null>(null);
  const work = useRef<Work | null>(null);
  const procGeo = useMemo(() => makeRockGeometry(), []);
  const kelpGeo = useMemo(() => makeKelpGeometry(), []);
  const kelpMat = useMemo(() => makeKelpMaterial((s) => { shader.current = s; }), []);
  const data = useMemo(() => {
    const r = seeded(2024), L = SUB.REEF_BOX;
    const inst: Inst[] = [];
    variants.forEach((va, v) => {
      for (let j = 0; j < va.count; j++) {
        inst.push({
          v, local: j, x: r() * L, y: r() * L, z: r() * L, s: va.smin + r() * (va.smax - va.smin),
          hv: va.aff === 'proc' ? 0.8 + r() * 2.2 : 0.8 + r() * 0.5, rot: r() * 6.28, sh: 0.7 + r() * 0.5,
        });
      }
    });
    const kelp = Array.from({ length: SUB.KELP_COUNT }, () => ({ jx: r() - 0.5, jz: r() - 0.5, h: 2 + r() * 5, rot: r() * 6.28 }));
    const hosts = inst.map((_, g) => g).filter((g) => variants[inst[g].v].aff === 'shallow' || variants[inst[g].v].aff === 'proc');
    return { inst, kelp, hosts };
  }, [variants]);

  useFrame(({ camera, clock }) => {
    const K = kelp.current;
    if (!K) return;
    const G = data.inst.length;
    const w = (work.current ??= {
      dummy: new THREE.Object3D(), m: new THREE.Matrix4(), color: new THREE.Color(),
      x: new Float32Array(G), y: new Float32Array(G), z: new Float32Array(G), top: new Float32Array(G), on: new Uint8Array(G),
    });
    if (shader.current) shader.current.uniforms.uTime.value = clock.elapsedTime;
    const e = envRef.current, cp = camera.position;
    const nearFloor = THREE.MathUtils.clamp(1 - (cp.y - GROUND_Y) / 80, 0, 1);
    for (let g = 0; g < G; g++) {
      const d = data.inst[g], va = variants[d.v];
      const Lh = va.aff === 'floor' ? SUB.REEF_BOX * 0.4 : SUB.REEF_BOX; // 해저 바위는 램프 근처에 더 촘촘히
      const x = wrap(d.x, cp.x, Lh), z = wrap(d.z, cp.z, Lh);
      let y = wrap(d.y, cp.y, SUB.REEF_BOX);
      const sy = d.s * d.hv, halfH = va.hy * sy;
      let vis: number;
      if (va.aff === 'shallow') vis = Math.max(0, 1 - e.depth / 1800);
      else if (va.aff === 'floor') vis = nearFloor > 0.25 ? 1 : 0;
      else if (va.aff === 'mid') vis = Math.max(THREE.MathUtils.lerp(0.8, 0.25, Math.min(1, e.depth / 3000)), nearFloor);
      else vis = Math.max(THREE.MathUtils.lerp(1, 0.15, Math.min(1, e.depth / 1500)), nearFloor);
      if (va.aff === 'floor' || (nearFloor > 0.3 && d.local % 2 === 0 && va.aff !== 'shallow')) y = GROUND_Y + halfH * 0.6; // 해저에선 바닥에 앉힌다
      const near = Math.hypot(x - cp.x, z - cp.z) < d.s + 5; // 카메라 바로 옆은 시야를 막으므로 숨김
      const on = (d.local + 0.5) / va.count < vis && !near && y + halfH < -1 && y - halfH > GROUND_Y - 1;
      w.on[g] = on ? 1 : 0; w.x[g] = x; w.y[g] = y; w.z[g] = z; w.top[g] = y + halfH * 0.8;
      w.dummy.position.set(x, y, z);
      w.dummy.rotation.set(0, d.rot, 0);
      w.dummy.scale.set(on ? d.s : 0, on ? sy : 0, on ? d.s : 0);
      w.dummy.updateMatrix();
      const mesh = rocks.current[d.v];
      if (!mesh) continue;
      mesh.setMatrixAt(d.local, va.base ? w.m.multiplyMatrices(w.dummy.matrix, va.base) : w.dummy.matrix);
      if (!va.mat) mesh.setColorAt(d.local, w.color.setRGB(0.32 * d.sh, 0.3 * d.sh, 0.27 * d.sh));
    }
    for (const mesh of rocks.current) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    const kdens = Math.max(0, 1 - e.depth / SUB.KELP_MAX_DEPTH);
    for (let k = 0; k < SUB.KELP_COUNT; k++) {
      const d = data.kelp[k], g = data.hosts.length ? data.hosts[k % data.hosts.length] : -1;
      const on = g >= 0 && w.on[g] === 1 && (k + 0.5) / SUB.KELP_COUNT < kdens && w.top[g] > GROUND_Y;
      const rs = g >= 0 ? data.inst[g].s : 1;
      w.dummy.position.set(g >= 0 ? w.x[g] + d.jx * rs * 0.8 : 0, g >= 0 ? w.top[g] - 0.3 : 0, g >= 0 ? w.z[g] + d.jz * rs * 0.8 : 0);
      w.dummy.rotation.set(0, d.rot, 0);
      w.dummy.scale.set(on ? 1 : 0, on ? d.h : 0, 1);
      w.dummy.updateMatrix();
      K.setMatrixAt(k, w.dummy.matrix);
    }
    K.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      {variants.map((va, v) => (
        <instancedMesh key={v} ref={(m) => { rocks.current[v] = m; }} args={[va.geo ?? procGeo, va.mat ?? undefined, va.count]} frustumCulled={false}>
          {!va.mat && <meshStandardMaterial roughness={1} flatShading />}
        </instancedMesh>
      ))}
      <instancedMesh ref={kelp} args={[kelpGeo, kelpMat, SUB.KELP_COUNT]} frustumCulled={false} />
    </>
  );
}

const meshoptLoader = (l: { setMeshoptDecoder: (d: unknown) => unknown }) => { l.setMeshoptDecoder(MeshoptDecoder); };
// Poly Haven CC0. sand_rocks / boulder 는 원본이 39만·6.6만 정점이라 simplify 한 *_lite 를 쓴다.
const ROCK_SRC: { url: string; take: number; count: number; smin: number; smax: number; aff: Affinity }[] = [
  { url: '/env/rocks/rock_moss_set_01.glb', take: 4, count: 2, smin: 0.8, smax: 2.2, aff: 'shallow' },
  { url: '/env/rocks/rock_moss_set_02.glb', take: 4, count: 2, smin: 0.8, smax: 2.2, aff: 'shallow' },
  { url: '/env/rocks/boulder_01_lite.glb', take: 1, count: 3, smin: 1, smax: 3, aff: 'mid' },
  { url: '/env/rocks/sand_rocks_small_01_lite.glb', take: 1, count: 5, smin: 1.5, smax: 3, aff: 'floor' },
  { url: '/env/rocks/lambis_shell.glb', take: 1, count: 14, smin: 0.4, smax: 0.9, aff: 'floor' },
];

function GlbReef({ envRef }: { envRef: EnvRef }) {
  const gltfs = useGLTF(ROCK_SRC.map((s) => s.url), false, true, meshoptLoader);
  const variants = useMemo(() => {
    const out: RockVariant[] = [];
    gltfs.forEach((gltf, k) => {
      const src = ROCK_SRC[k];
      gltf.scene.updateMatrixWorld(true);
      let n = 0;
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || n >= src.take) return;
        n++;
        const box = new THREE.Box3().setFromObject(m);
        const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
        const half = Math.max(sz.x, sz.y, sz.z) / 2 || 1;
        // 정규화(중심 원점·반지름 1) × 노드 월드행렬. 양자화 복원 변환이 노드에 있으므로 geometry 는 건드리지 않는다
        const base = new THREE.Matrix4().makeScale(1 / half, 1 / half, 1 / half)
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z))
          .multiply(m.matrixWorld);
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.metalness = 0; mat.roughness = Math.max(mat.roughness, 0.7); // TRELLIS 와 같은 비금속 보정
        out.push({ geo: m.geometry, mat, base, hy: sz.y / 2 / half, count: src.count, smin: src.smin, smax: src.smax, aff: src.aff });
      });
    });
    return out;
  }, [gltfs]);
  return <ReefField envRef={envRef} variants={variants.length ? variants : PROC} />;
}

/** 암초: GLB 바위가 로드되면 교체, 로딩 중·실패 시 절차적 바위 */
export function Reef({ envRef }: { envRef: EnvRef }) {
  const fallback = <ReefField envRef={envRef} variants={PROC} />;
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
    grp.rotateX(-e.lampTilt); // 램프와 같은 각도로 빔도 아래로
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
