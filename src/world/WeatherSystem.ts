import { TILES, clamp } from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';
import type { World } from './World';

export type WeatherField = 'rain' | 'snow' | 'cloud' | 'fog';

export class WeatherSystem {
  lastStrike = -100;
  private snowEval: Float32Array;
  private moistEvalCounter = 0;

  constructor(private game: GameEngine) {
    this.snowEval = new Float32Array(TILES);
  }

  get w(): World {
    return this.game.world;
  }

  resetSnowEval(): void {
    this.snowEval.fill(-1);
  }

  addField(field: WeatherField, tx: number, ty: number, radius: number, shape: 'circle' | 'square', amount: number, dt: number): void {
    const w = this.w;
    const arr = field === 'rain' ? w.rain : field === 'snow' ? w.snow : field === 'cloud' ? w.cloud : w.fog;
    const rate = amount * dt;
    this.game.terrain.forEachCell(tx, ty, radius, shape, (i, f) => {
      if (f <= 0) return;
      arr[i] = Math.min(1, arr[i] + rate * f + 0.004);
    });
    if (field === 'rain') {
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * radius;
        const px = tx + Math.cos(a) * r;
        const py = ty + Math.sin(a) * r;
        if (w.inBounds(Math.floor(px), Math.floor(py))) {
          const i = w.idx(Math.floor(px), Math.floor(py));
          if (w.fire[i] > 0.02) this.game.physics.extinguishFire(i);
        }
      }
    }
  }

  pushWind(dx: number, dy: number): void {
    const w = this.w;
    w.windX = clamp(w.windX + dx, -2.6, 2.6);
    w.windY = clamp(w.windY + dy, -2.6, 2.6);
  }

  setWind(dirRad: number, strength: number): void {
    const w = this.w;
    const s = clamp(strength, 0, 2.6);
    w.windX = Math.cos(dirRad) * s;
    w.windY = Math.sin(dirRad) * s;
  }

  windStrength(): number {
    const w = this.w;
    return Math.hypot(w.windX, w.windY);
  }

  windDir(): number {
    const w = this.w;
    return Math.atan2(w.windY, w.windX);
  }

  update(tick: number): void {
    const w = this.w;
    if (tick % 4 === 0) {
      const rain = w.rain;
      const snow = w.snow;
      const cloud = w.cloud;
      const fog = w.fog;
      for (let i = 0; i < TILES; i++) {
        if (rain[i] > 0.003) rain[i] *= 0.984;
        if (snow[i] > 0.003) snow[i] *= 0.992;
        if (cloud[i] > 0.003) cloud[i] *= 0.995;
        if (fog[i] > 0.003) fog[i] *= 0.984;
      }
    }

    if (tick % 24 === 0) {
      let dirty = false;
      const terrain = this.game.terrain;
      for (let i = 0; i < TILES; i++) {
        const s = w.snow[i];
        if (s > 0.02) {
          if (Math.abs(s - this.snowEval[i]) > 0.035) {
            this.snowEval[i] = s;
            terrain.reeval(i);
            dirty = true;
          }
        } else if (this.snowEval[i] > 0.02) {
          this.snowEval[i] = s;
          terrain.reeval(i);
          dirty = true;
        }
      }
      if (dirty) terrain.commit();
    }

    if (tick % 60 === 0) {
      this.moistEvalCounter++;
      for (let i = 0; i < TILES; i++) {
        if (w.rain[i] > 0.4 && w.moist[i] < 1) {
          w.moist[i] = Math.min(1, w.moist[i] + 0.006);
        }
      }
      if (this.moistEvalCounter % 8 === 0) {
        // occasionally let humid areas shift biome (desert -> savanna etc.)
        for (let k = 0; k < 60; k++) {
          const i = Math.floor(Math.random() * TILES);
          if (!w.isWater(i) && w.moist[i] > 0.3 && w.moist[i] < 0.9) this.game.terrain.reeval(i);
        }
        this.game.terrain.commit();
      }
    }

    // storm auto-lightning inside rainy/cloudy cells
    if (tick - this.lastStrike >= 7) {
      for (let k = 0; k < 22; k++) {
        const i = Math.floor(Math.random() * TILES);
        if (w.rain[i] > 0.48 && w.cloud[i] > 0.3) {
          if (Math.random() < 0.55) {
            this.lastStrike = tick;
            const x = (i % w.size) + 0.5;
            const y = ((i / w.size) | 0) + 0.5;
            this.game.physics.lightningStrike(x, y, false);
          }
          break;
        }
      }
    }
  }
}
