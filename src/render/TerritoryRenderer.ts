import * as THREE from 'three';
import { HEIGHT_SCALE, MAP_SIZE, SEA_LEVEL, TILES } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

const HALF = MAP_SIZE / 2;
const SEA_Y = SEA_LEVEL * HEIGHT_SCALE;
const FILL_ALPHA = 0.17;
const SETTLE_EDGE_W = 0.11;
const STATE_EDGE_W = 0.24;
const SETTLE_EDGE_ALPHA = 0.78;
const STATE_EDGE_ALPHA = 0.95;

type Pt = { x: number; z: number; y: number };

/** translucent per-cell ownership overlay with settlement and state borders */
export class TerritoryRenderer {
  group = new THREE.Group();
  private fillMesh: THREE.Mesh;
  private edgeMesh: THREE.Mesh;
  private fillMat: THREE.MeshBasicMaterial;
  private edgeMat: THREE.MeshBasicMaterial;
  private fillGeo = new THREE.BufferGeometry();
  private edgeGeo = new THREE.BufferGeometry();
  private visible = true;
  private lastVersion = -1;
  private timer = 0;

  constructor(private engine: GameEngine) {
    this.fillMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.edgeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.fillMesh = new THREE.Mesh(this.fillGeo, this.fillMat);
    this.fillMesh.frustumCulled = false;
    this.fillMesh.renderOrder = 4;
    this.edgeMesh = new THREE.Mesh(this.edgeGeo, this.edgeMat);
    this.edgeMesh.frustumCulled = false;
    this.edgeMesh.renderOrder = 5;
    this.group.add(this.fillMesh, this.edgeMesh);
  }

  invalidate(): void {
    this.lastVersion = -1;
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.group.visible = on;
  }

  private cornerY(w: { heightAt(x: number, z: number): number }, wx: number, wz: number, lift: number): number {
    const h = w.heightAt(wx, wz);
    return Math.max(h, SEA_Y) + lift;
  }

