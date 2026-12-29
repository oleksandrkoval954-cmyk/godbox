import * as THREE from 'three';
import type { AnimalId, RaceId } from '../core/constants';
import type { BuildingType, ShipKind } from '../core/types';

export function paint(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'color') g.deleteAttribute(key);
  }
  return g;
}

export function place(
  geo: THREE.BufferGeometry, x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0, sx = 1, sy: number = sx, sz: number = sx,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  geo.applyMatrix4(m);
  return geo;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let off = 0;
  for (const p of parts) {
    const pp = p.getAttribute('position') as THREE.BufferAttribute;
    const pn = p.getAttribute('normal') as THREE.BufferAttribute;
    const pc = p.getAttribute('color') as THREE.BufferAttribute;
    pos.set(pp.array as Float32Array, off * 3);
    if (pn) nor.set(pn.array as Float32Array, off * 3);
    if (pc) col.set(pc.array as Float32Array, off * 3);
    off += pp.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

const box = (w: number, h: number, d: number, hex: string): THREE.BufferGeometry => paint(new THREE.BoxGeometry(w, h, d), hex);
const cyl = (rt: number, rb: number, h: number, seg: number, hex: string): THREE.BufferGeometry => paint(new THREE.CylinderGeometry(rt, rb, h, seg), hex);
const cone = (r: number, h: number, seg: number, hex: string): THREE.BufferGeometry => paint(new THREE.ConeGeometry(r, h, seg), hex);
const ico = (r: number, hex: string, detail = 1): THREE.BufferGeometry => paint(new THREE.IcosahedronGeometry(r, detail), hex);
const dode = (r: number, hex: string): THREE.BufferGeometry => paint(new THREE.DodecahedronGeometry(r, 0), hex);

// ============================================================
// HUMANOIDS
// ============================================================
export interface HumanoidSet {
  workerBase: THREE.BufferGeometry;
  workerCloth: THREE.BufferGeometry;
  soldierBase: THREE.BufferGeometry;
  soldierCloth: THREE.BufferGeometry;
}

interface HSpec {
  skin: string; hair: string; legs: string; boots: string; metal: string; cloth?: string;
  legH: number; legR: number; legX: number; legZ: number;
  torsoY: number; torsoH: number; torsoRt: number; torsoRb: number; torsoZ: number;
  shR: number; shX: number; shY: number; armR: number; armX: number; armTopY: number;
  headR: number; headY: number; headZ: number; neckY: number;
}

function buildHumanoid(spec: HSpec, extrasBase: THREE.BufferGeometry[], extrasCloth: THREE.BufferGeometry[]): HumanoidSet {
  const s = spec;
  // ---- worker ----
  const wb: THREE.BufferGeometry[] = [];
  const wc: THREE.BufferGeometry[] = [];
  // legs
  for (const sgn of [-1, 1]) {
    wb.push(place(cyl(s.legR * 0.85, s.legR, s.legH, 6, s.legs), sgn * s.legX, s.legH / 2, 0));
    wb.push(place(box(s.legR * 2.1, 0.075, s.legR * 3.0, s.boots), sgn * s.legX, 0.04, s.legR * 0.55));
  }
  // torso (cloth)
  wc.push(place(cyl(s.torsoRt, s.torsoRb, s.torsoH, 7, s.cloth || s.skin), 0, s.torsoY, 0, 0, 0, 0, 1, 1, s.torsoZ));
  // belt
  wb.push(place(cyl(s.torsoRb * 1.02, s.torsoRb * 1.04, 0.055, 7, '#2e241c'), 0, s.torsoY - s.torsoH * 0.42, 0, 0, 0, 0, 1, 1, s.torsoZ));
  // shoulders + arms + hands
  for (const sgn of [-1, 1]) {
    wc.push(place(ico(s.shR, s.cloth || s.skin, 0), sgn * s.shX, s.shY, 0));
    wc.push(place(cyl(s.armR, s.armR * 0.88, (s.shY - s.armTopY), 6, s.cloth || s.skin), sgn * (s.shX + s.armR * 0.55), (s.shY + s.armTopY) / 2 - 0.02, 0, 0, 0, sgn * 0.16));
    wb.push(place(cyl(s.armR * 0.8, s.armR * 0.72, 0.26, 6, s.skin), sgn * (s.armX), s.armTopY - 0.14, 0));
    wb.push(place(ico(s.armR * 1.15, s.skin, 0), sgn * (s.armX), s.armTopY - 0.3, 0));
  }
  // neck + head
  wb.push(place(cyl(s.headR * 0.36, s.headR * 0.4, s.headY - s.torsoY - s.torsoH * 0.42, 6, s.skin), 0, s.neckY, 0));
  wb.push(place(ico(s.headR, s.skin, 1), 0, s.headY, s.headZ, 0, 0, 0, 0.95, 1.04, 0.95));
  // eyes
  for (const sgn of [-1, 1]) {
    wb.push(place(box(s.headR * 0.2, s.headR * 0.22, 0.03, '#1c1712'), sgn * s.headR * 0.36, s.headY + s.headR * 0.1, s.headZ + s.headR * 0.86));
  }
  // hair cap
  wb.push(place(ico(s.headR * 1.08, s.hair, 1), 0, s.headY + s.headR * 0.3, s.headZ - s.headR * 0.14, 0, 0, 0, 1.0, 0.82, 1.0));
  extrasBase.forEach((g) => wb.push(g));

  // ---- soldier ----
  const sb: THREE.BufferGeometry[] = [];
  const sc: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1]) {
    sb.push(place(cyl(s.legR * 0.9, s.legR * 1.05, s.legH, 6, s.legs), sgn * s.legX, s.legH / 2, 0));
    sb.push(place(box(s.legR * 2.2, 0.1, s.legR * 3.1, s.boots), sgn * s.legX, 0.05, s.legR * 0.5));
  }
  // armored torso (cloth colored), belt metal
  sc.push(place(cyl(s.torsoRt * 1.06, s.torsoRb * 1.05, s.torsoH * 1.02, 7, s.cloth || s.skin), 0, s.torsoY, 0, 0, 0, 0, 1, 1, s.torsoZ));
  sb.push(place(cyl(s.torsoRb * 1.08, s.torsoRb * 1.1, 0.06, 7, s.metal), 0, s.torsoY - s.torsoH * 0.44, 0, 0, 0, 0, 1, 1, s.torsoZ));
  // chest plate
  sb.push(place(box(s.torsoRt * 1.5, s.torsoH * 0.55, 0.08, s.metal), 0, s.torsoY + s.torsoH * 0.08, s.torsoRt * s.torsoZ * 0.78));
  for (const sgn of [-1, 1]) {
    sc.push(place(ico(s.shR * 1.28, s.cloth || s.skin, 0), sgn * s.shX, s.shY, 0));
    sb.push(place(ico(s.shR * 1.05, s.metal, 0), sgn * s.shX, s.shY + s.shR * 0.42, 0, 0, 0, 0, 1, 0.72, 1));
    sc.push(place(cyl(s.armR * 1.05, s.armR * 0.95, (s.shY - s.armTopY), 6, s.cloth || s.skin), sgn * (s.shX + s.armR * 0.55), (s.shY + s.armTopY) / 2 - 0.02, 0, 0, 0, sgn * 0.16));
    sb.push(place(cyl(s.armR * 0.85, s.armR * 0.78, 0.25, 6, s.boots), sgn * s.armX, s.armTopY - 0.14, 0));
    sb.push(place(ico(s.armR * 1.2, s.metal, 0), sgn * s.armX, s.armTopY - 0.3, 0));
  }
  sb.push(place(cyl(s.headR * 0.36, s.headR * 0.4, s.headY - s.torsoY - s.torsoH * 0.42, 6, s.skin), 0, s.neckY, 0));
  sb.push(place(ico(s.headR, s.skin, 1), 0, s.headY, s.headZ, 0, 0, 0, 0.95, 1.04, 0.95));
  // helmet dome + crest (cloth)
  sb.push(place(ico(s.headR * 1.12, s.metal, 1), 0, s.headY + s.headR * 0.26, s.headZ - s.headR * 0.04, 0, 0, 0, 1, 0.86, 1));
  sb.push(place(cyl(s.headR * 1.14, s.headR * 1.14, s.headR * 0.26, 8, s.metal), 0, s.headY + s.headR * 0.12, s.headZ - s.headR * 0.04));
  sc.push(place(cone(s.headR * 0.28, s.headR * 0.9, 4, '#ffffff'), 0, s.headY + s.headR * 1.5, s.headZ - s.headR * 0.06, 0, 0, 0, 0.5, 1, 1.6));
  // spear (right hand, +x)
  const spearX = s.armX + 0.09;
  sb.push(place(cyl(0.022, 0.022, 1.45, 5, '#6b4a2f'), spearX, 0.78, 0.08));
  sb.push(place(cone(0.05, 0.18, 5, '#cfd6de'), spearX, 1.6, 0.08));
  // round shield (left hand, -x)
  sb.push(place(cyl(0.19, 0.19, 0.05, 10, '#7a5230'), -spearX, 0.55, 0.08, 0, 0, Math.PI / 2));
  sb.push(place(cyl(0.2, 0.2, 0.025, 10, s.metal), -spearX - 0.02, 0.55, 0.08, 0, 0, Math.PI / 2));
  sb.push(place(ico(0.06, s.metal, 0), -spearX - 0.05, 0.55, 0.08));
  extrasBase.forEach((g) => sb.push(g.clone()));
  extrasCloth.forEach((g) => { sb.push(g); sc.push(g.clone()); });

  return {
    workerBase: merge(wb), workerCloth: merge(wc),
    soldierBase: merge(sb), soldierCloth: merge(sc),
  };
}

