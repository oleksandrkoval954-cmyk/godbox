import * as THREE from 'three';
import {
  Biome, CHUNK, CHUNKS, HALF_WORLD, HEIGHT_SCALE, MAP_SIZE, SEA_LEVEL, TILES,
  WATER_QUALITY_LEVEL, clamp, type WaterQualityId,
} from '../core/constants';
import type { GameEngine } from '../engine/GameEngine';

const N = CHUNK + 1;
const SEA_Y = SEA_LEVEL * HEIGHT_SCALE + 0.02;
export const WATER_LIGHT_MAX = 8;

/** lighting, sky, weather and settlement light inputs for the water shader */
export interface WaterEnv {
  sunDir: THREE.Vector3;
  sunCol: THREE.Color;
  sunI: number;
  moonDir: THREE.Vector3;
  moonCol: THREE.Color;
  moonVis: number;
  day: number;
  night: number;
  golden: number;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  skyCloud: THREE.Color;
  deep: THREE.Color;
  mid: THREE.Color;
  shallow: THREE.Color;
  foam: THREE.Color;
  rock: THREE.Color;
  coldCol: THREE.Color;
  fogCol: THREE.Color;
  windDir: THREE.Vector2;
  windStr: number;
  waveAmp: number;
  rain: number;
  cloud: number;
  fog: number;
  snow: number;
  storm: number;
  cold: number;
  lightPos: THREE.Vector4[];
  lightCol: THREE.Vector3[];
  lightN: number;
}

