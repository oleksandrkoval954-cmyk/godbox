import * as THREE from 'three';
import { HEIGHT_SCALE, MAP_SIZE, SEA_LEVEL } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';
import { SHIP_MODEL } from './models';

const HALF = MAP_SIZE / 2;
const SEA_Y = SEA_LEVEL * HEIGHT_SCALE;
const CAP = 64;

/** renders real ships moving over water */
export class ShipRenderer {
  group = new THREE.Group();
  private base: THREE.InstancedMesh;
  private cloth: THREE.InstancedMesh;
  private mat: THREE.MeshStandardMaterial;
  private matCloth: THREE.MeshStandardMaterial;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private vPos = new THREE.Vector3();
  private vScale = new THREE.Vector3();
  private eul = new THREE.Euler();
  private col = new THREE.Color();
  private colorCache = new Map<string, THREE.Color>();

  constructor(private engine: GameEngine) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.03, flatShading: true });
    this.matCloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02, flatShading: true });
    this.base = new THREE.InstancedMesh(SHIP_MODEL.base, this.mat, CAP);
    this.cloth = new THREE.InstancedMesh(SHIP_MODEL.cloth!, this.matCloth, CAP);
    for (const m of [this.base, this.cloth]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
  }

  setShadows(on: boolean): void {
    this.base.castShadow = on;
    this.cloth.castShadow = on;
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
    if (!ships) return;
    const w = this.engine.world;
    let n = 0;
    for (const s of ships) {
      if (n >= CAP) break;
      const wx = s.x - HALF;
      const wz = s.y - HALF;
      const h = w.heightAt(wx, wz);
      const y = Math.max(h, SEA_Y) - 0.03;
      const bob = Math.sin(time * 1.8 + s.id * 1.7) * 0.035;
      const roll = Math.sin(time * 1.3 + s.id) * 0.05;
      const pitch = s.state === 'sail' ? Math.sin(time * 2.1 + s.id * 0.7) * 0.025 : 0;
      this.vPos.set(wx, y + bob, wz);
      this.eul.set(pitch, s.dir, roll);
      this.q.setFromEuler(this.eul);
      const sc = 0.78;
      this.vScale.set(sc, sc, sc);
      this.m4.compose(this.vPos, this.q, this.vScale);
      this.base.setMatrixAt(n, this.m4);
      this.cloth.setMatrixAt(n, this.m4);
      this.base.setColorAt(n, this.col.setRGB(1, 1, 1));
      this.cloth.setColorAt(n, this.colorOf(s.color));
      n++;
    }
    this.base.count = n;
    this.cloth.count = n;
    this.base.instanceMatrix.needsUpdate = true;
    this.cloth.instanceMatrix.needsUpdate = true;
    if (this.base.instanceColor) this.base.instanceColor.needsUpdate = true;
    if (this.cloth.instanceColor) this.cloth.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.base.dispose();
    this.cloth.dispose();
    this.mat.dispose();
    this.matCloth.dispose();
  }
}