function humanExtras(base: THREE.BufferGeometry[]): void {
  // hair ponytail / sideburns
  base.push(place(cone(0.07, 0.2, 5, '#4a3423'), 0, 1.16, -0.16, 2.6, 0, 0));
}
function elfExtras(base: THREE.BufferGeometry[]): void {
  for (const sgn of [-1, 1]) {
    base.push(place(cone(0.035, 0.18, 4, '#f2d9bd'), sgn * 0.17, 1.16, -0.01, 0, 0, sgn * -1.25));
  }
  base.push(place(cone(0.085, 0.5, 5, '#f0d98a'), 0, 1.04, -0.17, Math.PI - 0.18, 0, 0));
}
function dwarfExtras(base: THREE.BufferGeometry[]): void {
  base.push(place(cone(0.16, 0.4, 6, '#c8763a'), 0, 0.9, 0.11, Math.PI - 0.15, 0, 0, 1, 1, 0.8));
  base.push(place(box(0.2, 0.05, 0.06, '#c8763a'), 0, 1.01, 0.17));
}
function orcExtras(base: THREE.BufferGeometry[]): void {
  for (const sgn of [-1, 1]) {
    base.push(place(cone(0.024, 0.1, 4, '#f1ead9'), sgn * 0.07, 1.1, 0.15, -0.25, 0, 0));
  }
  base.push(place(cone(0.055, 0.2, 5, '#2c221a'), 0, 1.36, -0.06, -0.2, 0, 0));
}

export const RACE_MODELS: Record<RaceId, HumanoidSet> = {
  human: buildHumanoid({
    skin: '#e9b98d', hair: '#4a3423', legs: '#55483a', boots: '#3a2c22', metal: '#aeb6bf', cloth: '#e9b98d',
    legH: 0.44, legR: 0.076, legX: 0.095, legZ: 0,
    torsoY: 0.67, torsoH: 0.46, torsoRt: 0.16, torsoRb: 0.2, torsoZ: 0.82,
    shR: 0.085, shX: 0.19, shY: 0.86, armR: 0.05, armX: 0.265, armTopY: 0.62,
    headR: 0.155, headY: 1.09, headZ: 0, neckY: 0.93,
  }, [place(cone(0.07, 0.2, 5, '#4a3423'), 0, 1.14, -0.17, 2.6, 0, 0)], []),
  elf: buildHumanoid({
    skin: '#f2d9bd', hair: '#efd98b', legs: '#3f5a3a', boots: '#2f3f2c', metal: '#c3cbd4', cloth: '#f2d9bd',
    legH: 0.5, legR: 0.066, legX: 0.085, legZ: 0,
    torsoY: 0.75, torsoH: 0.48, torsoRt: 0.14, torsoRb: 0.175, torsoZ: 0.8,
    shR: 0.075, shX: 0.175, shY: 0.95, armR: 0.043, armX: 0.24, armTopY: 0.69,
    headR: 0.15, headY: 1.19, headZ: 0, neckY: 1.02,
  }, [place(cone(0.035, 0.18, 4, '#f2d9bd'), 0.17, 1.25, -0.01, 0, 0, -1.25), place(cone(0.035, 0.18, 4, '#f2d9bd'), -0.17, 1.25, -0.01, 0, 0, 1.25), place(cone(0.085, 0.52, 5, '#efd98b'), 0, 1.1, -0.17, Math.PI - 0.18, 0, 0)], []),
  dwarf: buildHumanoid({
    skin: '#e6b183', hair: '#c8763a', legs: '#4a3a2e', boots: '#2f241c', metal: '#98a1ab', cloth: '#e6b183',
    legH: 0.28, legR: 0.085, legX: 0.1, legZ: 0,
    torsoY: 0.53, torsoH: 0.46, torsoRt: 0.2, torsoRb: 0.235, torsoZ: 0.9,
    shR: 0.1, shX: 0.23, shY: 0.73, armR: 0.062, armX: 0.305, armTopY: 0.47,
    headR: 0.17, headY: 0.96, headZ: 0.01, neckY: 0.79,
  }, [place(cone(0.16, 0.4, 6, '#c8763a'), 0, 0.84, 0.12, Math.PI - 0.15, 0, 0, 1, 1, 0.8), place(box(0.22, 0.05, 0.06, '#c8763a'), 0, 0.95, 0.18), place(ico(0.2, '#98a1ab', 1), 0, 1.0, 0, 0, 0, 0, 1, 0.72, 1)], []),
  orc: buildHumanoid({
    skin: '#7da650', hair: '#2c221a', legs: '#4a3a2c', boots: '#33291f', metal: '#7c848d', cloth: '#7da650',
    legH: 0.44, legR: 0.092, legX: 0.11, legZ: 0,
    torsoY: 0.69, torsoH: 0.48, torsoRt: 0.21, torsoRb: 0.19, torsoZ: 0.86,
    shR: 0.118, shX: 0.235, shY: 0.9, armR: 0.066, armX: 0.31, armTopY: 0.64,
    headR: 0.15, headY: 1.11, headZ: 0.02, neckY: 0.96,
  }, [place(cone(0.024, 0.1, 4, '#f1ead9'), 0.068, 1.06, 0.15, -0.25, 0, 0), place(cone(0.024, 0.1, 4, '#f1ead9'), -0.068, 1.06, 0.15, -0.25, 0, 0), place(cone(0.055, 0.2, 5, '#2c221a'), 0, 1.3, -0.05, -0.2, 0, 0)], []),
};
void humanExtras; void elfExtras; void dwarfExtras; void orcExtras;

// ============================================================
// ANIMALS (facing +Z)
// ============================================================
function buildWolf(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const fur = '#8a919c';
  const dark = '#5e6570';
  p.push(place(cyl(0.15, 0.17, 0.62, 7, fur), 0, 0.52, 0, Math.PI / 2, 0, 0, 1, 1, 0.9));
  p.push(place(ico(0.19, fur, 1), 0, 0.54, 0.18, 0, 0, 0, 1, 0.92, 1.1));
  p.push(place(ico(0.17, dark, 1), 0, 0.5, -0.28, 0, 0, 0, 1, 0.9, 1.1));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(place(cyl(0.045, 0.038, 0.36, 5, fur), sx * 0.1, 0.18, sz * 0.22 + 0.02));
    p.push(place(box(0.09, 0.05, 0.13, dark), sx * 0.1, 0.03, sz * 0.22 + 0.06));
  }
  p.push(place(ico(0.14, fur, 1), 0, 0.66, 0.42, 0, 0, 0, 1, 0.95, 1.05));
  p.push(place(box(0.1, 0.085, 0.17, '#c9c2b4'), 0, 0.62, 0.57));
  p.push(place(box(0.05, 0.04, 0.04, '#1d1a17'), 0, 0.64, 0.66));
  for (const sx of [-1, 1]) {
    p.push(place(cone(0.05, 0.14, 4, dark), sx * 0.085, 0.8, 0.4, 0, 0, sx * -0.2));
    p.push(place(box(0.035, 0.035, 0.02, '#ffd257'), sx * 0.07, 0.69, 0.545));
  }
  p.push(place(cone(0.07, 0.42, 5, fur), 0, 0.5, -0.55, 2.15, 0, 0));
  return merge(p);
}

function buildBear(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const fur = '#6e4c33';
  const dark = '#553823';
  const light = '#a57d58';
  p.push(place(ico(0.42, fur, 1), 0, 0.66, -0.05, 0, 0, 0, 0.95, 0.92, 1.18));
  p.push(place(ico(0.3, fur, 1), 0, 0.86, 0.16, 0, 0, 0, 0.9, 0.8, 0.9));
  p.push(place(ico(0.23, fur, 1), 0, 0.9, 0.48, 0, 0, 0, 0.95, 0.92, 1));
  p.push(place(box(0.17, 0.13, 0.2, light), 0, 0.84, 0.68));
  p.push(place(box(0.08, 0.06, 0.05, '#1f1a15'), 0, 0.87, 0.79));
  for (const sx of [-1, 1]) {
    p.push(place(ico(0.075, fur, 0), sx * 0.17, 1.09, 0.4));
    p.push(place(box(0.035, 0.035, 0.02, '#1a1512'), sx * 0.1, 0.95, 0.68));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(place(cyl(0.105, 0.12, 0.42, 6, fur), sx * 0.24, 0.21, sz * 0.3));
    p.push(place(ico(0.115, dark, 0), sx * 0.24, 0.05, sz * 0.3 + 0.03, 0, 0, 0, 1, 0.55, 1.2));
  }
  p.push(place(ico(0.1, fur, 0), 0, 0.68, -0.52));
  return merge(p);
}

function buildDeer(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const fur = '#b98a5a';
  const dark = '#8a6038';
  const light = '#e3cba4';
  p.push(place(cyl(0.15, 0.17, 0.6, 7, fur), 0, 0.74, -0.02, Math.PI / 2, 0, 0, 1, 1, 0.94));
  p.push(place(ico(0.17, fur, 1), 0, 0.75, 0.24, 0, 0, 0, 1, 0.95, 1.0));
  p.push(place(ico(0.15, light, 1), 0, 0.68, -0.02, 0, 0, 0, 0.85, 0.5, 1.7));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(place(cyl(0.038, 0.03, 0.56, 5, fur), sx * 0.095, 0.28, sz * 0.24));
    p.push(place(box(0.07, 0.06, 0.08, dark), sx * 0.095, 0.03, sz * 0.24 + 0.01));
  }
  p.push(place(cyl(0.065, 0.085, 0.36, 6, fur), 0, 0.98, 0.33, 0.45, 0, 0));
  p.push(place(box(0.13, 0.14, 0.24, fur), 0, 1.16, 0.45));
  p.push(place(box(0.1, 0.09, 0.1, light), 0, 1.11, 0.58));
  p.push(place(box(0.05, 0.04, 0.03, '#1d1a17'), 0, 1.11, 0.635));
  for (const sx of [-1, 1]) {
    p.push(place(box(0.03, 0.03, 0.02, '#161310'), sx * 0.065, 1.2, 0.56));
    p.push(place(cone(0.045, 0.13, 4, dark), sx * 0.1, 1.22, 0.36, 0, 0, sx * -1.1));
    // antlers
    p.push(place(cyl(0.02, 0.026, 0.32, 4, '#e2d2ad'), sx * 0.07, 1.4, 0.38, 0.1, 0, sx * -0.35));
    p.push(place(cyl(0.016, 0.02, 0.2, 4, '#e2d2ad'), sx * 0.13, 1.48, 0.42, 0.2, 0, sx * -0.95));
    p.push(place(cyl(0.014, 0.018, 0.18, 4, '#e2d2ad'), sx * 0.04, 1.54, 0.34, -0.5, 0, sx * 0.4));
  }
  p.push(place(cone(0.05, 0.16, 5, light), 0, 0.82, -0.36, 2.3, 0, 0));
  return merge(p);
}

