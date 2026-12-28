import * as THREE from 'three';
import { CHUNK, CHUNKS, HEIGHT_SCALE, MAP_SIZE } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

export function makeDetailTexture(): THREE.CanvasTexture {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // tileable multi-frequency hash noise
      let v = 0;
      let amp = 0.5;
      let f = 4;
      for (let o = 0; o < 4; o++) {
        const fx = (x / S) * f;
        const fy = (y / S) * f;
        const x0 = Math.floor(fx) % f;
        const y0 = Math.floor(fy) % f;
        const x1 = (x0 + 1) % f;
        const y1 = (y0 + 1) % f;
        const tx = fx - Math.floor(fx);
        const ty = fy - Math.floor(fy);
        const h = (a: number, b: number) => {
          const n = Math.sin(a * 127.1 + b * 311.7 + o * 74.7) * 43758.5453;
          return n - Math.floor(n);
        };
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const a = h(x0, y0) + (h(x1, y0) - h(x0, y0)) * sx;
        const b = h(x0, y1) + (h(x1, y1) - h(x0, y1)) * sx;
        v += (a + (b - a) * sy) * amp;
        amp *= 0.55;
        f *= 2;
      }
      const g = 214 + Math.floor(v * 42);
      const i = (y * S + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = Math.max(0, g - 4);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const N = CHUNK + 1;
const HALO = CHUNK + 3;
const CS = MAP_SIZE + 1;

export class TerrainRenderer {
  group = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  private mat: THREE.MeshStandardMaterial;
  private uTime = { value: 0 };
  private cornerH = new Float32Array(CS * CS);
  private heightVer = -1;
  private rebuildBudget = 4;

  constructor(private engine: GameEngine) {
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      map: makeDetailTexture(),
    });
    this.mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aLava;\nvarying float vLava;\nvarying vec3 vWPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLava = aLava;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vLava;\nvarying vec3 vWPos;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          if (vLava > 0.01) {
            float pulse = 0.72 + 0.28 * sin(uTime * 2.6 + vWPos.x * 1.7 + vWPos.z * 1.3);
            float crust = smoothstep(0.35, 0.75, sin(vWPos.x * 5.1 + vWPos.z * 4.3 + sin(vWPos.z * 2.1)));
            totalEmissiveRadiance += vec3(1.0, 0.36, 0.07) * vLava * pulse * (2.6 - crust * 1.3);
          }`,
        );
    };
    this.mat.customProgramCacheKey = () => 'godbox-terrain-lava';

    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) {
      const geo = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  setShadows(on: boolean): void {
    for (const m of this.meshes) m.castShadow = on;
  }

  private ensureHeights(): void {
    const w = this.engine.world;
    if (this.heightVer === w.terrainVersion) return;
    this.heightVer = w.terrainVersion;
    const e = w.elev;
    const ch = this.cornerH;
    for (let gz = 0; gz < CS; gz++) {
      const z0 = Math.max(0, gz - 1);
      const z1 = Math.min(MAP_SIZE - 1, gz);
      for (let gx = 0; gx < CS; gx++) {
        const x0 = Math.max(0, gx - 1);
        const x1 = Math.min(MAP_SIZE - 1, gx);
        const h = (e[z0 * MAP_SIZE + x0] + e[z0 * MAP_SIZE + x1] + e[z1 * MAP_SIZE + x0] + e[z1 * MAP_SIZE + x1]) * 0.25;
        ch[gz * CS + gx] = h * HEIGHT_SCALE;
      }
    }
  }

  private rebuildChunk(ci: number): void {
    const w = this.engine.world;
    const cx = ci % CHUNKS;
    const cy = (ci / CHUNKS) | 0;
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const mesh = this.meshes[ci];
    const ch = this.cornerH;
    const cc = w.cellColor;
    const lv = w.lava;

    const positions = new Float32Array(N * N * 3);
    const normals = new Float32Array(N * N * 3);
    const colors = new Float32Array(N * N * 3);
    const uvs = new Float32Array(N * N * 2);
    const lava = new Float32Array(N * N);

    // local halo heights for normals
    const hs = new Float32Array(HALO * HALO);
    for (let iz = -1; iz <= CHUNK + 1; iz++) {
      const gz = Math.min(CS - 1, Math.max(0, y0 + iz));
      for (let ix = -1; ix <= CHUNK + 1; ix++) {
        const gx = Math.min(CS - 1, Math.max(0, x0 + ix));
        hs[(iz + 1) * HALO + (ix + 1)] = ch[gz * CS + gx];
      }
    }

    for (let iz = 0; iz <= CHUNK; iz++) {
      const gz = Math.min(MAP_SIZE, y0 + iz);
      const zc0 = Math.max(0, Math.min(MAP_SIZE - 1, gz - 1));
      const zc1 = Math.max(0, Math.min(MAP_SIZE - 1, gz));
      for (let ix = 0; ix <= CHUNK; ix++) {
        const gx = Math.min(MAP_SIZE, x0 + ix);
        const xc0 = Math.max(0, Math.min(MAP_SIZE - 1, gx - 1));
        const xc1 = Math.max(0, Math.min(MAP_SIZE - 1, gx));
        const vi = iz * N + ix;
        const hi = (iz + 1) * HALO + (ix + 1);
        const h = hs[hi];
        positions[vi * 3] = gx - 96;
        positions[vi * 3 + 1] = h;
        positions[vi * 3 + 2] = gz - 96;
        // analytic normal from halo
        const dx = (hs[hi + 1] - hs[hi - 1]) * 0.5;
        const dz = (hs[hi + HALO] - hs[hi - HALO]) * 0.5;
        const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
        normals[vi * 3] = -dx * inv;
        normals[vi * 3 + 1] = inv;
        normals[vi * 3 + 2] = -dz * inv;
        uvs[vi * 2] = (gx - 96) / 5.5;
        uvs[vi * 2 + 1] = (gz - 96) / 5.5;
        // avg color / lava of adjacent cells
        const i00 = zc0 * MAP_SIZE + xc0;
        const i10 = zc0 * MAP_SIZE + xc1;
        const i01 = zc1 * MAP_SIZE + xc0;
        const i11 = zc1 * MAP_SIZE + xc1;
        colors[vi * 3] = (cc[i00 * 3] + cc[i10 * 3] + cc[i01 * 3] + cc[i11 * 3]) * 0.25;
        colors[vi * 3 + 1] = (cc[i00 * 3 + 1] + cc[i10 * 3 + 1] + cc[i01 * 3 + 1] + cc[i11 * 3 + 1]) * 0.25;
        colors[vi * 3 + 2] = (cc[i00 * 3 + 2] + cc[i10 * 3 + 2] + cc[i01 * 3 + 2] + cc[i11 * 3 + 2]) * 0.25;
        lava[vi] = Math.min(1, (lv[i00] + lv[i10] + lv[i01] + lv[i11]) * 0.25);
      }
    }

    const idx = new Uint16Array(CHUNK * CHUNK * 6);
    let k = 0;
    for (let iz = 0; iz < CHUNK; iz++) {
      for (let ix = 0; ix < CHUNK; ix++) {
        const a = iz * N + ix;
        const b = a + 1;
        const c = a + N;
        const d = c + 1;
        idx[k++] = a; idx[k++] = c; idx[k++] = b;
        idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('aLava', new THREE.BufferAttribute(lava, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(x0 - 96, -2, y0 - 96),
      new THREE.Vector3(x0 + CHUNK - 96, HEIGHT_SCALE + 4, y0 + CHUNK - 96),
    );
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(x0 + CHUNK / 2 - 96, 6, y0 + CHUNK / 2 - 96),
      Math.sqrt(CHUNK * CHUNK * 0.5 + 100),
    );
    const old = mesh.geometry;
    mesh.geometry = geo;
    old.dispose();
  }

  rebuildAll(): void {
    this.heightVer = -1;
    const w = this.engine.world;
    this.ensureHeights();
    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) this.rebuildChunk(ci);
    w.dirty.fill(0);
  }

  update(time: number): void {
    this.uTime.value = time;
    const w = this.engine.world;
    let dirtyAny = false;
    for (let i = 0; i < w.dirty.length; i++) {
      if (w.dirty[i]) { dirtyAny = true; break; }
    }
    if (!dirtyAny) return;
    this.ensureHeights();
    let budget = this.rebuildBudget;
    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) {
      if (!w.dirty[ci]) continue;
      this.rebuildChunk(ci);
      w.dirty[ci] = 0;
      if (--budget <= 0) break;
    }
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
    }
    this.mat.dispose();
  }
}
