import * as THREE from 'three';
import { HALF_WORLD, clamp } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

const MIN_DIST = 16;
const MAX_DIST = 250;
const FOV = 40;

export class CameraController {
  camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3(0, 2, 0);
  dist = 120;
  private vw = 1280;
  private vh = 720;
  private ray = new THREE.Raycaster();

  constructor(private engine: GameEngine) {
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.4, 1200);
    this.reset();
  }

  setViewport(w: number, h: number): void {
    this.vw = w;
    this.vh = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.update();
  }

  private pitch(): number {
    const t = clamp((this.dist - MIN_DIST) / (MAX_DIST - MIN_DIST), 0, 1);
    return 0.8 + 0.24 * t;
  }

  private clampTarget(): void {
    const lim = HALF_WORLD - 2;
    this.target.x = clamp(this.target.x, -lim, lim);
    this.target.z = clamp(this.target.z, -lim, lim);
  }

  update(): void {
    this.clampTarget();
    const p = this.pitch();
    const d = this.dist;
    this.camera.position.set(
      this.target.x,
      this.target.y + Math.sin(p) * d,
      this.target.z + Math.cos(p) * d,
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  reset(): void {
    this.target.set(0, 2, 0);
    this.dist = 150;
    this.update();
  }

  focusOn(tileX: number, tileY: number, dist?: number): void {
    const wx = tileX - HALF_WORLD;
    const wz = tileY - HALF_WORLD;
    const h = this.engine.world.heightAt(wx, wz);
    this.target.set(wx, Math.max(1, h * 0.75), wz);
    if (dist !== undefined) this.dist = clamp(dist, MIN_DIST, MAX_DIST);
    this.update();
  }

  panByPixels(dx: number, dy: number): void {
    const visH = 2 * this.dist * Math.tan((FOV * Math.PI) / 360);
    const wpp = visH / Math.max(1, this.vh);
    const p = this.pitch();
    this.target.x -= dx * wpp;
    this.target.z += (dy * wpp) / Math.max(0.35, Math.sin(p));
    this.update();
  }

  /** grab-style pan in world units on the ground plane */
  panWorld(dx: number, dz: number): void {
    this.target.x += dx;
    this.target.z += dz;
    this.update();
  }

  private rayDir(clientX: number, clientY: number): THREE.Vector3 {
    const rect = this.engine.renderer!.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    return this.ray.ray.direction.clone();
  }

  /** world-space ground intersection (x,z in world coords, y = terrain height) */
  groundAt(clientX: number, clientY: number): { x: number; z: number; y: number } | null {
    const origin = this.camera.position;
    const dir = this.rayDir(clientX, clientY);
    if (dir.y > -0.015) return null;
    const w = this.engine.world;
    const half = HALF_WORLD;
    const tTop = (origin.y - 18) / -dir.y;
    const tBot = origin.y / -dir.y;
    const steps = 44;
    let prevT = Math.max(0, tTop);
    const sample = (t: number): { x: number; y: number; z: number; g: number } => {
      const x = origin.x + dir.x * t;
      const y = origin.y + dir.y * t;
      const z = origin.z + dir.z * t;
      const gx = clamp(x + half, 0.001, w.size - 0.001);
      const gz = clamp(z + half, 0.001, w.size - 0.001);
      return { x, y, z, g: w.heightAt(gx - half, gz - half) };
    };
    let prev = sample(prevT);
    for (let k = 1; k <= steps; k++) {
      const t = tTop + ((tBot - tTop) * k) / steps;
      if (t < 0) continue;
      const cur = sample(t);
      if (cur.y <= cur.g) {
        let lo = prevT;
        let hi = t;
        for (let it = 0; it < 9; it++) {
          const mid = (lo + hi) / 2;
          const s = sample(mid);
          if (s.y <= s.g) hi = mid; else lo = mid;
        }
        const s = sample(hi);
        return { x: s.x, z: s.z, y: s.g };
      }
      prevT = t;
      prev = cur;
    }
    void prev;
    return null;
  }

  screenToTile(clientX: number, clientY: number): { x: number; y: number } | null {
    const g = this.groundAt(clientX, clientY);
    if (!g) return null;
    return { x: g.x + HALF_WORLD, y: g.z + HALF_WORLD };
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    const before = this.groundAt(clientX, clientY);
    const nd = clamp(this.dist / factor, MIN_DIST, MAX_DIST);
    if (nd === this.dist) return;
    this.dist = nd;
    this.update();
    if (before) {
      const after = this.groundAt(clientX, clientY);
      if (after) {
        this.target.x += before.x - after.x;
        this.target.z += before.z - after.z;
        this.update();
      }
    }
  }

  /** rect in tile coords of the visible ground area */
  getViewRect(): { x: number; y: number; w: number; h: number } {
    const rect = this.engine.renderer!.canvas.getBoundingClientRect();
    const pts: Array<{ x: number; y: number }> = [];
    const cs: Array<[number, number]> = [
      [0.02, 0.02], [0.98, 0.02], [0.98, 0.98], [0.02, 0.98],
      [0.5, 0.5], [0.5, 0.02], [0.5, 0.98], [0.02, 0.5], [0.98, 0.5],
    ];
    for (const [u, v] of cs) {
      const g = this.groundAt(rect.left + rect.width * u, rect.top + rect.height * v);
      if (g) pts.push({ x: g.x + HALF_WORLD, y: g.z + HALF_WORLD });
    }
    if (pts.length < 2) {
      const cx = this.target.x + HALF_WORLD;
      const cy = this.target.z + HALF_WORLD;
      const span = this.dist * 0.45;
      return { x: cx - span, y: cy - span, w: span * 2, h: span * 2 };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    // include target area so the marker is never lost off-screen
    const span = this.dist * 0.16;
    minX = Math.min(minX, this.target.x + HALF_WORLD - span);
    maxX = Math.max(maxX, this.target.x + HALF_WORLD + span);
    minY = Math.min(minY, this.target.z + HALF_WORLD - span * 0.8);
    maxY = Math.max(maxY, this.target.z + HALF_WORLD + span * 0.8);
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
}
