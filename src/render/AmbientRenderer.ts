import * as THREE from 'three';
import { MAP_SIZE } from '../core/constants';
import type { BuildingType } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { RACE_TRAITS } from '../sim/Civic';

const HALF = MAP_SIZE / 2;

const BASE_SCALE: Record<BuildingType, number> = {
  townhall: 1.08, house: 1.0, temple: 1.02, tower: 1.0, barracks: 1.0, farm: 1.0, mine: 1.0, dock: 1.0,
  warehouse: 1.04, sawmill: 1.0, workshop: 1.0, forge: 1.0, market: 1.0, road: 1.0,
  mill: 1.06, bakery: 1.0, smelter: 1.04,
  wall: 1.0, gate: 1.06, fortress: 1.1,
};
const ALIGNED: Partial<Record<BuildingType, boolean>> = { wall: true, gate: true, fortress: true };
const HOUSE_VARIANT_SCALE = [0.84, 0.96, 1.04, 1.15, 1.26];

interface LightAnchor { x: number; y: number; z: number; w: number; h: number; fire?: boolean; }
interface FlagAnchor { x: number; y: number; z: number; kind: 'rect' | 'pennant'; }
interface SmokeAnchor { x: number; y: number; z: number; heavy?: boolean; }

/** warm glowing spots in built structures (local model coordinates) */
const LIGHT_ANCHORS: Partial<Record<BuildingType, LightAnchor[]>> = {
  house: [{ x: -0.18, y: 0.32, z: 0.272, w: 0.115, h: 0.105 }],
  townhall: [
    { x: -0.22, y: 0.5, z: 0.372, w: 0.125, h: 0.185 },
    { x: 0.22, y: 0.5, z: 0.372, w: 0.125, h: 0.185 },
  ],
  temple: [{ x: 0, y: 0.48, z: 0.255, w: 0.14, h: 0.16 }],
  tower: [{ x: 0, y: 0.82, z: 0.278, w: 0.085, h: 0.165 }],
  barracks: [{ x: -0.1, y: 0.29, z: 0.305, w: 0.18, h: 0.22 }],
  warehouse: [{ x: 0, y: 0.45, z: 0.352, w: 0.08, h: 0.09 }],
  workshop: [{ x: 0.14, y: 0.3, z: 0.268, w: 0.14, h: 0.11 }],
  forge: [{ x: -0.08, y: 0.3, z: 0.215, w: 0.22, h: 0.18, fire: true }],
  market: [{ x: 0, y: 0.45, z: 0.26, w: 0.07, h: 0.09 }],
  mill: [{ x: 0, y: 0.62, z: 0.3, w: 0.105, h: 0.125 }],
  bakery: [{ x: 0, y: 0.46, z: 0.39, w: 0.2, h: 0.165, fire: true }],
  smelter: [{ x: -0.06, y: 0.4, z: 0.26, w: 0.22, h: 0.2, fire: true }],
  dock: [{ x: 0.24, y: 0.34, z: 0.035, w: 0.08, h: 0.08 }],
  gate: [
    { x: -0.34, y: 0.5, z: 0.33, w: 0.075, h: 0.095, fire: true },
    { x: 0.34, y: 0.5, z: 0.33, w: 0.075, h: 0.095, fire: true },
  ],
  fortress: [
    { x: -0.24, y: 0.82, z: 0.462, w: 0.1, h: 0.155 },
    { x: 0.24, y: 0.82, z: 0.462, w: 0.1, h: 0.155 },
    { x: -0.24, y: 0.5, z: 0.462, w: 0.1, h: 0.155 },
    { x: 0.24, y: 0.5, z: 0.462, w: 0.1, h: 0.155 },
    { x: 0.52, y: 0.45, z: 0.55, w: 0.085, h: 0.1, fire: true },
  ],
};

/** flag pole tops (local model coordinates); the cloth itself is procedural and waves in the wind */
const FLAG_ANCHORS: Partial<Record<BuildingType, FlagAnchor[]>> = {
  townhall: [{ x: 0, y: 1.79, z: 0, kind: 'rect' }],
  tower: [{ x: 0, y: 1.71, z: 0, kind: 'pennant' }],
  market: [{ x: 0.34, y: 0.77, z: 0.3, kind: 'rect' }],
  gate: [
    { x: -0.5, y: 1.5, z: 0, kind: 'pennant' },
    { x: 0.5, y: 1.5, z: 0, kind: 'pennant' },
  ],
  fortress: [
    { x: -0.46, y: 1.85, z: 0.46, kind: 'pennant' },
    { x: 0.46, y: 1.85, z: 0.46, kind: 'pennant' },
  ],
};

