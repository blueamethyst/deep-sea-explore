'use client';

import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { photoCandidates } from '@/lib/models3d';
import { EnvContext } from './envState';

// 가장자리를 타원형으로 부드럽게 지우는 alphaMap (녹색 채널 사용). 모든 빌보드가 공유
let edgeMap: THREE.CanvasTexture | null = null;
function getEdgeMap() {
  if (edgeMap) return edgeMap;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.35, '#fff');
  grad.addColorStop(0.75, '#000'); // 가장자리를 더 안쪽에서 지워 후광(배경)을 줄인다
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  edgeMap = new THREE.CanvasTexture(c);
  return edgeMap;
}

// 같은 URL 은 텍스처를 공유(무리 개체마다 GPU 텍스처를 새로 만들지 않음). 참조가 0이면 해제
const cache = new Map<string, { tex: THREE.Texture | null; refs: number; waiters: ((t: THREE.Texture) => void)[]; failed?: boolean }>();

function acquire(urls: string[], cb: (t: THREE.Texture) => void): () => void {
  const key = urls[0];
  let e = cache.get(key);
  if (!e) {
    e = { tex: null, refs: 0, waiters: [] };
    cache.set(key, e);
    const entry = e;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const attempt = (i: number) => {
      if (i >= urls.length) { entry.failed = true; return; }
      loader.load(urls[i], (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        entry.tex = t;
        entry.waiters.splice(0).forEach((w) => w(t));
      }, undefined, () => attempt(i + 1));
    };
    attempt(0);
  }
  e.refs++;
  if (e.tex) cb(e.tex); else e.waiters.push(cb);
  const entry = e;
  return () => {
    entry.waiters = entry.waiters.filter((w) => w !== cb);
    if (--entry.refs === 0) { entry.tex?.dispose(); cache.delete(key); } // iPad 메모리: 아무도 안 쓰면 즉시 해제
  };
}

function usePhoto(photoUrl?: string) {
  const urls = useMemo(() => photoCandidates(photoUrl), [photoUrl]);
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => (urls.length ? acquire(urls, setTex) : undefined), [urls]);
  return tex;
}

const _p = new THREE.Vector3();
const _f = new THREE.Vector3();
const _c = new THREE.Color();
const WARM = new THREE.Color(1, 0.96, 0.85);

/** 모델 없는 종의 사진 빌보드. 긴 변 = sizeM, 항상 카메라를 향한다. 로드 전·실패 시 fallback */
export default function PhotoBillboard({ photoUrl, sizeM, fallback }: { photoUrl?: string; sizeM: number; fallback: ReactNode }) {
  const tex = usePhoto(photoUrl);
  const env = useContext(EnvContext);
  const mesh = useRef<THREE.Mesh>(null);
  // 수심 색조 + 환경광 + 헤드라이트에 비친 정도로 밝기를 정해 배경(물)에 녹인다. 안개는 기본 적용
  useFrame(({ camera }) => {
    const o = mesh.current;
    if (!o || !env) return;
    const e = env.current;
    const col = (o.material as THREE.MeshBasicMaterial).color.copy(e.tint).multiplyScalar(e.ambient);
    o.getWorldPosition(_p).sub(camera.position);
    const d = _p.length();
    camera.getWorldDirection(_f);
    const ang = _f.angleTo(_p.divideScalar(d || 1));
    const lit = d < e.headlightDist ? THREE.MathUtils.smoothstep(0.5 - ang, 0, 0.15) * (1 - d / e.headlightDist) : 0;
    col.add(_c.copy(WARM).multiplyScalar(lit * 0.5)); // 가까이서 하얗게 뜨는 후광 억제
    col.r += 0.06; col.g += 0.08; col.b += 0.17; // 완전한 검은 실루엣 방지: 심해에선 물색에 가까운 어두운 청색으로 녹인다
    col.setRGB(Math.min(1, col.r) * 0.9, Math.min(1, col.g) * 0.9, Math.min(1, col.b) * 0.9);
  });
  if (!tex) return <>{fallback}</>;
  const img = tex.image as { width: number; height: number };
  const aspect = img.width / img.height;
  const w = aspect >= 1 ? sizeM : sizeM * aspect;
  const h = aspect >= 1 ? sizeM / aspect : sizeM;
  return (
    <Billboard>
      <mesh ref={mesh}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={tex} alphaMap={getEdgeMap()} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}