function buildRabbit(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const fur = '#c7b299';
  const light = '#efe6d6';
  p.push(place(ico(0.16, fur, 1), 0, 0.17, -0.02, 0, 0, 0, 1, 0.92, 1.25));
  p.push(place(ico(0.11, fur, 1), 0, 0.29, 0.14));
  p.push(place(box(0.05, 0.04, 0.03, '#f3a6b8'), 0, 0.28, 0.24));
  for (const sx of [-1, 1]) {
    p.push(place(box(0.035, 0.24, 0.03, fur), sx * 0.045, 0.45, 0.09, -0.15, 0, sx * -0.12));
    p.push(place(box(0.02, 0.18, 0.035, '#f1b6c4'), sx * 0.047, 0.45, 0.1, -0.15, 0, sx * -0.12));
    p.push(place(box(0.028, 0.03, 0.02, '#1c1712'), sx * 0.065, 0.33, 0.21));
    p.push(place(ico(0.07, fur, 0), sx * 0.11, 0.05, 0.02, 0, 0, 0, 0.8, 0.5, 1.7));
  }
  p.push(place(ico(0.06, light, 0), 0, 0.2, -0.2));
  return merge(p);
}

function buildHorse(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const fur = '#8a5a3a';
  const dark = '#4c3121';
  const light = '#c9a27c';
  p.push(place(cyl(0.19, 0.2, 0.8, 8, fur), 0, 0.9, -0.02, Math.PI / 2, 0, 0, 1, 1, 0.9));
  p.push(place(ico(0.22, fur, 1), 0, 0.9, 0.3, 0, 0, 0, 1, 0.95, 1.05));
  p.push(place(ico(0.21, fur, 1), 0, 0.91, -0.33, 0, 0, 0, 1, 0.95, 1.05));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(place(cyl(0.055, 0.045, 0.74, 5, fur), sx * 0.13, 0.37, sz * 0.3 + 0.02));
    p.push(place(cyl(0.05, 0.06, 0.07, 5, dark), sx * 0.13, 0.035, sz * 0.3 + 0.02));
  }
  p.push(place(cyl(0.085, 0.12, 0.42, 6, fur), 0, 1.19, 0.42, 0.5, 0, 0));
  p.push(place(box(0.15, 0.16, 0.32, fur), 0, 1.4, 0.56, 0.25, 0, 0));
  p.push(place(box(0.13, 0.12, 0.12, light), 0, 1.32, 0.72, 0.25, 0, 0));
  p.push(place(box(0.05, 0.04, 0.03, '#17130f'), 0, 1.35, 0.78));
  p.push(place(box(0.06, 0.26, 0.05, dark), 0, 1.32, 0.34, -0.45, 0, 0));
  for (const sx of [-1, 1]) {
    p.push(place(cone(0.04, 0.13, 4, fur), sx * 0.075, 1.56, 0.44));
    p.push(place(box(0.03, 0.03, 0.02, '#14110e'), sx * 0.085, 1.43, 0.66));
  }
  p.push(place(cone(0.075, 0.5, 5, dark), 0, 0.86, -0.62, 2.5, 0, 0));
  return merge(p);
}

function buildSheep(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const wool = '#f1ede2';
  const wool2 = '#e4dfd0';
  const dark = '#3d3a36';
  p.push(place(ico(0.24, wool, 1), 0, 0.46, -0.05, 0, 0, 0, 1, 0.95, 1.2));
  p.push(place(ico(0.2, wool2, 1), 0.08, 0.42, 0.18));
  p.push(place(ico(0.2, wool2, 1), -0.08, 0.44, -0.24));
  p.push(place(ico(0.17, wool, 1), 0, 0.55, 0.1));
  p.push(place(ico(0.1, dark, 1), 0, 0.5, 0.34, 0, 0, 0, 0.95, 1.05, 1.15));
  for (const sx of [-1, 1]) {
    p.push(place(box(0.1, 0.04, 0.06, dark), sx * 0.11, 0.54, 0.3, 0, 0, sx * 0.3));
    p.push(place(box(0.025, 0.025, 0.02, '#f3efe2'), sx * 0.045, 0.52, 0.43));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(place(cyl(0.032, 0.03, 0.28, 5, dark), sx * 0.105, 0.14, sz * 0.16 + 0.02));
  }
  return merge(p);
}

export const ANIMAL_MODELS: Record<AnimalId, THREE.BufferGeometry> = {
  wolf: buildWolf(),
  bear: buildBear(),
  deer: buildDeer(),
  rabbit: buildRabbit(),
  horse: buildHorse(),
  sheep: buildSheep(),
};

// ============================================================
// BUILDINGS (1 unit = 1 tile)
// ============================================================
export interface BuildingModel { base: THREE.BufferGeometry; cloth?: THREE.BufferGeometry; }

function buildHouse(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.72, 0.08, 0.62, '#8d8778'), 0, 0.04, 0));
  b.push(place(box(0.6, 0.42, 0.5, '#d8c5a3'), 0, 0.29, 0));
  // wooden beams
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(box(0.07, 0.44, 0.07, '#6e4f33'), sx * 0.3, 0.3, sz * 0.25));
  b.push(place(box(0.64, 0.06, 0.54, '#6e4f33'), 0, 0.5, 0));
  // door + window
  b.push(place(box(0.15, 0.24, 0.04, '#5a3d25'), 0.05, 0.2, 0.26));
  b.push(place(box(0.11, 0.1, 0.03, '#5c7f96'), -0.18, 0.32, 0.26));
  b.push(place(box(0.03, 0.03, 0.03, '#f6d67a'), -0.14, 0.33, 0.27));
  // chimney
  b.push(place(box(0.1, 0.34, 0.1, '#8a6a5a'), 0.18, 0.62, -0.12));
  // roof (cloth)
  c.push(place(cone(0.56, 0.42, 4, '#ffffff'), 0, 0.74, 0, 0, Math.PI / 4, 0, 1, 1, 0.88));
  return { base: merge(b), cloth: merge(c) };
}

function buildTownhall(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.9, 0.12, 0.9, '#9a9488'), 0, 0.06, 0));
  b.push(place(box(0.68, 0.68, 0.68, '#e2d3b6'), 0, 0.46, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(box(0.09, 0.7, 0.09, '#a89f8d'), sx * 0.34, 0.47, sz * 0.34));
  // door + windows
  b.push(place(box(0.2, 0.32, 0.05, '#6b4426'), 0, 0.28, 0.35));
  b.push(place(box(0.12, 0.18, 0.04, '#7fa6bd'), -0.22, 0.5, 0.35));
  b.push(place(box(0.12, 0.18, 0.04, '#7fa6bd'), 0.22, 0.5, 0.35));
  b.push(place(box(0.04, 0.2, 0.04, '#b9b1a0'), 0, 0.88, 0.3));
  // flag pole (the waving flag itself is rendered by AmbientRenderer)
  b.push(place(box(0.03, 0.34, 0.03, '#c9c1b0'), 0, 1.62, 0));
  // roof (cloth)
  c.push(place(cone(0.62, 0.56, 4, '#ffffff'), 0, 1.12, 0, 0, Math.PI / 4, 0));
  return { base: merge(b), cloth: merge(c) };
}

function buildTemple(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.9, 0.08, 0.8, '#b9b2a2'), 0, 0.04, 0));
  b.push(place(box(0.76, 0.08, 0.66, '#cfc8b7'), 0, 0.12, 0));
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 1]) {
      b.push(place(cyl(0.055, 0.065, 0.5, 7, '#e8e2d4'), sx * 0.28, 0.41, sz * 0.24));
    }
  }
  b.push(place(box(0.66, 0.36, 0.5, '#d9d2c0'), 0, 0.34, 0));
  b.push(place(box(0.66, 0.1, 0.56, '#cfc8b7'), 0, 0.68, 0));
  // gilded altar dome (cloth)
  c.push(place(cone(0.56, 0.36, 4, '#ffffff'), 0, 0.9, 0, 0, Math.PI / 4, 0, 1, 1, 0.85));
  c.push(place(ico(0.09, '#ffe08a', 1), 0, 1.16, 0));
  return { base: merge(b), cloth: merge(c) };
}

