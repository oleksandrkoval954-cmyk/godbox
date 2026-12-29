import * as THREE from 'three';
import type { BuildingType } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { RACE_TRAITS, wallRing } from '../sim/Civic';
import { BUILDING_MODELS } from './models';

const TYPES: BuildingType[] = [
  'townhall', 'house', 'temple', 'tower', 'barracks', 'farm', 'mine', 'dock',
  'warehouse', 'sawmill', 'workshop', 'forge', 'market', 'road', 'mill', 'bakery', 'smelter',
  'wall', 'gate', 'fortress',
];
const CAP: Record<BuildingType, number> = {
  townhall: 70, house: 680, temple: 150, tower: 320, barracks: 300, farm: 300, mine: 240, dock: 180,
  warehouse: 220, sawmill: 180, workshop: 180, forge: 160, market: 140, road: 2400,
  mill: 140, bakery: 140, smelter: 130,
  wall: 900, gate: 120, fortress: 90,
};
const BASE_SCALE: Record<BuildingType, number> = {
  townhall: 1.08, house: 1.0, temple: 1.02, tower: 1.0, barracks: 1.0, farm: 1.0, mine: 1.0, dock: 1.0,
  warehouse: 1.04, sawmill: 1.0, workshop: 1.0, forge: 1.0, market: 1.0, road: 1.0,
  mill: 1.06, bakery: 1.0, smelter: 1.04,
  wall: 1.0, gate: 1.06, fortress: 1.1,
};
/** gate and fortress face outward from the settlement center: no random seed swing */
const ALIGNED: Partial<Record<BuildingType, boolean>> = { wall: true, gate: true, fortress: true };
const HOUSE_VARIANT_SCALE = [0.84, 0.96, 1.04, 1.15, 1.26];

/** silhouette changes during construction: plot → foundation → frame → walls/roof */
function stageWidth(p: number, built: boolean): number {
  if (built) return 1;
  if (p < 0.18) return 1.02;
  if (p < 0.42) return 0.9;
  return 0.97;
}
function stageHeight(p: number, built: boolean): number {
  if (built) return 1;
  if (p < 0.18) return 0.45;
  if (p < 0.42) return 0.72;
  return 0.9;
}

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
      const race = civ.race;
      const rt = (RACE_TRAITS[race] && RACE_TRAITS[race].roofTint) || [1, 1, 1];
      const raceScale = race === 'orc' ? 1.07 : race === 'dwarf' ? 1.02 : race === 'elf' ? 0.97 : 1;
      const raceY = race === 'dwarf' ? 0.93 : race === 'orc' ? 1.05 : 1;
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
        const variant = t === 'house' ? Math.max(0, Math.min(4, b.variant || 0)) : 0;
        const s = BASE_SCALE[t] * raceScale * (t === 'house' ? seedS * HOUSE_VARIANT_SCALE[variant] : 1) * (0.28 + 0.72 * ease) * (t === 'road' ? 1 : stageWidth(p, b.built));
        const swing = !b.built && !ALIGNED[t] ? Math.sin(p * 9.4) * 0.035 * (1 - p) : 0;
        const rot = b.rot + (ALIGNED[t] ? 0 : (b.seed - 0.5) * 0.5) + swing;
        vPos.set(wx, wy + (t === 'road' ? 0.015 : 0), wz);
        eul.set(0, rot, 0);
        q.setFromEuler(eul);
        // wall ring segments stretch along X so neighbouring pieces meet: chord = 2R·sin(π/N)
        let chordK = 1;
        if (t === 'wall' || t === 'gate') {
          const ring = wallRing(city.radius, city.level);
          const R = city.wallR ?? ring.R;
          const N = city.wallN ?? ring.N;
          const chord = 2 * R * Math.sin(Math.PI / N);
          chordK = (chord * 1.04) / 1.44;
        }
        vScale.set(s * chordK, s * (t === 'farm' || t === 'road' ? 1 : (0.55 + 0.45 * ease) * raceY * stageHeight(p, b.built)), s);
        m4.compose(vPos, q, vScale);
        const idx = counts[t]++;
        mesh.setMatrixAt(idx, m4);
        // race and material tint for the base mesh
        const stone = t === 'house' ? variant >= 2 : (t === 'forge' || t === 'tower' || t === 'mine' || t === 'temple' || t === 'smelter' || t === 'mill' || t === 'bakery' || t === 'wall' || t === 'gate' || t === 'fortress');
        let br = 0.94 + 0.05 * rt[0];
        let bg = 0.94 + 0.05 * rt[1];
        let bb = 0.94 + 0.05 * rt[2];
        if (stone) { br *= 0.9; bg *= 0.9; bb *= 0.92; }
        if (t === 'mine' && b.depleted) { br *= 0.6; bg *= 0.6; bb *= 0.6; }
        if (t === 'townhall' && city.official) { br *= 1.05; bg *= 1.05; bb *= 1.05; }
        if (b.built && t !== 'road') {
          const cond = Math.max(10, Math.min(100, b.condition ?? 100));
          if (cond < 62) {
            const k = 0.72 + 0.28 * (cond / 62);
            br *= k; bg *= k * 0.97; bb *= k * 0.93;
          }
        }
        mesh.setColorAt(idx, this.colTmp.setRGB(br, bg, bb));
        const cm = this.cloth[t];
        if (cm) {
          cm.setMatrixAt(idx, m4);
          const shade = 0.8 + b.seed * 0.42;
          cm.setColorAt(idx, this.colTmp.setRGB(ccol.r * shade * rt[0], ccol.g * shade * rt[1], ccol.b * shade * rt[2]));
        }
      }
    }
    for (const t of TYPES) {
      this.base[t].count = counts[t];
      this.base[t].instanceMatrix.needsUpdate = true;
      if (this.base[t].instanceColor) this.base[t].instanceColor.needsUpdate = true;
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
