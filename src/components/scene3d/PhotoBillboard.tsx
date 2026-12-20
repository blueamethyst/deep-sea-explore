'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { photoCandidates } from '@/lib/models3d';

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
  grad.addColorStop(0.7, '#fff');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  edgeMap = new THREE.CanvasTexture(c);
  return edgeMap;
}

/** 사진 로드: 후보 URL을 순서대로 시도. 모두 실패하면 null 유지(호출부가 자리표시자 표시) */
function usePhoto(photoUrl?: string) {
  const urls = useMemo(() => photoCandidates(photoUrl), [photoUrl]);
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let dead = false;
    let loaded: THREE.Texture | null = null;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const attempt = (i: number) => {
      if (i >= urls.length) return;
      loader.load(urls[i], (t) => {
        if (dead) return t.dispose();
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        loaded = t;
        setTex(t);
      }, undefined, () => attempt(i + 1));
    };
    attempt(0);
    return () => {
      dead = true;
      loaded?.dispose(); // iPad 메모리: 사라진 개체의 텍스처는 즉시 해제
    };
  }, [urls]);
  return tex;
}

/** 모델 없는 종의 사진 빌보드. 긴 변 = sizeM, 항상 카메라를 향한다. 로드 전·실패 시 fallback */
export default function PhotoBillboard({ photoUrl, sizeM, fallback }: { photoUrl?: string; sizeM: number; fallback: ReactNode }) {
  const tex = usePhoto(photoUrl);
  if (!tex) return <>{fallback}</>;
  const img = tex.image as { width: number; height: number };
  const aspect = img.width / img.height;
  const w = aspect >= 1 ? sizeM : sizeM * aspect;
  const h = aspect >= 1 ? sizeM / aspect : sizeM;
  return (
    <Billboard>
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={tex} alphaMap={getEdgeMap()} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}
