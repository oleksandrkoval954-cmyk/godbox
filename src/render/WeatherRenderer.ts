import * as THREE from 'three';
import { HALF_WORLD, QUALITY, clamp } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

function makeSoftSprite(): THREE.CanvasTexture {
  const S = 64;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

function makeCloudTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const lat = (x: number, y: number, period: number, seed: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = x - xi;
    const ty = y - yi;
    const h = (a: number, b: number) => {
      const n = Math.sin(((a % period) + period) % period * 127.1 + ((b % period) + period) % period * 311.7 + seed * 74.7) * 43758.5453;
      return n - Math.floor(n);
    };
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * sx;
    const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * sx;
    return a + (b - a) * sy;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 0;
      let amp = 0.55;
      let period = 5;
      for (let o = 0; o < 4; o++) {
        v += lat((x / S) * period, (y / S) * period, period, o + 3) * amp;
        amp *= 0.5;
        period *= 2;
      }
      const a = clamp((v - 0.42) / 0.3, 0, 1);
      const al = a * a * (3 - 2 * a);
      const i = (y * S + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.floor(al * 235);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

const RAIN_N = 1500;
const SNOW_N = 950;
const CLOUD_N = 430;
const FOG_N = 240;

export class WeatherRenderer {
  group = new THREE.Group();

  // rain
  private rainGeo: THREE.BufferGeometry;
  private rainPos = new Float32Array(RAIN_N * 2 * 3);
  private rx = new Float32Array(RAIN_N);
  private ry = new Float32Array(RAIN_N);
  private rz = new Float32Array(RAIN_N);
  private rs = new Float32Array(RAIN_N);
  private rainAlive = new Uint8Array(RAIN_N);
  private rainMat: THREE.LineBasicMaterial;

  // snow
  private snowGeo: THREE.BufferGeometry;
  private sp = new Float32Array(SNOW_N * 3);
  private sx = new Float32Array(SNOW_N);
  private sy = new Float32Array(SNOW_N);
  private sz = new Float32Array(SNOW_N);
  private sph = new Float32Array(SNOW_N);
  private snowAlive = new Uint8Array(SNOW_N);
  private snowMat: THREE.PointsMaterial;

  // cloud puffs
  private cloudGeo: THREE.BufferGeometry;
  private cp = new Float32Array(CLOUD_N * 3);
  private cx = new Float32Array(CLOUD_N);
  private cy = new Float32Array(CLOUD_N);
  private cz = new Float32Array(CLOUD_N);
  private cloudAlive = new Uint8Array(CLOUD_N);
  private cloudMat: THREE.PointsMaterial;

  // fog puffs
  private fogGeo: THREE.BufferGeometry;
  private fp = new Float32Array(FOG_N * 3);
  private fx = new Float32Array(FOG_N);
  private fy = new Float32Array(FOG_N);
  private fz = new Float32Array(FOG_N);
  private fogAlive = new Uint8Array(FOG_N);
  private fogMat: THREE.PointsMaterial;

  private cloudPlane: THREE.Mesh;
  private cloudPlaneMat: THREE.MeshBasicMaterial;

  constructor(private engine: GameEngine) {
    const sprite = makeSoftSprite();

    // ---------- rain ----------
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10000);
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xc4dcf5, transparent: true, opacity: 0.4, depthWrite: false });
    const rain = new THREE.LineSegments(this.rainGeo, this.rainMat);
    rain.frustumCulled = false;
    rain.renderOrder = 3;
    this.group.add(rain);

    // ---------- snow ----------
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage));
    this.snowGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10000);
    this.snowMat = new THREE.PointsMaterial({
      map: sprite, size: 0.55, transparent: true, opacity: 0.9, depthWrite: false,
      color: 0xffffff, sizeAttenuation: true, alphaTest: 0.02,
    });
    const snow = new THREE.Points(this.snowGeo, this.snowMat);
    snow.frustumCulled = false;
    snow.renderOrder = 4;
    this.group.add(snow);

    // ---------- cloud puffs ----------
    this.cloudGeo = new THREE.BufferGeometry();
    this.cloudGeo.setAttribute('position', new THREE.BufferAttribute(this.cp, 3).setUsage(THREE.DynamicDrawUsage));
    this.cloudGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10000);
    this.cloudMat = new THREE.PointsMaterial({
      map: sprite, size: 8.5, transparent: true, opacity: 0.3, depthWrite: false,
      color: 0xe8eef5, sizeAttenuation: true, alphaTest: 0.01,
    });
    const clouds = new THREE.Points(this.cloudGeo, this.cloudMat);
    clouds.frustumCulled = false;
    clouds.renderOrder = 3;
    this.group.add(clouds);

    // ---------- fog puffs ----------
    this.fogGeo = new THREE.BufferGeometry();
    this.fogGeo.setAttribute('position', new THREE.BufferAttribute(this.fp, 3).setUsage(THREE.DynamicDrawUsage));
    this.fogGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10000);
    this.fogMat = new THREE.PointsMaterial({
      map: sprite, size: 10, transparent: true, opacity: 0.16, depthWrite: false,
      color: 0xe6edf2, sizeAttenuation: true, alphaTest: 0.01,
    });
    const fog = new THREE.Points(this.fogGeo, this.fogMat);
    fog.frustumCulled = false;
    fog.renderOrder = 3;
    this.group.add(fog);

    // ---------- cloud layer ----------
    const planeGeo = new THREE.PlaneGeometry(280, 280);
    planeGeo.rotateX(-Math.PI / 2);
    this.cloudPlaneMat = new THREE.MeshBasicMaterial({
      map: makeCloudTexture(), transparent: true, opacity: 0.55, depthWrite: false, color: 0xffffff, side: THREE.DoubleSide,
    });
    this.cloudPlane = new THREE.Mesh(planeGeo, this.cloudPlaneMat);
    this.cloudPlane.position.y = 28;
    this.cloudPlane.renderOrder = 1;
    this.group.add(this.cloudPlane);

    // park all at hidden height
    for (let i = 0; i < RAIN_N; i++) { this.rainPos[i * 6 + 1] = -1000; this.rainPos[i * 6 + 4] = -1000; }
    for (let i = 0; i < SNOW_N; i++) this.sp[i * 3 + 1] = -1000;
    for (let i = 0; i < CLOUD_N; i++) this.cp[i * 3 + 1] = -1000;
    for (let i = 0; i < FOG_N; i++) this.fp[i * 3 + 1] = -1000;
  }

  setDaylight(cloudTint: THREE.Color, planeOpacity: number): void {
    this.cloudMat.color.copy(cloudTint);
    this.cloudPlaneMat.color.copy(cloudTint);
    this.cloudPlaneMat.opacity = planeOpacity;
    this.snowMat.color.copy(cloudTint).lerp(new THREE.Color(1, 1, 1), 0.7);
  }

  reset(): void {
    this.rainAlive.fill(0);
    this.snowAlive.fill(0);
    this.cloudAlive.fill(0);
    this.fogAlive.fill(0);
    for (let i = 0; i < RAIN_N; i++) { this.rainPos[i * 6 + 1] = -1000; this.rainPos[i * 6 + 4] = -1000; }
    for (let i = 0; i < SNOW_N; i++) this.sp[i * 3 + 1] = -1000;
    for (let i = 0; i < CLOUD_N; i++) this.cp[i * 3 + 1] = -1000;
    for (let i = 0; i < FOG_N; i++) this.fp[i * 3 + 1] = -1000;
  }

  update(dt: number, time: number, tx: number, tz: number, range: number): void {
    const w = this.engine.world;
    const S = w.size;
    const q = QUALITY[this.engine.quality].particles;
    const windX = w.windX;
    const windZ = w.windY;
    const wxT = tx;
    const wzT = tz;
    const rr = range;

    // ================= RAIN =================
    const rainN = Math.floor(RAIN_N * Math.min(1, q));
    for (let i = 0; i < rainN; i++) {
      if (!this.rainAlive[i]) {
        // attempt spawn
        const wx = wxT + (Math.random() - 0.5) * 2 * rr;
        const wz = wzT + (Math.random() - 0.5) * 2 * rr;
        const gx = Math.floor(wx + HALF_WORLD);
        const gz = Math.floor(wz + HALF_WORLD);
        if (gx < 0 || gz < 0 || gx >= S || gz >= S) continue;
        const cell = gz * S + gx;
        if (w.rain[cell] < 0.14) continue;
        if (w.cloud[cell] < 0.08 && w.rain[cell] < 0.5) continue;
        this.rainAlive[i] = 1;
        this.rx[i] = wx;
        this.rz[i] = wz;
        this.ry[i] = w.heightAt(wx, wz) + 13 + Math.random() * 9;
        this.rs[i] = 26 + Math.random() * 10;
      }
      let x = this.rx[i];
      let y = this.ry[i];
      let z = this.rz[i];
      const sp = this.rs[i];
      const vy = -sp;
      const vx = windX * 3.2;
      const vz = windZ * 3.2;
      y += vy * dt;
      x += vx * dt;
      z += vz * dt;
      const ground = w.heightAt(clamp(x, -96, 96), clamp(z, -96, 96));
      if (y <= ground + 0.1) {
        this.rainAlive[i] = 0;
        this.rainPos[i * 6 + 1] = -1000;
        this.rainPos[i * 6 + 4] = -1000;
        continue;
      }
      this.rx[i] = x; this.ry[i] = y; this.rz[i] = z;
      const inv = 1 / Math.hypot(vx, vy, vz);
      const len = 1.05;
      const o = i * 6;
      this.rainPos[o] = x;
      this.rainPos[o + 1] = y;
      this.rainPos[o + 2] = z;
      this.rainPos[o + 3] = x - vx * inv * len;
      this.rainPos[o + 4] = y - vy * inv * len;
      this.rainPos[o + 5] = z - vz * inv * len;
    }
    (this.rainGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // ================= SNOW =================
    const snowN = Math.floor(SNOW_N * Math.min(1, q));
    for (let i = 0; i < snowN; i++) {
      if (!this.snowAlive[i]) {
        if (Math.random() > 0.35) continue;
        const wx = wxT + (Math.random() - 0.5) * 2 * rr;
        const wz = wzT + (Math.random() - 0.5) * 2 * rr;
        const gx = Math.floor(wx + HALF_WORLD);
        const gz = Math.floor(wz + HALF_WORLD);
        if (gx < 0 || gz < 0 || gx >= S || gz >= S) continue;
        const cell = gz * S + gx;
        if (w.snow[cell] < 0.12) continue;
        this.snowAlive[i] = 1;
        this.sx[i] = wx;
        this.sz[i] = wz;
        this.sy[i] = w.heightAt(wx, wz) + 7 + Math.random() * 8;
        this.sph[i] = Math.random() * Math.PI * 2;
        this.sp[i * 3] = wx;
        this.sp[i * 3 + 1] = this.sy[i];
        this.sp[i * 3 + 2] = wz;
      }
      const ph = this.sph[i];
      let x = this.sx[i] + (Math.sin(time * 1.4 + ph) * 0.9 + windX * 1.2) * dt;
      let y = this.sy[i] - (1.7 + (ph % 1) * 1.1) * dt;
      let z = this.sz[i] + (Math.cos(time * 1.1 + ph * 1.3) * 0.9 + windZ * 1.2) * dt;
      const ground = w.heightAt(clamp(x, -96, 96), clamp(z, -96, 96));
      if (y <= ground + 0.05) {
        this.snowAlive[i] = 0;
        this.sp[i * 3 + 1] = -1000;
        continue;
      }
      this.sx[i] = x; this.sy[i] = y; this.sz[i] = z;
      this.sp[i * 3] = x;
      this.sp[i * 3 + 1] = y;
      this.sp[i * 3 + 2] = z;
    }
    (this.snowGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // ================= CLOUD PUFFS =================
    const cloudN = Math.floor(CLOUD_N * Math.min(1, q));
    for (let i = 0; i < cloudN; i++) {
      if (!this.cloudAlive[i]) {
        if (Math.random() > 0.25) continue;
        const wx = wxT + (Math.random() - 0.5) * 2.2 * rr;
        const wz = wzT + (Math.random() - 0.5) * 2.2 * rr;
        const gx = Math.floor(wx + HALF_WORLD);
        const gz = Math.floor(wz + HALF_WORLD);
        if (gx < 0 || gz < 0 || gx >= S || gz >= S) continue;
        const cell = gz * S + gx;
        if (w.cloud[cell] < 0.28) continue;
        this.cloudAlive[i] = 1;
        this.cx[i] = wx;
        this.cz[i] = wz;
        this.cy[i] = w.heightAt(wx, wz) + 11 + Math.random() * 7;
        this.cp[i * 3] = wx;
        this.cp[i * 3 + 1] = this.cy[i];
        this.cp[i * 3 + 2] = wz;
      }
      let x = this.cx[i] + windX * 3.0 * dt;
      let z = this.cz[i] + windZ * 3.0 * dt;
      const gx = Math.floor(clamp(x, -96, 95.5) + HALF_WORLD);
      const gz = Math.floor(clamp(z, -96, 95.5) + HALF_WORLD);
      const cell = gz * S + gx;
      if (w.cloud[cell] < 0.1 || Math.abs(x - wxT) > rr * 1.4 || Math.abs(z - wzT) > rr * 1.4) {
        this.cloudAlive[i] = 0;
        this.cp[i * 3 + 1] = -1000;
        continue;
      }
      this.cx[i] = x; this.cz[i] = z;
      const targetY = w.heightAt(clamp(x, -96, 96), clamp(z, -96, 96)) + 12 + ((i * 37) % 7);
      this.cy[i] += (targetY - this.cy[i]) * Math.min(1, dt * 0.6);
      this.cp[i * 3] = x;
      this.cp[i * 3 + 1] = this.cy[i];
      this.cp[i * 3 + 2] = z;
    }
    (this.cloudGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.cloudMat.opacity = 0.26 + Math.min(0.2, Math.hypot(windX, windZ) * 0.05);

    // ================= FOG PUFFS =================
    const fogN = Math.floor(FOG_N * Math.min(1, q));
    for (let i = 0; i < fogN; i++) {
      if (!this.fogAlive[i]) {
        if (Math.random() > 0.2) continue;
        const wx = wxT + (Math.random() - 0.5) * 2 * rr;
        const wz = wzT + (Math.random() - 0.5) * 2 * rr;
        const gx = Math.floor(wx + HALF_WORLD);
        const gz = Math.floor(wz + HALF_WORLD);
        if (gx < 0 || gz < 0 || gx >= S || gz >= S) continue;
        const cell = gz * S + gx;
        if (w.fog[cell] < 0.18) continue;
        this.fogAlive[i] = 1;
        this.fx[i] = wx;
        this.fz[i] = wz;
        this.fy[i] = w.heightAt(wx, wz) + 1.2 + Math.random() * 2.6;
        this.fp[i * 3] = wx;
        this.fp[i * 3 + 1] = this.fy[i];
        this.fp[i * 3 + 2] = wz;
      }
      let x = this.fx[i] + (windX * 0.9 + Math.sin(time * 0.4 + i) * 0.3) * dt;
      let z = this.fz[i] + (windZ * 0.9 + Math.cos(time * 0.33 + i * 1.7) * 0.3) * dt;
      const gx = Math.floor(clamp(x, -96, 95.5) + HALF_WORLD);
      const gz = Math.floor(clamp(z, -96, 95.5) + HALF_WORLD);
      if (w.fog[gz * S + gx] < 0.06 || Math.abs(x - wxT) > rr * 1.3 || Math.abs(z - wzT) > rr * 1.3) {
        this.fogAlive[i] = 0;
        this.fp[i * 3 + 1] = -1000;
        continue;
      }
      this.fx[i] = x; this.fz[i] = z;
      this.fp[i * 3] = x;
      this.fp[i * 3 + 1] = this.fy[i];
      this.fp[i * 3 + 2] = z;
    }
    (this.fogGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // ================= CLOUD LAYER =================
    this.cloudPlane.position.x = Math.round(wxT);
    this.cloudPlane.position.z = Math.round(wzT);
    const map = this.cloudPlaneMat.map;
    if (map) {
      map.offset.x = (map.offset.x + windX * dt * 0.011) % 1;
      map.offset.y = (map.offset.y + windZ * dt * 0.011) % 1;
    }
  }

  dispose(): void {
    this.rainGeo.dispose();
    this.snowGeo.dispose();
    this.cloudGeo.dispose();
    this.fogGeo.dispose();
    this.rainMat.dispose();
    this.snowMat.dispose();
    this.cloudMat.dispose();
    this.fogMat.dispose();
    this.cloudPlane.geometry.dispose();
    this.cloudPlaneMat.map?.dispose();
    this.cloudPlaneMat.dispose();
  }
}