function buildTower(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(cyl(0.32, 0.38, 0.14, 8, '#8f8a7e'), 0, 0.07, 0));
  b.push(place(cyl(0.24, 0.29, 0.95, 8, '#a9a49a'), 0, 0.58, 0));
  b.push(place(cyl(0.32, 0.3, 0.12, 8, '#8f8a7e'), 0, 1.08, 0));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    b.push(place(box(0.09, 0.1, 0.09, '#8f8a7e'), Math.cos(a) * 0.28, 1.17, Math.sin(a) * 0.28));
  }
  b.push(place(box(0.08, 0.16, 0.04, '#3b3f4a'), 0, 0.82, 0.26));
  b.push(place(box(0.07, 0.12, 0.04, '#3b3f4a'), 0.15, 0.5, 0.24, 0, 0.5, 0));
  // banner pole (waving banner rendered by AmbientRenderer)
  b.push(place(cyl(0.016, 0.016, 0.42, 5, '#c9c1b0'), 0, 1.5, 0));
  // conical roof (cloth)
  c.push(place(cone(0.36, 0.48, 8, '#ffffff'), 0, 1.46, 0));
  return { base: merge(b), cloth: merge(c) };
}

function buildBarracks(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.86, 0.08, 0.66, '#7d7566'), 0, 0.04, 0));
  b.push(place(box(0.76, 0.42, 0.56, '#7a5a3e'), 0, 0.29, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(box(0.08, 0.48, 0.08, '#5a4029'), sx * 0.36, 0.32, sz * 0.27));
  b.push(place(box(0.2, 0.26, 0.05, '#3f2c1c'), -0.1, 0.21, 0.29));
  // weapon rack
  b.push(place(box(0.05, 0.3, 0.05, '#5a4029'), 0.26, 0.25, 0.32));
  b.push(place(cyl(0.015, 0.015, 0.42, 4, '#c9d1d9'), 0.3, 0.3, 0.35, 0, 0, -0.15));
  // roof (cloth)
  c.push(place(cone(0.62, 0.34, 4, '#ffffff'), 0, 0.65, 0, 0, Math.PI / 4, 0, 1, 1, 0.8));
  return { base: merge(b), cloth: merge(c) };
}

function buildFarm(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  b.push(place(box(0.88, 0.07, 0.82, '#6b4d33'), 0, 0.035, 0));
  const crop = '#c9a83e';
  const crop2 = '#7fae4f';
  for (let k = 0; k < 4; k++) {
    const z = -0.28 + k * 0.19;
    b.push(place(box(0.72, 0.1, 0.08, k % 2 === 0 ? crop : crop2), 0, 0.12, z));
    for (let j = 0; j < 4; j++) {
      b.push(place(cone(0.05, 0.14, 4, k % 2 === 0 ? '#e8c554' : '#96c45f'), -0.27 + j * 0.18, 0.2, z));
    }
  }
  // scarecrow
  b.push(place(cyl(0.02, 0.02, 0.46, 4, '#6b4a2f'), 0.36, 0.26, -0.34));
  b.push(place(box(0.26, 0.04, 0.04, '#6b4a2f'), 0.36, 0.38, -0.34));
  b.push(place(box(0.07, 0.07, 0.07, '#e0c58a'), 0.36, 0.5, -0.34));
  b.push(place(cone(0.09, 0.1, 4, '#a0522d'), 0.36, 0.58, -0.34));
  return { base: merge(b) };
}

function buildMine(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  b.push(place(dode(0.36, '#7f7a72'), 0, 0.18, -0.08, 0.3, 0.5, 0, 1.1, 0.62, 1.0));
  b.push(place(dode(0.22, '#6e6a63'), 0.22, 0.14, 0.12, 0.5, 0.2, 0.3, 1, 0.7, 1));
  b.push(place(dode(0.18, '#8d887f'), -0.24, 0.12, 0.14, 0.2, 0.8, 0.1, 1, 0.7, 1));
  // entrance frame
  b.push(place(box(0.07, 0.34, 0.07, '#5a4029'), -0.12, 0.19, 0.3));
  b.push(place(box(0.07, 0.34, 0.07, '#5a4029'), 0.12, 0.19, 0.3));
  b.push(place(box(0.36, 0.07, 0.08, '#6b4a2f'), 0, 0.37, 0.3));
  b.push(place(box(0.2, 0.28, 0.05, '#221c17'), 0, 0.14, 0.31));
  // ore cart
  b.push(place(box(0.16, 0.1, 0.12, '#5c5650'), 0.26, 0.12, 0.3));
  b.push(place(box(0.07, 0.05, 0.07, '#f5c04a'), 0.26, 0.19, 0.3));
  return { base: merge(b) };
}

function buildDock(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.9, 0.07, 0.72, '#8a6a45'), 0, 0.1, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(cyl(0.05, 0.06, 0.5, 5, '#6b4f33'), sx * 0.38, 0.1, sz * 0.3));
  b.push(place(box(0.86, 0.04, 0.06, '#6b4f33'), 0, 0.13, 0.3));
  b.push(place(box(0.86, 0.04, 0.06, '#6b4f33'), 0, 0.13, -0.3));
  // crane post + hook
  b.push(place(cyl(0.04, 0.05, 0.72, 5, '#6b4f33'), -0.3, 0.46, 0.1));
  b.push(place(box(0.42, 0.05, 0.05, '#6b4f33'), -0.14, 0.8, 0.1));
  b.push(place(cyl(0.012, 0.012, 0.3, 4, '#3d342b'), 0.04, 0.66, 0.1));
  b.push(place(box(0.12, 0.12, 0.12, '#9a7a4f'), 0.04, 0.48, 0.1));
  // small cabin roof (cloth)
  c.push(place(cone(0.34, 0.26, 4, '#ffffff'), 0.24, 0.5, -0.12, 0, Math.PI / 4, 0, 1, 1, 0.85));
  b.push(place(box(0.34, 0.34, 0.3, '#c9b591'), 0.24, 0.3, -0.12));
  return { base: merge(b), cloth: merge(c) };
}

function buildWarehouse(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.86, 0.08, 0.72, '#8d8778'), 0, 0.04, 0));
  b.push(place(box(0.78, 0.42, 0.62, '#b89b72'), 0, 0.29, 0));
  for (let k = 0; k < 3; k++) b.push(place(box(0.8, 0.03, 0.64, '#8a6e4a'), 0, 0.14 + k * 0.13, 0));
  b.push(place(box(0.3, 0.3, 0.04, '#5a3d25'), 0, 0.23, 0.33));
  b.push(place(box(0.03, 0.3, 0.05, '#3f2c1c'), 0, 0.23, 0.34));
  // crates by the gate
  b.push(place(box(0.14, 0.14, 0.14, '#c9a05c'), -0.42, 0.11, 0.36));
  b.push(place(box(0.12, 0.12, 0.12, '#a87f4a'), -0.42, 0.24, 0.36, 0, 0.3, 0));
  b.push(place(box(0.16, 0.12, 0.14, '#b08a50'), 0.4, 0.1, 0.36));
  c.push(place(cone(0.66, 0.36, 4, '#ffffff'), 0, 0.68, 0, 0, Math.PI / 4, 0, 1.05, 1, 0.9));
  return { base: merge(b), cloth: merge(c) };
}

function buildSawmill(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.86, 0.07, 0.74, '#6b5a44'), 0, 0.035, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(box(0.07, 0.42, 0.07, '#6e4f33'), sx * 0.34, 0.25, sz * 0.28));
  b.push(place(box(0.76, 0.05, 0.06, '#5a4029'), 0, 0.46, 0.28));
  b.push(place(box(0.76, 0.05, 0.06, '#5a4029'), 0, 0.46, -0.28));
  // saw bench + blade
  b.push(place(box(0.36, 0.05, 0.2, '#c9a26a'), 0.04, 0.24, 0.05));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(box(0.04, 0.22, 0.04, '#5a4029'), 0.04 + sx * 0.15, 0.11, 0.05 + sz * 0.07));
  b.push(place(cyl(0.11, 0.11, 0.02, 10, '#c9d1d9'), 0.04, 0.32, 0.05, Math.PI / 2, 0, 0));
  // log pile
  for (let k = 0; k < 3; k++) {
    b.push(place(cyl(0.06, 0.06, 0.36, 6, '#8a5f3a'), -0.24, 0.09 + (k === 2 ? 0.1 : 0), -0.28 + (k % 2) * 0.11, 0, 0, Math.PI / 2));
  }
  // stacked planks
  for (let k = 0; k < 3; k++) b.push(place(box(0.3, 0.04, 0.09, '#d9b47c'), 0.26, 0.08 + k * 0.05, -0.28, 0, 0.12 * k, 0));
  c.push(place(cone(0.58, 0.3, 4, '#ffffff'), 0, 0.66, 0, 0, Math.PI / 4, 0, 1.05, 1, 0.86));
  return { base: merge(b), cloth: merge(c) };
}

function buildWorkshop(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.84, 0.08, 0.7, '#8d8778'), 0, 0.04, 0));
  b.push(place(box(0.64, 0.38, 0.54, '#c9b591'), 0, 0.27, -0.04));
  b.push(place(box(0.07, 0.4, 0.07, '#6e4f33'), -0.3, 0.28, 0.24));
  b.push(place(box(0.07, 0.4, 0.07, '#6e4f33'), 0.3, 0.28, 0.24));
  b.push(place(box(0.16, 0.2, 0.04, '#5a3d25'), -0.16, 0.19, 0.25));
  b.push(place(box(0.14, 0.11, 0.03, '#7fa6bd'), 0.14, 0.3, 0.25));
  // anvil
  b.push(place(box(0.1, 0.14, 0.1, '#3d424a'), 0.32, 0.11, 0.34));
  b.push(place(box(0.22, 0.07, 0.1, '#4a4f58'), 0.32, 0.22, 0.34));
  b.push(place(box(0.07, 0.07, 0.11, '#4a4f58'), 0.43, 0.23, 0.34));
  // tool rack
  b.push(place(box(0.05, 0.34, 0.05, '#5a4029'), -0.36, 0.2, 0.32));
  b.push(place(box(0.24, 0.04, 0.04, '#5a4029'), -0.28, 0.36, 0.32));
  b.push(place(cyl(0.015, 0.015, 0.22, 4, '#c9d1d9'), -0.3, 0.28, 0.33, 0, 0, 0.12));
  b.push(place(cyl(0.015, 0.015, 0.2, 4, '#c9d1d9'), -0.22, 0.29, 0.33, 0, 0, -0.1));
  c.push(place(cone(0.6, 0.34, 4, '#ffffff'), 0, 0.64, -0.02, 0, Math.PI / 4, 0, 1.05, 1, 0.9));
  return { base: merge(b), cloth: merge(c) };
}

