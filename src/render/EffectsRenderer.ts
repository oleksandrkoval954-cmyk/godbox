import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { HALF_WORLD, HEIGHT_SCALE, QUALITY, SEA_LEVEL, clamp, lerp } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

export type FxKind =
  | 'fire' | 'smoke' | 'explosion' | 'steam' | 'spark'
  | 'debris' | 'magic' | 'splash' | 'ember' | 'leaf';

const CAP = 3400;

const P_VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
uniform float uScale;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(aSize * uScale / max(0.5, -mvPosition.z), 1.0, 260.0);
}
`;
const P_FRAG_ADD = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.04, d) * vColor.a;
  gl_FragColor = vec4(vColor.rgb * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
const P_FRAG_NORM = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.12, d) * vColor.a;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface Bolt {
  core: Line2;
  glow: Line2;
  coreGeo: LineGeometry;
  glowGeo: LineGeometry;
  coreMat: LineMaterial;
  glowMat: LineMaterial;
  light: THREE.PointLight;
  t: number;
  dur: number;
  active: boolean;
}

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  r: number;
  active: boolean;
}

interface Flash {
  light: THREE.PointLight;
  t: number;
  dur: number;
  peak: number;
  active: boolean;
}

export class EffectsRenderer {
  group = new THREE.Group();
  private bufCount = [0, 0];
  private posBuf: Float32Array[] = [new Float32Array(CAP * 3), new Float32Array(CAP * 3)];
  private colBuf: Float32Array[] = [new Float32Array(CAP * 4), new Float32Array(CAP * 4)];
  private sizeBuf: Float32Array[] = [new Float32Array(CAP), new Float32Array(CAP)];
  private pGeo: THREE.BufferGeometry[] = [];
  private uScale = { value: 1000 };
  private uScaleN = { value: 1000 };

  // particle SoA
  private px = new Float32Array(CAP);
  private py = new Float32Array(CAP);
  private pz = new Float32Array(CAP);
  private vx = new Float32Array(CAP);
  private vy = new Float32Array(CAP);
  private vz = new Float32Array(CAP);
  private life = new Float32Array(CAP);
  private maxLife = new Float32Array(CAP);
  private s0 = new Float32Array(CAP);
  private s1 = new Float32Array(CAP);
  private c0 = new Float32Array(CAP * 3);
  private c1 = new Float32Array(CAP * 3);
  private a0 = new Float32Array(CAP);
  private a1 = new Float32Array(CAP);
  private ay = new Float32Array(CAP);
  private drag = new Float32Array(CAP);
  private windK = new Float32Array(CAP);
  private layer = new Uint8Array(CAP);
  private alive = new Uint8Array(CAP);
  private cursor = 0;

  private bolts: Bolt[] = [];
  private rings: Ring[] = [];
  private flashes: Flash[] = [];
  private meteorPool: Array<{ grp: THREE.Group; mesh: THREE.Mesh; glow: THREE.Mesh; light: THREE.PointLight }> = [];

  // previews
  private ringPrev: THREE.Mesh;
  private ringPrevMat: THREE.MeshBasicMaterial;
  private sqPrev: THREE.LineLoop;
  private sqPrevMat: THREE.LineBasicMaterial;
  private areaLine: THREE.LineLoop;
  private areaLineMat: THREE.LineBasicMaterial;
  private areaFill: THREE.Mesh;
  private areaFillMat: THREE.MeshBasicMaterial;
  private brushState = { visible: false, x: 0, y: 0, r: 1, shape: 'circle' as 'circle' | 'square', color: 0xffffff };
  private areaRect: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private lineRes = new THREE.Vector2(1280, 720);

  // accumulators
  private fireAcc = 0;
  private lavaAcc = 0;
  private volcanoAcc = 0;
  private shakeAmp = 0;
  private tmpColor = new THREE.Color();

  constructor(private engine: GameEngine) {
    // ---- particle layers ----
    for (let l = 0; l < 2; l++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(this.posBuf[l], 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aColor', new THREE.BufferAttribute(this.colBuf[l], 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aSize', new THREE.BufferAttribute(this.sizeBuf[l], 1).setUsage(THREE.DynamicDrawUsage));
      g.setDrawRange(0, 0);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10000);
      this.pGeo.push(g);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uScale: l === 0 ? this.uScale : this.uScaleN },
        vertexShader: P_VERT,
        fragmentShader: l === 0 ? P_FRAG_ADD : P_FRAG_NORM,
        transparent: true,
        depthWrite: false,
        blending: l === 0 ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const pts = new THREE.Points(g, mat);
      pts.frustumCulled = false;
      pts.renderOrder = l === 0 ? 5 : 4;
      this.group.add(pts);
    }

    // ---- lightning bolts ----
    for (let i = 0; i < 2; i++) {
      const coreGeo = new LineGeometry();
      coreGeo.setPositions([0, 0, 0, 0, 1, 0]);
      const glowGeo = new LineGeometry();
      glowGeo.setPositions([0, 0, 0, 0, 1, 0]);
      const coreMat = new LineMaterial({
        color: 0xf2fbff, linewidth: 3.4, transparent: true, opacity: 1,
        depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const glowMat = new LineMaterial({
        color: 0x7fbcff, linewidth: 13, transparent: true, opacity: 0.4,
        depthWrite: false, blending: THREE.AdditiveBlending,
      });
      coreMat.resolution.copy(this.lineRes);
      glowMat.resolution.copy(this.lineRes);
      const core = new Line2(coreGeo, coreMat);
      const glow = new Line2(glowGeo, glowMat);
      core.frustumCulled = false; glow.frustumCulled = false;
      core.visible = false; glow.visible = false;
      core.renderOrder = 8; glow.renderOrder = 7;
      const light = new THREE.PointLight(0xbfe0ff, 0, 42, 1.4);
      this.group.add(core); this.group.add(glow); this.group.add(light);
      this.bolts.push({ core, glow, coreGeo, glowGeo, coreMat, glowMat, light, t: 0, dur: 0.32, active: false });
    }

    // ---- rings ----
    const ringGeo = new THREE.RingGeometry(0.86, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, t: 0, dur: 0.8, r: 3, active: false });
    }

    // ---- flashes ----
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 52, 1.5);
      this.group.add(light);
      this.flashes.push({ light, t: 0, dur: 0.35, peak: 0, active: false });
    }

    // ---- meteor visuals ----
    const mGeo = new THREE.IcosahedronGeometry(0.62, 1);
    const gGeo = new THREE.IcosahedronGeometry(1.25, 1);
    for (let i = 0; i < 2; i++) {
      const grp = new THREE.Group();
      const mesh = new THREE.Mesh(mGeo, new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
      const glow = new THREE.Mesh(gGeo, new THREE.MeshBasicMaterial({
        color: 0xff7a2a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      const light = new THREE.PointLight(0xffa050, 0, 46, 1.4);
      grp.add(mesh); grp.add(glow); grp.add(light);
      grp.visible = false;
      this.group.add(grp);
      this.meteorPool.push({ grp, mesh, glow, light });
    }

    // ---- brush preview ----
    const rGeo = new THREE.RingGeometry(0.93, 1.0, 72);
    rGeo.rotateX(-Math.PI / 2);
    this.ringPrevMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    this.ringPrev = new THREE.Mesh(rGeo, this.ringPrevMat);
    this.ringPrev.renderOrder = 20;
    this.ringPrev.visible = false;
    this.group.add(this.ringPrev);

    const sqPts = [
      new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 0, -1),
      new THREE.Vector3(1, 0, 1), new THREE.Vector3(-1, 0, 1),
    ];
    this.sqPrevMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false });
    this.sqPrev = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(sqPts), this.sqPrevMat);
    this.sqPrev.renderOrder = 20;
    this.sqPrev.visible = false;
    this.group.add(this.sqPrev);

    const unitPts = [
      new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 0, -0.5),
      new THREE.Vector3(0.5, 0, 0.5), new THREE.Vector3(-0.5, 0, 0.5),
    ];
    this.areaLineMat = new THREE.LineBasicMaterial({ color: 0xf6c453, transparent: true, opacity: 0.95, depthTest: false });
    this.areaLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(unitPts), this.areaLineMat);
    this.areaLine.renderOrder = 21;
    this.areaLine.visible = false;
    this.group.add(this.areaLine);
    const fillGeo = new THREE.PlaneGeometry(1, 1);
    fillGeo.rotateX(-Math.PI / 2);
    this.areaFillMat = new THREE.MeshBasicMaterial({
      color: 0xf6c453, transparent: true, opacity: 0.14, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    this.areaFill = new THREE.Mesh(fillGeo, this.areaFillMat);
    this.areaFill.renderOrder = 20;
    this.areaFill.visible = false;
    this.group.add(this.areaFill);
  }

  setResolution(w: number, h: number): void {
    this.lineRes.set(w, h);
    for (const b of this.bolts) {
      b.coreMat.resolution.copy(this.lineRes);
      b.glowMat.resolution.copy(this.lineRes);
    }
    const scale = h / (2 * Math.tan((40 * Math.PI) / 360));
    this.uScale.value = scale;
    this.uScaleN.value = scale;
  }

  // ============================================================
  // PARTICLES
  // ============================================================
  private spawn(
    layer: number, x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size0: number, size1: number,
    r0: number, g0: number, b0: number, r1: number, g1: number, b1: number,
    alpha0: number, alpha1: number, accY: number, drag: number, windK: number,
  ): void {
    let idx = -1;
    for (let k = 0; k < CAP; k++) {
      const c = (this.cursor + k) % CAP;
      if (!this.alive[c]) { idx = c; break; }
    }
    if (idx < 0) idx = this.cursor;
    this.cursor = (idx + 1) % CAP;
    this.alive[idx] = 1;
    this.layer[idx] = layer;
    this.px[idx] = x; this.py[idx] = y; this.pz[idx] = z;
    this.vx[idx] = vx; this.vy[idx] = vy; this.vz[idx] = vz;
    this.life[idx] = life; this.maxLife[idx] = life;
    this.s0[idx] = size0; this.s1[idx] = size1;
    const c0 = idx * 3;
    this.c0[c0] = r0; this.c0[c0 + 1] = g0; this.c0[c0 + 2] = b0;
    this.c1[c0] = r1; this.c1[c0 + 1] = g1; this.c1[c0 + 2] = b1;
    this.a0[idx] = alpha0; this.a1[idx] = alpha1;
    this.ay[idx] = accY; this.drag[idx] = drag; this.windK[idx] = windK;
  }

  private get qFactor(): number {
    return QUALITY[this.engine.quality].particles;
  }

  private emitOne(kind: FxKind, x: number, y: number, z: number, s: number): void {
    const rnd = Math.random;
    switch (kind) {
      case 'fire': {
        const j = 0.45 * s;
        this.spawn(0,
          x + (rnd() - 0.5) * j, y + rnd() * 0.25 * s, z + (rnd() - 0.5) * j,
          (rnd() - 0.5) * 1.2, 1.1 + rnd() * 1.7, (rnd() - 0.5) * 1.2,
          0.42 + rnd() * 0.5, (0.55 + rnd() * 0.35) * s, 0.14 * s,
          1.0, 0.78 + rnd() * 0.15, 0.32, 0.92, 0.2, 0.03, 0.95, 0, 1.3, 1.6, 0.15);
        break;
      }
      case 'smoke': {
        const j = 0.7 * s;
        const g = 0.26 + rnd() * 0.16;
        this.spawn(1,
          x + (rnd() - 0.5) * j, y + rnd() * 0.4 * s, z + (rnd() - 0.5) * j,
          (rnd() - 0.5) * 0.7, 0.7 + rnd() * 0.8, (rnd() - 0.5) * 0.7,
          1.1 + rnd() * 1.1, (0.5 + rnd() * 0.25) * s, (1.7 + rnd() * 0.7) * s,
          g, g, g + 0.02, g + 0.16, g + 0.16, g + 0.18, 0.42, 0, 0.45, 1.0, 0.6);
        break;
      }
      case 'steam': {
        this.spawn(1,
          x + (rnd() - 0.5) * 0.6 * s, y + rnd() * 0.3 * s, z + (rnd() - 0.5) * 0.6 * s,
          (rnd() - 0.5) * 0.6, 1.0 + rnd() * 0.9, (rnd() - 0.5) * 0.6,
          0.8 + rnd() * 0.8, 0.45 * s, (1.4 + rnd() * 0.5) * s,
          0.88, 0.92, 0.95, 0.95, 0.97, 1.0, 0.34, 0, 0.7, 1.3, 0.4);
        break;
      }
      case 'spark': {
        const a = rnd() * Math.PI * 2;
        const sp = 2.2 + rnd() * 3.4;
        const up = 1.4 + rnd() * 3.2;
        this.spawn(0,
          x, y + 0.1, z,
          Math.cos(a) * sp, up, Math.sin(a) * sp,
          0.24 + rnd() * 0.32, 0.2 * s, 0.04,
          1.0, 0.82 + rnd() * 0.15, 0.4, 1.0, 0.45, 0.1, 1.0, 0.2, -8.5, 0.5, 0);
        break;
      }
      case 'debris': {
        const a = rnd() * Math.PI * 2;
        const sp = 1.6 + rnd() * 3.0;
        this.spawn(1,
          x + (rnd() - 0.5) * 0.4, y + 0.1, z + (rnd() - 0.5) * 0.4,
          Math.cos(a) * sp, 2.2 + rnd() * 3.2, Math.sin(a) * sp,
          0.55 + rnd() * 0.4, (0.16 + rnd() * 0.1) * s, 0.08,
          0.3, 0.22, 0.14, 0.2, 0.15, 0.1, 1.0, 0.4, -11.5, 0.25, 0);
        break;
      }
      case 'magic': {
        const a = rnd() * Math.PI * 2;
        const rr = rnd() * 0.8 * s;
        const gold = rnd() < 0.7;
        this.spawn(0,
          x + Math.cos(a) * rr, y + rnd() * 0.3, z + Math.sin(a) * rr,
          -Math.sin(a) * 0.8 + (rnd() - 0.5) * 0.5, 0.9 + rnd() * 1.5, Math.cos(a) * 0.8 + (rnd() - 0.5) * 0.5,
          0.65 + rnd() * 0.65, 0.28 * s, 0.04,
          gold ? 1.0 : 0.6, gold ? 0.85 : 0.9, gold ? 0.4 : 1.0,
          1.0, 0.9, 0.6, 0.95, 0, 0.8, 1.1, 0.2);
        break;
      }
      case 'splash': {
        const a = rnd() * Math.PI * 2;
        const sp = 1.0 + rnd() * 2.4;
        this.spawn(1,
          x + (rnd() - 0.5) * 0.3, y + 0.05, z + (rnd() - 0.5) * 0.3,
          Math.cos(a) * sp, 2.4 + rnd() * 2.4, Math.sin(a) * sp,
          0.4 + rnd() * 0.35, (0.12 + rnd() * 0.08) * s, 0.07,
          0.78, 0.9, 1.0, 0.9, 0.96, 1.0, 0.8, 0.1, -9.5, 0.2, 0);
        break;
      }
      case 'ember': {
        this.spawn(0,
          x + (rnd() - 0.5) * 0.5, y + rnd() * 0.3, z + (rnd() - 0.5) * 0.5,
          (rnd() - 0.5) * 0.8, 0.5 + rnd() * 0.9, (rnd() - 0.5) * 0.8,
          1.1 + rnd() * 1.3, 0.15 * s, 0.03,
          1.0, 0.58, 0.16, 1.0, 0.22, 0.04, 0.9, 0, 0.75, 0.6, 0.5);
        break;
      }
      case 'leaf': {
        const green = rnd() < 0.6;
        this.spawn(1,
          x + (rnd() - 0.5) * 1.6 * s, y + rnd() * 1.2, z + (rnd() - 0.5) * 1.6 * s,
          (rnd() - 0.5) * 1.2, 0.3 + rnd() * 0.8, (rnd() - 0.5) * 1.2,
          1.3 + rnd() * 0.9, 0.24 * s, 0.16 * s,
          green ? 0.38 : 0.45, green ? 0.52 : 0.32, green ? 0.2 : 0.14,
          0.45, 0.3, 0.15, 0.9, 0.2, -1.4, 1.4, 1.6);
        break;
      }
      case 'explosion':
        break;
    }
  }

  private emitKind(kind: FxKind, x: number, y: number, z: number, scale: number, packets: number): void {
    const q = this.qFactor;
    const total = Math.max(1, Math.round(packets * q));
    if (kind === 'explosion') {
      for (let i = 0; i < total; i++) {
        this.emitOne('fire', x, y, z, scale * 1.3);
        if (i % 2 === 0) this.emitOne('fire', x, y, z, scale);
        if (i % 3 !== 2) this.emitOne('smoke', x, y + 0.2, z, scale * 1.5);
        this.emitOne('spark', x, y, z, scale * 1.4);
        if (i % 2 === 0) this.emitOne('debris', x, y, z, scale);
        if (i % 4 === 0) this.emitOne('ember', x, y, z, scale * 1.4);
      }
      return;
    }
    for (let i = 0; i < total; i++) this.emitOne(kind, x, y, z, scale);
  }

  burstAt(tileX: number, tileY: number, kind: FxKind, scale = 1): void {
    const w = this.engine.world;
    const wx = tileX - HALF_WORLD;
    const wz = tileY - HALF_WORLD;
    const gx = clamp(Math.floor(tileX), 0, w.size - 1);
    const gy = clamp(Math.floor(tileY), 0, w.size - 1);
    const cell = gy * w.size + gx;
    let wy = w.heightAt(wx, wz);
    if (w.isWater(cell)) wy = Math.max(wy, Math.max(SEA_LEVEL, w.waterAt(cell)) * HEIGHT_SCALE);
    this.burstWorld(kind, wx, wy + 0.25, wz, 1, scale);
  }

  burstWorld(kind: FxKind, wx: number, wy: number, wz: number, count: number, scale = 1): void {
    const packetsByKind: Record<FxKind, number> = {
      fire: 3, smoke: 3, explosion: 16, steam: 5, spark: 5,
      debris: 4, magic: 8, splash: 7, ember: 1, leaf: 3,
    };
    this.emitKind(kind, wx, wy, wz, scale, packetsByKind[kind] * count);
  }

  // ============================================================
  // EVENTS
  // ============================================================
  lightningBolt(tileX: number, tileY: number): void {
    const w = this.engine.world;
    const wx = tileX - HALF_WORLD;
    const wz = tileY - HALF_WORLD;
    const gy = w.heightAt(wx, wz);
    let b = this.bolts.find((x) => !x.active);
    if (!b) {
      b = this.bolts[0];
      for (const x of this.bolts) if (x.t > b.t) b = x;
    }
    const topX = wx + (Math.random() - 0.5) * 9;
    const topY = 30 + Math.random() * 5;
    const topZ = wz + (Math.random() - 0.5) * 9;
    const SEG = 11;
    const pts: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG;
      const amp = Math.sin(t * Math.PI) * 1.9;
      const jx = i === 0 || i === SEG ? 0 : (Math.random() - 0.5) * amp;
      const jz = i === 0 || i === SEG ? 0 : (Math.random() - 0.5) * amp;
      pts.push(lerp(topX, wx, t) + jx, lerp(topY, gy, t), lerp(topZ, wz, t) + jz);
    }
    b.coreGeo.setPositions(pts);
    b.glowGeo.setPositions(pts);
    b.core.visible = true;
    b.glow.visible = true;
    b.light.position.set(wx, gy + 2.2, wz);
    b.t = 0;
    b.dur = 0.34;
    b.active = true;
  }

  ringAt(tileX: number, tileY: number, radius: number, colorNum: number, dur = 0.7): void {
    const w = this.engine.world;
    const wx = tileX - HALF_WORLD;
    const wz = tileY - HALF_WORLD;
    let r = this.rings.find((x) => !x.active);
    if (!r) {
      r = this.rings[0];
      for (const x of this.rings) if (x.t / x.dur > r.t / r.dur) r = x;
    }
    r.active = true;
    r.t = 0;
    r.dur = dur;
    r.r = radius;
    r.mat.color.setHex(colorNum);
    r.mesh.position.set(wx, w.heightAt(wx, wz) + 0.55, wz);
    r.mesh.scale.set(radius * 0.15, 1, radius * 0.15);
    r.mesh.visible = true;
  }

  flashAt(tileX: number, tileY: number, colorNum: number, intensity: number): void {
    const w = this.engine.world;
    const wx = tileX - HALF_WORLD;
    const wz = tileY - HALF_WORLD;
    let f = this.flashes.find((x) => !x.active);
    if (!f) f = this.flashes[0];
    f.active = true;
    f.t = 0;
    f.dur = 0.38;
    f.peak = intensity;
    f.light.color.setHex(colorNum);
    f.light.position.set(wx, w.heightAt(wx, wz) + 3, wz);
    f.light.intensity = intensity * 20;
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  shakeAt(tileX: number, tileY: number, amount: number, radius: number): void {
    const r = this.engine.renderer;
    if (!r) return;
    const dx = tileX - HALF_WORLD - r.cam.target.x;
    const dz = tileY - HALF_WORLD - r.cam.target.z;
    const fall = clamp(1 - Math.hypot(dx, dz) / radius, 0, 1);
    if (fall > 0) this.shake(amount * fall);
  }

  sampleShake(out: THREE.Vector3, time: number): void {
    if (this.shakeAmp < 0.002) {
      out.set(0, 0, 0);
      return;
    }
    const a = this.shakeAmp * 0.55;
    out.set(
      Math.sin(time * 61.3) * a + Math.sin(time * 37.1) * a * 0.5,
      Math.sin(time * 53.7 + 1.3) * a * 0.8,
      Math.sin(time * 47.9 + 2.1) * a + Math.cos(time * 31.3) * a * 0.5,
    );
  }

  // ============================================================
  // PREVIEWS
  // ============================================================
  setBrushPreview(visible: boolean, tileX: number, tileY: number, radius: number, shape: 'circle' | 'square', color: number): void {
    this.brushState.visible = visible;
    this.brushState.x = tileX;
    this.brushState.y = tileY;
    this.brushState.r = radius;
    this.brushState.shape = shape;
    this.brushState.color = color;
  }

  setAreaPreview(rect: { x0: number; y0: number; x1: number; y1: number } | null): void {
    this.areaRect = rect;
  }

  clear(): void {
    this.alive.fill(0);
    for (const b of this.bolts) { b.active = false; b.core.visible = false; b.glow.visible = false; b.light.intensity = 0; }
    for (const r of this.rings) { r.active = false; r.mesh.visible = false; }
    for (const f of this.flashes) { f.active = false; f.light.intensity = 0; }
    this.shakeAmp = 0;
    this.areaRect = null;
    this.brushState.visible = false;
  }

  // ============================================================
  // UPDATE
  // ============================================================
  update(dt: number, time: number): void {
    const w = this.engine.world;
    const windX = w.windX;
    const windZ = w.windY;
    this.bufCount[0] = 0;
    this.bufCount[1] = 0;

    // ---- simulate particles ----
    for (let i = 0; i < CAP; i++) {
      if (!this.alive[i]) continue;
      let rem = this.life[i] - dt;
      if (rem <= 0) {
        this.alive[i] = 0;
        continue;
      }
      this.life[i] = rem;
      const t = 1 - rem / this.maxLife[i];
      const d = Math.exp(-this.drag[i] * dt);
      this.vx[i] = this.vx[i] * d + windX * this.windK[i] * dt;
      this.vz[i] = this.vz[i] * d + windZ * this.windK[i] * dt;
      this.vy[i] += this.ay[i] * dt;
      const x = this.px[i] + this.vx[i] * dt;
      const y = this.py[i] + this.vy[i] * dt;
      const z = this.pz[i] + this.vz[i] * dt;
      this.px[i] = x; this.py[i] = y; this.pz[i] = z;

      const l = this.layer[i];
      const j = this.bufCount[l]++;
      if (j >= CAP) { this.alive[i] = 0; continue; }
      const pb = this.posBuf[l];
      pb[j * 3] = x; pb[j * 3 + 1] = y; pb[j * 3 + 2] = z;
      const cb = this.colBuf[l];
      const c0 = i * 3;
      cb[j * 4] = lerp(this.c0[c0], this.c1[c0], t);
      cb[j * 4 + 1] = lerp(this.c0[c0 + 1], this.c1[c0 + 1], t);
      cb[j * 4 + 2] = lerp(this.c0[c0 + 2], this.c1[c0 + 2], t);
      cb[j * 4 + 3] = lerp(this.a0[i], this.a1[i], t);
      this.sizeBuf[l][j] = lerp(this.s0[i], this.s1[i], t);
    }
    for (let l = 0; l < 2; l++) {
      const g = this.pGeo[l];
      g.setDrawRange(0, Math.min(CAP, this.bufCount[l]));
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    }

    // ---- ambient emitters ----
    const phys = this.engine.physics;
    const q = this.qFactor;
    const S = w.size;
    this.fireAcc += dt * 15 * q;
    let guard = 0;
    while (this.fireAcc >= 1 && phys.fireCells.size > 0 && guard++ < 12) {
      this.fireAcc -= 1;
      // random element from set
      const skip = Math.floor(Math.random() * phys.fireCells.size);
      let it = phys.fireCells.values();
      let cell = -1;
      for (let k = 0; k <= skip; k++) {
        const r = it.next();
        if (r.done) break;
        cell = r.value as number;
      }
      if (cell < 0) break;
      const tx = cell % S;
      const ty = (cell / S) | 0;
      const wx = tx + 0.5 - HALF_WORLD;
      const wz = ty + 0.5 - HALF_WORLD;
      const wy = w.heightAt(wx, wz);
      const f = clamp(w.fire[cell], 0.3, 1);
      this.emitOne('fire', wx, wy + 0.2, wz, 0.7 + f * 0.7);
      if (Math.random() < 0.22) this.emitOne('smoke', wx, wy + 0.5, wz, 0.8);
      if (Math.random() < 0.25) this.emitOne('ember', wx, wy + 0.3, wz, 1);
    }
    if (this.fireAcc > 4) this.fireAcc = 4;

    this.lavaAcc += dt * 22 * q;
    guard = 0;
    while (this.lavaAcc >= 1 && phys.lavaCells.size > 0 && guard++ < 14) {
      this.lavaAcc -= 1;
      const skip = Math.floor(Math.random() * phys.lavaCells.size);
      let it = phys.lavaCells.values();
      let cell = -1;
      for (let k = 0; k <= skip; k++) {
        const r = it.next();
        if (r.done) break;
        cell = r.value as number;
      }
      if (cell < 0) break;
      const tx = cell % S;
      const ty = (cell / S) | 0;
      const wx = tx + 0.5 - HALF_WORLD;
      const wz = ty + 0.5 - HALF_WORLD;
      const wy = w.heightAt(wx, wz);
      if (w.lava[cell] > 0.55) this.emitOne('fire', wx, wy + 0.15, wz, 0.5);
      this.emitOne('ember', wx, wy + 0.2, wz, 1);
      if (Math.random() < 0.14 && w.lava[cell] > 0.7) this.emitOne('smoke', wx, wy + 0.5, wz, 0.8);
    }
    if (this.lavaAcc > 6) this.lavaAcc = 6;

    if (phys.volcanoes.length > 0) {
      this.volcanoAcc += dt * 9 * q * phys.volcanoes.length;
      guard = 0;
      while (this.volcanoAcc >= 1 && guard++ < 10) {
        this.volcanoAcc -= 1;
        const v = phys.volcanoes[Math.floor(Math.random() * phys.volcanoes.length)];
        const wx = v.x + 0.5 - HALF_WORLD;
        const wz = v.y + 0.5 - HALF_WORLD;
        const wy = w.heightAt(wx, wz);
        this.emitOne('fire', wx, wy + 0.4, wz, 1.4);
        this.emitOne('smoke', wx, wy + 1.0, wz, 1.7);
        if (Math.random() < 0.3) this.emitOne('ember', wx, wy + 0.8, wz, 1.5);
      }
      if (this.volcanoAcc > 4) this.volcanoAcc = 4;
    }

    // ---- lightning bolts ----
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.t += dt;
      const k = b.t / b.dur;
      if (k >= 1) {
        b.active = false;
        b.core.visible = false;
        b.glow.visible = false;
        b.light.intensity = 0;
        continue;
      }
      const flick = Math.sin(k * 64) > -0.35 ? 1 : 0.18;
      const fade = 1 - k * k;
      b.coreMat.opacity = Math.min(1, flick * fade * 1.25);
      b.glowMat.opacity = 0.42 * flick * fade;
      b.light.intensity = 26 * flick * fade;
    }

    // ---- rings ----
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - k, 2.6);
      const s = r.r * (0.12 + 0.88 * e);
      r.mesh.scale.set(s, 1, s);
      r.mat.opacity = 0.9 * Math.pow(1 - k, 1.4);
    }

    // ---- flashes ----
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) {
        f.active = false;
        f.light.intensity = 0;
        continue;
      }
      f.light.intensity = f.peak * 22 * (1 - k) * (1 - k) * (Math.sin(k * 40) > -0.6 ? 1 : 0.4);
    }

    // ---- meteors ----
    const mets = phys.meteors;
    for (let i = 0; i < this.meteorPool.length; i++) {
      const mp = this.meteorPool[i];
      if (i < mets.length) {
        const m = mets[i];
        const p = phys.meteorPosition(m);
        mp.grp.visible = true;
        mp.grp.position.set(p.x, p.y, p.z);
        mp.mesh.rotation.x = time * 9;
        mp.mesh.rotation.y = time * 7;
        const s = (m.radius / 2.8) * (1 + Math.sin(time * 24) * 0.08);
        mp.mesh.scale.setScalar(s);
        mp.glow.scale.setScalar(s * (1 + Math.sin(time * 17) * 0.12));
        mp.light.intensity = 30;
      } else if (mp.grp.visible) {
        mp.grp.visible = false;
        mp.light.intensity = 0;
      }
    }

    // ---- shake decay ----
    if (this.shakeAmp > 0) this.shakeAmp *= Math.exp(-5.2 * dt);

    // ---- previews ----
    const bs = this.brushState;
    if (bs.visible) {
      const wx = bs.x - HALF_WORLD;
      const wz = bs.y - HALF_WORLD;
      const wy = w.heightAt(clamp(wx, -96, 96), clamp(wz, -96, 96)) + 0.55;
      this.tmpColor.setHex(bs.color);
      if (bs.shape === 'circle') {
        this.ringPrev.visible = true;
        this.sqPrev.visible = false;
        this.ringPrev.position.set(wx, wy, wz);
        this.ringPrev.scale.set(bs.r, 1, bs.r);
        this.ringPrevMat.color.copy(this.tmpColor);
      } else {
        this.ringPrev.visible = false;
        this.sqPrev.visible = true;
        this.sqPrev.position.set(wx, wy, wz);
        this.sqPrev.scale.set(bs.r, 1, bs.r);
        this.sqPrevMat.color.copy(this.tmpColor);
      }
    } else {
      this.ringPrev.visible = false;
      this.sqPrev.visible = false;
    }

    if (this.areaRect) {
      const { x0, y0, x1, y1 } = this.areaRect;
      const cx = (x0 + x1) / 2 - HALF_WORLD;
      const cz = (y0 + y1) / 2 - HALF_WORLD;
      const ww = Math.max(0.2, Math.abs(x1 - x0));
      const dd = Math.max(0.2, Math.abs(y1 - y0));
      const cy = w.heightAt(clamp(cx, -96, 96), clamp(cz, -96, 96)) + 0.6;
      this.areaLine.visible = true;
      this.areaFill.visible = true;
      this.areaLine.position.set(cx, cy, cz);
      this.areaLine.scale.set(ww, 1, dd);
      this.areaFill.position.set(cx, cy - 0.03, cz);
      this.areaFill.scale.set(ww, 1, dd);
    } else {
      this.areaLine.visible = false;
      this.areaFill.visible = false;
    }
  }

  dispose(): void {
    for (const g of this.pGeo) g.dispose();
    for (const b of this.bolts) { b.coreGeo.dispose(); b.glowGeo.dispose(); b.coreMat.dispose(); b.glowMat.dispose(); }
    for (const r of this.rings) r.mat.dispose();
  }
}
