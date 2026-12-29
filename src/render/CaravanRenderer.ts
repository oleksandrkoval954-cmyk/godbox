import * as THREE from 'three';
import { MAP_SIZE } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';
import { CARAVAN_MODEL } from './models';

const HALF = MAP_SIZE / 2;
const CAP = 64;
const SCALE = 0.95;

/** renders overland trade caravans (cart + draft horse) rolling between markets */
export class CaravanRenderer {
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
  private white = new THREE.Color(1, 1, 1);
  private colorCache = new Map<string, THREE.Color>();

  constructor(private engine: GameEngine) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, flatShading: true });
    this.matCloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02, flatShading: true });
    this.base = new THREE.InstancedMesh(CARAVAN_MODEL.base, this.mat, CAP);
    this.cloth = new THREE.InstancedMesh(CARAVAN_MODEL.cloth!, this.matCloth, CAP);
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
    const caravans = this.engine.caravans?.caravans;
    let n = 0;
    if (caravans) {
      const w = this.engine.world;
      for (const c of caravans) {
        if (n >= CAP) break;
        const wx = c.x - HALF;
        const wz = c.y - HALF;
        const y = w.heightAt(wx, wz) - 0.02;
        const rolling = c.state === 'travel';
        const bob = rolling ? Math.abs(Math.sin(time * 6.5 + c.id * 1.3)) * 0.018 : 0;
        const tilt = rolling ? Math.sin(time * 6.5 + c.id) * 0.018 : 0;
        this.vPos.set(wx, y + bob, wz);
        this.eul.set(tilt, c.dir, 0);
        this.q.setFromEuler(this.eul);
        this.vScale.set(SCALE, SCALE, SCALE);
        this.m4.compose(this.vPos, this.q, this.vScale);
        this.base.setMatrixAt(n, this.m4);
        this.cloth.setMatrixAt(n, this.m4);
        this.base.setColorAt(n, this.white);
        this.cloth.setColorAt(n, this.colorOf(c.color));
        n++;
      }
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
