import * as THREE from 'three';
import { CHUNK, CHUNKS, HEIGHT_SCALE, MAP_SIZE, SEA_LEVEL } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

const N = CHUNK + 1;

const VERT = /* glsl */ `
attribute float aDepth;
attribute float aShore;
uniform float uTime;
uniform float uWind;
varying float vDepth;
varying float vShore;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vDepth = aDepth;
  vShore = aShore;
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  float w = clamp(aDepth * 14.0, 0.08, 1.0);
  float wave = sin(wp.x * 0.42 + uTime * 1.25 + wp.z * 0.23) * 0.055
             + sin(wp.z * 0.6 - uTime * 1.05 + wp.x * 0.17) * 0.042
             + sin((wp.x + wp.z) * 0.95 + uTime * 1.9) * 0.02;
  p.y += wave * w * aShore * (0.55 + uWind * 0.5);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform float uDay;
varying float vDepth;
varying float vShore;
varying vec3 vWorld;
#include <common>
#include <fog_pars_fragment>
void main() {
  if (vShore < 0.01) discard;
  float d = clamp(vDepth * 16.0, 0.0, 1.0);
  vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 0.5, d));
  // procedural ripple normal
  float wx = sin(vWorld.x * 1.7 + uTime * 1.6) * 0.5 + sin(vWorld.z * 2.3 - uTime * 1.2 + vWorld.x * 0.7) * 0.5;
  float wz = cos(vWorld.z * 1.9 + uTime * 1.4) * 0.5 + cos(vWorld.x * 2.1 - uTime * 1.9 + vWorld.z * 0.6) * 0.5;
  vec3 n = normalize(vec3(wx * 0.24, 1.0, wz * 0.24));
  vec3 viewDir = normalize(cameraPosition - vWorld);
  vec3 h = normalize(uSunDir + viewDir);
  float nh = max(dot(n, h), 0.0);
  float spec = pow(nh, 70.0) * 1.4 + pow(nh, 420.0) * 3.2;
  // foam near shore + moving lines
  float fn = sin(vWorld.x * 2.6 + vWorld.z * 1.9 + uTime * 0.9) * 0.5 + 0.5;
  float foam = smoothstep(0.13, 0.0, d) * (0.5 + 0.5 * fn) * 0.8;
  foam += smoothstep(0.97, 1.0, fn) * smoothstep(0.14, 0.02, d) * 0.85;
  // drifting foam streaks on deeper water
  float streak = smoothstep(0.92, 1.0, sin(vWorld.x * 0.45 + vWorld.z * 0.9 + uTime * 0.35 + sin(vWorld.z * 0.3) * 2.0) * 0.5 + 0.5) * d * 0.18;
  foam = clamp(foam + streak, 0.0, 1.0);
  col = mix(col, uFoam, foam);
  col += uSunColor * spec * (0.25 + uDay * 0.75);
  float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
  col = mix(col, uSky, fres * 0.38);
  float alpha = mix(0.4, 0.93, smoothstep(0.0, 0.45, d));
  alpha = max(alpha, foam * 0.85);
  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class WaterRenderer {
  group = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  private mat: THREE.ShaderMaterial;
  private uTime = { value: 0 };
  private uWind = { value: 0.5 };

  constructor(private engine: GameEngine) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uWind: { value: 0.5 },
          uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
          uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
          uSky: { value: new THREE.Color(0.5, 0.7, 0.9) },
          uDeep: { value: new THREE.Color(0.02, 0.13, 0.28) },
          uShallow: { value: new THREE.Color(0.06, 0.45, 0.55) },
          uFoam: { value: new THREE.Color(0.85, 0.95, 0.98) },
          uDay: { value: 1 },
        },
      ]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.mat.uniforms.uTime = this.uTime;
    this.mat.uniforms.uWind = this.uWind;

    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) {
      const geo = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  setLighting(
    sunDir: THREE.Vector3, sunColor: THREE.Color, sky: THREE.Color,
    deep: THREE.Color, shallow: THREE.Color, foam: THREE.Color, day: number,
  ): void {
    const u = this.mat.uniforms;
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    (u.uSky.value as THREE.Color).copy(sky);
    (u.uDeep.value as THREE.Color).copy(deep);
    (u.uShallow.value as THREE.Color).copy(shallow);
    (u.uFoam.value as THREE.Color).copy(foam);
    u.uDay.value = day;
  }

  private rebuildChunk(ci: number): void {
    const w = this.engine.world;
    const cx = ci % CHUNKS;
    const cy = (ci / CHUNKS) | 0;
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const mesh = this.meshes[ci];
    // any water in chunk?
    let any = false;
    for (let y = y0; y < y0 + CHUNK && !any; y++) {
      for (let x = x0; x < x0 + CHUNK; x++) {
        if (w.isWater(y * MAP_SIZE + x)) { any = true; break; }
      }
    }
    if (!any) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    const positions = new Float32Array(N * N * 3);
    const depth = new Float32Array(N * N);
    const shore = new Float32Array(N * N);

    for (let iz = 0; iz <= CHUNK; iz++) {
      const gz = Math.min(MAP_SIZE, y0 + iz);
      const zc0 = Math.max(0, Math.min(MAP_SIZE - 1, gz - 1));
      const zc1 = Math.max(0, Math.min(MAP_SIZE - 1, gz));
      for (let ix = 0; ix <= CHUNK; ix++) {
        const gx = Math.min(MAP_SIZE, x0 + ix);
        const xc0 = Math.max(0, Math.min(MAP_SIZE - 1, gx - 1));
        const xc1 = Math.max(0, Math.min(MAP_SIZE - 1, gx));
        const cells = [
          zc0 * MAP_SIZE + xc0, zc0 * MAP_SIZE + xc1,
          zc1 * MAP_SIZE + xc0, zc1 * MAP_SIZE + xc1,
        ];
        let ground = 0;
        let waterCnt = 0;
        let sea = false;
        let inlandMax = 0;
        for (let k = 0; k < 4; k++) {
          const c = cells[k];
          ground += w.elev[c];
          const lv = w.waterAt(c);
          if (lv >= 0) {
            waterCnt++;
            if (w.elev[c] < SEA_LEVEL) sea = true;
            else if (lv > inlandMax) inlandMax = lv;
          }
        }
        ground *= 0.25;
        const vi = iz * N + ix;
        positions[vi * 3] = gx - 96;
        positions[vi * 3 + 2] = gz - 96;
        if (waterCnt === 0) {
          positions[vi * 3 + 1] = ground * HEIGHT_SCALE - 0.8;
          depth[vi] = 0;
          shore[vi] = 0;
        } else {
          const level = sea ? SEA_LEVEL : Math.max(inlandMax, ground + 0.002);
          positions[vi * 3 + 1] = level * HEIGHT_SCALE + 0.02;
          depth[vi] = Math.max(0.004, level - ground);
          shore[vi] = 1;
        }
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
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    geo.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(x0 - 96, 0, y0 - 96),
      new THREE.Vector3(x0 + CHUNK - 96, HEIGHT_SCALE, y0 + CHUNK - 96),
    );
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(x0 + CHUNK / 2 - 96, 4, y0 + CHUNK / 2 - 96),
      Math.sqrt(CHUNK * CHUNK * 0.5 + 64),
    );
    const old = mesh.geometry;
    mesh.geometry = geo;
    old.dispose();
  }

  rebuildAll(): void {
    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) this.rebuildChunk(ci);
  }

  update(time: number): void {
    this.uTime.value = time;
    const w = this.engine.world;
    this.uWind.value = Math.min(1.5, Math.hypot(w.windX, w.windY) * 0.6);
    // consumes the same dirty flags as the terrain (called before TerrainRenderer.update)
    for (let ci = 0; ci < w.dirty.length; ci++) {
      if (w.dirty[ci]) this.rebuildChunk(ci);
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.geometry.dispose();
    this.mat.dispose();
  }
}
