#!/usr/bin/env node
// GLB 최적화: node scripts/optimize-glb.mjs <입력폴더> <출력폴더> [--max-tris 50000] [--tex 1024]
// meshopt 압축(Draco 금지: iPad 메모리), 텍스처 webp + 최대 1024, 면 수 상한(기본 5만) 초과 시 단순화.
// 출력 폴더가 public/ 아래이면 src/components/scene3d/models.manifest.json 을 출력 폴더의 *.glb 기준으로 갱신한다.
// 사용 예: node scripts/optimize-glb.mjs public/models-staging/gen public/models
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : Number(args.splice(i, 2)[1]); };
const maxTris = opt('--max-tris', 50000);
const texSize = opt('--tex', 1024);
const [inDir, outDir] = args;
if (!inDir || !outDir) { console.error('usage: optimize-glb.mjs <inDir> <outDir>'); process.exit(1); }
mkdirSync(outDir, { recursive: true });

/** GLB JSON 청크의 accessor 개수로 삼각형 수 계산 (압축 여부와 무관하게 동작) */
export function countTris(file) {
  const b = readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB: ' + file);
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  let n = 0;
  for (const m of json.meshes ?? []) for (const p of m.primitives ?? []) {
    if ((p.mode ?? 4) !== 4) continue;
    const acc = json.accessors[p.indices ?? p.attributes.POSITION];
    n += Math.floor(acc.count / 3);
  }
  return n;
}

const cli = (a) => execFileSync('npx', ['-y', '@gltf-transform/cli@4', ...a], { stdio: 'inherit' });
const files = readdirSync(inDir).filter((f) => f.toLowerCase().endsWith('.glb'));
for (const f of files) {
  const src = join(inDir, f), dst = join(outDir, f);
  const tris = countTris(src);
  const ratio = tris > maxTris ? Math.min(1, (maxTris / tris) * 0.95) : 0; // optimize 의 simplify-ratio 는 정점 비율
  const a = ['optimize', src, dst, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', String(texSize)];
  if (ratio > 0) a.push('--simplify-ratio', String(ratio), '--simplify-error', '1');
  console.log(`${f}: ${tris} tris${ratio ? ` -> simplify ${ratio.toFixed(2)}` : ''}`);
  try {
    cli(a);
    const after = countTris(dst);
    if (after > maxTris) console.warn(`  경고: ${f} 최적화 후에도 ${after} tris (상한 ${maxTris})`);
  } catch (e) { console.error(`  실패: ${f}: ${e.message}`); }
}

// 매니페스트: 출력 폴더가 public/ 아래일 때만 (파일 존재 기반)
const pub = resolve('public');
const rel = relative(pub, resolve(outDir));
if (!rel.startsWith('..')) {
  const manifestPath = resolve('src/components/scene3d/models.manifest.json');
  const prev = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const urlBase = '/' + rel.split(sep).join('/');
  for (const f of readdirSync(outDir).filter((x) => x.endsWith('.glb'))) {
    const id = basename(f, '.glb');
    const old = prev[id];
    prev[id] = typeof old === 'object' ? { ...old, url: `${urlBase}/${f}` } : `${urlBase}/${f}`; // yaw 보정 유지
  }
  writeFileSync(manifestPath, JSON.stringify(prev, null, 2) + '\n');
  console.log('manifest 갱신:', Object.keys(prev).length, '종');
}
