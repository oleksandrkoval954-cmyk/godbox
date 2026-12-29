import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  HALF_WORLD, HEIGHT_SCALE, MAP_SIZE, QUALITY, SEA_LEVEL, clamp, lerp, smoothstep,
  type QualityId, type WaterQualityId,
} from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';
import { CameraController } from './CameraController';
import { TerrainRenderer } from './TerrainRenderer';
import { WATER_LIGHT_MAX, WaterRenderer, type WaterEnv } from './WaterRenderer';
import { VegetationRenderer } from './VegetationRenderer';
import { BuildingRenderer } from './BuildingRenderer';
import { TerritoryRenderer } from './TerritoryRenderer';
import { EntityRenderer } from './EntityRenderer';
import { EffectsRenderer } from './EffectsRenderer';
import { WeatherRenderer } from './WeatherRenderer';
import { ShipRenderer } from './ShipRenderer';
import { CaravanRenderer } from './CaravanRenderer';
import { AmbientRenderer } from './AmbientRenderer';

function c(hex: string): THREE.Color {
  return new THREE.Color(hex);
}

// palette anchors
const COL = {
  nightBg: c('#0a1226'),
  dayBg: c('#86b9e2'),
  warmBg: c('#e89a68'),
  nightHemiSky: c('#22325c'),
  dayHemiSky: c('#d2e8ff'),
  warmHemi: c('#ffc79a'),
  nightHemiGround: c('#10141f'),
  dayHemiGround: c('#857760'),
  sunWarm: c('#ff9d63'),
  sunDay: c('#fff3dd'),
  moon: c('#9db8ff'),
  lantern: c('#ffb066'),
  // water depth palette
  nightDeep: c('#051a33'),
  dayDeep: c('#0b426b'),
  warmDeep: c('#1b3f63'),
  nightMid: c('#08253f'),
  dayMid: c('#1478a8'),
  warmMid: c('#2a6f96'),
  nightShallow: c('#0f3547'),
  dayShallow: c('#4fc3c0'),
  warmShallow: c('#66b0ae'),
  nightFoam: c('#93a9c4'),
  dayFoam: c('#eef9ff'),
  warmFoam: c('#ffe6cf'),
  nightRock: c('#18242c'),
  dayRock: c('#51676a'),
  nightCold: c('#1e3244'),
  dayCold: c('#6f95a3'),
  // reflected sky dome
  nightZenith: c('#040a1c'),
  dayZenith: c('#2e6ab3'),
  warmZenith: c('#2d3d78'),
  nightHorizon: c('#10234a'),
  dayHorizon: c('#a8d4ee'),
  warmHorizon: c('#f2955c'),
  nightSkyCloud: c('#1a2233'),
  daySkyCloud: c('#93a2b4'),
  warmSkyCloud: c('#a98279'),
  nightCloud: c('#2c3854'),
  dayCloud: c('#ffffff'),
  warmCloud: c('#ffd9b8'),
};