/** chimney tops emitting smoke (local model coordinates) */
const SMOKE_ANCHORS: Partial<Record<BuildingType, SmokeAnchor[]>> = {
  house: [{ x: 0.18, y: 0.79, z: -0.12 }],
  forge: [{ x: -0.08, y: 1.295, z: -0.14, heavy: true }],
  bakery: [{ x: -0.2, y: 1.07, z: -0.12 }],
  smelter: [
    { x: -0.2, y: 1.53, z: -0.14, heavy: true },
    { x: 0.08, y: 1.27, z: -0.14 },
  ],
  fortress: [{ x: 0.24, y: 1.655, z: -0.24, heavy: true }],
};

const MAX_LIGHTS = 3200;
const MAX_FLAGS = 440;
const FLAG_SEGS = 5;
const FLAG_VERTS = FLAG_SEGS * 2 * 3;

export interface SmokeSource { x: number; y: number; z: number; heavy: boolean; }

/** chimney smoke sources, lit windows at night and waving banners of every built structure */
export class AmbientRenderer {
  group = new THREE.Group();
  smokeSources: SmokeSource[] = [];

  private lights: THREE.InstancedMesh;
  private lightMat: THREE.MeshBasicMaterial;
  private flagMesh: THREE.Mesh;
  private flagMat: THREE.ShaderMaterial;
  private flagGeo: THREE.BufferGeometry;

  private fPos: Float32Array;
  private fUv: Float32Array;
  private fAnchor: Float32Array;
  private fRight: Float32Array;
  private fSide: Float32Array;
  private fPhase: Float32Array;
  private fColor: Float32Array;
  private flagAttr: Record<string, THREE.BufferAttribute> = {};

  private timer = 0;
  private dirty = true;

  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private vPos = new THREE.Vector3();
  private vScale = new THREE.Vector3();
  private eul = new THREE.Euler();
  private col = new THREE.Color();
  private colorCache = new Map<string, THREE.Color>();

  constructor(private engine: GameEngine) {
    this.lightMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lights = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.lightMat, MAX_LIGHTS);
    this.lights.count = 0;
    this.lights.frustumCulled = false;
    this.lights.castShadow = false;
    this.lights.receiveShadow = false;
    this.lights.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lights.visible = false;
    this.group.add(this.lights);

    const n = MAX_FLAGS * FLAG_VERTS;
    this.fPos = new Float32Array(n * 3);
    this.fUv = new Float32Array(n * 2);
    this.fAnchor = new Float32Array(n * 3);
    this.fRight = new Float32Array(n * 3);
    this.fSide = new Float32Array(n * 3);
    this.fPhase = new Float32Array(n);
    this.fColor = new Float32Array(n * 3);
    const geo = new THREE.BufferGeometry();
    const put = (name: string, arr: Float32Array, size: number) => {
      const attr = new THREE.BufferAttribute(arr, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, attr);
      this.flagAttr[name] = attr;
    };
    put('position', this.fPos, 3);
    put('uv', this.fUv, 2);
    put('aAnchor', this.fAnchor, 3);
    put('aRight', this.fRight, 3);
    put('aSide', this.fSide, 3);
    put('aPhase', this.fPhase, 1);
    put('aColor', this.fColor, 3);
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.flagGeo = geo;

