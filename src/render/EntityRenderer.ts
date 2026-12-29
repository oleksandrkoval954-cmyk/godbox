import * as THREE from 'three';
import {
  ANIMAL_ORDER, RACE_ORDER,
  type AnimalId, type RaceId, type SpeciesId,
} from '../core/constants';
import type { Entity, Role } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { CHILD_AGE } from '../sim/Civic';
import { hash01 } from '../sim/Citizen';
import {
  ANIMAL_MODELS, HAT_MODELS, RACE_ANCHOR, RACE_MODELS, TOOL_MODELS, type ToolKind,
} from './models';

interface Pool {
  mesh: THREE.InstancedMesh;
  cap: number;
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

const BUCKET_KEYS: SpeciesId[] = [...RACE_ORDER, ...ANIMAL_ORDER];
const TOOL_KINDS: ToolKind[] = ['axe', 'pick', 'hammer', 'hoe', 'sword', 'rod'];
const HAT_KEYS = [1, 2, 3];

/** profession clothing tint mixed with the settlement color */
const CLOTH_TINT: Partial<Record<Role, [number, number, number]>> = {
  farmer: [0.86, 0.72, 0.36],
  woodcutter: [0.56, 0.42, 0.26],
  builder: [0.72, 0.52, 0.3],
  miner: [0.46, 0.47, 0.52],
  smith: [0.5, 0.36, 0.3],
  smelter: [0.58, 0.36, 0.3],
  miller: [0.9, 0.86, 0.72],
  baker: [0.95, 0.86, 0.66],
  carpenter: [0.66, 0.5, 0.32],
  fisher: [0.3, 0.55, 0.75],
  sailor: [0.25, 0.4, 0.72],
  hunter: [0.36, 0.5, 0.3],
  trader: [0.66, 0.4, 0.72],
  explorer: [0.5, 0.55, 0.36],
  healer: [0.86, 0.9, 0.9],
  teacher: [0.4, 0.45, 0.66],
};

function hatFor(e: Entity): number {
  if (e.kind === 'soldier' || e.age < CHILD_AGE) return 0;
  const h = hash01(e.id, 71);
  switch (e.role) {
    case 'farmer': return 1;
    case 'miner': case 'smelter': return 3;
    case 'builder': return 2;
    case 'woodcutter': return h < 0.7 ? 2 : 0;
    case 'fisher': case 'sailor': return h < 0.8 ? 1 : 2;
    case 'hunter': case 'explorer': return h < 0.75 ? 2 : 0;
    case 'carpenter': case 'smith': return h < 0.4 ? 2 : 0;
    case 'trader': return h < 0.5 ? 2 : 1;
    case 'healer': case 'teacher': return h < 0.6 ? 2 : 0;
    case 'miller': case 'baker': return h < 0.7 ? 1 : 0;
    default: return h < 0.3 ? (h < 0.12 ? 1 : 2) : 0;
  }
}

function toolFor(e: Entity): ToolKind | '' {
  if (e.kind === 'soldier' || e.age < CHILD_AGE || e.carry !== 0) return '';
  switch (e.role) {
    case 'woodcutter': return 'axe';
    case 'miner': return 'pick';
    case 'builder': case 'carpenter': case 'smith': case 'smelter': return 'hammer';
    case 'farmer': return 'hoe';
    case 'fisher': return 'rod';
    case 'hunter': return 'sword';
    default: return '';
  }
}

function clampC(v: number): number {
  return v > 1.45 ? 1.45 : v;
}

export class EntityRenderer {
  group = new THREE.Group();
  private matBase: THREE.MeshStandardMaterial;
  private matCloth: THREE.MeshStandardMaterial;
  private animalPools: Partial<Record<AnimalId, Pool>> = {};
  private racePools: Partial<Record<RaceId, { wb: Pool; wc: Pool; sb: Pool; sc: Pool }>> = {};
  private hatPools: Record<number, Pool> = {};
  private toolPools: Partial<Record<ToolKind, Pool>> = {};
  private hatLocalM: Partial<Record<RaceId, THREE.Matrix4>> = {};
  private toolLocalM: Partial<Record<RaceId, THREE.Matrix4>> = {};
  private m4b = new THREE.Matrix4();
  private locPos = new THREE.Vector3();
  private locQuat = new THREE.Quaternion();
  private locScale = new THREE.Vector3();
  private buckets: Record<string, Entity[]> = {};
  private colorCache = new Map<number, THREE.Color>();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private vPos = new THREE.Vector3();
  private vScale = new THREE.Vector3();
  private eul = new THREE.Euler();
  private tmpCol = new THREE.Color();
  private shadows = true;