  private rebuild(): void {
    const w = this.engine.world;
    const S = MAP_SIZE;
    const co = w.cityOwner;
    const ow = w.owner;
    const cityColors = w.cityColors;
    const civColors = w.civColors;

    const fPos: number[] = [];
    const fCol: number[] = [];
    // edges: [x0,z0,y0, x1,z1,y1] along the edge line, width, color, alpha, lift
    const ePos: number[] = [];
    const eCol: number[] = [];

    const pushQuad = (pts: Pt[], r: number, g: number, b: number, a: number) => {
      // pts: 4 corners in order
      const tri = [0, 1, 2, 0, 2, 3];
      for (const k of tri) {
        const p = pts[k];
        fPos.push(p.x, p.y, p.z);
        fCol.push(r, g, b, a);
      }
    };

    const pushEdge = (
      x0: number, z0: number, x1: number, z1: number,
      width: number, r: number, g: number, b: number, a: number, lift: number,
    ) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz) || 1;
      // perpendicular in XZ plane
      const px = (-dz / len) * width * 0.5;
      const pz = (dx / len) * width * 0.5;
      const ax = x0 - px, az = z0 - pz;
      const bx = x0 + px, bz = z0 + pz;
      const cx = x1 + px, cz = z1 + pz;
      const dxx = x1 - px, dzz = z1 - pz;
      const ya = this.cornerY(w, ax, az, lift);
      const yb = this.cornerY(w, bx, bz, lift);
      const yc = this.cornerY(w, cx, cz, lift);
      const yd = this.cornerY(w, dxx, dzz, lift);
      const verts: number[][] = [
        [ax, ya, az], [bx, yb, bz], [cx, yc, cz],
        [ax, ya, az], [cx, yc, cz], [dxx, yd, dzz],
      ];
      for (const v of verts) {
        ePos.push(v[0], v[1], v[2]);
        eCol.push(r, g, b, a);
      }
    };

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const tag = co[i];
        if (tag === 0) continue;
        const col = cityColors[tag - 1] || [0.8, 0.8, 0.8];
        const wx0 = x - HALF;
        const wz0 = y - HALF;
        const wx1 = wx0 + 1;
        const wz1 = wz0 + 1;
        const lift = 0.09;
        const p0: Pt = { x: wx0, z: wz0, y: this.cornerY(w, wx0, wz0, lift) };
        const p1: Pt = { x: wx1, z: wz0, y: this.cornerY(w, wx1, wz0, lift) };
        const p2: Pt = { x: wx1, z: wz1, y: this.cornerY(w, wx1, wz1, lift) };
        const p3: Pt = { x: wx0, z: wz1, y: this.cornerY(w, wx0, wz1, lift) };
        pushQuad([p0, p1, p2, p3], col[0], col[1], col[2], FILL_ALPHA);

        // borders: emit each edge from the cell with the higher id to avoid duplicates
        // north (z-1)
        if (y === 0 || co[i - S] < tag) {
          this.borderEdge(co, ow, i, y === 0 ? -1 : i - S, wx0, wz0, wx1, wz0, col, cityColors, civColors, pushEdge);
        }
        // south (z+1)
        if (y === S - 1 || co[i + S] < tag) {
          this.borderEdge(co, ow, i, y === S - 1 ? -1 : i + S, wx0, wz1, wx1, wz1, col, cityColors, civColors, pushEdge);
        }
        // west (x-1)
        if (x === 0 || co[i - 1] < tag) {
          this.borderEdge(co, ow, i, x === 0 ? -1 : i - 1, wx0, wz0, wx0, wz1, col, cityColors, civColors, pushEdge);
        }
        // east (x+1)
        if (x === S - 1 || co[i + 1] < tag) {
          this.borderEdge(co, ow, i, x === S - 1 ? -1 : i + 1, wx1, wz0, wx1, wz1, col, cityColors, civColors, pushEdge);
        }
      }
    }

    this.fillGeo.dispose();
    this.fillGeo = new THREE.BufferGeometry();
    this.fillGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
    this.fillGeo.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 4));
    this.fillMesh.geometry = this.fillGeo;

    this.edgeGeo.dispose();
    this.edgeGeo = new THREE.BufferGeometry();
    this.edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(ePos, 3));
    this.edgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(eCol, 4));
    this.edgeMesh.geometry = this.edgeGeo;
    this.edgeMesh.visible = ePos.length > 0;
    this.fillMesh.visible = fPos.length > 0;
  }

  /** emit a settlement border and, when the edge separates states, a state border on top */
  private borderEdge(
    co: Int16Array, ow: Int16Array, i: number, ni: number,
    x0: number, z0: number, x1: number, z1: number,
    cityCol: number[],
    cityColors: Record<number, [number, number, number]>,
    civColors: Record<number, [number, number, number]>,
    push: (x0: number, z0: number, x1: number, z1: number, width: number, r: number, g: number, b: number, a: number, lift: number) => void,
  ): void {
    const tag = co[i];
    const nTag = ni >= 0 ? co[ni] : 0;
    if (nTag !== tag) {
      push(x0, z0, x1, z1, SETTLE_EDGE_W, cityCol[0] * 1.1, cityCol[1] * 1.1, cityCol[2] * 1.1, SETTLE_EDGE_ALPHA, 0.13);
    }
    const own = ow[i];
    const nOwn = ni >= 0 ? ow[ni] : 0;
    if (own !== nOwn && own > 0) {
      const cc = civColors[own - 1] || cityColors[tag - 1] || [0.9, 0.9, 0.9];
      push(x0, z0, x1, z1, STATE_EDGE_W, cc[0] * 0.85, cc[1] * 0.85, cc[2] * 0.85, STATE_EDGE_ALPHA, 0.16);
    }
  }

  update(dt: number): void {
    if (!this.visible) return;
    this.timer += dt;
    if (this.timer < 0.2) return;
    this.timer = 0;
    const ver = this.engine.world.territoryVersion;
    if (ver === this.lastVersion) return;
    this.lastVersion = ver;
    this.rebuild();
  }

  dispose(): void {
    this.fillGeo.dispose();
    this.edgeGeo.dispose();
    this.fillMat.dispose();
    this.edgeMat.dispose();
  }
}