function buildForge(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.86, 0.09, 0.74, '#6f6a63'), 0, 0.045, 0));
  // stone furnace
  b.push(place(box(0.46, 0.5, 0.42, '#7f7a72'), -0.08, 0.33, -0.04));
  b.push(place(box(0.5, 0.08, 0.46, '#8f8a82'), -0.08, 0.6, -0.04));
  // glowing fire mouth
  b.push(place(box(0.22, 0.18, 0.04, '#ff7a2a'), -0.08, 0.3, 0.19));
  b.push(place(box(0.12, 0.1, 0.05, '#ffd36a'), -0.08, 0.28, 0.2));
  // chimney
  b.push(place(box(0.2, 0.62, 0.2, '#6e6a63'), -0.08, 0.94, -0.14));
  b.push(place(box(0.26, 0.07, 0.26, '#5c5852'), -0.08, 1.26, -0.14));
  // anvil
  b.push(place(box(0.1, 0.14, 0.1, '#3d424a'), 0.3, 0.16, 0.24));
  b.push(place(box(0.22, 0.07, 0.1, '#4a4f58'), 0.3, 0.26, 0.24));
  b.push(place(box(0.07, 0.07, 0.11, '#4a4f58'), 0.41, 0.27, 0.24));
  // coal pile
  b.push(place(dode(0.12, '#26262a'), 0.3, 0.14, -0.24, 0.4, 0.2, 0, 1, 0.7, 1));
  c.push(place(cone(0.42, 0.2, 4, '#ffffff'), -0.08, 0.68, -0.04, 0, Math.PI / 4, 0, 1, 1, 0.85));
  return { base: merge(b), cloth: merge(c) };
}

function buildMarket(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.88, 0.07, 0.78, '#9a8f7a'), 0, 0.035, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.push(place(box(0.06, 0.42, 0.06, '#6b4a2f'), sx * 0.32, 0.24, sz * 0.26));
  b.push(place(box(0.66, 0.18, 0.14, '#a87f4a'), 0, 0.16, 0.24));
  b.push(place(box(0.66, 0.14, 0.14, '#8a6a3e'), 0, 0.14, -0.24));
  // goods on the counter
  b.push(place(ico(0.06, '#d94a3a', 0), -0.22, 0.3, 0.24));
  b.push(place(ico(0.06, '#e8c554', 0), -0.06, 0.3, 0.24));
  b.push(place(ico(0.06, '#5fae4f', 0), 0.1, 0.3, 0.24));
  b.push(place(box(0.12, 0.08, 0.1, '#c9a05c'), 0.26, 0.29, 0.24));
  b.push(place(box(0.14, 0.12, 0.12, '#c9a05c'), -0.24, 0.27, -0.24));
  b.push(place(box(0.1, 0.1, 0.1, '#b8904f'), -0.05, 0.26, -0.24));
  // banner pole (waving flag rendered by AmbientRenderer)
  b.push(place(box(0.02, 0.3, 0.02, '#c9c1b0'), 0.34, 0.62, 0.3));
  // canopies (cloth)
  c.push(place(box(0.78, 0.04, 0.42, '#ffffff'), 0, 0.52, 0.12, 0.18, 0, 0));
  c.push(place(box(0.78, 0.04, 0.42, '#ffffff'), 0, 0.52, -0.14, -0.18, 0, 0));
  return { base: merge(b), cloth: merge(c) };
}

function buildRoad(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  b.push(place(box(0.62, 0.06, 0.58, '#9a917f'), 0, 0.03, 0));
  b.push(place(box(0.44, 0.07, 0.4, '#8a8170'), 0, 0.032, 0, 0, 0.06, 0));
  return { base: merge(b) };
}

function buildMill(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(cyl(0.42, 0.48, 0.1, 10, '#8b8578'), 0, 0.05, 0));
  b.push(place(cyl(0.26, 0.34, 0.86, 9, '#b3ab9c'), 0, 0.52, 0, 0, 0, 0, 1, 1, 1));
  b.push(place(cyl(0.3, 0.3, 0.08, 9, '#8f897c'), 0, 0.96, 0));
  b.push(place(box(0.16, 0.26, 0.05, '#5a3d25'), 0, 0.22, 0.33));
  b.push(place(box(0.1, 0.12, 0.04, '#7fa6bd'), 0, 0.62, 0.29));
  // windmill hub + blades (cloth tinted by settlement color)
  b.push(place(cyl(0.06, 0.06, 0.14, 6, '#6e4f33'), 0, 1.08, 0.26, Math.PI / 2, 0, 0));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    c.push(place(box(0.08, 0.78, 0.03, '#ffffff'), Math.sin(a) * 0.36, 1.08 + Math.cos(a) * 0.36, 0.32, 0, 0, -a));
    c.push(place(box(0.12, 0.5, 0.02, '#f1e6cf'), Math.sin(a) * 0.5, 1.08 + Math.cos(a) * 0.5, 0.35, 0, 0, -a));
  }
  c.push(place(cone(0.34, 0.34, 8, '#ffffff'), 0, 1.18, 0));
  // flour sacks by the door
  b.push(place(ico(0.1, '#e6dbc2', 0), 0.3, 0.13, 0.3, 0, 0, 0, 1, 0.9, 1));
  b.push(place(ico(0.08, '#d9cdb2', 0), 0.4, 0.11, 0.2));
  return { base: merge(b), cloth: merge(c) };
}

function buildBakery(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.86, 0.08, 0.72, '#8d8778'), 0, 0.04, 0));
  b.push(place(box(0.58, 0.4, 0.5, '#d9c49e'), 0, 0.28, -0.02));
  // stone oven with glowing mouth
  b.push(place(ico(0.3, '#9a9387', 1), 0.0, 0.5, 0.14, 0, 0, 0, 1, 0.85, 0.8));
  b.push(place(box(0.2, 0.16, 0.05, '#ff9a3a'), 0.0, 0.46, 0.36));
  b.push(place(box(0.1, 0.09, 0.06, '#ffd36a'), 0.0, 0.45, 0.37));
  // chimney
  b.push(place(box(0.13, 0.5, 0.13, '#8a6a5a'), -0.2, 0.82, -0.12));
  // bread display
  b.push(place(box(0.3, 0.05, 0.16, '#9a7a4f'), 0.28, 0.26, 0.3));
  for (let k = 0; k < 3; k++) b.push(place(ico(0.055, '#d99a4e', 0), 0.2 + k * 0.08, 0.31, 0.3, 0, 0, 0, 1.2, 0.8, 0.8));
  b.push(place(box(0.16, 0.24, 0.05, '#6b4426'), -0.2, 0.2, 0.24));
  c.push(place(cone(0.52, 0.34, 4, '#ffffff'), -0.02, 0.66, 0, 0, Math.PI / 4, 0, 1.05, 1, 0.9));
  return { base: merge(b), cloth: merge(c) };
}

function buildSmelter(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.9, 0.09, 0.76, '#6a6560'), 0, 0.045, 0));
  // massive furnace body
  b.push(place(box(0.56, 0.68, 0.52, '#77726b'), -0.06, 0.42, -0.04));
  b.push(place(box(0.6, 0.1, 0.56, '#86817a'), -0.06, 0.78, -0.04));
  // two glowing fire mouths
  b.push(place(box(0.22, 0.2, 0.04, '#ff6a22'), -0.06, 0.4, 0.23));
  b.push(place(box(0.12, 0.12, 0.05, '#ffd36a'), -0.06, 0.38, 0.24));
  // twin chimneys
  b.push(place(box(0.16, 0.72, 0.16, '#6e6a63'), -0.2, 1.12, -0.14));
  b.push(place(box(0.2, 0.06, 0.2, '#57534e'), -0.2, 1.5, -0.14));
  b.push(place(box(0.13, 0.5, 0.13, '#6e6a63'), 0.08, 1.02, -0.14));
  // molten metal channel + ingots
  b.push(place(box(0.08, 0.04, 0.22, '#ffb347'), -0.06, 0.14, 0.3));
  for (let k = 0; k < 3; k++) b.push(place(box(0.1, 0.045, 0.06, '#b8c2cc'), 0.24 + (k % 2) * 0.1, 0.11 + k * 0.04, 0.24 + (k % 2) * 0.06));
  // ore pile
  b.push(place(dode(0.13, '#6d5548'), 0.3, 0.14, -0.24, 0.4, 0.2, 0, 1, 0.7, 1));
  b.push(place(dode(0.09, '#b36b3e'), 0.38, 0.1, -0.12));
  c.push(place(cone(0.4, 0.2, 4, '#ffffff'), -0.06, 0.86, -0.04, 0, Math.PI / 4, 0, 1, 1, 0.85));
  return { base: merge(b), cloth: merge(c) };
}