    this.flagMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      side: THREE.DoubleSide,
      vertexShader: `
        uniform float uTime;
        attribute vec3 aAnchor;
        attribute vec3 aRight;
        attribute vec3 aSide;
        attribute float aPhase;
        attribute vec3 aColor;
        varying vec3 vColor;
        varying float vShade;
        void main() {
          float u = uv.x;
          float w1 = sin(u * 5.5 - uTime * 5.2 + aPhase);
          float w2 = sin(u * 10.0 - uTime * 7.6 + aPhase * 1.7);
          float wave = w1 * 0.62 + w2 * 0.24;
          float amp = 0.2 * position.x;
          float flutter = 1.0 + 0.5 * sin(aPhase * 3.1);
          vec3 p = position;
          p.z += wave * amp * flutter;
          p.x -= abs(wave) * 0.05 * position.x;
          vec3 world = aAnchor + aRight * p.x + vec3(0.0, p.y, 0.0) + aSide * p.z;
          vShade = 0.74 + 0.26 * cos(u * 5.5 - uTime * 5.2 + aPhase);
          vColor = aColor;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vShade;
        void main() {
          gl_FragColor = vec4(vColor * vShade, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.flagMesh = new THREE.Mesh(geo, this.flagMat);
    this.flagMesh.frustumCulled = false;
    this.flagMesh.castShadow = false;
    this.flagMesh.receiveShadow = false;
    this.group.add(this.flagMesh);
  }

  invalidate(): void {
    this.dirty = true;
    this.timer = 0;
  }

  private colorOf(hex: string): THREE.Color {
    let c = this.colorCache.get(hex);
    if (!c) {
      c = new THREE.Color(hex && hex !== '#ffffff' ? hex : '#d9d2c0');
      this.colorCache.set(hex, c);
    }
    return c;
  }

  private rebuild(): void {
    this.dirty = false;
    this.smokeSources = [];
    const civs = this.engine.civs;
    const w = this.engine.world;
    let nLight = 0;
    let nFlag = 0;
    const m4 = this.m4;
    const q = this.q;
    const eul = this.eul;
    const vPos = this.vPos;
    const vScale = this.vScale;

    for (const city of civs.cities) {
      const civ = civs.getCiv(city.civId);
      if (!civ) continue;
      const ccol = this.colorOf(civ.color);
      const race = civ.race;
      const rt = (RACE_TRAITS[race] && RACE_TRAITS[race].roofTint) || [1, 1, 1];
      const raceScale = race === 'orc' ? 1.07 : race === 'dwarf' ? 1.02 : race === 'elf' ? 0.97 : 1;
      const raceY = race === 'dwarf' ? 0.93 : race === 'orc' ? 1.05 : 1;
      const ring = { R: 0, N: 0 };
      let ringSet = false;

      for (const b of city.buildings) {
        if (!b.built) continue;
        const t = b.type;
        const lAnchors = LIGHT_ANCHORS[t];
        const fAnchors = FLAG_ANCHORS[t];
        const sAnchors = SMOKE_ANCHORS[t];
        if (!lAnchors && !fAnchors && !sAnchors) continue;
        const bx0 = city.cx + 0.5 + b.ox;
        const bz0 = city.cy + 0.5 + b.oz;
        const wx = bx0 - HALF;
        const wz = bz0 - HALF;
        const gx = Math.max(0, Math.min(191, Math.floor(wx + HALF)));
        const gz = Math.max(0, Math.min(191, Math.floor(wz + HALF)));
        const cell = gz * 192 + gx;
        if (w.isWater(cell) || w.lava[cell] > 0.35) continue;
        const wy = w.heightAt(wx, wz) - 0.03;

        const variant = t === 'house' ? Math.max(0, Math.min(4, b.variant || 0)) : 0;
        const seedS = 0.9 + b.seed * 0.2;
        const s = BASE_SCALE[t] * raceScale * (t === 'house' ? seedS * HOUSE_VARIANT_SCALE[variant] : 1);
        let sx = s;
        const sy = s * raceY;
        if (t === 'wall' || t === 'gate') {
          if (!ringSet) {
            ringSet = true;
            ring.R = city.radius;
            ring.N = city.level >= 4 ? 16 : 10;
          }
          const R = city.wallR ?? Math.max(5.2, Math.min(9.0, ring.R * 0.55));
          const N = city.wallN ?? ring.N;
          const chord = 2 * R * Math.sin(Math.PI / N);
          sx = s * ((chord * 1.04) / 1.44);
        }
        const rot = b.rot + (ALIGNED[t] ? 0 : (b.seed - 0.5) * 0.5);
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);

        if (lAnchors && nLight < MAX_LIGHTS) {
          for (const a of lAnchors) {
            if (nLight >= MAX_LIGHTS) break;
            const lx = a.x * sx;
            const ly = a.y * sy;
            const lz = a.z * s;
            const px = wx + lx * cosR + lz * sinR;
            const pz = wz - lx * sinR + lz * cosR;
            vPos.set(px, wy + ly, pz);
            eul.set(0, rot, 0);
            q.setFromEuler(eul);
            vScale.set(a.w * sx, a.h * sy, Math.max(0.025, 0.03 * s));
            m4.compose(vPos, q, vScale);
            this.lights.setMatrixAt(nLight, m4);
            if (a.fire) this.col.setRGB(2.0, 1.05, 0.36);
            else this.col.setRGB(1.55, 1.08, 0.46).multiplyScalar(0.86 + 0.2 * b.seed);
            this.lights.setColorAt(nLight, this.col);
            nLight++;
          }
        }

        if (sAnchors) {
          for (const a of sAnchors) {
            const lx = a.x * sx;
            const ly = a.y * sy;
            const lz = a.z * s;
            const px = wx + lx * cosR + lz * sinR;
            const pz = wz - lx * sinR + lz * cosR;
            this.smokeSources.push({ x: px, y: wy + ly, z: pz, heavy: !!a.heavy });
          }
        }

        if (fAnchors) {
          const fxr = ccol.r * rt[0];
          const fxg = ccol.g * rt[1];
          const fxb = ccol.b * rt[2];
          for (let k = 0; k < fAnchors.length; k++) {
            if (nFlag >= MAX_FLAGS) break;
            const a = fAnchors[k];
            const lx = a.x * sx;
            const ly = a.y * sy;
            const lz = a.z * s;
            const ax = wx + lx * cosR + lz * sinR;
            const ay = wy + ly;
            const az = wz - lx * sinR + lz * cosR;
            const rx = cosR;
            const rz = -sinR;
            const dx = sinR;
            const dz = cosR;
            const L = (a.kind === 'rect' ? 0.38 : 0.5) * s;
            const H = (a.kind === 'rect' ? 0.24 : 0.17) * s;
            const phase = b.seed * 6.28 + k * 2.1 + city.id * 0.9;
            const base = nFlag * FLAG_VERTS;
            let v = 0;
            const putV = (u: number, row: number) => {
              const taper = a.kind === 'pennant' ? 1 - 0.92 * u : 1;
              const y = (row === 0 ? H * 0.5 : -H * 0.5) * taper;
              const x = u * L;
              const i = base + v;
              this.fPos[i * 3] = x;
              this.fPos[i * 3 + 1] = y;
              this.fPos[i * 3 + 2] = 0;
              this.fUv[i * 2] = u;
              this.fUv[i * 2 + 1] = row;
              this.fAnchor[i * 3] = ax;
              this.fAnchor[i * 3 + 1] = ay;
              this.fAnchor[i * 3 + 2] = az;
              this.fRight[i * 3] = rx;
              this.fRight[i * 3 + 1] = 0;
              this.fRight[i * 3 + 2] = rz;
              this.fSide[i * 3] = dx;
              this.fSide[i * 3 + 1] = 0;
              this.fSide[i * 3 + 2] = dz;
              this.fPhase[i] = phase;
              this.fColor[i * 3] = fxr;
              this.fColor[i * 3 + 1] = fxg;
              this.fColor[i * 3 + 2] = fxb;
              v++;
            };
            for (let seg = 0; seg < FLAG_SEGS; seg++) {
              const u0 = seg / FLAG_SEGS;
              const u1 = (seg + 1) / FLAG_SEGS;
              putV(u0, 0);
              putV(u0, 1);
              putV(u1, 1);
              putV(u0, 0);
              putV(u1, 1);
              putV(u1, 0);
            }
            nFlag++;
          }
        }
      }
    }

    this.lights.count = nLight;
    this.lights.instanceMatrix.needsUpdate = true;
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;
    for (const name in this.flagAttr) this.flagAttr[name].needsUpdate = true;
    this.flagGeo.setDrawRange(0, nFlag * FLAG_VERTS);
    this.flagMesh.visible = nFlag > 0;
  }

  /** @param night 0 by day, 1 at deep night */
  update(dt: number, time: number, night: number): void {
    this.timer += dt;
    if (this.dirty || this.timer >= 0.4) {
      this.timer = 0;
      this.rebuild();
    }
    this.flagMat.uniforms.uTime.value = time;
    const k = Math.max(0, Math.min(1, (night - 0.18) * 1.45));
    this.lightMat.opacity = k;
    this.lights.visible = k > 0.02 && this.lights.count > 0;
  }

  dispose(): void {
    this.lights.dispose();
    this.lights.geometry.dispose();
    this.lightMat.dispose();
    this.flagGeo.dispose();
    this.flagMat.dispose();
  }
}