  constructor(private engine: GameEngine) {
    this.matBase = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04, flatShading: true });
    this.matCloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.04, flatShading: true });
    for (const k of BUCKET_KEYS) this.buckets[k] = [];
    for (const sp of ANIMAL_ORDER) {
      this.animalPools[sp] = this.makePool(ANIMAL_MODELS[sp], this.matBase, sp === 'wolf' || sp === 'bear' || sp === 'horse' || sp === 'deer' ? 120 : 220);
    }
    for (const r of RACE_ORDER) {
      const m = RACE_MODELS[r];
      this.racePools[r] = {
        wb: this.makePool(m.workerBase, this.matBase, 260),
        wc: this.makePool(m.workerCloth, this.matCloth, 260),
        sb: this.makePool(m.soldierBase, this.matBase, 140),
        sc: this.makePool(m.soldierCloth, this.matCloth, 140),
      };
    }
    for (const k of HAT_KEYS) this.hatPools[k] = this.makePool(HAT_MODELS[k], this.matBase, 180);
    for (const k of TOOL_KINDS) this.toolPools[k] = this.makePool(TOOL_MODELS[k], this.matBase, 160);
    for (const r of RACE_ORDER) {
      const a = RACE_ANCHOR[r];
      const hk = a.headR / 0.155;
      this.hatLocalM[r] = new THREE.Matrix4().compose(
        new THREE.Vector3(0, a.headY + a.headR * 0.52, a.headZ),
        new THREE.Quaternion(),
        new THREE.Vector3(hk, hk, hk),
      );
      this.toolLocalM[r] = new THREE.Matrix4().compose(
        new THREE.Vector3(a.armX - 0.265, a.handY - 0.32, 0.07),
        new THREE.Quaternion(),
        new THREE.Vector3(a.toolScale, a.toolScale, a.toolScale),
      );
    }
  }

  private makePool(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number): Pool {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    return { mesh, cap, geo, mat };
  }

  private ensure(pool: Pool, need: number): void {
    if (need <= pool.cap) return;
    const cap = Math.max(need + 16, pool.cap * 2);
    const old = pool.mesh;
    const mesh = new THREE.InstancedMesh(pool.geo, pool.mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = this.shadows;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.remove(old);
    old.dispose();
    this.group.add(mesh);
    pool.mesh = mesh;
    pool.cap = cap;
  }

  setShadows(on: boolean): void {
    this.shadows = on;
    for (const sp of ANIMAL_ORDER) {
      const p = this.animalPools[sp];
      if (p) p.mesh.castShadow = on;
    }
    for (const r of RACE_ORDER) {
      const p = this.racePools[r];
      if (!p) continue;
      p.wb.mesh.castShadow = on;
      p.wc.mesh.castShadow = on;
      p.sb.mesh.castShadow = on;
      p.sc.mesh.castShadow = on;
    }
    for (const k of HAT_KEYS) this.hatPools[k].mesh.castShadow = on;
    for (const k of TOOL_KINDS) this.toolPools[k]!.mesh.castShadow = on;
  }

  private civColor(civId: number): THREE.Color | null {
    const civ = this.engine.civs.getCiv(civId);
    if (!civ) return null;
    let c = this.colorCache.get(civId);
    if (!c || (c as THREE.Color & { __hex?: string }).__hex !== civ.color) {
      c = new THREE.Color(civ.color);
      (c as THREE.Color & { __hex?: string }).__hex = civ.color;
      this.colorCache.set(civId, c);
    }
    return c;
  }

  private buildMatrix(e: Entity, time: number, out: THREE.Matrix4): void {
    const w = this.engine.world;
    const wx = e.x - 96;
    const wz = e.y - 96;
    const wy = w.heightAt(wx, wz);
    const s = e.scale;
    const ph = e.phase;
    const moving = e.moving;
    const spd = Math.min(2.6, e.speed);
    let bob = 0;
    let pitch = 0;
    let roll = 0;

    if (moving) {
      const t = time * (5.0 * spd) + ph;
      bob = Math.abs(Math.sin(t)) * 0.05;
      pitch = Math.sin(t * 2) * 0.035;
      roll = Math.sin(t) * 0.045;
      if (e.species === 'rabbit') bob += Math.abs(Math.sin(t * 1.25)) * 0.16;
      if (e.species === 'deer' || e.species === 'horse' || e.species === 'wolf') pitch += 0.03;
    } else {
      const t = time * 1.6 + ph;
      bob = Math.sin(t) * 0.012;
      roll = Math.sin(t * 0.7) * 0.02;
    }
    if (e.state === 'work') {
      const t = time * 6.5 + ph;
      pitch += 0.22 + Math.sin(t) * 0.16;
    } else if (e.state === 'assault') {
      pitch += 0.12;
      if (e.attackCd > 0.2) pitch += 0.1;
    } else if (e.state === 'hunt' || e.state === 'attack') {
      pitch += 0.08;
    }
    this.vPos.set(wx, wy + bob, wz);
    this.eul.set(pitch, e.dir, roll);
    this.q.setFromEuler(this.eul);
    let sx = s;
    let sz = s;
    if (e.kind !== 'animal') {
      sx = s * (0.94 + hash01(e.id, 11) * 0.14);
      sz = s * (0.95 + hash01(e.id, 12) * 0.12);
    }
    this.vScale.set(sx, s, sz);
    out.compose(this.vPos, this.q, this.vScale);
  }

  update(time: number): void {
    const ents = this.engine.entities.entities;
    for (const k of BUCKET_KEYS) this.buckets[k].length = 0;
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      const b = this.buckets[e.species];
      if (b) b.push(e);
    }
    const m4 = this.m4;
    const col = this.tmpCol;

    // ---- animals ----
    for (const sp of ANIMAL_ORDER) {
      const list = this.buckets[sp];
      const pool = this.animalPools[sp]!;
      this.ensure(pool, list.length);
      const mesh = pool.mesh;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        this.buildMatrix(e, time, m4);
        mesh.setMatrixAt(i, m4);
        const sh = 0.82 + e.shade * 0.28;
        col.setRGB(sh, sh, sh);
        mesh.setColorAt(i, col);
      }
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // ---- races ----
    const hatCount: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    const toolCount: Partial<Record<ToolKind, number>> = {};
    for (const k of TOOL_KINDS) toolCount[k] = 0;
    const hatNeed: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    const toolNeed: Partial<Record<ToolKind, number>> = {};
    for (const r of RACE_ORDER) {
      for (const e of this.buckets[r]) {
        if (e.kind === 'soldier') continue;
        const hat = hatFor(e);
        if (hat) hatNeed[hat]++;
        const tool = toolFor(e);
        if (tool) toolNeed[tool] = (toolNeed[tool] || 0) + 1;
      }
    }
    for (const k of HAT_KEYS) this.ensure(this.hatPools[k], hatNeed[k]);
    for (const k of TOOL_KINDS) this.ensure(this.toolPools[k]!, toolNeed[k] || 0);
    for (const r of RACE_ORDER) {
      const list = this.buckets[r];
      const pools = this.racePools[r]!;
      const hatLocal = this.hatLocalM[r]!;
      const toolLocal = this.toolLocalM[r]!;
      let nw = 0;
      let ns = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i].kind === 'soldier') ns++; else nw++;
      }
      this.ensure(pools.wb, nw);
      this.ensure(pools.wc, nw);
      this.ensure(pools.sb, ns);
      this.ensure(pools.sc, ns);
      let wi = 0;
      let si = 0;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        this.buildMatrix(e, time, m4);
        const ccol = this.civColor(e.civId);
        const sh = 0.8 + e.shade * 0.3;
        col.setRGB(sh, sh, sh);
        if (e.kind === 'soldier') {
          pools.sb.mesh.setMatrixAt(si, m4);
          pools.sb.mesh.setColorAt(si, col);
          pools.sc.mesh.setMatrixAt(si, m4);
          if (ccol) col.setRGB(ccol.r * (0.85 + e.shade * 0.2), ccol.g * (0.85 + e.shade * 0.2), ccol.b * (0.85 + e.shade * 0.2));
          else col.setRGB(0.6, 0.6, 0.62);
          pools.sc.mesh.setColorAt(si, col);
          si++;
        } else {
          pools.wb.mesh.setMatrixAt(wi, m4);
          pools.wb.mesh.setColorAt(wi, col);
          pools.wc.mesh.setMatrixAt(wi, m4);
          const pt = CLOTH_TINT[e.role] || [1, 1, 1];
          if (ccol) {
            const k2 = 0.74 + e.shade * 0.3;
            col.setRGB(
              clampC((ccol.r * 0.52 + pt[0] * 0.62) * k2),
              clampC((ccol.g * 0.52 + pt[1] * 0.62) * k2),
              clampC((ccol.b * 0.52 + pt[2] * 0.62) * k2),
            );
          } else {
            const k2 = 0.85 + e.shade * 0.25;
            col.setRGB(pt[0] * k2, pt[1] * k2, pt[2] * k2);
          }
          pools.wc.mesh.setColorAt(wi, col);
          wi++;
          // hats & tools: extra instanced meshes sharing the entity transform
          const hat = hatFor(e);
          if (hat) {
            const pool = this.hatPools[hat];
            const hi = hatCount[hat]++;
            this.m4b.multiplyMatrices(m4, hatLocal);
            pool.mesh.setMatrixAt(hi, this.m4b);
            col.setRGB(sh * 0.97, sh * 0.97, sh * 0.95);
            pool.mesh.setColorAt(hi, col);
          }
          const tool = toolFor(e);
          if (tool) {
            const pool = this.toolPools[tool]!;
            const ti = toolCount[tool]!;
            toolCount[tool] = ti + 1;
            this.m4b.multiplyMatrices(m4, toolLocal);
            pool.mesh.setMatrixAt(ti, this.m4b);
            col.setRGB(sh, sh, sh);
            pool.mesh.setColorAt(ti, col);
          }
        }
      }
      for (const [p, n] of [[pools.wb, nw], [pools.wc, nw], [pools.sb, ns], [pools.sc, ns]] as Array<[Pool, number]>) {
        p.mesh.count = n;
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
    }
    for (const k of HAT_KEYS) {
      const pool = this.hatPools[k];
      pool.mesh.count = hatCount[k];
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
    }
    for (const k of TOOL_KINDS) {
      const pool = this.toolPools[k]!;
      pool.mesh.count = toolCount[k] || 0;
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const sp of ANIMAL_ORDER) this.animalPools[sp]?.mesh.dispose();
    for (const r of RACE_ORDER) {
      const p = this.racePools[r];
      if (!p) continue;
      p.wb.mesh.dispose(); p.wc.mesh.dispose(); p.sb.mesh.dispose(); p.sc.mesh.dispose();
    }
    for (const k of HAT_KEYS) this.hatPools[k].mesh.dispose();
    for (const k of TOOL_KINDS) this.toolPools[k]?.mesh.dispose();
    this.matBase.dispose();
    this.matCloth.dispose();
  }
}
