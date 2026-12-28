import * as THREE from 'three';
import {
  ANIMAL_ORDER, RACE_ORDER,
  type AnimalId, type RaceId, type SpeciesId,
} from '../core/constants';
import type { Entity } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { ANIMAL_MODELS, RACE_MODELS } from './models';

interface Pool {
  mesh: THREE.InstancedMesh;
  cap: number;
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

const BUCKET_KEYS: SpeciesId[] = [...RACE_ORDER, ...ANIMAL_ORDER];

export class EntityRenderer {
  group = new THREE.Group();
  private matBase: THREE.MeshStandardMaterial;
  private matCloth: THREE.MeshStandardMaterial;
  private animalPools: Partial<Record<AnimalId, Pool>> = {};
  private racePools: Partial<Record<RaceId, { wb: Pool; wc: Pool; sb: Pool; sc: Pool }>> = {};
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
    this.vScale.set(s, s, s);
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
    for (const r of RACE_ORDER) {
      const list = this.buckets[r];
      const pools = this.racePools[r]!;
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
          if (ccol) col.setRGB(ccol.r * (0.8 + e.shade * 0.32), ccol.g * (0.8 + e.shade * 0.32), ccol.b * (0.8 + e.shade * 0.32));
          else col.setRGB(0.6, 0.55, 0.5);
          pools.wc.mesh.setColorAt(wi, col);
          wi++;
        }
      }
      for (const [p, n] of [[pools.wb, nw], [pools.wc, nw], [pools.sb, ns], [pools.sc, ns]] as Array<[Pool, number]>) {
        p.mesh.count = n;
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const sp of ANIMAL_ORDER) this.animalPools[sp]?.mesh.dispose();
    for (const r of RACE_ORDER) {
      const p = this.racePools[r];
      if (!p) continue;
      p.wb.mesh.dispose(); p.wc.mesh.dispose(); p.sb.mesh.dispose(); p.sc.mesh.dispose();
    }
    this.matBase.dispose();
    this.matCloth.dispose();
  }
}