const VERT = /* glsl */ `
#ifndef WQ
#define WQ 2
#endif
attribute float aDepth;
attribute float aMask;
attribute vec2 aFlow;
attribute float aBody;
attribute float aOpen;
attribute float aRock;

uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStr;
uniform float uWaveAmp;
uniform mat4 uReflectMatrix;

varying float vDepth;
varying float vShore;
varying vec3 vWorld;
varying vec2 vFlow;
varying float vBody;
varying float vOpen;
varying float vRock;
varying vec4 vRefl;

#include <fog_pars_vertex>

void main() {
  vDepth = aDepth;
  vShore = aMask;
  vFlow = aFlow;
  vBody = aBody;
  vOpen = aOpen;
  vRock = aRock;

  vec3 p = position;
  vec4 wp0 = modelMatrix * vec4(p, 1.0);

  // ocean & big lakes carry more swell than small lakes and rivers
  float bodyAmp = aBody < 0.5 ? (0.62 + 0.55 * aOpen) : (aBody < 1.5 ? (0.26 + 0.3 * aOpen) : 0.5);
  float depthMask = clamp(aDepth * 14.0, 0.06, 1.0);
  float amp = 0.075 * uWaveAmp * bodyAmp * depthMask;

  vec2 wd = uWindDir;
  vec2 wq = vec2(-wd.y, wd.x);
  vec2 xz = wp0.xz;
  // slow domain warp breaks up repeating wave lines
  vec2 warp = vec2(sin(xz.y * 0.13 + uTime * 0.21), cos(xz.x * 0.11 - uTime * 0.17)) * 1.6;
  vec2 q = xz + warp;
  float h = 0.0;
  h += sin(dot(q, wd) * 0.26 - uTime * (0.85 + uWindStr * 0.5) + 0.6);
  h += sin(dot(q, wd * 0.35 + wq * 0.9) * 0.44 - uTime * 1.15 + 2.1) * 0.55;
  h += sin(dot(q, wd * 0.8 - wq * 0.5) * 0.62 - uTime * 1.5 + 4.0) * 0.32;
#if WQ >= 1
  h += sin(dot(q, -wd * 0.3 + wq * 0.8) * 0.95 - uTime * 1.85 + 1.2) * 0.16;
#endif
  // river chop drifts with the current
  float flowLen = length(aFlow);
  if (flowLen > 0.02) {
    vec2 fd = aFlow / max(flowLen, 0.001);
    vec2 adv = xz - fd * (uTime * 1.5 * flowLen);
    h += sin(dot(adv, fd) * 1.6 + adv.y * 0.7) * 0.18 * flowLen;
  }
  p.y += h * amp * aMask;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vRefl = uReflectMatrix * wp;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
#ifndef WQ
#define WQ 2
#endif
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uSunI;
uniform vec3 uMoonDir;
uniform vec3 uMoonCol;
uniform float uMoonVis;
uniform float uDay;
uniform float uNight;
uniform float uGolden;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyCloud;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uRockCol;
uniform vec3 uColdCol;
uniform vec3 uFogCol;
uniform vec2 uWindDir;
uniform float uWindStr;
uniform float uWaveAmp;
uniform float uRain;
uniform float uCloud;
uniform float uFog;
uniform float uSnow;
uniform float uStorm;
uniform float uCold;
uniform float uPlanarOn;
uniform sampler2D uReflTex;
uniform vec2 uReflTexel;
uniform vec4 uLightPos[8];
uniform vec3 uLightCol[8];
uniform int uLightN;

varying float vDepth;
varying float vShore;
varying vec3 vWorld;
varying vec2 vFlow;
varying float vBody;
varying float vOpen;
varying float vRock;
varying vec4 vRefl;

#include <common>
#include <fog_pars_fragment>

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void addWave(inout vec2 g, vec2 q, vec2 dir, float freq, float speed, float amp, float ph, float t) {
  float phase = dot(q, dir) * freq - t * speed + ph;
  g += dir * (freq * amp * cos(phase));
}

// analytic sky dome seen in reflections: gradient + sun glow + moon disc + stars + overcast
vec3 skyRadiance(vec3 R) {
  float up = clamp(R.y, 0.0, 1.0);
  float grad = pow(1.0 - up, 2.0);
  vec3 col = mix(uSkyZenith, uSkyHorizon, grad);
  float sd = max(dot(R, uSunDir), 0.0);
  float hb = mix(0.35, 1.0, grad);
  col += uSunCol * (pow(sd, 5.0) * 0.20 + pow(sd, 42.0) * 0.55) * uSunI * hb;
  float md = max(dot(R, uMoonDir), 0.0);
  float moonDisc = smoothstep(0.9990, 0.99972, md);
  float moonHalo = pow(md, 260.0) * 0.32 + pow(md, 26.0) * 0.04;
  col += uMoonCol * (moonDisc * 1.15 + moonHalo) * uMoonVis;
#if WQ >= 1
  if (uNight > 0.05 && uCloud < 0.92 && R.y > 0.03) {
    vec2 suv = vec2(atan(R.z, R.x) * 1.2732, asin(clamp(R.y, -1.0, 1.0)) * 2.0) * 34.0;
    vec2 sid = floor(suv);
    vec2 sf = fract(suv) - 0.5;
    float sh = hash12(sid);
    float sh2 = hash12(sid + 17.3);
    vec2 so = (vec2(sh, sh2) - 0.5) * 0.66;
    float sdist = length(sf - so);
    float star = smoothstep(0.10, 0.015, sdist) * step(0.86, sh2);
    float tw = 0.65 + 0.35 * sin(uTime * (1.4 + sh * 3.0) + sh * 40.0);
    col += vec3(0.72, 0.82, 1.0) * star * tw * uNight * (1.0 - uCloud) * (0.55 + 0.65 * R.y) * 0.45;
  }
#endif
  col = mix(col, uSkyCloud, clamp(uCloud * 0.82, 0.0, 0.9));
  return col;
}

// gradient of the animated wave field (used for fragment normal)
vec2 waveGrad(vec2 p, float t, float lod, float flowLen, vec2 flowDir) {
  vec2 wd = uWindDir;
  vec2 wq = vec2(-wd.y, wd.x);
  vec2 warp = vec2(sin(p.y * 0.13 + t * 0.21), cos(p.x * 0.11 - t * 0.17)) * 1.6;
  vec2 q = p + warp;
  vec2 g = vec2(0.0);
  float ws = 0.7 + uWindStr * 0.6;
  // low-frequency swell only tilts the normal gently; fine ripples carry most of the detail
  addWave(g, q, wd, 0.26, 0.85 * ws, 0.5, 0.6, t);
  addWave(g, q, normalize(wd * 0.35 + wq * 0.9), 0.44, 1.15 * ws, 0.4, 2.1, t);
  addWave(g, q, normalize(wd * 0.8 - wq * 0.5), 0.62, 1.5 * ws, 0.34, 4.0, t);
#if WQ >= 1
  if (lod > 0.05) {
    addWave(g, q, normalize(-wd * 0.3 + wq * 0.8), 0.95, 1.85 * ws, 0.3 * lod, 1.2, t);
    addWave(g, q, normalize(wd * 0.95 + wq * 0.3), 1.45, 2.2 * ws, 0.24 * lod, 3.4, t);
  }
#endif
#if WQ >= 2
  if (lod > 0.2) {
    addWave(g, q, normalize(-wd * 0.55 + wq * 0.85), 2.1, 2.7 * ws, 0.16 * lod, 5.1, t);
    addWave(g, q, normalize(wd * 0.2 - wq * 0.98), 3.1, 3.2 * ws, 0.12 * lod, 0.9, t);
  }
#endif
#if WQ >= 3
  if (lod > 0.35) {
    addWave(g, q, normalize(wd * 0.7 + wq * 0.7), 4.3, 3.8 * ws, 0.075 * lod, 2.7, t);
    addWave(g, q, normalize(-wd * 0.85 + wq * 0.5), 5.6, 4.3 * ws, 0.05 * lod, 6.2, t);
  }
#endif
  if (flowLen > 0.02) {
    vec2 adv = p - flowDir * (t * 1.6 * flowLen);
    addWave(g, adv, normalize(flowDir + vec2(0.16, 0.1)), 1.7, 0.9, 0.22 * flowLen, 0.4, t);
    addWave(g, adv, normalize(flowDir + vec2(-0.2, 0.24)), 2.9, 1.25, 0.12 * flowLen, 2.9, t);
  }
  // keep slopes physically plausible (rms ~0.1-0.3) so specular breaks into glints, not blobs
  return g * 0.42;
}

// expanding rain rings on the surface; returns normal gradient and highlight mask
vec2 rainRipples(vec2 p, float t, float lod, out float ringHi) {
  vec2 g = vec2(0.0);
  ringHi = 0.0;
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
#if WQ < 2
    float lw = layer == 2 ? 0.0 : 1.0;
#else
    float lw = 1.0;
#endif
#if WQ < 1
    lw *= layer == 0 ? 1.0 : 0.0;
#endif
    float sc = layer == 0 ? 1.25 : (layer == 1 ? 1.85 : 2.65);
    vec2 q = p * sc + vec2(fl * 37.7, fl * 19.3);
    vec2 ci = floor(q);
    vec2 cf = fract(q) - 0.5;
    float h = hash12(ci + fl * 13.1);
    float cyc = fract(t * (0.85 + 0.45 * h) + h * 7.0);
    vec2 cc = (vec2(hash12(ci + 3.1), hash12(ci + 9.7)) - 0.5) * 0.5;
    vec2 dv = cf - cc;
    float dr = length(dv);
    float r = cyc * 0.4;
    float w = 0.03 + 0.012 * cyc;
    float ring = exp(-pow((dr - r) / w, 2.0)) * (1.0 - cyc) * step(hash12(ci + 51.3), 0.8) * step(dr, 0.46);
    g += (dv / max(dr, 0.001)) * ring * lw * 2.6 * (1.0 - lod * 0.45);
    ringHi += ring * (1.0 - cyc) * lw;
  }
  ringHi = clamp(ringHi, 0.0, 1.0);
  return g;
}

void main() {
  if (vShore < 0.01) discard;
  float dw = vDepth * 16.0;
  float dist = length(cameraPosition - vWorld);
  // LOD: high-frequency detail fades with distance from the camera
  float lod = 1.0 - smoothstep(55.0, 170.0, dist);
  float flowLen = length(vFlow);
  vec2 flowDir = flowLen > 0.001 ? vFlow / flowLen : vec2(0.0);

  // 0 = sea, 1 = lake, 2 = river
  float bodyK = vBody < 0.5 ? (0.58 + 0.55 * vOpen) : (vBody < 1.5 ? (0.22 + 0.3 * vOpen) : (0.5 + 0.2 * vOpen));
  float shoreDamp = clamp(dw * 0.9 + 0.18, 0.22, 1.0);
  // distant water: flatter normals (less aliasing/streaking), detail fades with LOD
  float steep = (0.5 + 0.95 * uWaveAmp) * bodyK * shoreDamp * (0.45 + 0.55 * lod);

  vec2 g = waveGrad(vWorld.xz, uTime, lod, flowLen, flowDir);
  float ringHi = 0.0;
  if (uRain > 0.015) {
    vec2 rg = rainRipples(vWorld.xz, uTime, lod, ringHi);
    g += rg * 1.1 * uRain;
  }
  vec3 n = normalize(vec3(-g.x * steep, 1.0, -g.y * steep));

  vec3 viewVec = cameraPosition - vWorld;
  float viewDist = max(length(viewVec), 0.001);
  vec3 viewDir = viewVec / viewDist;
  float ndv = max(dot(n, viewDir), 0.0);

  // ---------- depth colour ----------
  float dShal = smoothstep(0.03, 0.55, dw);
  float dDeep = smoothstep(0.75, 2.8, dw);
  vec3 col = mix(uShallow, uMid, dShal);
  col = mix(col, uDeep, dDeep);
  float rockK = vRock * (1.0 - smoothstep(0.12, 0.95, dw));
  col = mix(col, uRockCol, rockK * 0.5);
  col = mix(col, uColdCol, uCold * 0.3);
  float frost = uSnow * (1.0 - smoothstep(0.04, 0.65, dw));
  col = mix(col, mix(uFoam, uColdCol, 0.35), frost * 0.35);

  // light scattering on wave faces: soft turquoise glow in shallow water
  vec3 Ldir = uSunI > 0.03 ? uSunDir : uMoonDir;
  float lightAmt = uSunI > 0.03 ? uSunI : uMoonVis * 0.3;
  float scatter = max(dot(n, normalize(Ldir + vec3(0.0, 0.45, 0.0))), 0.0);
  col += uShallow * scatter * (0.18 * (1.0 - dDeep) * lightAmt);

#if WQ >= 2
  if (dw < 1.3 && uDay > 0.08 && uCloud < 0.82) {
    vec2 cp = vWorld.xz * 0.85 + vec2(uTime * 0.11, -uTime * 0.07);
    // soft drifting light patches on the seabed (no contour lines)
    float cw = vnoise(cp + vec2(vnoise(cp * 0.6 + 3.1), -uTime * 0.06) * 1.7);
    float caust = smoothstep(0.5, 0.86, cw) * (0.55 + 0.45 * vnoise(cp * 2.1 + 7.3));
    col += uShallow * caust * 0.2 * (1.0 - smoothstep(0.15, 1.3, dw)) * uDay * (1.0 - uCloud * 0.75);
  }
#endif

  // river current streaks travelling downstream
  if (flowLen > 0.02) {
    vec2 fd = flowDir;
    vec2 fq = vec2(-fd.y, fd.x);
    vec2 rp = vWorld.xz - fd * (uTime * 1.5 * flowLen);
    float along = dot(rp, fd);
    float across = dot(vWorld.xz, fq);
    float streak = sin(along * 2.1 + sin(across * 1.3 + uTime * 0.55) * 1.6) * 0.5 + 0.5;
    streak = smoothstep(0.7, 0.97, streak);
    col += uFoam * streak * 0.22 * flowLen * (0.4 + 0.6 * lod);
  }
  // overcast and storm light: the water body itself reads darker and flatter
  col *= 1.0 - uCloud * 0.2 - uStorm * 0.08;

  // ---------- foam: surf near shore + wind/storm whitecaps ----------
  float fn1 = vnoise(vWorld.xz * 1.55 + vec2(uTime * 0.55, -uTime * 0.4));
  float fn2 = vnoise(vWorld.xz * 3.1 - vec2(uTime * 0.7, uTime * 0.45));
  float fn = fn1 * 0.6 + fn2 * 0.4;
  // surf hugs the shoreline: a narrow band of breaking foam rolled by a slow surge
  float surge = sin(dw * 11.0 - uTime * (1.0 + uWaveAmp * 0.8) + fn * 1.1) * 0.5 + 0.5;
  float foamW = 0.3 + 0.2 * min(uWaveAmp, 1.6);
  float band = 1.0 - smoothstep(0.0, foamW, dw);
  band *= band;
  float shoreFoam = band * smoothstep(0.32, 0.72, surge * 0.48 + fn * 0.52) * (0.55 + 0.45 * clamp(uWaveAmp, 0.0, 1.4));
  // whitecaps: small wind-aligned streaks, only once the wind or sea state picks up
  vec2 wperp = vec2(-uWindDir.y, uWindDir.x);
  vec2 wpp = vec2(dot(vWorld.xz, uWindDir), dot(vWorld.xz, wperp));
  float cn1 = vnoise(vec2(wpp.x * 0.55 - uTime * 0.55, wpp.y * 1.9 + uTime * 0.12));
  float cn2 = vnoise(vec2(wpp.x * 1.3 - uTime * 0.95 + 11.0, wpp.y * 3.7 + 4.0));
  float cn = cn1 * 0.62 + cn2 * 0.38;
  float capGate = smoothstep(0.5, 1.15, uWindStr + uStorm * 0.45);
  float caps = smoothstep(0.8 - 0.07 * capGate, 0.93, cn + 0.1 * capGate) * capGate;
  caps *= smoothstep(0.45, 1.1, dw) * (0.5 + 0.5 * vOpen);
  float lakeCalm = step(0.5, vBody) * step(vBody, 1.5);
  float foam = clamp((shoreFoam * 0.85 + caps * 0.72) * mix(1.0, 0.55, lakeCalm), 0.0, 1.0);

  // ---------- reflections ----------
  vec3 R = reflect(-viewDir, n);
  R.y = max(R.y, 0.06);
  R = normalize(R);
  vec3 reflCol = skyRadiance(R);
#if WQ >= 2
  if (uPlanarOn > 0.5 && vBody < 0.5) {
    vec2 ruv = vRefl.xy / max(vRefl.w, 0.0001);
    ruv += n.xz * (0.05 + 0.03 * uWindStr) / (1.0 + dist * 0.012);
    float px = 1.3 + dist * 0.05 + uWaveAmp * 1.8;
    vec2 o = uReflTexel * px;
    vec4 r0 = texture2D(uReflTex, clamp(ruv, vec2(0.002), vec2(0.998)));
    vec4 r1 = texture2D(uReflTex, clamp(ruv + vec2(o.x, 0.0), vec2(0.002), vec2(0.998)));
    vec4 r2 = texture2D(uReflTex, clamp(ruv + vec2(0.0, o.y), vec2(0.002), vec2(0.998)));
    vec4 r3 = texture2D(uReflTex, clamp(ruv + vec2(-o.x, o.y * 0.6), vec2(0.002), vec2(0.998)));
    float wsum = r0.a + r1.a + r2.a + r3.a;
    float ra = clamp(wsum * 0.25, 0.0, 1.0);
    vec3 pcol = (r0.rgb * r0.a + r1.rgb * r1.a + r2.rgb * r2.a + r3.rgb * r3.a) / max(wsum, 0.001);
    reflCol = mix(reflCol, pcol, ra * 0.85);
  }
#endif
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  float rough = clamp(steep * 0.3, 0.0, 0.5);
  float reflW = clamp(fres * (1.0 - rough * 0.4), 0.0, 0.74);
  reflW = max(reflW * (1.0 - uCloud * 0.22 - uStorm * 0.2), 0.0);
  col = mix(col, reflCol, reflW);

  // ---------- specular: sun ----------
  if (uSunI > 0.005) {
    vec3 Hs = normalize(uSunDir + viewDir);
    float nh = max(dot(n, Hs), 0.0);
    float spec = pow(nh, 520.0) * 2.6 + pow(nh, 90.0) * 0.13 + pow(nh, 14.0) * 0.035;
    spec *= (1.0 - uCloud * 0.85) * (1.0 - uStorm * 0.35);
    col += uSunCol * spec * uSunI * (0.45 + 0.55 * lod);
  }
  // ---------- specular: moon (silver path) ----------
  if (uMoonVis > 0.004) {
    vec3 Hm = normalize(uMoonDir + viewDir);
    float mh = max(dot(n, Hm), 0.0);
    // glitter road: strongest where the flat mirror reflection lines up with the moon's azimuth
    vec3 Rf = reflect(-viewDir, vec3(0.0, 1.0, 0.0));
    vec2 rh = Rf.xz;
    float rl = length(rh);
    vec2 mh2 = uMoonDir.xz;
    float ml = length(mh2);
    float align = rl > 0.001 && ml > 0.001 ? max(dot(rh / rl, mh2 / ml), 0.0) : 0.0;
    float path = pow(align, 46.0) * smoothstep(0.02, 0.14, Rf.y);
    float mpath = 0.03 + 0.97 * path;
    float mspec = (pow(mh, 760.0) * 1.15 + pow(mh, 180.0) * 0.15) * mpath;
    col += uMoonCol * vec3(1.04, 1.06, 1.1) * mspec * uMoonVis * (0.55 + 0.45 * lod);
  }
  // ---------- settlement / lantern reflections ----------
  for (int i = 0; i < 8; i++) {
    if (i >= uLightN) break;
    vec4 lp = uLightPos[i];
    vec3 dv = lp.xyz - vWorld;
    float dl = length(dv);
    if (dl < lp.w) {
      float att = 1.0 - dl / lp.w;
      att *= att;
      vec3 ld = dv / max(dl, 0.001);
      // lights sit at sea level, so a wide lobe reads as a warm pool near the lit shore
      // while wave facets tilted toward the town catch small warm sparks
      vec3 ldUp = normalize(ld + vec3(0.0, 0.6, 0.0));
      float lp = max(dot(n, ldUp), 0.0);
      float lspec = pow(lp, 6.0) * 0.55 + pow(lp, 18.0) * 0.7 + pow(lp, 60.0) * 0.8;
      float ripple = 0.86 + 0.14 * sin(dl * 2.4 - uTime * (1.1 + uWaveAmp * 0.9));
      float pool = 0.34 * ripple * (0.6 + 0.4 * max(dot(n, vec3(0.0, 1.0, 0.0)), 0.0));
      col += uLightCol[i] * att * (pool + lspec * 0.55);
    }
  }

  // ---------- foam overlay + rain ring glints ----------
  if (ringHi > 0.0) col += uFoam * ringHi * uRain * 0.18 * (0.25 + 0.45 * uDay + 0.5 * uMoonVis) * lod;
  col = mix(col, uFoam, foam * 0.88);
  col += uFoam * foam * 0.04;

  // local fog softens distant water on top of scene fog
  float fogNear = 1.0 - exp(-pow(max(dist - 22.0, 0.0) * 0.0105, 2.0));
  col = mix(col, uFogCol, clamp(uFog * fogNear * 0.55, 0.0, 0.62));

  // ---------- transparency: seabed shows through shallows ----------
  float alpha = mix(0.32, 0.94, smoothstep(0.0, 0.5, dw));
  float smallBody = lakeCalm * (1.0 - vOpen);
  alpha *= 1.0 - smallBody * 0.14;
  // rivers read as a solid moving body rather than a see-through puddle
  alpha = max(alpha, smoothstep(1.5, 2.5, vBody) * 0.6);
  alpha = max(alpha, foam * 0.9);
  alpha = max(alpha, clamp(reflW * 1.18, 0.0, 0.97));
  alpha = clamp(alpha, 0.0, 0.98);

  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function makeDummyTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export class WaterRenderer {
  group = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  private mat: THREE.ShaderMaterial;
  private uTime = { value: 0 };
  private wq = 2;

  // reflection pass resources
  private rt: THREE.WebGLRenderTarget | null = null;
  private rtW = 0;
  private rtH = 0;
  private vw = 800;
  private vh = 600;
  private pr = 1;
  private halfFloat = false;
  private dummyTex: THREE.DataTexture;

  // per-cell field data used while building chunk meshes
  private cellOpen = new Float32Array(TILES);
  private cellFlowX = new Float32Array(TILES);
  private cellFlowZ = new Float32Array(TILES);
  private cellFlowS = new Float32Array(TILES);
  private cellBody = new Uint8Array(TILES);
  private cellRock = new Float32Array(TILES);
  private bfsQ = new Int32Array(TILES);

  constructor(private engine: GameEngine) {
    this.wq = WATER_QUALITY_LEVEL[engine.waterQuality] ?? 2;
    this.dummyTex = makeDummyTexture();
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uTime: this.uTime,
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
        uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
        uSunI: { value: 0 },
        uMoonDir: { value: new THREE.Vector3(-0.3, 0.7, -0.3) },
        uMoonCol: { value: new THREE.Color('#9db8ff') },
        uMoonVis: { value: 0 },
        uDay: { value: 1 },
        uNight: { value: 0 },
        uGolden: { value: 0 },
        uSkyZenith: { value: new THREE.Color('#2e6ab3') },
        uSkyHorizon: { value: new THREE.Color('#a8d4ee') },
        uSkyCloud: { value: new THREE.Color('#93a2b4') },
        uDeep: { value: new THREE.Color('#0b426b') },
        uMid: { value: new THREE.Color('#1478a8') },
        uShallow: { value: new THREE.Color('#4fc3c0') },
        uFoam: { value: new THREE.Color('#eef9ff') },
        uRockCol: { value: new THREE.Color('#51676a') },
        uColdCol: { value: new THREE.Color('#6f95a3') },
        uFogCol: { value: new THREE.Color('#9fc4e0') },
        uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
        uWindStr: { value: 0.3 },
        uWaveAmp: { value: 0.6 },
        uRain: { value: 0 },
        uCloud: { value: 0 },
        uFog: { value: 0 },
        uSnow: { value: 0 },
        uStorm: { value: 0 },
        uCold: { value: 0 },
        uReflectMatrix: { value: new THREE.Matrix4() },
        uPlanarOn: { value: 0 },
        uReflTex: { value: this.dummyTex },
        uReflTexel: { value: new THREE.Vector2(0.001, 0.001) },
        uLightPos: { value: Array.from({ length: WATER_LIGHT_MAX }, () => new THREE.Vector4(0, SEA_Y, 0, 1)) },
        uLightCol: { value: Array.from({ length: WATER_LIGHT_MAX }, () => new THREE.Vector3(0, 0, 0)) },
        uLightN: { value: 0 },
      },
      defines: { WQ: this.wq },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
    });

    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) {
      const geo = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  // ============================================================
  // SETTINGS / INPUTS
  // ============================================================
  setReflectionSupport(halfFloat: boolean): void {
    this.halfFloat = halfFloat;
  }

  setViewport(w: number, h: number, pr: number): void {
    this.vw = w;
    this.vh = h;
    this.pr = pr;
    this.ensureRT();
  }

  setQuality(q: WaterQualityId): void {
    const lvl = WATER_QUALITY_LEVEL[q];
    if (lvl === this.wq && this.mat.defines.WQ === lvl) return;
    this.wq = lvl;
    this.mat.defines.WQ = lvl;
    this.mat.needsUpdate = true;
    this.ensureRT();
  }

  private ensureRT(): void {
    if (this.wq < 2) {
      // low/medium use the analytic sky only: release the mirror target held by the GPU
      if (this.rt) {
        this.rt.dispose();
        this.rt = null;
        this.rtW = 0;
        this.rtH = 0;
        this.mat.uniforms.uReflTex.value = this.dummyTex;
        (this.mat.uniforms.uReflTexel.value as THREE.Vector2).set(0.001, 0.001);
      }
      return;
    }
    const scale = this.wq >= 3 ? 0.75 : 0.5;
    const w = Math.max(128, Math.min(1600, Math.round(this.vw * this.pr * scale)));
    const h = Math.max(128, Math.min(1000, Math.round(this.vh * this.pr * scale)));
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(w, h, {
        type: this.halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        generateMipmaps: false,
      });
      this.rt.texture.colorSpace = THREE.NoColorSpace;
      this.rtW = w;
      this.rtH = h;
      this.mat.uniforms.uReflTex.value = this.rt.texture;
      (this.mat.uniforms.uReflTexel.value as THREE.Vector2).set(1 / w, 1 / h);
    } else if (w !== this.rtW || h !== this.rtH) {
      this.rt.setSize(w, h);
      this.rtW = w;
      this.rtH = h;
      (this.mat.uniforms.uReflTexel.value as THREE.Vector2).set(1 / w, 1 / h);
    }
  }

  needsReflectionPass(): boolean {
    return this.wq >= 2 && !!this.rt;
  }

  reflectionTarget(): THREE.WebGLRenderTarget | null {
    return this.rt;
  }

  setReflectionMatrix(m: THREE.Matrix4): void {
    (this.mat.uniforms.uReflectMatrix.value as THREE.Matrix4).copy(m);
    this.mat.uniforms.uPlanarOn.value = 1;
  }

  setEnv(e: WaterEnv): void {
    const u = this.mat.uniforms;
    (u.uSunDir.value as THREE.Vector3).copy(e.sunDir);
    (u.uSunCol.value as THREE.Color).copy(e.sunCol);
    u.uSunI.value = e.sunI;
    (u.uMoonDir.value as THREE.Vector3).copy(e.moonDir);
    (u.uMoonCol.value as THREE.Color).copy(e.moonCol);
    u.uMoonVis.value = e.moonVis;
    u.uDay.value = e.day;
    u.uNight.value = e.night;
    u.uGolden.value = e.golden;
    (u.uSkyZenith.value as THREE.Color).copy(e.skyZenith);
    (u.uSkyHorizon.value as THREE.Color).copy(e.skyHorizon);
    (u.uSkyCloud.value as THREE.Color).copy(e.skyCloud);
    (u.uDeep.value as THREE.Color).copy(e.deep);
    (u.uMid.value as THREE.Color).copy(e.mid);
    (u.uShallow.value as THREE.Color).copy(e.shallow);
    (u.uFoam.value as THREE.Color).copy(e.foam);
    (u.uRockCol.value as THREE.Color).copy(e.rock);
    (u.uColdCol.value as THREE.Color).copy(e.coldCol);
    (u.uFogCol.value as THREE.Color).copy(e.fogCol);
    (u.uWindDir.value as THREE.Vector2).copy(e.windDir);
    u.uWindStr.value = e.windStr;
    u.uWaveAmp.value = e.waveAmp;
    u.uRain.value = e.rain;
    u.uCloud.value = e.cloud;
    u.uFog.value = e.fog;
    u.uSnow.value = e.snow;
    u.uStorm.value = e.storm;
    u.uCold.value = e.cold;
    const lp = u.uLightPos.value as THREE.Vector4[];
    const lc = u.uLightCol.value as THREE.Vector3[];
    const n = Math.min(WATER_LIGHT_MAX, e.lightN);
    for (let i = 0; i < n; i++) {
      lp[i].copy(e.lightPos[i]);
      lc[i].copy(e.lightCol[i]);
    }
    u.uLightN.value = n;
  }

  // ============================================================
  // FIELD DATA (openness, river flow, body type, rocky shore)
  // ============================================================
  private computeFieldData(): void {
    const w = this.engine.world;
    const S = MAP_SIZE;
    const open = this.cellOpen;
    const q = this.bfsQ;
    let qh = 0;
    let qt = 0;
    for (let i = 0; i < TILES; i++) {
      if (w.isWater(i)) open[i] = 255;
      else { open[i] = 0; q[qt++] = i; }
    }
    // distance (in cells) from every water cell to the nearest land
    while (qh < qt) {
      const c = q[qh++];
      const d = open[c] + 1;
      const x = c % S;
      const y = (c / S) | 0;
      if (x > 0) { const n = c - 1; if (open[n] > d) { open[n] = d; q[qt++] = n; } }
      if (x < S - 1) { const n = c + 1; if (open[n] > d) { open[n] = d; q[qt++] = n; } }
      if (y > 0) { const n = c - S; if (open[n] > d) { open[n] = d; q[qt++] = n; } }
      if (y < S - 1) { const n = c + S; if (open[n] > d) { open[n] = d; q[qt++] = n; } }
    }

    const fx = this.cellFlowX;
    const fz = this.cellFlowZ;
    const fs = this.cellFlowS;
    const body = this.cellBody;
    const rock = this.cellRock;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        if (!w.isWater(i)) {
          fs[i] = 0; body[i] = 0; rock[i] = 0;
          continue;
        }
        open[i] = Math.min(1, open[i] / 18);
        // rocky / snowy shores
        let rk = 0;
        for (let dy = -1; dy <= 1 && rk === 0; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= S) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= S) continue;
            const n = ny * S + nx;
            if (w.isWater(n)) continue;
            const b = w.biome[n];
            if (b === Biome.Mountain) { rk = 1; break; }
            if (b === Biome.Snow) { rk = Math.max(rk, 0.7); }
          }
        }
        rock[i] = rk;

        if (w.elev[i] < SEA_LEVEL) { fs[i] = 0; body[i] = 0; continue; }
        // inland water: downhill direction of the inland surface gives the river current
        const cur = w.inland[i];
        const l = x > 0 ? i - 1 : i;
        const r = x < S - 1 ? i + 1 : i;
        const u = y > 0 ? i - S : i;
        const dn = y < S - 1 ? i + S : i;
        const vl = w.isWater(l) && w.inland[l] > 0 ? w.inland[l] : cur;
        const vr = w.isWater(r) && w.inland[r] > 0 ? w.inland[r] : cur;
        const vu = w.isWater(u) && w.inland[u] > 0 ? w.inland[u] : cur;
        const vd = w.isWater(dn) && w.inland[dn] > 0 ? w.inland[dn] : cur;
        const gx = (vr - vl) * 0.5;
        const gz = (vd - vu) * 0.5;
        const m = Math.hypot(gx, gz);
        if (m > 1e-7) {
          fs[i] = Math.min(1, m / 0.00045);
          fx[i] = -gx / m;
          fz[i] = -gz / m;
        } else {
          fs[i] = 0;
        }
        body[i] = fs[i] > 0.12 ? 2 : 1;
      }
    }
  }

  // ============================================================
  // GEOMETRY
  // ============================================================
  private rebuildChunk(ci: number): void {
    const w = this.engine.world;
    const cx = ci % CHUNKS;
    const cy = (ci / CHUNKS) | 0;
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const mesh = this.meshes[ci];
    let any = false;
    for (let y = y0; y < y0 + CHUNK && !any; y++) {
      for (let x = x0; x < x0 + CHUNK; x++) {
        if (w.isWater(y * MAP_SIZE + x)) { any = true; break; }
      }
    }
    if (!any) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;

    const positions = new Float32Array(N * N * 3);
    const depth = new Float32Array(N * N);
    const mask = new Float32Array(N * N);
    const flow = new Float32Array(N * N * 2);
    const bodyA = new Float32Array(N * N);
    const openA = new Float32Array(N * N);
    const rockA = new Float32Array(N * N);

    const cOpen = this.cellOpen;
    const cFx = this.cellFlowX;
    const cFz = this.cellFlowZ;
    const cFs = this.cellFlowS;
    const cBody = this.cellBody;
    const cRock = this.cellRock;

    for (let iz = 0; iz <= CHUNK; iz++) {
      const gz = Math.min(MAP_SIZE, y0 + iz);
      const zc0 = Math.max(0, Math.min(MAP_SIZE - 1, gz - 1));
      const zc1 = Math.max(0, Math.min(MAP_SIZE - 1, gz));
      for (let ix = 0; ix <= CHUNK; ix++) {
        const gx = Math.min(MAP_SIZE, x0 + ix);
        const xc0 = Math.max(0, Math.min(MAP_SIZE - 1, gx - 1));
        const xc1 = Math.max(0, Math.min(MAP_SIZE - 1, gx));
        const cells0 = zc0 * MAP_SIZE + xc0;
        const cells1 = zc0 * MAP_SIZE + xc1;
        const cells2 = zc1 * MAP_SIZE + xc0;
        const cells3 = zc1 * MAP_SIZE + xc1;
        let ground = 0;
        let waterCnt = 0;
        let sea = false;
        let inlandMax = 0;
        let sumFx = 0;
        let sumFz = 0;
        let sumOpen = 0;
        let sumRock = 0;
        let riverN = 0;
        let lakeN = 0;
        const cs = [cells0, cells1, cells2, cells3];
        for (let k = 0; k < 4; k++) {
          const c = cs[k];
          ground += w.elev[c];
          const lv = w.waterAt(c);
          if (lv >= 0) {
            waterCnt++;
            if (w.elev[c] < SEA_LEVEL) sea = true;
            else if (lv > inlandMax) inlandMax = lv;
            sumFx += cFx[c] * cFs[c];
            sumFz += cFz[c] * cFs[c];
            sumOpen += cOpen[c];
            sumRock += cRock[c];
            const bd = cBody[c];
            if (bd === 2) riverN++;
            else if (bd === 1) lakeN++;
          }
        }
        ground *= 0.25;
        const vi = iz * N + ix;
        positions[vi * 3] = gx - HALF_WORLD;
        positions[vi * 3 + 2] = gz - HALF_WORLD;
        if (waterCnt === 0) {
          positions[vi * 3 + 1] = ground * HEIGHT_SCALE - 0.8;
          depth[vi] = 0;
          mask[vi] = 0;
        } else {
          const level = sea ? SEA_LEVEL : Math.max(inlandMax, ground + 0.002);
          positions[vi * 3 + 1] = level * HEIGHT_SCALE + 0.02;
          depth[vi] = Math.max(0.004, level - ground);
          mask[vi] = 1;
          flow[vi * 2] = sumFx / waterCnt;
          flow[vi * 2 + 1] = sumFz / waterCnt;
          bodyA[vi] = sea ? 0 : (riverN >= lakeN ? 2 : 1);
          openA[vi] = sumOpen / waterCnt;
          rockA[vi] = sumRock / waterCnt;
        }
      }
    }

    const idx = new Uint16Array(CHUNK * CHUNK * 6);
    let k = 0;
    for (let iz = 0; iz < CHUNK; iz++) {
      for (let ix = 0; ix < CHUNK; ix++) {
        const a = iz * N + ix;
        const b = a + 1;
        const c = a + N;
        const d = c + 1;
        idx[k++] = a; idx[k++] = c; idx[k++] = b;
        idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 1));
    geo.setAttribute('aFlow', new THREE.BufferAttribute(flow, 2));
    geo.setAttribute('aBody', new THREE.BufferAttribute(bodyA, 1));
    geo.setAttribute('aOpen', new THREE.BufferAttribute(openA, 1));
    geo.setAttribute('aRock', new THREE.BufferAttribute(rockA, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(x0 - HALF_WORLD, 0, y0 - HALF_WORLD),
      new THREE.Vector3(x0 + CHUNK - HALF_WORLD, HEIGHT_SCALE, y0 + CHUNK - HALF_WORLD),
    );
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(x0 + CHUNK / 2 - HALF_WORLD, 4, y0 + CHUNK / 2 - HALF_WORLD),
      Math.sqrt(CHUNK * CHUNK * 0.5 + 81),
    );
    const old = mesh.geometry;
    mesh.geometry = geo;
    old.dispose();
  }

  rebuildAll(): void {
    this.computeFieldData();
    for (let ci = 0; ci < CHUNKS * CHUNKS; ci++) this.rebuildChunk(ci);
  }

  update(time: number): void {
    this.uTime.value = time;
    this.mat.uniforms.uPlanarOn.value = 0;
    const w = this.engine.world;
    let anyDirty = false;
    for (let ci = 0; ci < w.dirty.length; ci++) {
      if (w.dirty[ci]) { anyDirty = true; break; }
    }
    if (anyDirty) {
      // field data is global (flow gradients, shore distance), refresh before rebuilding changed chunks
      this.computeFieldData();
      for (let ci = 0; ci < w.dirty.length; ci++) {
        if (w.dirty[ci]) this.rebuildChunk(ci);
      }
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.geometry.dispose();
    this.mat.dispose();
    this.rt?.dispose();
    this.dummyTex.dispose();
  }
}
