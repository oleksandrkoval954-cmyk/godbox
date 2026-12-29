import * as THREE from 'three';
import { HEIGHT_SCALE, MAP_SIZE, SEA_LEVEL } from '../core/constants';
import type { ShipKind } from '../core/types';
import type { GameEngine } from '../engine/GameEngine';
import { SHIP_MODELS } from './models';
import { SHIP_KIND_ORDER, SHIP_SPECS } from '../sim/ShipSystem';

const HALF = MAP_SIZE / 2;
const SEA_Y = SEA_LEVEL * HEIGHT_SCALE;
const CAP_PER_KIND = 40;

interface ShipPool {
  kind: ShipKind;
  base: THREE.InstancedMesh;
  cloth: THREE.InstancedMesh;
  scale: number;
}

/** renders real ships of every kind (fishing boats, traders, explorers, transports) moving over water */
export class ShipRenderer {
  group = new THREE.Group();
  private pools: ShipPool[] = [];
  private poolByKind: Partial<Record<ShipKind, ShipPool>> = {};
  private mat: THREE.MeshStandardMaterial;
  private matCloth: THREE.MeshStandardMaterial;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private vPos = new THREE.Vector3();
  private vScale = new THREE.Vector3();
  private eul = new THREE.Euler();
  private col = new THREE.Color();
  private white = new THREE.Color(1, 1, 1);
  private colorCache = new Map<string, THREE.Color>();

  constructor(private engine: GameEngine) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.03, flatShading: true });
    this.matCloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02, flatShading: true });
    for (const kind of SHIP_KIND_ORDER) {
      const model = SHIP_MODELS[kind];
      if (!model) continue;
      const base = new THREE.InstancedMesh(model.base, this.mat, CAP_PER_KIND);
      const cloth = new THREE.InstancedMesh(model.cloth!, this.matCloth, CAP_PER_KIND);
      for (const m of [base, cloth]) {
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = true;
        m.receiveShadow = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(m);
      }
      const pool: ShipPool = { kind, base, cloth, scale: SHIP_SPECS[kind]?.scale ?? 0.78 };
      this.pools.push(pool);
      this.poolByKind[kind] = pool;
    }
  }

  setShadows(on: boolean): void {
    for (const p of this.pools) {
      p.base.castShadow = on;
      p.cloth.castShadow = on;
    }
  }

  private colorOf(hex: string): THREE.Color {
    let c = this.colorCache.get(hex);
    if (!c) {
      c = new THREE.Color(hex && hex !== '#ffffff' ? hex : '#d9d2c0');
      this.colorCache.set(hex, c);
    }
    return c;
  }

  update(time: number): void {
    const ships = this.engine.ships?.ships;
    const counts: Partial<Record<ShipKind, number>> = {};
    for (const p of this.pools) counts[p.kind] = 0;
    if (ships) {
      const w = this.engine.world;
      for (const s of ships) {
        const pool = this.poolByKind[s.kind] || this.poolByKind.trade;
        if (!pool) continue;
        const n = counts[pool.kind]!;
        if (n >= CAP_PER_KIND) continue;
        const wx = s.x - HALF;
        const wz = s.y - HALF;
        const h = w.heightAt(wx, wz);
        const y = Math.max(h, SEA_Y) - 0.03;
        const bob = Math.sin(time * 1.8 + s.id * 1.7) * 0.035;
        const roll = Math.sin(time * 1.3 + s.id) * (s.state === 'fish' ? 0.075 : 0.05);
        const pitch = s.state === 'sail' ? Math.sin(time * 2.1 + s.id * 0.7) * 0.025 : 0;
        this.vPos.set(wx, y + bob, wz);
        this.eul.set(pitch, s.dir, roll);
        this.q.setFromEuler(this.eul);
        const sc = pool.scale;
        this.vScale.set(sc, sc, sc);
        this.m4.compose(this.vPos, this.q, this.vScale);
        pool.base.setMatrixAt(n, this.m4);
        pool.cloth.setMatrixAt(n, this.m4);
        pool.base.setColorAt(n, this.white);
        pool.cloth.setColorAt(n, this.colorOf(s.color));
        counts[pool.kind] = n + 1;
      }
    }
    for (const p of this.pools) {
      const n = counts[p.kind] || 0;
      p.base.count = n;
      p.cloth.count = n;
      p.base.instanceMatrix.needsUpdate = true;
      p.cloth.instanceMatrix.needsUpdate = true;
      if (p.base.instanceColor) p.base.instanceColor.needsUpdate = true;
      if (p.cloth.instanceColor) p.cloth.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const p of this.pools) {
      p.base.dispose();
      p.cloth.dispose();
    }
    this.mat.dispose();
    this.matCloth.dispose();
  }
}