function buildWall(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  // plinth + curtain wall running along local X, 1.4 tiles wide so ring segments meet
  b.push(place(box(1.44, 0.14, 0.38, '#757066'), 0, 0.07, 0));
  b.push(place(box(1.4, 0.46, 0.26, '#9a958a'), 0, 0.32, 0));
  // masonry courses
  for (let k = 0; k < 5; k++) {
    const x = -0.56 + k * 0.28;
    b.push(place(box(0.2, 0.11, 0.02, k % 2 === 0 ? '#857f74' : '#aba69b'), x, 0.24, 0.14));
    b.push(place(box(0.18, 0.1, 0.02, k % 2 === 0 ? '#aba69b' : '#857f74'), -x, 0.43, -0.14));
  }
  // walkway + battlements
  b.push(place(box(1.44, 0.08, 0.36, '#aaa59a'), 0, 0.59, 0));
  for (let k = 0; k < 6; k++) {
    const x = -0.6 + k * 0.24;
    b.push(place(box(0.15, 0.13, 0.3, '#8f8a7e'), x, 0.69, 0));
  }
  // arrow slit
  b.push(place(box(0.05, 0.2, 0.03, '#3b3f4a'), 0.1, 0.36, 0.135));
  return { base: merge(b) };
}

function buildGate(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  // flanking gate towers
  for (const s of [-1, 1]) {
    b.push(place(box(0.44, 0.98, 0.52, '#9a958a'), s * 0.5, 0.49, 0));
    b.push(place(box(0.48, 0.08, 0.56, '#aaa59a'), s * 0.5, 0.98, 0));
    for (let k = 0; k < 2; k++) {
      b.push(place(box(0.13, 0.13, 0.14, '#8f8a7e'), s * 0.5 + (k === 0 ? -0.15 : 0.15), 1.08, 0.19));
      b.push(place(box(0.13, 0.13, 0.14, '#8f8a7e'), s * 0.5 + (k === 0 ? -0.15 : 0.15), 1.08, -0.19));
    }
    b.push(place(box(0.07, 0.15, 0.03, '#3b3f4a'), s * 0.5, 0.72, 0.265));
    // banner poles on the towers
    b.push(place(cyl(0.016, 0.016, 0.4, 5, '#c9c1b0'), s * 0.5, 1.3, 0));
  }
  // arch over the passage + wooden doors
  b.push(place(box(0.62, 0.3, 0.38, '#8f8a7e'), 0, 0.88, 0));
  b.push(place(box(0.66, 0.08, 0.42, '#7c776d'), 0, 1.05, 0));
  b.push(place(box(0.02, 0.5, 0.3, '#5a3d25'), 0, 0.28, 0));
  for (const s of [-1, 1]) {
    b.push(place(box(0.25, 0.56, 0.07, '#6b4a2f'), s * 0.14, 0.29, 0.1));
    b.push(place(box(0.24, 0.05, 0.03, '#3d3a36'), s * 0.14, 0.38, 0.14));
    b.push(place(box(0.24, 0.05, 0.03, '#3d3a36'), s * 0.14, 0.2, 0.14));
    // torches on the front of the towers
    b.push(place(box(0.06, 0.08, 0.06, '#ffb347'), s * 0.34, 0.5, 0.29));
  }
  return { base: merge(b) };
}

function buildFortress(): BuildingModel {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(1.3, 0.12, 1.3, '#757066'), 0, 0.06, 0));
  // keep
  b.push(place(box(0.86, 1.0, 0.86, '#a39d92'), 0, 0.62, 0));
  b.push(place(box(0.92, 0.1, 0.92, '#b0aa9f'), 0, 1.14, 0));
  // corner towers with merlons
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.push(place(cyl(0.19, 0.23, 1.2, 8, '#918c81'), sx * 0.46, 0.66, sz * 0.46));
    b.push(place(cyl(0.23, 0.21, 0.09, 8, '#a7a297'), sx * 0.46, 1.28, sz * 0.46));
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      b.push(place(box(0.1, 0.11, 0.1, '#8a857a'), sx * 0.46 + Math.cos(a) * 0.17, 1.36, sz * 0.46 + Math.sin(a) * 0.17));
    }
  }
  // keep battlements
  for (let k = 0; k < 4; k++) {
    const t = -0.3 + k * 0.2;
    b.push(place(box(0.12, 0.13, 0.12, '#969186'), t, 1.25, 0.42));
    b.push(place(box(0.12, 0.13, 0.12, '#969186'), t, 1.25, -0.42));
    b.push(place(box(0.12, 0.13, 0.12, '#969186'), 0.42, 1.25, t));
    b.push(place(box(0.12, 0.13, 0.12, '#969186'), -0.42, 1.25, t));
  }
  // gatehouse
  b.push(place(box(0.36, 0.44, 0.1, '#7c776d'), 0, 0.34, 0.44));
  b.push(place(box(0.22, 0.3, 0.05, '#3a2a1c'), 0, 0.26, 0.48));
  b.push(place(box(0.05, 0.3, 0.04, '#5a3d25'), 0, 0.26, 0.5));
  // windows
  for (const s of [-1, 1]) {
    b.push(place(box(0.09, 0.15, 0.03, '#3b3f4a'), s * 0.24, 0.82, 0.44));
    b.push(place(box(0.09, 0.15, 0.03, '#3b3f4a'), s * 0.24, 0.5, 0.44));
  }
  // warming fire by the gate
  b.push(place(box(0.08, 0.1, 0.06, '#ffb347'), 0.52, 0.45, 0.52));
  // banner poles on the front towers
  for (const s of [-1, 1]) b.push(place(cyl(0.017, 0.017, 0.46, 5, '#c9c1b0'), s * 0.46, 1.62, 0.46));
  // chimney at the back + keep roof (cloth)
  b.push(place(box(0.18, 0.42, 0.18, '#6e6a63'), 0.24, 1.4, -0.24));
  b.push(place(box(0.22, 0.05, 0.22, '#57534e'), 0.24, 1.63, -0.24));
  c.push(place(cone(0.4, 0.34, 4, '#ffffff'), 0, 1.36, 0, 0, Math.PI / 4, 0));
  return { base: merge(b), cloth: merge(c) };
}

export const BUILDING_MODELS: Record<BuildingType, BuildingModel> = {
  townhall: buildTownhall(),
  house: buildHouse(),
  temple: buildTemple(),
  tower: buildTower(),
  barracks: buildBarracks(),
  farm: buildFarm(),
  mine: buildMine(),
  dock: buildDock(),
  warehouse: buildWarehouse(),
  sawmill: buildSawmill(),
  workshop: buildWorkshop(),
  forge: buildForge(),
  market: buildMarket(),
  road: buildRoad(),
  mill: buildMill(),
  bakery: buildBakery(),
  smelter: buildSmelter(),
  wall: buildWall(),
  gate: buildGate(),
  fortress: buildFortress(),
};

// ============================================================
// RESIDENT ACCESSORIES: hats, tools, anchors
// ============================================================
export interface RaceAnchor {
  headY: number;
  headR: number;
  headZ: number;
  armX: number;
  handY: number;
  toolScale: number;
}

export const RACE_ANCHOR: Record<RaceId, RaceAnchor> = {
  human: { headY: 1.09, headR: 0.155, headZ: 0, armX: 0.265, handY: 0.32, toolScale: 1 },
  elf: { headY: 1.19, headR: 0.15, headZ: 0, armX: 0.24, handY: 0.39, toolScale: 1.02 },
  dwarf: { headY: 0.96, headR: 0.17, headZ: 0.01, armX: 0.305, handY: 0.17, toolScale: 0.86 },
  orc: { headY: 1.11, headR: 0.15, headZ: 0.02, armX: 0.31, handY: 0.34, toolScale: 1.08 },
};

/** hats are modelled around a head-sized origin; instance matrix positions them on the race head */
export const HAT_MODELS: Record<number, THREE.BufferGeometry> = {
  1: (() => {
    // straw hat
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.31, 0.33, 0.035, 10, '#e3c064'), 0, 0.06, 0));
    p.push(place(cone(0.17, 0.17, 9, '#d8b455'), 0, 0.16, 0));
    p.push(place(cyl(0.175, 0.175, 0.035, 9, '#8a5f35'), 0, 0.085, 0));
    return merge(p);
  })(),
  2: (() => {
    // cloth cap / hood
    const p: THREE.BufferGeometry[] = [];
    p.push(place(ico(0.2, '#b98a5a', 1), 0, 0.07, -0.02, 0, 0, 0, 1, 0.85, 1.02));
    p.push(place(cyl(0.215, 0.215, 0.045, 9, '#8a6a45'), 0, 0.02, -0.01, 0.1, 0, 0));
    return merge(p);
  })(),
  3: (() => {
    // miner / worker helmet with lamp
    const p: THREE.BufferGeometry[] = [];
    p.push(place(ico(0.205, '#9aa2ad', 1), 0, 0.08, 0, 0, 0, 0, 1, 0.82, 1.02));
    p.push(place(cyl(0.225, 0.235, 0.045, 10, '#7d8590'), 0, 0.02, 0));
    p.push(place(box(0.075, 0.07, 0.05, '#3d424a'), 0, 0.1, 0.19));
    p.push(place(box(0.05, 0.045, 0.03, '#ffe08a'), 0, 0.1, 0.215));
    return merge(p);
  })(),
};

export type ToolKind = 'axe' | 'pick' | 'hammer' | 'hoe' | 'sword' | 'rod';

