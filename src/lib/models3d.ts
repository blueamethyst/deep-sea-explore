import * as THREE from 'three';
import manifest from '@/components/scene3d/models.manifest.json';

/**
 * 종 id -> GLB 매니페스트. models.manifest.json 은 scripts/optimize-glb.mjs 가
 * 출력 폴더의 *.glb 파일 존재 여부를 보고 생성한다 (파일 있는 종만 등재).
 * 값은 URL 문자열 또는 { url, yaw } (yaw: 모델 정면이 +Z 가 아닐 때 보정, 라디안).
 */
export interface ModelEntry {
  url: string;
  yaw: number;
}

const raw = manifest as Record<string, string | { url: string; yaw?: number }>;

export function getModelEntry(id: string): ModelEntry | null {
  const e = raw[id];
  if (!e) return null;
  return typeof e === 'string' ? { url: e, yaw: 0 } : { url: e.url, yaw: e.yaw ?? 0 };
}

/** size_cm -> 월드 길이(m). 1 unit = 1 m. 극단값은 장면이 깨지지 않게 제한 */
export function sizeToMeters(sizeCm: number): number {
  return THREE.MathUtils.clamp(sizeCm / 100, 0.12, 30);
}

/** 바닥에 붙어 움직이는 종류는 발 밑(bbox 최저점)을 기준점으로 삼는다 */
export function isGrounded(animationType: string): boolean {
  return animationType === 'crawl' || animationType === 'climb' || animationType === 'walk' || animationType === 'hop';
}

/**
 * 모델 정규화: 가장 긴 변이 sizeM 이 되도록 scale, 기준점을 원점으로 옮길 offset 계산.
 * 규약: glTF 정면 = +Z, 위 = +Y. 헤엄 방향도 +Z 로 맞추므로 모델 쪽 회전은 yaw 보정뿐.
 */
export function normalizeModel(root: THREE.Object3D, sizeM: number, grounded: boolean) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z) || 1;
  const scale = sizeM / longest;
  const offset = new THREE.Vector3(-center.x, grounded ? -box.min.y : -center.y, -center.z).multiplyScalar(scale);
  return { scale, offset };
}

/**
 * 사진 URL 후보 (앞이 우선). Wikimedia 썸네일은 표준 폭(250/330/500/960)만 허용하고
 * 데이터의 400px 는 HTTP 400 이므로 500px 로 바꾼다. 직접 로드(CORS *) 실패 시 next/image 프록시.
 */
export function photoCandidates(photoUrl?: string): string[] {
  if (!photoUrl) return [];
  const u = photoUrl.replace(/\/(\d+)px-/, '/500px-');
  return [u, `/_next/image?url=${encodeURIComponent(u)}&w=640&q=75`];
}
