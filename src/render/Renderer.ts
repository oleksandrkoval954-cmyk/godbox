import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { QUALITY, clamp, lerp, smoothstep, type QualityId } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';
import { CameraController } from './CameraController';
import { TerrainRenderer } from './TerrainRenderer';
import { WaterRenderer } from './WaterRenderer';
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
  nightDeep: c('#04121f'),
  dayDeep: c('#083a5c'),
  nightShallow: c('#0a2536'),
  dayShallow: c('#1f9aa6'),
  nightFoam: c('#8fa4be'),
  dayFoam: c('#f2fbff'),
  nightCloud: c('#2c3854'),
  dayCloud: c('#ffffff'),
  warmCloud: c('#ffd9b8'),
};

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

  // sky scratch colors
  private bg = new THREE.Color();
  private hemiSky = new THREE.Color();
  private hemiGround = new THREE.Color();
  private sunCol = new THREE.Color();
  private waterDeep = new THREE.Color();
  private waterShallow = new THREE.Color();
  private waterFoam = new THREE.Color();
  private cloudTint = new THREE.Color();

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

    // water palette
    this.waterDeep.copy(COL.nightDeep).lerp(COL.dayDeep, day);
    this.waterShallow.copy(COL.nightShallow).lerp(COL.dayShallow, day);
    this.waterFoam.copy(COL.nightFoam).lerp(COL.dayFoam, day);
    this.water.setLighting(
      this.tmpV, this.sunCol, this.bg,
      this.waterDeep, this.waterShallow, this.waterFoam, day,
    );

    // clouds tint
    this.cloudTint.copy(COL.nightCloud).lerp(COL.dayCloud, day).lerp(COL.warmCloud, golden * 0.55);
    this.weather.setDaylight(this.cloudTint, lerp(0.26, 0.5, day));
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

    if (this.composer) {
      this.composer.render(d);
    } else {
      this.webgl.render(this.scene, this.cam.camera);
    }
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