/** tools are modelled around the right-hand grip origin */
export const TOOL_MODELS: Record<ToolKind, THREE.BufferGeometry> = {
  axe: (() => {
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.02, 0.024, 0.44, 5, '#6b4a2f'), 0, 0.12, 0));
    p.push(place(box(0.04, 0.13, 0.16, '#c8ced6'), 0, 0.33, 0.05));
    p.push(place(box(0.045, 0.14, 0.03, '#e6ebf0'), 0, 0.33, 0.135));
    return merge(p);
  })(),
  pick: (() => {
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.02, 0.024, 0.46, 5, '#6b4a2f'), 0, 0.13, 0));
    p.push(place(box(0.05, 0.06, 0.36, '#9aa2ad'), 0, 0.35, 0));
    p.push(place(cone(0.03, 0.12, 4, '#c8ced6'), 0, 0.35, 0.22, Math.PI / 2, 0, 0));
    p.push(place(cone(0.03, 0.12, 4, '#c8ced6'), 0, 0.35, -0.22, -Math.PI / 2, 0, 0));
    return merge(p);
  })(),
  hammer: (() => {
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.02, 0.024, 0.4, 5, '#6b4a2f'), 0, 0.11, 0));
    p.push(place(box(0.09, 0.09, 0.17, '#8a9099'), 0, 0.32, 0.02));
    p.push(place(box(0.095, 0.095, 0.03, '#c8ced6'), 0, 0.32, 0.105));
    return merge(p);
  })(),
  hoe: (() => {
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.018, 0.022, 0.46, 5, '#6b4a2f'), 0, 0.13, 0));
    p.push(place(box(0.13, 0.035, 0.12, '#9aa2ad'), 0, 0.34, 0.055, 0.45, 0, 0));
    return merge(p);
  })(),
  sword: (() => {
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.018, 0.02, 0.14, 5, '#4a3423'), 0, 0.02, 0));
    p.push(place(box(0.14, 0.03, 0.045, '#c9a24a'), 0, 0.1, 0));
    p.push(place(box(0.04, 0.4, 0.02, '#d7dde3'), 0, 0.31, 0));
    p.push(place(cone(0.028, 0.07, 4, '#eef3f7'), 0, 0.545, 0));
    return merge(p);
  })(),
  rod: (() => {
    const p: THREE.BufferGeometry[] = [];
    p.push(place(cyl(0.014, 0.02, 0.52, 5, '#7a5a35'), 0, 0.16, 0.14, 0.9, 0, 0));
    p.push(place(cyl(0.008, 0.01, 0.5, 4, '#8a6a45'), 0, 0.4, 0.33, 1.1, 0, 0));
    p.push(place(box(0.02, 0.32, 0.02, '#e8e8e8'), 0, 0.36, 0.62, 0, 0, 0));
    return merge(p);
  })(),
};

// ============================================================
// SHIPS (facing +Z)
// ============================================================
export const SHIP_MODEL: BuildingModel = (() => {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  // hull
  b.push(place(box(0.42, 0.18, 0.9, '#7a5433'), 0, 0.12, 0));
  b.push(place(cone(0.3, 0.42, 4, '#6b4a2f'), 0, 0.12, 0.56, Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.6));
  b.push(place(cone(0.3, 0.34, 4, '#6b4a2f'), 0, 0.12, -0.56, -Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.6));
  b.push(place(box(0.48, 0.06, 0.86, '#8a623c'), 0, 0.22, 0));
  // deck structures
  b.push(place(box(0.22, 0.14, 0.24, '#a07a4c'), 0, 0.3, -0.3));
  b.push(place(box(0.14, 0.08, 0.14, '#5a3d25'), 0, 0.28, 0.32));
  // mast
  b.push(place(cyl(0.03, 0.04, 0.95, 6, '#5a4029'), 0, 0.68, 0.05));
  // oars
  for (const s of [-1, 1]) {
    b.push(place(cyl(0.014, 0.016, 0.42, 4, '#6b4a2f'), s * 0.32, 0.14, -0.05, 0, 0, s * 1.15));
  }
  // sail + pennant (cloth tinted by civ color)
  c.push(place(box(0.5, 0.46, 0.03, '#ffffff'), 0, 0.78, 0.06));
  c.push(place(box(0.56, 0.045, 0.045, '#e8dcc0'), 0, 1.02, 0.06));
  c.push(place(box(0.2, 0.1, 0.02, '#ffffff'), 0.11, 1.18, 0.05));
  // small jib sail
  c.push(place(box(0.22, 0.26, 0.025, '#f1e6cf'), 0, 0.62, 0.32));
  return { base: merge(b), cloth: merge(c) };
})();

/** small open fishing boat with a single square sail and a net heap */
const FISH_SHIP_MODEL: BuildingModel = (() => {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.32, 0.14, 0.62, '#7a5433'), 0, 0.1, 0));
  b.push(place(cone(0.24, 0.3, 4, '#6b4a2f'), 0, 0.1, 0.4, Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.6));
  b.push(place(cone(0.24, 0.22, 4, '#6b4a2f'), 0, 0.1, -0.4, -Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.6));
  b.push(place(box(0.36, 0.05, 0.58, '#8a623c'), 0, 0.18, 0));
  b.push(place(cyl(0.026, 0.034, 0.72, 6, '#5a4029'), 0, 0.54, 0.02));
  // net heap + basket of catch
  b.push(place(ico(0.09, '#b9a36a', 0), 0.06, 0.24, -0.18, 0, 0, 0, 1.2, 0.6, 1.0));
  b.push(place(cyl(0.07, 0.06, 0.08, 6, '#9a7a4f'), -0.08, 0.24, 0.16));
  // oars
  for (const s of [-1, 1]) b.push(place(cyl(0.012, 0.014, 0.36, 4, '#6b4a2f'), s * 0.24, 0.12, -0.02, 0, 0, s * 1.15));
  // single small sail (cloth tinted by civ color)
  c.push(place(box(0.34, 0.3, 0.03, '#ffffff'), 0, 0.66, 0.04));
  c.push(place(box(0.4, 0.04, 0.04, '#e8dcc0'), 0, 0.84, 0.04));
  return { base: merge(b), cloth: merge(c) };
})();

/** sleek long-range scout with a tall sail and pennant */
const EXPLORE_SHIP_MODEL: BuildingModel = (() => {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.36, 0.16, 0.98, '#6f4c30'), 0, 0.11, 0));
  b.push(place(cone(0.26, 0.5, 4, '#5c3f28'), 0, 0.12, 0.62, Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.55));
  b.push(place(cone(0.26, 0.36, 4, '#5c3f28'), 0, 0.12, -0.58, -Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.55));
  b.push(place(box(0.42, 0.06, 0.94, '#8a623c'), 0, 0.2, 0));
  // raised stern castle + prow ornament
  b.push(place(box(0.28, 0.16, 0.24, '#a07a4c'), 0, 0.3, -0.34));
  b.push(place(box(0.06, 0.14, 0.06, '#c9b070'), 0, 0.3, 0.56));
  // tall mast
  b.push(place(cyl(0.028, 0.038, 1.22, 6, '#5a4029'), 0, 0.82, 0.04));
  // oars
  for (const s of [-1, 1]) b.push(place(cyl(0.012, 0.014, 0.4, 4, '#6b4a2f'), s * 0.28, 0.13, -0.06, 0, 0, s * 1.15));
  // tall sail + yard + triangular jib + pennant (cloth)
  c.push(place(box(0.46, 0.62, 0.03, '#ffffff'), 0, 0.94, 0.05));
  c.push(place(box(0.54, 0.045, 0.045, '#e8dcc0'), 0, 1.26, 0.05));
  c.push(place(box(0.26, 0.34, 0.025, '#f1e6cf'), 0, 0.58, 0.4));
  c.push(place(box(0.24, 0.09, 0.02, '#ffffff'), 0.13, 1.46, 0.04));
  return { base: merge(b), cloth: merge(c) };
})();

/** broad colonization transport: big hull, deck cabin and crates of supplies */
const TRANSPORT_SHIP_MODEL: BuildingModel = (() => {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  b.push(place(box(0.58, 0.22, 1.0, '#7a5433'), 0, 0.14, 0));
  b.push(place(cone(0.38, 0.46, 4, '#6b4a2f'), 0, 0.14, 0.6, Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.62));
  b.push(place(cone(0.38, 0.34, 4, '#6b4a2f'), 0, 0.14, -0.62, -Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.62));
  b.push(place(box(0.62, 0.07, 0.96, '#8a623c'), 0, 0.27, 0));
  // cabins fore and aft + supply crates
  b.push(place(box(0.34, 0.22, 0.3, '#a07a4c'), 0, 0.41, -0.32));
  b.push(place(box(0.26, 0.16, 0.22, '#9a7448'), 0, 0.38, 0.26));
  b.push(place(box(0.13, 0.1, 0.13, '#5a3d25'), 0.16, 0.35, 0.04));
  b.push(place(box(0.12, 0.1, 0.12, '#6b4a2f'), -0.17, 0.35, 0.02));
  b.push(place(cyl(0.032, 0.044, 1.0, 6, '#5a4029'), 0, 0.74, 0.02));
  // oars, two banks
  for (const s of [-1, 1]) {
    b.push(place(cyl(0.014, 0.016, 0.48, 4, '#6b4a2f'), s * 0.4, 0.16, 0.14, 0, 0, s * 1.15));
    b.push(place(cyl(0.014, 0.016, 0.48, 4, '#6b4a2f'), s * 0.4, 0.16, -0.14, 0, 0, s * 1.15));
  }
  // wide mainsail (cloth tinted by civ color) + pennant
  c.push(place(box(0.62, 0.5, 0.03, '#ffffff'), 0, 0.82, 0.03));
  c.push(place(box(0.68, 0.045, 0.045, '#e8dcc0'), 0, 1.1, 0.03));
  c.push(place(box(0.22, 0.09, 0.02, '#ffffff'), 0.12, 1.28, 0.02));
  return { base: merge(b), cloth: merge(c) };
})();

export const SHIP_MODELS: Record<ShipKind, BuildingModel> = {
  trade: SHIP_MODEL,
  fish: FISH_SHIP_MODEL,
  explore: EXPLORE_SHIP_MODEL,
  transport: TRANSPORT_SHIP_MODEL,
};

