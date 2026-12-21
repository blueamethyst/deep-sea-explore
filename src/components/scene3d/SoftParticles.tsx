'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SUB } from './subConfig';
import type { EnvState } from './envState';

const VERT = `
attribute vec3 iPos; attribute vec2 iRnd;
uniform vec3 uCam; uniform float uTime, uSize, uStreak, uBox, uFall, uBlink, uRange, uLit;
varying vec2 vC; varying float vA;
void main(){
  vec3 p = iPos * uBox;
  p.y -= uTime * uFall;
  p.x += sin(uTime*0.3 + iRnd.x*20.) * 0.4;
  vec3 lo = uCam - 0.5*uBox;
  vec3 base = lo + mod(p - lo, uBox);
  vec4 mv = viewMatrix * vec4(base, 1.);
  float dist = length(mv.xyz);
  vec2 u2 = (viewMatrix * vec4(0.,1.,0.,0.)).xy; float l = length(u2);
  u2 = l > 0.2 ? u2 / l : vec2(0.,1.);
  vec2 perp = vec2(-u2.y, u2.x);
  float s = uSize * (0.5 + 1.2 * iRnd.y * iRnd.y * iRnd.y); // 큰 입자는 드물게
  vec2 c = position.xy;
  mv.xy += perp * c.x * s + u2 * c.y * (s + uStreak);
  gl_Position = projectionMatrix * mv;
  vC = c;
  float blink = mix(1., 0.5 + 0.5*sin(uTime*1.5 + iRnd.x*50.), uBlink);
  // 헤드라이트 원뿔(반각 0.5rad, 사거리 uRange) 안의 입자는 밝게: 빔이 입자로 눈에 보이게 한다
  float cs = dot(mv.xyz / dist, vec3(0.,0.,-1.));
  float lit = smoothstep(cos(0.5), cos(0.3), cs) * max(0., 1. - dist / uRange);
  vA = (1. - smoothstep(uBox*0.25, uBox*0.5, dist)) * smoothstep(0.8, 3.0, dist) * blink * (1. + uLit * lit);
}`;
const FRAG = `
uniform vec3 uColor; uniform float uOpacity; varying vec2 vC; varying float vA;
void main(){ float a = 1. - smoothstep(0.15, 1., length(vC)); a *= a; gl_FragColor = vec4(uColor, a * vA * uOpacity); }`;

/**
 * 부드러운 원형 스프라이트 입자 (InstancedBufferGeometry 한 번의 드로우콜).
 * 월드에 고정돼 카메라 주변 상자 안에서 순환하므로 이동 시 시차가 자연스럽고,
 * 수직속도에 비례해 세로로 길어진다. kind='bio' 는 심해 청록 생물발광(깜박임).
 */
export default function SoftParticles({ kind, envRef }: { kind: 'snow' | 'bio'; envRef: { current: EnvState } }) {
  const bio = kind === 'bio';
  const count = bio ? SUB.BIO_COUNT : SUB.SNOW_COUNT;
  const mat = useRef<THREE.ShaderMaterial>(null);
  const { pos, rnd } = useMemo(() => {
    const pos = new Float32Array(count * 3), rnd = new Float32Array(count * 2);
    let s = bio ? 777 : 4242;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < pos.length; i++) pos[i] = r();
    for (let i = 0; i < rnd.length; i++) rnd[i] = r();
    return { pos, rnd };
  }, [count, bio]);
  const uniforms = useMemo(
    () => ({
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uSize: { value: bio ? 0.06 : 0.03 },
      uStreak: { value: 0 }, uBox: { value: SUB.PARTICLE_BOX }, uFall: { value: bio ? 0.02 : 0.12 },
      uBlink: { value: bio ? 1 : 0 }, uRange: { value: 40 }, uLit: { value: 0 }, uColor: { value: new THREE.Color(bio ? '#3dffd0' : '#cfe8ff') }, uOpacity: { value: 0.8 },
    }),
    [bio],
  );
  useFrame(({ camera, clock }) => {
    const m = mat.current;
    if (!m) return;
    const e = envRef.current;
    m.uniforms.uCam.value.copy(camera.position);
    m.uniforms.uTime.value = clock.elapsedTime;
    m.uniforms.uRange.value = e.headlightDist;
    m.uniforms.uLit.value = 1 + 5 * THREE.MathUtils.smoothstep(e.depth, SUB.BEAM_START_DEPTH, SUB.BEAM_FULL_DEPTH);
    m.uniforms.uStreak.value = Math.min(0.5, Math.abs(e.vy) * (bio ? 0.025 : 0.02));
    m.uniforms.uOpacity.value = bio
      ? THREE.MathUtils.smoothstep(e.depth, SUB.BIO_START_DEPTH, SUB.BIO_START_DEPTH + 300) * 0.6
      : 0.5 * Math.max(0.5, 1 - e.depth / 8000);
  });
  return (
    <mesh frustumCulled={false} renderOrder={5}>
      <instancedBufferGeometry instanceCount={count}>
        <bufferAttribute attach="attributes-position" args={[new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3]} />
        <bufferAttribute attach="index" args={[new Uint16Array([0, 1, 2, 0, 2, 3]), 1]} />
        <instancedBufferAttribute attach="attributes-iPos" args={[pos, 3]} />
        <instancedBufferAttribute attach="attributes-iRnd" args={[rnd, 2]} />
      </instancedBufferGeometry>
      <shaderMaterial ref={mat} uniforms={uniforms} vertexShader={VERT} fragmentShader={FRAG} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
    </mesh>
  );
}
