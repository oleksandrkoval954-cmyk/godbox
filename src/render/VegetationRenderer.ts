import * as THREE from 'three';
import { MAP_SIZE, QUALITY, TILES, TreeKind } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';
import { hash2 } from '../core/noise';
import { FLOWER_HEAD_MODEL, TREE_MODELS } from './models';

const CAPS = [5600, 4600, 2400, 1800, 1400, 5000, 5600, 3000];
const SIZE_FACTOR = [0.62, 0.6, 0.62, 0.72, 0.72, 0.8, 1.15, 0.72];
const FLOWER_COLORS = ['#ff7aa8', '#ffd84d', '#b58cff', '#fff4e0', '#ff5f5f', '#ff9a4d', '#7ab8ff'];

export class VegetationRenderer {
  group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private flowerHead: THREE.InstancedMesh;
  private mat: THREE.MeshStandardMaterial;
  private uTime = { value: 0 };
  private uWindX = { value: 0.5 };
  private uWindZ = { value: 0.15 };
  private uWindAmp = { value: 0.7 };
  private lastVer = -1;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private vPos = new THREE.Vector3();
  private vScale = new THREE.Vector3();
  private eul = new THREE.Euler();
  private col = new THREE.Color();

  constructor(private engine: GameEngine) {
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
      flatShading: true,
    });
    this.mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.uniforms.uWindX = this.uWindX;
      shader.uniforms.uWindZ = this.uWindZ;
      shader.uniforms.uWindAmp = this.uWindAmp;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uTime;\nuniform float uWindX;\nuniform float uWindZ;\nuniform float uWindAmp;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 iw = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 iw = vec3(0.0);
          #endif
          float swayH = max(0.0, transformed.y);
          float ph = iw.x * 0.37 + iw.z * 0.29;
          float sw = sin(uTime * 1.5 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.9 + transformed.y * 1.3) * 0.4;
          float amp = swayH * swayH * 0.032 * uWindAmp;
          transformed.x += sw * amp * (0.55 + uWindX * 0.6);
          transformed.z += sw * amp * (0.55 + uWindZ * 0.6);`,
        );
    };
    this.mat.customProgramCacheKey = () => 'godbox-veg-sway';

    for (let k = 0; k < 8; k++) {
      const m = new THREE.InstancedMesh(TREE_MODELS[k], this.mat, CAPS[k]);
      m.count = 0;
      m.castShadow = k !== TreeKind.Flower;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.push(m);
      this.group.add(m);
    }
    this.flowerHead = new THREE.InstancedMesh(FLOWER_HEAD_MODEL, this.mat, CAPS[6]);
    this.flowerHead.count = 0;
    this.flowerHead.castShadow = false;
    this.flowerHead.receiveShadow = false;
    this.flowerHead.frustumCulled = false;
    this.flowerHead.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.flowerHead);
  }

  invalidate(): void {
    this.lastVer = -1;
  }

  setShadows(on: boolean): void {
    for (let k = 0; k < 8; k++) this.meshes[k].castShadow = on && k !== TreeKind.Flower;
  }

  private rebuild(): void {
    const w = this.engine.world;
    this.lastVer = w.treeVersion;
    const density = QUALITY[this.engine.quality].treeDensity;
    const counts = new Int32Array(8);
    let heads = 0;
    const m4 = this.m4;
    const q = this.q;
    const vPos = this.vPos;
    const vScale = this.vScale;
    const eul = this.eul;
    const col = this.col;

    for (let cell = 0; cell < TILES; cell++) {
      const list = w.treesByCell[cell];
      if (!list) continue;
      const tx = cell % MAP_SIZE;
      const ty = (cell / MAP_SIZE) | 0;
      for (let n = 0; n < list.length; n++) {
        const t = list[n];
        const kind = t.kind as TreeKind;
        if (density < 0.999 && hash2(cell, n * 7 + kind, 911) > density) continue;
        const mesh = this.meshes[kind];
        if (!mesh) continue;
        if (kind === TreeKind.Flower) {
          if (heads >= CAPS[6]) continue;
        } else if (counts[kind] >= CAPS[kind]) continue;

        const wx = tx + 0.5 + t.ox - 96;
        const wz = ty + 0.5 + t.oz - 96;
        const wy = w.heightAt(wx, wz);
        const s = t.scale * SIZE_FACTOR[kind];
        vPos.set(wx, wy - 0.05, wz);
        eul.set(0, t.rot, 0);
        q.setFromEuler(eul);
        vScale.set(s, s, s);
        m4.compose(vPos, q, vScale);

        const idx = kind === TreeKind.Flower ? heads : counts[kind];
        mesh.setMatrixAt(idx, m4);
        // vertex tint
        const tt = t.tint;
        if (kind === TreeKind.Flower) {
          const pal = FLOWER_COLORS[Math.floor(tt * FLOWER_COLORS.length) % FLOWER_COLORS.length];
          col.set(pal);
          mesh.setColorAt(idx, col);
          this.flowerHead.setMatrixAt(heads, m4);
          this.flowerHead.setColorAt(heads, col);
          heads++;
        } else if (kind === TreeKind.Rock || kind === TreeKind.Dead) {
          const g = 0.78 + tt * 0.34;
          col.setRGB(g, g * 0.98, g * 0.95);
          mesh.setColorAt(idx, col);
          counts[kind]++;
        } else {
          col.setRGB(0.72 + tt * 0.5, 0.8 + tt * 0.38, 0.68 + tt * 0.46);
          mesh.setColorAt(idx, col);
          counts[kind]++;
        }
      }
    }
    for (let k = 0; k < 8; k++) {
      const m = this.meshes[k];
      m.count = counts[k];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.flowerHead.count = heads;
    this.flowerHead.instanceMatrix.needsUpdate = true;
    if (this.flowerHead.instanceColor) this.flowerHead.instanceColor.needsUpdate = true;
  }

  update(time: number): void {
    const w = this.engine.world;
    this.uTime.value = time;
    const wind = Math.min(2.2, Math.hypot(w.windX, w.windY));
    this.uWindX.value = w.windX * 0.9;
    this.uWindZ.value = w.windY * 0.9;
    this.uWindAmp.value = 0.35 + wind * 0.75;
    if (this.lastVer !== w.treeVersion) this.rebuild();
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.flowerHead.dispose();
    this.mat.dispose();
  }
}