/** horse-drawn trade cart (facing +Z): cart bed, wheels and canopy (cloth tinted by civ color) */
export const CARAVAN_MODEL: BuildingModel = (() => {
  const b: THREE.BufferGeometry[] = [];
  const c: THREE.BufferGeometry[] = [];
  // cart
  b.push(place(box(0.44, 0.08, 0.62, '#8a623c'), 0, 0.3, -0.06));
  b.push(place(box(0.44, 0.16, 0.05, '#6e4f33'), 0, 0.4, -0.35));
  b.push(place(box(0.44, 0.16, 0.05, '#6e4f33'), 0, 0.4, 0.23));
  b.push(place(box(0.14, 0.12, 0.14, '#5a3d25'), 0.1, 0.4, 0.06));
  b.push(place(box(0.12, 0.1, 0.12, '#9a7a4f'), -0.1, 0.39, -0.14));
  for (const s of [-1, 1]) {
    b.push(place(cyl(0.15, 0.15, 0.05, 8, '#5a4029'), s * 0.26, 0.22, -0.06, 0, 0, Math.PI / 2));
    b.push(place(box(0.05, 0.05, 0.2, '#6e4f33'), s * 0.28, 0.34, 0.36));
  }
  // shafts + draft horse
  b.push(place(box(0.05, 0.04, 0.5, '#6e4f33'), 0.1, 0.34, 0.48));
  b.push(place(box(0.05, 0.04, 0.5, '#6e4f33'), -0.1, 0.34, 0.48));
  b.push(place(box(0.16, 0.2, 0.42, '#7a5a3a'), 0, 0.52, 0.66));
  b.push(place(box(0.13, 0.3, 0.14, '#7a5a3a'), 0, 0.7, 0.86, 0.5, 0, 0));
  b.push(place(box(0.12, 0.13, 0.24, '#8a6a45'), 0, 0.86, 0.98, 0.25, 0, 0));
  for (const sx of [-1, 1]) for (const sz of [0.5, 0.82]) b.push(place(box(0.05, 0.42, 0.05, '#5a4029'), sx * 0.07, 0.21, sz));
  b.push(place(box(0.06, 0.22, 0.08, '#3d2c1c'), 0, 0.62, 0.44));
  // canopy (cloth tinted by civ color)
  c.push(place(box(0.4, 0.26, 0.46, '#ffffff'), 0, 0.52, -0.12));
  c.push(place(cone(0.3, 0.16, 4, '#ffffff'), 0, 0.72, -0.12, 0, Math.PI / 4, 0, 1, 1, 1.25));
  c.push(place(box(0.12, 0.08, 0.02, '#ffffff'), 0.08, 0.98, -0.34));
  return { base: merge(b), cloth: merge(c) };
})();

// ============================================================
// VEGETATION
// ============================================================
function buildBroadleaf(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(place(cyl(0.09, 0.16, 0.95, 6, '#6b4a2f'), 0, 0.47, 0));
  p.push(place(cyl(0.045, 0.06, 0.4, 5, '#6b4a2f'), 0.16, 0.9, 0.06, 0, 0, -0.6));
  p.push(place(ico(0.62, '#4a8a37', 1), 0, 1.5, 0, 0.3, 0.2, 0, 1, 0.86, 1));
  p.push(place(ico(0.48, '#5c9e42', 1), 0.36, 1.28, 0.22, 0.5, 0.9, 0, 1, 0.9, 1));
  p.push(place(ico(0.46, '#3f7c31', 1), -0.34, 1.32, -0.2, 0.2, 1.4, 0.3));
  p.push(place(ico(0.42, '#67a94a', 1), -0.06, 1.95, 0.08, 0.7, 0.4, 0));
  p.push(place(ico(0.38, '#4f9140', 1), 0.18, 1.42, -0.38, 0.3, 0.8, 0));
  return merge(p);
}

function buildPine(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(place(cyl(0.08, 0.14, 0.8, 6, '#5e4029'), 0, 0.4, 0));
  p.push(place(cone(0.62, 0.85, 7, '#2f6b3f'), 0, 1.0, 0));
  p.push(place(cone(0.5, 0.78, 7, '#357746'), 0, 1.52, 0, 0, 0.4, 0));
  p.push(place(cone(0.37, 0.7, 7, '#3d834e'), 0, 2.02, 0, 0, 0.8, 0));
  p.push(place(cone(0.23, 0.55, 6, '#4a9159'), 0, 2.44, 0));
  return merge(p);
}

function buildPalm(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const t = '#9a7850';
  let x = 0;
  let y = 0;
  let tilt = 0;
  for (let k = 0; k < 5; k++) {
    tilt += 0.07;
    p.push(place(cyl(0.085 - k * 0.008, 0.1 - k * 0.008, 0.46, 6, k % 2 === 0 ? t : '#8a6a45'), x, y + 0.2, 0, 0, 0, -tilt));
    x += Math.sin(tilt) * 0.38;
    y += Math.cos(tilt) * 0.38;
  }
  const top = { x: x + 0.08, y: y + 0.28 };
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3;
    p.push(place(cone(0.2, 1.35, 4, k % 2 === 0 ? '#3f9a4e' : '#4fae58'), top.x + Math.cos(a) * 0.42, top.y + 0.02, Math.sin(a) * 0.42, 0, -a, 1.18, 1, 0.22, 1));
  }
  p.push(place(ico(0.16, '#7a5a35', 0), top.x, top.y - 0.06, 0.06));
  p.push(place(ico(0.15, '#7a5a35', 0), top.x + 0.1, top.y - 0.08, -0.08));
  return merge(p);
}

function buildCactus(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const g1 = '#4a8f56';
  const g2 = '#5fa468';
  p.push(place(cyl(0.15, 0.18, 1.05, 7, g1), 0, 0.52, 0));
  p.push(place(ico(0.15, g1, 0), 0, 1.05, 0));
  // arms
  p.push(place(cyl(0.085, 0.095, 0.34, 6, g2), 0.25, 0.46, 0, 0, 0, Math.PI / 2));
  p.push(place(cyl(0.085, 0.085, 0.42, 6, g2), 0.4, 0.66, 0));
  p.push(place(ico(0.085, g2, 0), 0.4, 0.87, 0));
  p.push(place(cyl(0.075, 0.085, 0.28, 6, g2), -0.21, 0.66, 0, 0, 0, Math.PI / 2));
  p.push(place(cyl(0.075, 0.075, 0.34, 6, g2), -0.33, 0.82, 0));
  p.push(place(ico(0.075, g2, 0), -0.33, 0.99, 0));
  // flower on top
  p.push(place(ico(0.07, '#ff7aa8', 0), 0, 1.2, 0));
  return merge(p);
}

function buildDead(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const w = '#5c4a3d';
  p.push(place(cyl(0.07, 0.14, 1.0, 6, w), 0, 0.48, 0, 0.08, 0, 0.16));
  p.push(place(cyl(0.035, 0.06, 0.6, 5, w), 0.2, 0.86, 0, 0, 0, -0.85));
  p.push(place(cyl(0.03, 0.05, 0.55, 5, w), -0.14, 1.1, 0.05, 0, 0, 0.7));
  p.push(place(cyl(0.025, 0.045, 0.5, 5, w), 0.06, 1.3, -0.1, -0.5, 0.4, 0.2));
  p.push(place(cyl(0.02, 0.035, 0.4, 5, w), 0.42, 1.02, 0.02, 0, 0, -0.35));
  p.push(place(cyl(0.02, 0.03, 0.36, 5, w), -0.3, 1.34, 0.1, 0.2, 0, 0.35));
  return merge(p);
}

function buildBush(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(place(ico(0.36, '#4c8a3a', 1), 0, 0.26, 0, 0, 0, 0, 1, 0.82, 1));
  p.push(place(ico(0.28, '#5d9c46', 1), 0.26, 0.2, 0.12, 0.3, 0.5, 0, 1, 0.85, 1));
  p.push(place(ico(0.25, '#417d33', 1), -0.24, 0.2, -0.1, 0.5, 1.1, 0));
  p.push(place(ico(0.2, '#68a850', 1), 0.02, 0.44, -0.08, 0.2, 0.3, 0));
  p.push(place(ico(0.045, '#e35d7a', 0), 0.2, 0.42, 0.24));
  p.push(place(ico(0.04, '#e35d7a', 0), -0.18, 0.36, 0.22));
  return merge(p);
}

function buildFlowerStem(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(place(cyl(0.018, 0.024, 0.34, 4, '#4f8f3f'), 0, 0.17, 0));
  p.push(place(cone(0.08, 0.2, 4, '#5ea24a'), 0.07, 0.12, 0, 0, 0, -0.9, 1, 0.3, 1));
  p.push(place(cone(0.07, 0.18, 4, '#5ea24a'), -0.06, 0.16, 0.03, 0, 0, 0.9, 1, 0.3, 1));
  return merge(p);
}

function buildFlowerHead(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  // petals: 5 small cones around center (white → tinted by instance color)
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    p.push(place(ico(0.075, '#ffffff', 0), Math.cos(a) * 0.085, 0.41, Math.sin(a) * 0.085, 0, 0, 0, 1, 0.55, 1));
  }
  p.push(place(ico(0.055, '#ffe27a', 0), 0, 0.43, 0));
  return merge(p);
}

function buildRock(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  p.push(place(dode(0.5, '#8d9096'), 0, 0.22, 0, 0.2, 0.4, 0.1, 1.1, 0.72, 0.95));
  p.push(place(dode(0.26, '#7b7e84'), 0.42, 0.12, 0.24, 0.5, 0.2, 0.3, 1, 0.75, 1));
  p.push(place(dode(0.18, '#9a9da2'), -0.32, 0.1, -0.2, 0.1, 0.8, 0.2, 1, 0.8, 1));
  return merge(p);
}

export const TREE_MODELS: THREE.BufferGeometry[] = [
  buildBroadleaf(), buildPine(), buildPalm(), buildCactus(),
  buildDead(), buildBush(), buildFlowerStem(), buildRock(),
];
export const FLOWER_HEAD_MODEL = buildFlowerHead();
