import * as THREE from 'three';
import type { BuildingType } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { BUILDING_MODELS } from './models';

const TYPES: BuildingType[] = ['townhall', 'house', 'temple', 'tower', 'barracks', 'farm', 'mine', 'dock'];
const CAP: Record<BuildingType, number> = {
  townhall: 70, house: 680, temple: 150, tower: 320, barracks: 300, farm: 300, mine: 220, dock: 180,
};
const BASE_SCALE: Record<BuildingType, number> = {
  townhall: 1.08, house: 1.0, temple: 1.02, tower: 1.0, barracks: 1.0, farm: 1.0, mine: 1.0, dock: 1.0,
};

export class BuildingRenderer {
  group = new THREE.Group();
  private base: Record<string, THREE.InstancedMesh> = {};
  private cloth: Record<string, THREE.InstancedMesh> = {};
  private mat: THREE.MeshStandardMaterial;
  private matCloth: THREE.MeshStandardMaterial;
  private colorCache = new Map<number, THREE.Color>();
  private timer = 0;
  private dirty = true;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private vPos = new THREE.Vector3();
  private vScale = new THREE.Vector3();
  private eul = new THREE.Euler();

  constructor(private engine: GameEngine) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, flatShading: true });
    this.matCloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.02, flatShading: true });
    for (const t of TYPES) {
      const model = BUILDING_MODELS[t];
      const b = new THREE.InstancedMesh(model.base, this.mat, CAP[t]);
      b.count = 0;
      b.castShadow = true;
      b.receiveShadow = true;
      b.frustumCulled = false;
      b.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.base[t] = b;
      this.group.add(b);
      if (model.cloth) {
        const c = new THREE.InstancedMesh(model.cloth, this.matCloth, CAP[t]);
        c.count = 0;
        c.castShadow = true;
        c.receiveShadow = true;
        c.frustumCulled = false;
        c.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.cloth[t] = c;
        this.group.add(c);
      }
    }
  }

  invalidate(): void {
    this.dirty = true;
  }

  setShadows(on: boolean): void {
    for (const t of TYPES) {
      this.base[t].castShadow = on;
      if (this.cloth[t]) this.cloth[t].castShadow = on;
    }
  }

  private civColor(civId: number, hex: string): THREE.Color {
    let c = this.colorCache.get(civId);
    if (!c || (c as THREE.Color & { __hex?: string }).__hex !== hex) {
      c = new THREE.Color(hex);
      (c as THREE.Color & { __hex?: string }).__hex = hex;
      this.colorCache.set(civId, c);
    }
    return c;
  }

  private rebuild(): void {
    this.dirty = false;
    const civs = this.engine.civs;
    const w = this.engine.world;
    const counts: Record<string, number> = {};
    for (const t of TYPES) counts[t] = 0;
    const m4 = this.m4;
    const q = this.q;
    const vPos = this.vPos;
    const vScale = this.vScale;
    const eul = this.eul;

    for (const city of civs.cities) {
      const civ = civs.getCiv(city.civId);
      if (!civ) continue;
      const ccol = this.civColor(civ.id, civ.color);
      for (let bi = 0; bi < city.buildings.length; bi++) {
        const b = city.buildings[bi];
        const t = b.type;
        const mesh = this.base[t];
        if (!mesh || counts[t] >= CAP[t]) continue;
        const wx = city.cx + 0.5 + b.ox - 96;
        const wz = city.cy + 0.5 + b.oz - 96;
        // skip buildings swallowed by water or lava
        const gx = Math.max(0, Math.min(191, Math.floor(wx + 96)));
        const gz = Math.max(0, Math.min(191, Math.floor(wz + 96)));
        const cell = gz * 192 + gx;
        if (w.isWater(cell) || w.lava[cell] > 0.35) continue;
        const wy = w.heightAt(wx, wz) - 0.03;
        const p = b.built ? 1 : Math.max(0.02, Math.min(1, b.progress));
        const ease = 1 - Math.pow(1 - p, 2.2);
        const seedS = 0.9 + b.seed * 0.2;
        const s = BASE_SCALE[t] * (t === 'house' ? seedS : 1) * (0.28 + 0.72 * ease);
        const swing = !b.built ? Math.sin(p * 9.4) * 0.035 * (1 - p) : 0;
        const rot = b.rot + (b.seed - 0.5) * 0.5 + swing;
        vPos.set(wx, wy, wz);
        eul.set(0, rot, 0);
        q.setFromEuler(eul);
        vScale.set(s, s * (t === 'farm' ? 1 : 0.55 + 0.45 * ease), s);
        m4.compose(vPos, q, vScale);
        const idx = counts[t]++;
        mesh.setMatrixAt(idx, m4);
        const cm = this.cloth[t];
        if (cm) {
          cm.setMatrixAt(idx, m4);
          const shade = 0.8 + b.seed * 0.42;
          cm.setColorAt(idx, this.colTmp.setRGB(ccol.r * shade, ccol.g * shade, ccol.b * shade));
        }
      }
    }
    for (const t of TYPES) {
      this.base[t].count = counts[t];
      this.base[t].instanceMatrix.needsUpdate = true;
      const cm = this.cloth[t];
      if (cm) {
        cm.count = counts[t];
        cm.instanceMatrix.needsUpdate = true;
        if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
      }
    }
  }

  private colTmp = new THREE.Color();

  update(dt: number): void {
    this.timer += dt;
    if (!this.dirty && this.timer < 0.16) return;
    this.timer = 0;
    this.rebuild();
  }

  dispose(): void {
    for (const t of TYPES) {
      this.base[t].dispose();
      this.cloth[t]?.dispose();
    }
    this.mat.dispose();
    this.matCloth.dispose();
  }
}