const SEA_Y = SEA_LEVEL * HEIGHT_SCALE + 0.02;

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly fx: EffectsRenderer;
  readonly cam: CameraController;
  private webgl: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private terrain: TerrainRenderer;
  private water: WaterRenderer;
  private veg: VegetationRenderer;
  private buildings: BuildingRenderer;
  private territory: TerritoryRenderer;
  private entities: EntityRenderer;
  private shipsRenderer: ShipRenderer;
  private caravansRenderer: CaravanRenderer;
  private ambient: AmbientRenderer;
  private nightFactor = 0;
  private smokeT = 0;
  private weather: WeatherRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private sunTarget = new THREE.Object3D();
  private width = 800;
  private height = 600;
  private resizeObs: ResizeObserver | null = null;
  private shadowHalf = 55;
  private tmpV = new THREE.Vector3();
  private shakeV = new THREE.Vector3();
  private lastQuality: QualityId = 'high';
  private framesRendered = 0;

  // sky scratch colors
  private bg = new THREE.Color();
  private hemiSky = new THREE.Color();
  private hemiGround = new THREE.Color();
  private sunCol = new THREE.Color();
  private cloudTint = new THREE.Color();

  // water scratch colors / vectors
  private wDeep = new THREE.Color();
  private wMid = new THREE.Color();
  private wShallow = new THREE.Color();
  private wFoam = new THREE.Color();
  private wRock = new THREE.Color();
  private wCold = new THREE.Color();
  private wSkyZenith = new THREE.Color();
  private wSkyHorizon = new THREE.Color();
  private wSkyCloud = new THREE.Color();
  private waterSunCol = new THREE.Color();
  private waterSunDir = new THREE.Vector3(0.4, 0.8, 0.3);
  private waterMoonDir = new THREE.Vector3(-0.3, 0.7, -0.3);
  private waterEnv: WaterEnv = {
    sunDir: new THREE.Vector3(0.4, 0.8, 0.3),
    sunCol: new THREE.Color(1, 0.95, 0.85),
    sunI: 1,
    moonDir: new THREE.Vector3(-0.3, 0.7, -0.3),
    moonCol: new THREE.Color('#9db8ff'),
    moonVis: 0,
    day: 1,
    night: 0,
    golden: 0,
    skyZenith: new THREE.Color('#2e6ab3'),
    skyHorizon: new THREE.Color('#a8d4ee'),
    skyCloud: new THREE.Color('#93a2b4'),
    deep: new THREE.Color('#0b426b'),
    mid: new THREE.Color('#1478a8'),
    shallow: new THREE.Color('#4fc3c0'),
    foam: new THREE.Color('#eef9ff'),
    rock: new THREE.Color('#51676a'),
    coldCol: new THREE.Color('#6f95a3'),
    fogCol: new THREE.Color('#9fc4e0'),
    windDir: new THREE.Vector2(0.8, 0.6),
    windStr: 0.3,
    waveAmp: 0.6,
    rain: 0,
    cloud: 0,
    fog: 0,
    snow: 0,
    storm: 0,
    cold: 0,
    lightPos: Array.from({ length: WATER_LIGHT_MAX }, () => new THREE.Vector4(0, SEA_Y, 0, 1)),
    lightCol: Array.from({ length: WATER_LIGHT_MAX }, () => new THREE.Vector3(0, 0, 0)),
    lightN: 0,
  };

  // planar reflection scratch
  private reflCam = new THREE.PerspectiveCamera();
  private reflMatrix = new THREE.Matrix4();
  private reflPlane = new THREE.Plane();
  private reflNormal = new THREE.Vector3(0, 1, 0);
  private reflPlanePoint = new THREE.Vector3(0, SEA_Y, 0);
  private reflClip = new THREE.Vector4();
  private reflQ = new THREE.Vector4();
  private reflFwd = new THREE.Vector3();
  private reflCamPos = new THREE.Vector3();
  private reflTarget = new THREE.Vector3();
  private reflClear = new THREE.Color();

  constructor(private engine: GameEngine, container: HTMLElement) {
    this.webgl = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.08;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.webgl.domElement;
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    this.canvas.style.outline = 'none';
    container.appendChild(this.canvas);

    // auto-detect software rendering (VMs / no GPU)
    try {
      const gl = this.webgl.getContext() as WebGL2RenderingContext;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      if (/swiftshader|llvmpipe|software|basic render/i.test(name)) {
        let hasSaved = false;
        try { hasSaved = !!localStorage.getItem('godbox_quality_v1'); } catch { /* ignore */ }
        if (!hasSaved) {
          this.engine.quality = 'low';
          this.engine.toast('Обнаружен программный рендеринг — включено низкое качество графики', 'info');
        }
        if (this.engine.quality === 'low' && this.engine.waterQuality === 'high') {
          let hasSavedWater = false;
          try { hasSavedWater = !!localStorage.getItem('godbox_water_quality_v1'); } catch { /* ignore */ }
          if (!hasSavedWater) this.engine.waterQuality = 'low';
        }
      }
    } catch { /* ignore */ }

    this.scene = new THREE.Scene();
    this.scene.background = COL.dayBg.clone();
    this.scene.fog = new THREE.FogExp2(0x9fc4e0, 0.0026);

    this.cam = new CameraController(engine);

    this.hemi = new THREE.HemisphereLight(0xd2e8ff, 0x857760, 1.0);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff3dd, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 280;
    this.sun.shadow.camera.left = -55;
    this.sun.shadow.camera.right = 55;
    this.sun.shadow.camera.top = 55;
    this.sun.shadow.camera.bottom = -55;
    this.sun.shadow.bias = -0.0007;
    this.sun.shadow.normalBias = 0.55;
    this.sun.target = this.sunTarget;
    this.scene.add(this.sun);
    this.scene.add(this.sunTarget);

    this.terrain = new TerrainRenderer(engine);
    this.scene.add(this.terrain.group);
    this.water = new WaterRenderer(engine);
    try {
      const gl2 = this.webgl.getContext() as WebGL2RenderingContext;
      const hf = !!(gl2.getExtension('EXT_color_buffer_float') || gl2.getExtension('EXT_color_buffer_half_float'));
      this.water.setReflectionSupport(hf);
    } catch { /* ignore */ }
    this.water.setQuality(engine.waterQuality);
    this.scene.add(this.water.group);
    this.veg = new VegetationRenderer(engine);
    this.scene.add(this.veg.group);
    this.buildings = new BuildingRenderer(engine);
    this.scene.add(this.buildings.group);
    this.territory = new TerritoryRenderer(engine);
    this.scene.add(this.territory.group);
    this.territory.setVisible(engine.showTerritories);
    this.entities = new EntityRenderer(engine);
    this.scene.add(this.entities.group);
    this.shipsRenderer = new ShipRenderer(engine);
    this.scene.add(this.shipsRenderer.group);
    this.caravansRenderer = new CaravanRenderer(engine);
    this.scene.add(this.caravansRenderer.group);
    this.fx = new EffectsRenderer(engine);
    this.scene.add(this.fx.group);
    this.weather = new WeatherRenderer(engine);
    this.scene.add(this.weather.group);
    this.ambient = new AmbientRenderer(engine);
    this.scene.add(this.ambient.group);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(container);
    }
    this.resize();
  }

  // ============================================================
  // QUALITY
  // ============================================================
  setQuality(q: QualityId): void {
    this.lastQuality = q;
    const Q = QUALITY[q];
    this.sun.castShadow = Q.shadows;
    this.terrain.setShadows(Q.shadows);
    this.veg.setShadows(Q.shadows);
    this.buildings.setShadows(Q.shadows);
    this.entities.setShadows(Q.shadows);
    this.shipsRenderer.setShadows(Q.shadows);
    this.caravansRenderer.setShadows(Q.shadows);
    this.veg.invalidate();
    this.setupComposer();
    this.resize();
  }

  setWaterQuality(q: WaterQualityId): void {
    this.water.setQuality(q);
  }

  private setupComposer(): void {
    const Q = QUALITY[this.lastQuality];
    if (!Q.bloom) {
      if (this.composer) {
        this.composer.dispose();
        this.composer = null;
        this.bloomPass = null;
      }
      return;
    }
    if (this.composer) {
      this.composer.setPixelRatio(this.webgl.getPixelRatio());
      this.composer.setSize(this.width, this.height);
      return;
    }
    const comp = new EffectComposer(this.webgl);
    comp.setPixelRatio(this.webgl.getPixelRatio());
    comp.setSize(this.width, this.height);
    const pass = new RenderPass(this.scene, this.cam.camera);
    comp.addPass(pass);
    const bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.36, 0.55, 0.86);
    comp.addPass(bloom);
    comp.addPass(new OutputPass());
    this.composer = comp;
    this.bloomPass = bloom;
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(2, parent.clientWidth);
    const h = Math.max(2, parent.clientHeight);
    this.width = w;
    this.height = h;
    const Q = QUALITY[this.engine.quality];
    const pr = Math.min(window.devicePixelRatio || 1, Q.dpr);
    this.webgl.setPixelRatio(pr);
    this.webgl.setSize(w, h, false);
    this.cam.setViewport(w, h);
    const comp = this.composer;
    if (comp) {
      comp.setPixelRatio(pr);
      comp.setSize(w, h);
    }
    this.fx.setResolution(w * pr, h * pr);
    this.water.setViewport(w, h, pr);
  }

  // ============================================================
  // WORLD / CAMERA API (used by GameEngine)
  // ============================================================
  onWorldChanged(): void {
    this.fx.clear();
    this.weather.reset();
    this.water.rebuildAll();
    this.terrain.rebuildAll();
    this.veg.invalidate();
    this.buildings.invalidate();
    this.territory.invalidate();
    this.ambient.invalidate();
    this.smokeT = 0;
    this.updateSky(this.engine.world.timeOfDay);
  }

  setTerritoriesVisible(on: boolean): void {
    this.territory.setVisible(on);
  }

  focusOn(tileX: number, tileY: number, dist?: number): void {
    this.cam.focusOn(tileX, tileY, dist);
  }

  resetCamera(): void {
    this.cam.reset();
  }

  panByPixels(dx: number, dy: number): void {
    this.cam.panByPixels(dx, dy);
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    this.cam.zoomAt(clientX, clientY, factor);
  }

  screenToTile(clientX: number, clientY: number): { x: number; y: number } | null {
    return this.cam.screenToTile(clientX, clientY);
  }

  getViewRect(): { x: number; y: number; w: number; h: number } {
    return this.cam.getViewRect();
  }

  setAreaPreview(rect: { x0: number; y0: number; x1: number; y1: number } | null): void {
    this.fx.setAreaPreview(rect);
  }

  setBrushPreview(visible: boolean, tileX: number, tileY: number, radius: number, shape: 'circle' | 'square', color: number): void {
    this.fx.setBrushPreview(visible, tileX, tileY, radius, shape, color);
  }

  // ============================================================
  // SKY / DAY-NIGHT
  // ============================================================
  private updateSky(timeOfDay: number): void {
    const a = (timeOfDay - 0.25) * Math.PI * 2;
    const elev = Math.sin(a);
    const az = Math.cos(a);
    const day = smoothstep(-0.07, 0.24, elev);
    const golden = clamp(1 - Math.abs(elev) / 0.42, 0, 1) * smoothstep(-0.2, 0.06, elev);
    this.nightFactor = clamp(1 - day, 0, 1);

    // active light: sun by day, moon at night
    let intensity: number;
    if (elev > -0.02) {
      this.tmpV.set(az * 0.72, Math.max(0.14, elev), 0.42).normalize();
      this.sunCol.copy(COL.sunWarm).lerp(COL.sunDay, smoothstep(0.04, 0.5, elev));
      intensity = 3.15 * smoothstep(-0.02, 0.28, elev) + 0.12;
    } else {
      this.tmpV.set(-az * 0.5, Math.max(0.42, -elev), -0.32).normalize();
      this.sunCol.copy(COL.moon);
      intensity = 0.62 * smoothstep(-0.02, -0.3, elev) + 0.1;
    }
    this.sun.color.copy(this.sunCol);
    this.sun.intensity = intensity;

    // light + shadow frustum follow camera target
    const tgt = this.cam.target;
    this.sunTarget.position.set(tgt.x, Math.max(0.5, tgt.y), tgt.z);
    this.sunTarget.updateMatrixWorld();
    this.sun.position.set(tgt.x + this.tmpV.x * 95, tgt.y + this.tmpV.y * 95 + 4, tgt.z + this.tmpV.z * 95);
    const half = clamp(this.cam.dist * 0.72, 28, 88);
    if (Math.abs(half - this.shadowHalf) > 2.5) {
      this.shadowHalf = half;
      const sc = this.sun.shadow.camera;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
      sc.updateProjectionMatrix();
    }

    // hemisphere
    this.hemiSky.copy(COL.nightHemiSky).lerp(COL.dayHemiSky, day).lerp(COL.warmHemi, golden * 0.42);
    this.hemiGround.copy(COL.nightHemiGround).lerp(COL.dayHemiGround, day);
    this.hemi.color.copy(this.hemiSky);
    this.hemi.groundColor.copy(this.hemiGround);
    this.hemi.intensity = lerp(0.52, 1.02, day);

    // background + fog
    this.bg.copy(COL.nightBg).lerp(COL.dayBg, day).lerp(COL.warmBg, golden * 0.5);
    (this.scene.background as THREE.Color).copy(this.bg);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.bg).lerp(this.hemiSky, 0.25);
    fog.density = lerp(0.0036, 0.0021, day) + golden * 0.0011;

    // water: weather sampled around the camera target so effects match the live simulation
    const w = this.engine.world;
    const tgt2 = this.cam.target;
    const wRad = clamp(this.cam.dist * 0.3, 6, 22);
    const cloudRaw = this.sampleWeatherField(w.cloud, tgt2.x, tgt2.z, wRad);
    const rainRaw = this.sampleWeatherField(w.rain, tgt2.x, tgt2.z, wRad);
    const fogRaw = this.sampleWeatherField(w.fog, tgt2.x, tgt2.z, wRad);
    const snowRaw = this.sampleWeatherField(w.snow, tgt2.x, tgt2.z, wRad);
    const cloud = clamp(cloudRaw * 1.6, 0, 1);
    const rain = clamp(rainRaw * 1.8, 0, 1);
    const fogW = clamp(fogRaw * 1.8, 0, 1);
    const snow = clamp(snowRaw * 2.2, 0, 1);
    const storm = smoothstep(0.34, 0.66, rainRaw) * smoothstep(0.28, 0.7, cloudRaw);
    const cold = clamp(Math.max((2 - w.globalTemp) / 14, snow * 0.8), 0, 1);
    const ws = Math.hypot(w.windX, w.windY);
    const windStr = clamp(ws / 1.7, 0, 1.5);
    const night = clamp(1 - day, 0, 1);

    const sunI = smoothstep(-0.06, 0.2, elev);
    const moonI = smoothstep(-0.02, -0.28, elev);
    if (elev > -0.08) this.waterSunDir.set(az * 0.72, Math.max(0.12, elev), 0.42).normalize();
    this.waterMoonDir.set(-az * 0.5, Math.max(0.42, -elev), -0.32).normalize();
    const moonVis = moonI * (1 - cloud * 0.9) * (1 - storm * 0.35);
    this.waterSunCol.copy(COL.sunWarm).lerp(COL.sunDay, smoothstep(0.04, 0.5, elev));

    this.wDeep.copy(COL.nightDeep).lerp(COL.dayDeep, day).lerp(COL.warmDeep, golden * 0.3);
    this.wMid.copy(COL.nightMid).lerp(COL.dayMid, day).lerp(COL.warmMid, golden * 0.3);
    this.wShallow.copy(COL.nightShallow).lerp(COL.dayShallow, day).lerp(COL.warmShallow, golden * 0.3);
    this.wFoam.copy(COL.nightFoam).lerp(COL.dayFoam, day).lerp(COL.warmFoam, golden * 0.4);
    this.wRock.copy(COL.nightRock).lerp(COL.dayRock, day);
    this.wCold.copy(COL.nightCold).lerp(COL.dayCold, day);
    this.wSkyZenith.copy(COL.nightZenith).lerp(COL.dayZenith, day).lerp(COL.warmZenith, golden * 0.65);
    this.wSkyHorizon.copy(COL.nightHorizon).lerp(COL.dayHorizon, day).lerp(COL.warmHorizon, golden * 0.8);
    this.wSkyCloud.copy(COL.nightSkyCloud).lerp(COL.daySkyCloud, day).lerp(COL.warmSkyCloud, golden * 0.5);

    // nearest settlements: warm reflections and light pools on the water at night
    const env = this.waterEnv;
    const maxL = this.engine.waterQuality === 'low' ? 4 : WATER_LIGHT_MAX;
    const near: { wx: number; wz: number; pop: number; radius: number; d2: number; lx: number; lz: number }[] = [];
    const cities = this.engine.civs.cities;
    for (let i = 0; i < cities.length; i++) {
      const cc = cities[i];
      if (cc.pop <= 0) continue;
      const wx = cc.cx + 0.5 - HALF_WORLD;
      const wz = cc.cy + 0.5 - HALF_WORLD;
      const dx = wx - tgt2.x;
      const dz = wz - tgt2.z;
      if (Math.abs(dx) > 95 || Math.abs(dz) > 95) continue;
      // the town glow lives on its harbour/shore, not the inland centre
      const shore = this.nearestWaterLight(cc.cx, cc.cy, Math.min(18, Math.ceil(cc.radius) + 10));
      if (!shore) continue;
      near.push({ wx, wz, pop: cc.pop, radius: cc.radius, d2: dx * dx + dz * dz, lx: shore[0], lz: shore[1] });
    }
    near.sort((a, b) => a.d2 - b.d2);
    const lightNight = smoothstep(0.25, 0.85, night);
    let ln = 0;
    for (let i = 0; i < near.length && ln < maxL; i++) {
      const s = near[i];
      const wgt = 0.5 + 0.5 * Math.min(1, s.pop / 40);
      const rad = clamp(6 + s.radius * 0.45, 6, 14);
      env.lightPos[ln].set(s.lx, SEA_Y, s.lz, rad);
      env.lightCol[ln].set(COL.lantern.r, COL.lantern.g, COL.lantern.b).multiplyScalar(wgt * lightNight);
      ln++;
    }

    env.sunDir.copy(this.waterSunDir);
    env.sunCol.copy(this.waterSunCol);
    env.sunI = sunI;
    env.moonDir.copy(this.waterMoonDir);
    env.moonCol.copy(COL.moon);
    env.moonVis = moonVis;
    env.day = day;
    env.night = night;
    env.golden = golden;
    env.skyZenith.copy(this.wSkyZenith);
    env.skyHorizon.copy(this.wSkyHorizon);
    env.skyCloud.copy(this.wSkyCloud);
    env.deep.copy(this.wDeep);
    env.mid.copy(this.wMid);
    env.shallow.copy(this.wShallow);
    env.foam.copy(this.wFoam);
    env.rock.copy(this.wRock);
    env.coldCol.copy(this.wCold);
    env.fogCol.copy(fog.color);
    if (ws > 1e-4) env.windDir.set(w.windX / ws, w.windY / ws);
    else env.windDir.set(0.8, 0.6);
    env.windStr = windStr;
    env.waveAmp = 0.28 + windStr * 0.85 + storm * 0.4;
    env.rain = rain;
    env.cloud = cloud;
    env.fog = fogW;
    env.snow = snow;
    env.storm = storm;
    env.cold = cold;
    env.lightN = ln;
    this.water.setEnv(env);

    // clouds tint
    this.cloudTint.copy(COL.nightCloud).lerp(COL.dayCloud, day).lerp(COL.warmCloud, golden * 0.55);
    this.weather.setDaylight(this.cloudTint, lerp(0.26, 0.5, day));
  }

  /** world position of the water cell closest to a settlement, or null for landlocked towns */
  private nearestWaterLight(cx: number, cy: number, maxR: number): [number, number] | null {
    const w = this.engine.world;
    const S = w.size;
    const x0 = Math.max(0, cx - maxR);
    const x1 = Math.min(S - 1, cx + maxR);
    const y0 = Math.max(0, cy - maxR);
    const y1 = Math.min(S - 1, cy + maxR);
    let bestD = (maxR + 1) * (maxR + 1);
    let bx = -1;
    let by = -1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= bestD || d2 === 0) continue;
        if (w.isWater(y * S + x)) {
          bestD = d2;
          bx = x;
          by = y;
        }
      }
    }
    if (bx < 0) return null;
    return [bx + 0.5 - HALF_WORLD, by + 0.5 - HALF_WORLD];
  }

  /** bilinear average of a weather field around a world position */
  private sampleWeatherField(arr: Float32Array, wx: number, wz: number, radius: number): number {
    const S = MAP_SIZE;
    const pts = [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]];
    let sum = 0;
    for (let k = 0; k < pts.length; k++) {
      const gx = clamp(wx + pts[k][0] + HALF_WORLD - 0.5, 0, S - 1.001);
      const gz = clamp(wz + pts[k][1] + HALF_WORLD - 0.5, 0, S - 1.001);
      const x0 = Math.floor(gx);
      const z0 = Math.floor(gz);
      const fx = gx - x0;
      const fz = gz - z0;
      const a = arr[z0 * S + x0];
      const b = arr[z0 * S + x0 + 1];
      const c = arr[(z0 + 1) * S + x0];
      const d = arr[(z0 + 1) * S + x0 + 1];
      const top = a + (b - a) * fx;
      const bot = c + (d - c) * fx;
      sum += top + (bot - top) * fz;
    }
    return sum / pts.length;
  }

  /** renders a mirrored, clipped view of the scene for water planar reflections */
  private renderWaterReflection(): void {
    const rt = this.water.reflectionTarget();
    if (!rt || this.framesRendered < 1) return;
    const cam = this.cam.camera;
    const camPos = this.reflCamPos.setFromMatrixPosition(cam.matrixWorld);
    if (camPos.y <= SEA_Y + 0.05) return;
    const vc = this.reflCam;
    vc.position.set(camPos.x, 2 * SEA_Y - camPos.y, camPos.z);
    cam.getWorldDirection(this.reflFwd);
    this.reflTarget.set(
      vc.position.x + this.reflFwd.x,
      vc.position.y - this.reflFwd.y,
      vc.position.z + this.reflFwd.z,
    );
    vc.up.set(0, -1, 0);
    vc.lookAt(this.reflTarget);
    vc.fov = cam.fov;
    vc.aspect = cam.aspect;
    vc.near = cam.near;
    vc.far = cam.far;
    vc.updateProjectionMatrix();
    vc.updateMatrixWorld();

    this.reflMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    this.reflMatrix.multiply(vc.projectionMatrix);
    this.reflMatrix.multiply(vc.matrixWorldInverse);
    this.water.setReflectionMatrix(this.reflMatrix);

    // oblique clip plane removes everything under the sea surface from the mirrored view
    this.reflPlane.setFromNormalAndCoplanarPoint(this.reflNormal, this.reflPlanePoint);
    this.reflPlane.applyMatrix4(vc.matrixWorldInverse);
    const clip = this.reflClip.set(
      this.reflPlane.normal.x, this.reflPlane.normal.y, this.reflPlane.normal.z, this.reflPlane.constant,
    );
    const e = vc.projectionMatrix.elements;
    const q = this.reflQ;
    q.x = (Math.sign(clip.x) + e[8]) / e[0];
    q.y = (Math.sign(clip.y) + e[9]) / e[5];
    q.z = -1.0;
    q.w = (1.0 + e[10]) / e[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1.0 - 0.002;
    e[14] = clip.w;

    const gl = this.webgl;
    const scene = this.scene;
    const oldBg = scene.background;
    const oldAuto = gl.shadowMap.autoUpdate;
    const oldClearA = gl.getClearAlpha();
    gl.getClearColor(this.reflClear);
    scene.background = null;
    gl.shadowMap.autoUpdate = false;
    this.water.group.visible = false;
    gl.setRenderTarget(rt);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(scene, vc);
    gl.setRenderTarget(null);
    gl.setClearColor(this.reflClear, oldClearA);
    this.water.group.visible = true;
    gl.shadowMap.autoUpdate = oldAuto;
    scene.background = oldBg;
  }

  // ============================================================
  // FRAME
  // ============================================================
  render(dt: number, nowSec: number): void {
    const w = this.engine.world;
    const d = Math.min(dt, 0.1);
    const time = nowSec;

    // camera + shake
    this.cam.update();
    this.fx.sampleShake(this.shakeV, time);
    if (this.shakeV.x !== 0 || this.shakeV.y !== 0 || this.shakeV.z !== 0) {
      this.cam.camera.position.add(this.shakeV);
      this.cam.camera.updateMatrixWorld();
    }

    this.updateSky(w.timeOfDay);

    // world renderers
    this.water.update(time);
    this.terrain.update(time);
    this.veg.update(time);
    this.buildings.update(d);
    this.territory.update(d);
    this.entities.update(time);
    this.shipsRenderer.update(time);
    this.caravansRenderer.update(time);
    this.ambient.update(d, time, this.nightFactor);
    this.emitSmoke(d);
    this.fx.update(d, time);
    this.weather.update(d, time, this.cam.target.x, this.cam.target.z, clamp(this.cam.dist * 0.62, 16, 66));

    if (this.water.needsReflectionPass()) this.renderWaterReflection();

    if (this.composer) {
      this.composer.render(d);
    } else {
      this.webgl.render(this.scene, this.cam.camera);
    }
    this.framesRendered++;
  }

  /** puffs chimney smoke from built houses and furnaces near the camera view */
  private emitSmoke(dt: number): void {
    this.smokeT -= dt;
    if (this.smokeT > 0) return;
    const src = this.ambient.smokeSources;
    if (!src.length) {
      this.smokeT = 0.4;
      return;
    }
    const tgt = this.cam.target;
    let emitted = false;
    for (let tries = 0; tries < 5; tries++) {
      const s = src[(Math.random() * src.length) | 0];
      const dx = s.x - tgt.x;
      const dz = s.z - tgt.z;
      if (dx * dx + dz * dz > 52 * 52) continue;
      this.fx.burstWorld('smoke', s.x, s.y + 0.04, s.z, 1, s.heavy ? 0.95 : 0.6);
      emitted = true;
      break;
    }
    this.smokeT = emitted ? 0.1 : 0.35;
  }

  dispose(): void {
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.composer?.dispose();
    this.composer = null;
    this.terrain.dispose();
    this.water.dispose();
    this.veg.dispose();
    this.buildings.dispose();
    this.territory.dispose();
    this.entities.dispose();
    this.shipsRenderer.dispose();
    this.caravansRenderer.dispose();
    this.ambient.dispose();
    this.fx.dispose();
    this.weather.dispose();
    this.webgl.dispose();
    if (this.canvas.parentElement) this.canvas.parentElement.removeChild(this.canvas);
  }
}
