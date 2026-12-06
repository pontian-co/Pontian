"use client";

/* The tracked excavator and its two tools: geometry, finish, and the linked
   boom, stick, tool and cylinder motion. Scenes say where the arm should go;
   everything in here makes it move like several tonnes of steel. */

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  ARM_Z, BOOM_CYLINDER_LUG, BOOM_HOSE_PATH, BOOM_OUTLINE, BOOM_PIVOT, CAB_OUTLINE, CAB_Z, HOUSE, LINK, LINK_PIN, ROCKER,
  STICK_CYLINDER_BASE, STICK_CYLINDER_LUG, STICK_OUTLINE, TOOL_CYLINDER_BASE, TRACK, armFrame, lowestPoint, onBoom, onStick, rotate, toolOutline,
  type ArmFrame, type Pose, type Tool, type Vec,
} from "./equipment-rental-geometry";
import { BREAKER } from "./equipment-rental-fleet";
import { advance, cloneSurface, glass, grain, matte, metal, paint, useSpring, type Point, type Spring } from "./stage";

const SELECT = new THREE.Color("#fed603");

export const M = {
  body: paint("#dddcd6", 0.32),
  trim: paint("#474c4f", 0.45),
  cast: grain(new THREE.MeshPhysicalMaterial({ color: "#4b5053", roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 }), [7, 7, 7], 0.12),
  frame: grain(matte("#484c4e", 0.55), [5, 5, 5], 0.1),
  recess: matte("#151718", 0.9),
  steel: grain(metal("#9a9c9c", 0.42), [9, 9, 9], 0.12),
  darkSteel: grain(metal("#787c7e", 0.44), [9, 9, 9], 0.12),
  shoe: grain(metal("#827e78", 0.5), [5, 14, 5], 0.2),
  wear: metal("#c3c3bf", 0.3),
  chrome: metal("#f4f6f7", 0.09),
  barrel: paint("#5b6164", 0.34),
  rubber: matte("#1b1d1e", 0.72),
  glass: glass("#31434d", 0.26),
  seat: matte("#5a5e60", 0.8),
  lens: new THREE.MeshPhysicalMaterial({ color: "#f3f5f4", roughness: 0.12, clearcoat: 1 }),
  tail: paint("#7d2320", 0.25),
  timber: grain(matte("#b3925f", 0.85), [1.4, 12, 12], 0.16),
};

/* Geometry helpers */

export type Range = [number, number];

export function rbox(x: Range, y: Range, z: Range, radius = 0.03, segments = 2) {
  const size = [x[1] - x[0], y[1] - y[0], z[1] - z[0]];
  const geometry = new RoundedBoxGeometry(size[0], size[1], size[2], segments, Math.min(radius, ...size.map((length) => length / 2.2)));
  return geometry.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
}

// A closed outline with its real corners rounded; gentle curves pass through untouched.
function roundedPath<T extends THREE.Path>(path: T, outline: Vec[], radius: number): T {
  const toward = (a: Vec, b: Vec, distance: number): Vec => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [a[0] + ((b[0] - a[0]) / length) * distance, a[1] + ((b[1] - a[1]) / length) * distance];
  };
  outline.forEach((corner, index) => {
    const before = outline[(index + outline.length - 1) % outline.length];
    const after = outline[(index + 1) % outline.length];
    const turn = Math.atan2(after[1] - corner[1], after[0] - corner[0]) - Math.atan2(corner[1] - before[1], corner[0] - before[0]);
    const sharp = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.32;
    const reach = sharp ? Math.min(radius, Math.hypot(corner[0] - before[0], corner[1] - before[1]) / 2.1, Math.hypot(corner[0] - after[0], corner[1] - after[1]) / 2.1) : 0;
    const from = toward(corner, before, reach);
    if (index === 0) path.moveTo(...from);
    else path.lineTo(...from);
    if (reach > 0) path.quadraticCurveTo(...corner, ...toward(corner, after, reach));
  });
  path.closePath();
  return path;
}

type PlateOptions = { bevel?: number; radius?: number; holes?: Vec[][] };

// A plate cut to an outline in the x–y plane, from one z to another.
export function plate(outline: Vec[], [z0, z1]: Range, { bevel = 0.015, radius = 0.06, holes = [] }: PlateOptions = {}) {
  const shape = roundedPath(new THREE.Shape(), outline, radius);
  shape.holes = holes.map((hole) => roundedPath(new THREE.Path(), hole, radius));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0 - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 5 });
  return toCreasedNormals(geometry, 0.36).translate(0, 0, z0 + bevel);
}

export function rod(radius: number, length: number, axis: "x" | "y" | "z", center: Point, segments = 20, radiusEnd = radius) {
  const geometry = new THREE.CylinderGeometry(radiusEnd, radius, length, segments);
  if (axis === "x") geometry.rotateZ(-Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return geometry.translate(...center);
}

// Bent tube for grab rails, pipes and guards.
export function rail(points: Point[], radius = 0.02, bend = 0.09) {
  const corners = points.map((point) => new THREE.Vector3(...point));
  const line: THREE.Vector3[] = [corners[0]];
  for (let index = 1; index < corners.length - 1; index++) {
    const corner = corners[index];
    const from = corner.clone().add(corners[index - 1].clone().sub(corner).setLength(bend));
    const to = corner.clone().add(corners[index + 1].clone().sub(corner).setLength(bend));
    line.push(...new THREE.QuadraticBezierCurve3(from, corner, to).getPoints(5));
  }
  line.push(corners[corners.length - 1]);
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let index = 1; index < line.length; index++) path.add(new THREE.LineCurve3(line[index - 1], line[index]));
  return new THREE.TubeGeometry(path, line.length * 3, radius, 8, false);
}

export function merge(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part))) ?? new THREE.BufferGeometry();
}

export const span = (a: number, b: number): Range => (a < b ? [a, b] : [b, a]);
export const both = <T,>(make: (side: 1 | -1) => T[]): T[] => [...make(1), ...make(-1)];
const bolts = (points: Point[], axis: "x" | "y" | "z", radius = 0.018) => points.map((point) => rod(radius, 0.022, axis, point, 8));

/* Undercarriage: shoes ride an inset loop round the idler and sprocket, so the
   tracks really roll when the machine travels. */

const LOOP_RADIUS = TRACK.height / 2 - 0.058;
const REACH = TRACK.length / 2 - TRACK.height / 2;
const LOOP = REACH * 4 + Math.PI * 2 * LOOP_RADIUS;
const SHOE_COUNT = Math.round(LOOP / 0.19);

function shoePlace(distance: number) {
  const s = ((distance % LOOP) + LOOP) % LOOP;
  const straight = REACH * 2;
  const arc = Math.PI * LOOP_RADIUS;
  const middle = TRACK.height / 2;
  if (s < straight) return { x: REACH - s, y: middle - LOOP_RADIUS, turn: 0 };
  if (s < straight + arc) {
    const angle = -Math.PI / 2 - (s - straight) / LOOP_RADIUS;
    return { x: -REACH + Math.cos(angle) * LOOP_RADIUS, y: middle + Math.sin(angle) * LOOP_RADIUS, turn: angle + Math.PI / 2 };
  }
  if (s < straight * 2 + arc) {
    const along = (s - straight - arc) / straight;
    // The top run hangs between its carrier rollers.
    return { x: -REACH + along * straight, y: middle + LOOP_RADIUS - 0.018 * Math.sin(along * Math.PI * 3) ** 2, turn: Math.PI };
  }
  const angle = Math.PI / 2 - (s - straight * 2 - arc) / LOOP_RADIUS;
  return { x: REACH + Math.cos(angle) * LOOP_RADIUS, y: middle + Math.sin(angle) * LOOP_RADIUS, turn: angle + Math.PI / 2 };
}

function trackKit() {
  const half = TRACK.gauge / 2;
  const grouser = (x: number) => new THREE.BoxGeometry(0.018, 0.034, TRACK.width - 0.02).translate(x, -0.04, 0);
  const wheel = (parts: (center: number, side: number) => THREE.BufferGeometry[]) => merge(both((side) => parts(side * half, side)));
  const spokes = (count: number, radius: number, size: number, center: number, depth: number) => Array.from({ length: count }, (_, index) =>
    new THREE.BoxGeometry(size, size, depth).translate(radius, 0, 0).rotateZ((index / count) * Math.PI * 2).translate(0, 0, center));
  return {
    shoe: merge([
      new THREE.BoxGeometry(0.178, 0.026, TRACK.width).translate(0, -0.012, 0),
      new THREE.BoxGeometry(0.15, 0.075, 0.05).translate(0, 0.03, 0.09),
      new THREE.BoxGeometry(0.15, 0.075, 0.05).translate(0, 0.03, -0.09),
    ]),
    grousers: merge([grouser(-0.066), grouser(0), grouser(0.066)]),
    frames: merge([
      rbox([-1.15, 1.15], [0.42, 0.84], [-0.62, 0.62], 0.08),
      ...both((side) => [
        plate([[-1.72, 0.36], [-1.6, 0.26], [1.45, 0.26], [1.74, 0.36], [1.74, 0.52], [1.2, 0.63], [-1.2, 0.63], [-1.72, 0.54]], span(side * half - 0.2, side * half + 0.2), { bevel: 0.02 }),
        rbox([-0.75, 0.75], [0.44, 0.78], span(side * 0.55, side * (half - 0.12)), 0.06),
        rbox([-0.95, -0.35], [0.14, 0.28], span(side * (half + 0.17), side * (half + 0.2)), 0.01),
        rbox([0.35, 0.95], [0.14, 0.28], span(side * (half + 0.17), side * (half + 0.2)), 0.01),
      ]),
    ]),
    rollers: merge(both((side) => [
      ...[-1.42, -1.0, -0.58, -0.16, 0.26, 0.68, 1.1, 1.46].flatMap((x) => [rod(0.1, 0.3, "z", [x, 0.2, side * half], 16), rod(0.05, 0.42, "z", [x, 0.2, side * half], 10)]),
      ...[-0.72, 0.72].flatMap((x) => [rod(0.07, 0.26, "z", [x, TRACK.height - 0.17, side * half], 14), rbox([x - 0.04, x + 0.04], [0.6, 0.7], span(side * half - 0.04, side * half + 0.04), 0.01)]),
    ])),
    idler: wheel((center) => [rod(0.32, 0.11, "z", [0, 0, center], 32), rod(0.285, 0.2, "z", [0, 0, center], 32), rod(0.11, 0.36, "z", [0, 0, center], 18), ...spokes(5, 0.2, 0.05, center, 0.23)]),
    sprocket: wheel((center, side) => [
      rod(0.285, 0.07, "z", [0, 0, center], 32), ...spokes(14, 0.305, 0.06, center, 0.07),
      rod(0.24, 0.24, "z", [0, 0, center + side * 0.08], 28), rod(0.15, 0.3, "z", [0, 0, center + side * 0.1], 22),
      ...Array.from({ length: 10 }, (_, index) => rod(0.016, 0.03, "z", [Math.cos((index / 10) * Math.PI * 2) * 0.195, Math.sin((index / 10) * Math.PI * 2) * 0.195, center + side * 0.205], 6)),
    ]),
    swing: merge([rod(0.72, 0.14, "y", [0, 0.9, 0], 44), rod(0.8, 0.05, "y", [0, 0.955, 0], 44)]),
  };
}

/* House: painted panels stand proud of a dark inner shell, so the gaps between
   them read as shut lines. */

const COUNTERWEIGHT_PLAN: Vec[] = [[-1.27, -1.25], [-1.27, 1.25], [-1.56, 1.25], [-1.78, 1.02], [-1.91, 0.62], [-1.95, 0], [-1.91, -0.62], [-1.78, -1.02], [-1.56, -1.25]];
const LID_HINGE: Vec = [-1.22, 2.18];

function louvres([x0, x1]: Range, [y0, y1]: Range, z: number, facing: 1 | -1, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const y = y0 + ((index + 0.5) / count) * (y1 - y0);
    return new THREE.BoxGeometry(x1 - x0, ((y1 - y0) / count) * 0.62, 0.012).rotateX(facing * 0.5).translate((x0 + x1) / 2, y, z);
  });
}

function houseKit() {
  const panel = HOUSE.sidePanel;
  const boomFoot: Vec[] = [[0.46, 1.1], [1.08, 1.1], [1.0, 1.7], [0.9, 1.9], [0.66, 1.9], [0.56, 1.7]];
  return {
    deck: merge([
      rbox(HOUSE.deck.x, HOUSE.deck.y, HOUSE.deck.z, 0.04),
      plate(boomFoot, [ARM_Z - 0.42, ARM_Z - 0.3], { radius: 0.12 }),
      plate(boomFoot, [ARM_Z + 0.3, ARM_Z + 0.42], { radius: 0.12 }),
      rod(0.08, 0.96, "z", [BOOM_PIVOT[0], BOOM_PIVOT[1], ARM_Z], 20),
      // Engine bay walls and the bulkhead behind the boom.
      rbox([-1.25, -0.14], [1.14, 2.05], [-1.17, -1.1], 0.01),
      rbox([-1.25, -0.14], [1.14, 2.05], [1.1, 1.17], 0.01),
      rbox([-0.2, -0.13], [1.14, 2.1], [-1.16, 1.16], 0.01),
      rbox([-0.13, -0.1], [1.14, 2.1], [-0.31, 0.6], 0.01),
    ]),
    tread: merge([
      rbox([-0.06, 1.06], [1.948, 1.962], [0.68, 1.2], 0.004),
      ...Array.from({ length: 9 }, (_, index) => rbox([index * 0.12, 0.05 + index * 0.12], [1.96, 1.972], [0.72, 1.16], 0.004)),
      rbox([1.27, 1.43], [1.36, 1.395], [0.74, 1.18], 0.01),
      rbox([1.27, 1.46], [1.02, 1.055], [0.74, 1.18], 0.01),
    ]),
    body: merge([
      ...both((side) => [rbox([-1.23, -0.715], [1.18, 2.02], span(side * 1.17, side * 1.222), 0.024), rbox([-0.695, -0.15], [1.18, 2.02], span(side * 1.17, side * 1.222), 0.024)]),
      rbox([-1.25, -0.13], [2.035, 2.2], [0.72, 1.225], 0.05, 3),
      plate([[-0.12, 1.15], [1.27, 1.15], [1.27, 1.7], [1.12, 1.95], [-0.12, 1.95]], [0.6, 1.25], { bevel: 0.035, radius: 0.08 }),
    ]),
    lid: merge([rbox([0, 1.09], [-0.145, 0.02], [-1.225, 0.705], 0.05, 3), rbox([0.2, 0.9], [0, 0.055], [-0.95, 0.42], 0.025)]),
    lidGrille: rbox([0.26, 0.84], [0.045, 0.06], [-0.88, 0.35], 0.005),
    lidLouvres: merge(Array.from({ length: 9 }, (_, index) => new THREE.BoxGeometry(0.034, 0.01, 1.18).rotateZ(0.5).translate(0.31 + index * 0.06, 0.064, -0.265))),
    engine: merge([
      rbox([-1.05, -0.35], [1.2, 1.78], [-0.45, 0.45], 0.05),
      rbox([-0.95, -0.45], [1.78, 1.93], [-0.36, 0.36], 0.05),
      rod(0.13, 0.5, "z", [-0.42, 1.72, 0.02], 18),
      rod(0.16, 0.34, "y", [-0.55, 1.6, -0.75], 20),
      rail([[-0.9, 1.9, 0.2], [-0.9, 2.0, 0.55], [-0.7, 2.0, 0.9]], 0.045, 0.1),
    ]),
    filters: merge([rod(0.1, 0.36, "y", [-0.95, 1.75, 0.66], 20), rod(0.1, 0.36, "y", [-0.68, 1.75, 0.66], 20), rbox([-1.1, -0.9], [1.3, 1.95], [-1.0, -0.6], 0.03)]),
    grilles: merge(both((side) => [rbox([-1.14, -0.8], [1.42, 1.78], span(side * 1.2, side * 1.2235), 0.004)])),
    louvres: merge(both((side) => louvres([-1.13, -0.81], [1.43, 1.77], side * 1.224, side, 8))),
    hardware: merge([
      ...both((side) => [rbox([-0.78, -0.735], [1.3, 1.36], span(side * 1.222, side * 1.236), 0.005), rbox([-0.24, -0.195], [1.3, 1.36], span(side * 1.222, side * 1.236), 0.005)]),
      rod(0.055, 0.05, "y", [0.5, 1.985, 0.95], 22),
      ...[-0.85, 0.85].map((z) => new THREE.TorusGeometry(0.06, 0.02, 8, 18).translate(-1.55, 2.17, z)),
    ]),
    counterweight: plate(COUNTERWEIGHT_PLAN, [0, 1.06], { bevel: 0.07, radius: 0.1 }).rotateX(Math.PI / 2).translate(0, 2.14, 0),
    tailLights: merge(both((side) => [rbox([-0.02, 0.02], [1.5, 1.62], [-0.09, 0.09], 0.012).rotateY(side * 0.52).translate(-1.855, 0, side * 0.83)])),
    exhaust: merge([rail([[-0.62, 2.15, 0.96], [-0.62, 2.62, 0.96], [-0.76, 2.74, 0.96]], 0.048, 0.1), rod(0.075, 0.08, "y", [-0.62, 2.23, 0.96], 22)]),
    intake: merge([rod(0.07, 0.16, "y", [-0.32, 2.26, 0.96], 20), rod(0.1, 0.08, "y", [-0.32, 2.37, 0.96], 22)]),
    rails: merge([
      rail([[1.16, 1.5, 1.2], [1.16, 2.34, 1.2], [0.42, 2.5, 1.2], [0.06, 2.5, 1.2], [0.06, 1.95, 1.2]]),
      rail([[1.16, 1.95, 0.68], [1.16, 2.3, 0.68], [1.16, 2.3, 1.2]], 0.018),
      rail([[-1.16, 2.19, 1.16], [-1.16, 2.5, 1.16], [-0.2, 2.5, 1.16], [-0.2, 2.19, 1.16]]),
    ]),
    sidePanel: rbox(panel.x, panel.y, panel.z, 0.016, 3),
    panelHardware: merge([
      rbox([0.03, 0.12], [1.51, 1.57], [1.275, 1.287], 0.006),
      rod(0.016, 0.1, "y", [1.128, 1.36, 1.272], 10), rod(0.016, 0.1, "y", [1.128, 1.73, 1.272], 10),
    ]),
    lamps: merge([rbox([1.262, 1.29], [1.5, 1.6], [0.78, 1.02], 0.012), rbox([1.21, 1.236], [3.0, 3.08], [-1.12, -0.98], 0.01), rbox([1.21, 1.236], [3.0, 3.08], [-0.56, -0.42], 0.01)]),
    lampHousings: merge([rbox([1.25, 1.276], [1.48, 1.62], [0.75, 1.05], 0.012), rbox([1.12, 1.214], [2.985, 3.095], [-1.14, -0.96], 0.018), rbox([1.12, 1.214], [2.985, 3.095], [-0.58, -0.4], 0.018)]),
  };
}

const [CAB_LEFT, CAB_RIGHT] = CAB_Z;

function cabKit() {
  const wall = 0.055;
  const inner: Range = [CAB_LEFT + 0.02, CAB_RIGHT - 0.02];
  const doorHole: Vec[] = [[0.02, 1.22], [0.84, 1.22], [0.84, 2.88], [0.02, 2.88]];
  const quarterLight: Vec[] = [[0.93, 1.3], [1.2, 1.3], [1.25, 2.12], [1.07, 2.86], [0.93, 2.86]];
  const rightLight: Vec[] = [[-0.02, 1.62], [1.215, 1.62], [1.25, 2.12], [1.07, 2.86], [-0.02, 2.86]];
  const door: Vec[] = [[0.03, 1.23], [0.83, 1.23], [0.83, 2.87], [0.03, 2.87]];
  const doorLight: Vec[] = [[0.1, 1.9], [0.76, 1.9], [0.76, 2.8], [0.1, 2.8]];
  const screen = (from: Vec, to: Vec) => new THREE.BoxGeometry(0.014, Math.hypot(to[0] - from[0], to[1] - from[1]) + 0.04, CAB_RIGHT - CAB_LEFT - 0.1)
    .rotateZ(Math.atan2(to[1] - from[1], to[0] - from[0]) - Math.PI / 2).translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (CAB_LEFT + CAB_RIGHT) / 2);
  // The door is built round its own hinge line.
  const hung = (geometry: THREE.BufferGeometry) => geometry.translate(0, 0, -CAB_LEFT);
  return {
    frame: merge([
      plate(CAB_OUTLINE, [CAB_LEFT, CAB_LEFT + wall], { bevel: 0.012, radius: 0.07, holes: [doorHole, quarterLight] }),
      plate(CAB_OUTLINE, [CAB_RIGHT - wall, CAB_RIGHT], { bevel: 0.012, radius: 0.07, holes: [rightLight] }),
      rbox([-0.1, -0.05], [1.14, 2.0], inner, 0.01),
      rbox([-0.1, -0.05], [2.84, 2.98], inner, 0.01),
      rbox([1.2, 1.27], [1.14, 1.3], inner, 0.015),
      rbox([1.265, 1.325], [2.07, 2.15], inner, 0.015),
      rbox([1.07, 1.15], [2.86, 2.98], inner, 0.02),
      rbox([-0.06, 1.24], [1.14, 1.2], [CAB_LEFT + 0.03, CAB_RIGHT - 0.03], 0.01),
    ]),
    roof: merge([rbox([-0.15, 1.2], [2.965, 3.05], [CAB_LEFT - 0.02, CAB_RIGHT + 0.02], 0.04, 3), rbox([0.1, 0.8], [3.04, 3.07], [CAB_LEFT + 0.16, CAB_RIGHT - 0.16], 0.015)]),
    lowerPanel: rbox([-0.06, 1.14], [1.2, 1.57], [CAB_RIGHT - 0.01, CAB_RIGHT + 0.012], 0.01),
    glass: merge([
      screen([1.262, 1.28], [1.302, 2.06]), screen([1.3, 2.16], [1.135, 2.88]),
      plate(rightLight, [CAB_RIGHT - 0.035, CAB_RIGHT - 0.025], { bevel: 0 }),
      plate(quarterLight, [CAB_LEFT + 0.025, CAB_LEFT + 0.035], { bevel: 0 }),
      rbox([-0.08, -0.07], [2.0, 2.84], [CAB_LEFT + 0.05, CAB_RIGHT - 0.05], 0.002),
    ]),
    doorFrame: hung(plate(door, [CAB_LEFT - 0.012, CAB_LEFT + 0.03], { bevel: 0.01, radius: 0.07, holes: [doorLight] })),
    doorSkin: hung(rbox([0.075, 0.785], [1.28, 1.85], [CAB_LEFT - 0.026, CAB_LEFT - 0.005], 0.012)),
    doorGlass: hung(plate(doorLight, [CAB_LEFT + 0.004, CAB_LEFT + 0.012], { bevel: 0 })),
    doorHandle: hung(merge([
      rbox([0.66, 0.75], [1.7, 1.74], [CAB_LEFT - 0.05, CAB_LEFT - 0.024], 0.008),
      rail([[0.12, 1.95, CAB_LEFT - 0.01], [0.12, 1.95, CAB_LEFT - 0.05], [0.12, 2.5, CAB_LEFT - 0.05], [0.12, 2.5, CAB_LEFT - 0.01]], 0.012, 0.03),
    ])),
    seat: merge([
      rbox([0.1, 0.6], [1.5, 1.64], [-1.0, -0.56], 0.06, 3),
      rbox([-0.06, 0.1], [0, 0.68], [-0.98, -0.58], 0.06, 3).rotateZ(0.16).translate(0.14, 1.6, 0),
      rbox([-0.04, 0.07], [0.72, 0.9], [-0.9, -0.66], 0.04, 3).rotateZ(0.16).translate(0.14, 1.6, 0),
    ]),
    controls: merge([
      rbox([0.14, 0.56], [1.2, 1.5], [-0.94, -0.62], 0.04),
      ...[-0.48, -1.08].flatMap((z) => [rbox([0.2, 0.74], [1.62, 1.72], [z - 0.06, z + 0.06], 0.03), rod(0.014, 0.14, "y", [0.68, 1.78, z], 10), rbox([0.655, 0.705], [1.84, 1.96], [z - 0.025, z + 0.025], 0.02)]),
      ...[-0.86, -0.7].flatMap((z) => [rail([[0.98, 1.2, z], [1.0, 1.55, z], [0.86, 1.78, z]], 0.012), rbox([0.92, 1.1], [1.2, 1.225], [z - 0.06, z + 0.06], 0.008)]),
      rail([[1.12, 1.2, -0.42], [1.1, 1.86, -0.42], [1.02, 1.95, -0.45]], 0.018),
    ]),
    mirror: merge([rail([[1.24, 2.3, CAB_LEFT + 0.02], [1.36, 2.36, CAB_LEFT - 0.14], [1.36, 2.6, CAB_LEFT - 0.14]], 0.013, 0.05), rbox([1.335, 1.375], [2.36, 2.66], [CAB_LEFT - 0.24, CAB_LEFT - 0.06], 0.018)]),
    wiper: new THREE.BoxGeometry(0.012, 0.56, 0.016).rotateX(0.3).rotateZ(0.225).translate(1.245, 2.46, -0.72),
    monitor: rbox([-0.17, 0.17], [-0.12, 0.12], [-0.035, 0], 0.016),
  };
}

// The hour meter stands by the right-hand pillar, turned toward the seat and the door.
const MONITOR = { at: [0.96, 2.0, -0.47] as Point, turn: Math.PI + 0.72 };
export const METER_AT: Point = [0.96, 2.13, -0.47];

/* Arm: side plates with wider top and bottom plates, the way a box boom is
   welded up, and steel lines clamped along the top. */

const strip = (outline: Vec[], from: number, to: number, thickness: number): Vec[] => {
  const edge = outline.slice(from, to);
  const inward = edge.map((point, index): Vec => {
    const a = edge[Math.max(0, index - 1)];
    const b = edge[Math.min(edge.length - 1, index + 1)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [point[0] + ((b[1] - a[1]) / length) * thickness, point[1] - ((b[0] - a[0]) / length) * thickness];
  });
  return [...edge, ...inward.reverse()];
};

function beam(outline: Vec[], half: number) {
  const count = outline.length / 2;
  const flange: Range = [ARM_Z - half - 0.028, ARM_Z + half + 0.028];
  return merge([
    plate(outline, [ARM_Z - half, ARM_Z + half], { bevel: 0.012, radius: 0.16 }),
    plate(strip(outline, 1, count - 1, 0.035), flange, { bevel: 0.008, radius: 0.01 }),
    plate(strip(outline, count + 1, count * 2 - 1, 0.035), flange, { bevel: 0.008, radius: 0.01 }),
  ]);
}

const pipes = (path: Vec[], offset: number) => [-offset, offset].map((side) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path.map(([x, y]) => new THREE.Vector3(x, y, ARM_Z + side)), false, "centripetal"), 48, 0.02, 8, false));
const BOOM_PIPE = BOOM_HOSE_PATH.slice(1, -1);
const STICK_PIPE: Vec[] = [[0.62, 0.3], [1.3, 0.27], [2.0, 0.235]];

function armKit() {
  const pin = ([x, y]: Vec, radius: number, width: number) => [rod(radius, width, "z", [x, y, ARM_Z], 24), rod(radius * 0.55, width + 0.05, "z", [x, y, ARM_Z], 16)];
  const lug = (point: Vec, foot: Vec, spread: number, width: number) => both((side) => {
    const length = Math.hypot(point[0] - foot[0], point[1] - foot[1]);
    return [plate([[-0.1, -width], [length + 0.02, -width * 0.6], [length + 0.1, 0], [length + 0.02, width * 0.6], [-0.1, width]], span(side * spread - 0.02, side * spread + 0.02), { bevel: 0.006, radius: 0.07 })
      .rotateZ(Math.atan2(point[1] - foot[1], point[0] - foot[0])).translate(foot[0], foot[1], ARM_Z)];
  });
  return {
    boom: beam(BOOM_OUTLINE, 0.2),
    boomSteel: merge([
      ...pin([0, 0], 0.17, 0.56), ...pin([5.6, 0], 0.15, 0.56), ...pin(BOOM_CYLINDER_LUG, 0.1, 0.94), ...pin(STICK_CYLINDER_BASE, 0.07, 0.3),
      ...lug(STICK_CYLINDER_BASE, [STICK_CYLINDER_BASE[0] + 0.12, STICK_CYLINDER_BASE[1] - 0.34], 0.11, 0.16),
      ...BOOM_PIPE.filter((_, index) => index % 3 === 1).map(([x, y]) => rbox([x - 0.03, x + 0.03], [y - 0.05, y + 0.028], [ARM_Z - 0.21, ARM_Z + 0.21], 0.01)),
    ]),
    boomPipes: merge(pipes(BOOM_PIPE, 0.17)),
    stick: beam(STICK_OUTLINE, 0.165),
    stickSteel: merge([
      ...pin([0, 0], 0.15, 0.5), ...pin([2.85, 0], 0.11, 0.46), ...pin(STICK_CYLINDER_LUG, 0.08, 0.42), ...pin(TOOL_CYLINDER_BASE, 0.06, 0.3), ...pin([2.36, 0.02], 0.08, 0.46),
      ...lug(TOOL_CYLINDER_BASE, [TOOL_CYLINDER_BASE[0] + 0.1, TOOL_CYLINDER_BASE[1] - 0.22], 0.1, 0.13),
    ]),
    stickPipes: merge(pipes(STICK_PIPE, 0.14)),
    coupler: merge([
      ...both((side) => [plate([[-0.16, -0.12], [0.16, -0.14], [0.24, 0.02], [0.2, 0.36], [0.08, 0.42], [-0.1, 0.38], [-0.17, 0.12]], span(ARM_Z + side * 0.19, ARM_Z + side * 0.235), { bevel: 0.008, radius: 0.07 })]),
      rbox([-0.08, 0.17], [0.06, 0.24], [ARM_Z - 0.19, ARM_Z + 0.19], 0.03),
      rod(0.075, 0.5, "z", [0, 0, ARM_Z], 20), rod(0.06, 0.5, "z", [LINK_PIN[0], LINK_PIN[1], ARM_Z], 18),
    ]),
    rocker: merge(both((side) => [plate([[-0.07, -0.055], [ROCKER + 0.06, -0.05], [ROCKER + 0.06, 0.05], [-0.07, 0.055]], span(ARM_Z + side * 0.2, ARM_Z + side * 0.24), { bevel: 0.006, radius: 0.05 })])),
    link: merge([
      plate([[-0.08, -0.08], [LINK * 0.5, -0.05], [LINK + 0.08, -0.08], [LINK + 0.08, 0.08], [LINK * 0.5, 0.05], [-0.08, 0.08]], [ARM_Z - 0.13, ARM_Z + 0.13], { bevel: 0.012, radius: 0.06 }),
      rod(0.05, 0.54, "z", [0, 0, ARM_Z], 16),
    ]),
  };
}

// Barrel and rod are fixed lengths; the rod slides, so more of it shows as a cylinder extends.
type Cylinder = { pair: keyof ArmFrame["cylinders"]; z: number; barrel: number; rod: number; radius: number };
const CYLINDERS: Cylinder[] = [
  { pair: "boom", z: ARM_Z - 0.38, barrel: 1.34, rod: 1.5, radius: 0.085 },
  { pair: "boom", z: ARM_Z + 0.38, barrel: 1.34, rod: 1.5, radius: 0.085 },
  { pair: "stick", z: ARM_Z, barrel: 2.3, rod: 2.4, radius: 0.09 },
  { pair: "tool", z: ARM_Z, barrel: 1.5, rod: 1.5, radius: 0.075 },
];

function cylinderKit({ barrel, rod: rodLength, radius }: Cylinder) {
  return {
    barrel: merge([
      rod(radius, barrel - 0.06, "x", [barrel / 2 + 0.03, 0, 0], 26), rod(radius * 1.16, 0.12, "x", [barrel - 0.06, 0, 0], 26), rod(radius * 1.1, 0.05, "x", [0.14, 0, 0], 26),
      rail([[0.22, radius * 0.6, radius * 0.6], [0.22, radius * 1.15, radius * 0.85], [barrel - 0.1, radius * 1.15, radius * 0.85], [barrel - 0.1, radius * 0.6, radius * 0.6]], 0.013, 0.03),
      rod(radius * 1.05, radius * 1.5, "z", [0, 0, 0], 20),
    ]),
    rod: rod(radius * 0.56, rodLength, "x", [-rodLength / 2, 0, 0], 22),
    eye: merge([rod(radius * 0.95, radius * 1.4, "z", [0, 0, 0], 20), rod(radius * 0.72, 0.1, "x", [-0.1, 0, 0], 18)]),
  };
}

/* Tools. Both hang from the same two coupler pins. */

const toolPins = () => [rod(0.05, 0.68, "z", [0, 0, ARM_Z], 18), rod(0.045, 0.68, "z", [LINK_PIN[0], LINK_PIN[1], ARM_Z], 16)];

function bucketKit() {
  const half = 0.56;
  const back = new THREE.CatmullRomCurve3([[0.06, 0.28], [0.36, 0.385], [0.8, 0.375], [1.17, 0.16], [1.375, -0.22], [1.4, -0.66], [1.3, -1.02]].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, "centripetal");
  const outer = back.getPoints(26).map(({ x, y }): Vec => [x, y]);
  const aim = -1.78;
  const atLip = (geometry: THREE.BufferGeometry, z: number) => geometry.rotateZ(aim).translate(1.28, -1.0, z);
  const teeth = [-0.48, -0.24, 0, 0.24, 0.48].map((offset) => ARM_Z + offset);
  return {
    shell: merge([
      plate(strip(outer, 0, outer.length, 0.034), [ARM_Z - half, ARM_Z + half], { bevel: 0.006, radius: 0.005 }),
      ...both((side) => [
        plate([...outer, [1.2, -0.9], [0.86, -0.62], [0.42, -0.3], [0.06, -0.02]], span(ARM_Z + side * (half - 0.03), ARM_Z + side * (half + 0.005)), { bevel: 0.008, radius: 0.03 }),
        plate([[-0.1, -0.08], [0.1, -0.1], [0.4, 0.3], [0.62, 0.4], [0.3, 0.42], [0.04, 0.4], [-0.08, 0.3]], span(ARM_Z + side * 0.25, ARM_Z + side * 0.3), { bevel: 0.01, radius: 0.08 }),
      ]),
    ]),
    steel: merge([
      ...teeth.map((z) => atLip(rbox([-0.06, 0.1], [-0.055, 0.055], [-0.05, 0.05], 0.015), z)),
      ...both((side) => [plate([[1.3, -0.98], [1.17, -0.86], [0.8, -0.56], [0.78, -0.46], [1.2, -0.78]], span(ARM_Z + side * (half + 0.005), ARM_Z + side * (half + 0.035)), { bevel: 0.006, radius: 0.02 })]),
      ...[-0.36, 0, 0.36].map((offset) => plate(strip(outer, 8, 22, -0.022), [ARM_Z + offset - 0.04, ARM_Z + offset + 0.04], { bevel: 0.005, radius: 0.01 })),
      ...toolPins(),
    ]),
    tips: merge(teeth.map((z) => atLip(new THREE.CylinderGeometry(0.02, 0.062, 0.21, 4).rotateY(Math.PI / 4).scale(0.8, 1, 1.15).rotateZ(-Math.PI / 2).translate(0.2, 0, 0), z))),
  };
}

// After a fortnight on rock the point is shorter, mushroomed and polished.
function chisel(worn: boolean) {
  const profile: Vec[] = worn
    ? [[0, -0.1], [0.078, -0.1], [0.078, 0.2], [0.082, 0.25], [0.092, 0.285], [0.088, 0.315], [0.06, 0.338], [0, 0.345]]
    : [[0, -0.1], [0.078, -0.1], [0.078, 0.24], [0.07, 0.275], [0.02, 0.485], [0, 0.5]];
  return toCreasedNormals(new THREE.LatheGeometry(profile.map(([radius, along]) => new THREE.Vector2(radius, along)), 28), 0.4).rotateZ(-Math.PI / 2).translate(1.95, 0, ARM_Z);
}

function breakerKit() {
  const housing: Vec[] = [[0.42, -0.22], [0.6, -0.26], [1.76, -0.26], [1.9, -0.17], [1.9, 0.17], [1.76, 0.26], [0.6, 0.26], [0.42, 0.22]];
  return {
    bracket: merge([
      ...both((side) => [plate([[-0.12, -0.12], [0.14, -0.28], [0.56, -0.28], [0.56, 0.28], [0.3, 0.38], [0.02, 0.4], [-0.1, 0.3]], span(ARM_Z + side * 0.25, ARM_Z + side * 0.3), { bevel: 0.01, radius: 0.07 })]),
      rbox([0.34, 0.46], [-0.27, 0.27], [ARM_Z - 0.28, ARM_Z + 0.28], 0.025),
      ...toolPins(),
    ]),
    housing: plate(housing, [ARM_Z - 0.25, ARM_Z + 0.25], { bevel: 0.035, radius: 0.05 }),
    slots: merge([
      ...both((side) => [0, 1, 2].map((index) => rbox([1.42 + index * 0.11, 1.47 + index * 0.11], [-0.12, 0.12], span(ARM_Z + side * 0.245, ARM_Z + side * 0.2515), 0.003))),
      rod(0.15, 0.05, "x", [1.915, 0, ARM_Z], 28),
    ]),
    steel: merge([
      rod(0.125, 0.12, "x", [1.95, 0, ARM_Z], 28),
      ...bolts(both((side) => [0.66, 1.74].flatMap((x) => [-0.18, 0.18].map((y): Point => [x, y, ARM_Z + side * 0.252]))), "z", 0.026),
      rod(0.03, 0.12, "y", [0.72, 0.3, ARM_Z - 0.1], 12), rod(0.03, 0.12, "y", [0.72, 0.3, ARM_Z + 0.1], 12),
    ]),
    chisel: chisel(false),
    wornChisel: chisel(true),
  };
}

const buildKit = () => ({ track: trackKit(), house: houseKit(), cab: cabKit(), arm: armKit(), bucket: bucketKit(), breaker: breakerKit(), cylinders: CYLINDERS.map(cylinderKit) });
let kit: ReturnType<typeof buildKit> | null = null;
const getKit = () => (kit ??= buildKit());

/* Motion. A goal pose is chased twice: a slow spring for the oil coming up to
   pressure, then a stiffer one that overshoots a touch as the steel follows.
   The machine rocks on its tracks against whatever the arm is doing. */

const JOINTS = ["boom", "stick", "tool", "swing"] as const;
type Joint = (typeof JOINTS)[number];
export type ArmGoal = Pose & { swing: number };
export type Place = { x: number; y: number; z: number; heading: number; incline: number };
// Where a tool is, whether it hangs from the arm or stands on the ground.
export type Placement = { swing: number; x: number; y: number; angle: number };

export type Machine = {
  goal: ArmGoal;
  // Seconds the arm takes over a full move.
  pace: number;
  aim: Record<Joint, Spring>;
  joints: Record<Joint, Spring>;
  rock: Spring;
  tip: { y: number; speed: number };
  place: Place;
  travel: number;
  surge: number;
  tool: Tool;
  // Height of whatever is under the tool, so nothing overshoots into the ground.
  ground: number | null;
  // Tools set down somewhere instead of hanging from the coupler.
  down: Partial<Record<Tool, Placement>>;
  door: number;
  lid: number;
  // How far the chisel is driven back into the breaker.
  strike: number;
};

const atRest = (value: number): Spring => ({ value, velocity: 0 });
const restPlace: Place = { x: 0, y: 0, z: 0, heading: 0, incline: 0 };

export function createMachine(pose: Pose, options: { place?: Partial<Place>; tool?: Tool; swing?: number } = {}): Machine {
  const goal = { ...pose, swing: options.swing ?? 0 };
  const springs = () => ({ boom: atRest(goal.boom), stick: atRest(goal.stick), tool: atRest(goal.tool), swing: atRest(goal.swing) });
  return {
    goal, pace: 1.2, aim: springs(), joints: springs(), rock: atRest(0), tip: { y: armFrame(pose).toolPivot[1], speed: 0 }, place: { ...restPlace, ...options.place },
    travel: 0, surge: 0, tool: options.tool ?? "bucket", ground: null, down: {}, door: 0, lid: 0, strike: 0,
  };
}

export const currentPose = ({ joints }: Machine): Pose => ({ boom: joints.boom.value, stick: joints.stick.value, tool: joints.tool.value });

// Moves the arm toward its goal. Returns whether anything is still moving.
export function driveArm(machine: Machine, delta: number, instant: boolean) {
  const { aim, joints, goal, rock, tip } = machine;
  if (instant) {
    for (const joint of JOINTS) { aim[joint] = atRest(goal[joint]); joints[joint] = atRest(goal[joint]); }
    machine.rock = atRest(0);
    tip.speed = 0;
    tip.y = armFrame(goal).toolPivot[1];
    return false;
  }
  const dt = Math.max(0.001, Math.min(delta, 1 / 30));
  let moving = false;
  for (const joint of JOINTS) {
    const leading = advance(aim[joint], goal[joint], delta, machine.pace);
    const following = advance(joints[joint], aim[joint].value, delta, joint === "swing" ? 0.5 : 0.36, 0.2);
    moving = leading || following || moving;
  }
  const frame = armFrame(currentPose(machine));
  if (machine.ground !== null && !machine.down[machine.tool]) {
    const sunk = machine.ground - lowestPoint(toolOutline(machine.tool, frame));
    if (sunk > 0) joints.boom.value += sunk / Math.max(2, frame.toolPivot[0] - BOOM_PIVOT[0]);
  }
  const speed = (frame.toolPivot[1] - tip.y) / dt;
  const heave = (speed - tip.speed) / dt;
  tip.y = frame.toolPivot[1];
  tip.speed = speed;
  const push = THREE.MathUtils.clamp(-heave * 0.0009 - machine.surge * 0.0022, -0.014, 0.014);
  return advance(rock, push, delta, 0.55, 0.62) || moving;
}

// Puts the machine somewhere new, rolling its tracks by however far it moved.
export function driveTo(machine: Machine, next: Place, delta: number) {
  const { place } = machine;
  const along = (next.x - place.x) * Math.cos(place.heading) - (next.z - place.z) * Math.sin(place.heading);
  const speed = along / Math.max(0.001, Math.min(delta, 1 / 30));
  machine.travel += along;
  machine.surge = THREE.MathUtils.clamp(speed, -3, 3) * 0.6;
  machine.place = next;
}

// The tool's position as the arm holds it, in the machine's own frame.
export function heldTool(machine: Machine): Placement {
  const frame = armFrame(currentPose(machine));
  const [x, y] = rotate(frame.toolPivot, machine.rock.value);
  return { swing: machine.joints.swing.value, x, y, angle: frame.toolAngle + machine.rock.value };
}
export const placementOf = (pose: Pose, swing = 0): Placement => {
  const frame = armFrame(pose);
  return { swing, x: frame.toolPivot[0], y: frame.toolPivot[1], angle: frame.toolAngle };
};
export function blendPlacement(a: Placement, b: Placement, t: number): Placement {
  const mix = (from: number, to: number) => from + (to - from) * t;
  return { swing: mix(a.swing, b.swing), x: mix(a.x, b.x), y: mix(a.y, b.y), angle: mix(a.angle, b.angle) };
}

const placeMatrix = new THREE.Matrix4();
const placeEuler = new THREE.Euler();
const local = new THREE.Vector3();
export function toWorld({ x, y, z, heading, incline }: Place, point: THREE.Vector3) {
  placeMatrix.makeRotationFromEuler(placeEuler.set(0, heading, incline)).setPosition(x, y, z);
  return point.applyMatrix4(placeMatrix);
}
// A point on a placed tool, in world space.
export function toolPoint(machine: Machine, tool: Placement, [along, up]: Vec, side = ARM_Z) {
  const [x, y] = rotate([along, up], tool.angle);
  local.set(tool.x + x, tool.y + y, side).applyAxisAngle(THREE.Object3D.DEFAULT_UP, tool.swing);
  return toWorld(machine.place, local.clone());
}

/* Rendering */

function setCursor(event: ThreeEvent<PointerEvent>, cursor: string) {
  const target = event.nativeEvent.target;
  if (target instanceof HTMLElement) target.style.cursor = cursor;
}

export function pickHandlers(onPick?: () => void) {
  if (!onPick) return {};
  return {
    onClick: (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onPick(); },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => { event.stopPropagation(); setCursor(event, "pointer"); },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => setCursor(event, ""),
  };
}

export function Part({ geometry, material, shadow = true }: { geometry: THREE.BufferGeometry; material: THREE.Material; shadow?: boolean }) {
  return <mesh geometry={geometry} material={material} castShadow={shadow} receiveShadow />;
}

type PanelProps = { geometry: THREE.BufferGeometry; base: THREE.MeshStandardMaterial; selected?: boolean; instant: boolean; strength?: number };

// A surface that takes the selection colour. It stays lit, so it keeps its shape and shadow.
export function Panel({ geometry, base, selected = false, instant, strength = 0.86 }: PanelProps) {
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const material = useMemo(() => cloneSurface(base), [base]);
  const marked = useSpring(selected ? 1 : 0, instant, { time: 0.6 });
  useFrame(() => {
    if (!mesh.current) return;
    const surface = mesh.current.material;
    surface.color.copy(base.color).lerp(SELECT, marked.current.value * strength);
    surface.metalness = base.metalness * (1 - marked.current.value * 0.75);
  });
  return <mesh ref={mesh} geometry={geometry} material={material} castShadow receiveShadow />;
}

let fontFamily = "";
function pageFont() {
  if (!fontFamily) {
    const root = document.querySelector(".pontian-root");
    fontFamily = root ? getComputedStyle(root).fontFamily : "sans-serif";
  }
  return fontFamily;
}

type Drawn = { texture: THREE.CanvasTexture; aspect: number };
const drawn = new Map<string, Drawn>();
function drawTexture(key: string, size: (context: CanvasRenderingContext2D) => [number, number], draw: (context: CanvasRenderingContext2D, width: number, height: number) => void): Drawn {
  const cached = drawn.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (context) {
    const [width, height] = size(context);
    canvas.width = width;
    canvas.height = height;
    draw(context, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const entry = { texture, aspect: canvas.width / canvas.height };
  drawn.set(key, entry);
  return entry;
}

function lettering(text: string, color: string) {
  const font = `600 120px ${pageFont()}`;
  return drawTexture(`${text}:${color}`, (context) => { context.font = font; return [Math.ceil(context.measureText(text).width + 40), 156]; }, (context, _, height) => {
    context.font = font;
    context.fillStyle = color;
    context.textBaseline = "middle";
    context.fillText(text, 20, height / 2);
  });
}

type DecalProps = { text: string; position: Point; rotation?: Point; height: number; color?: string };
function Decal({ text, position, rotation = [0, 0, 0], height, color = "#2a2c2e" }: DecalProps) {
  const { texture, aspect } = lettering(text, color);
  return (
    <mesh position={position} rotation={rotation} renderOrder={2} receiveShadow>
      <planeGeometry args={[height * aspect, height]} />
      <meshStandardMaterial map={texture} transparent roughness={0.5} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

// A rock dragged along the panel: fine parallel scratches, all bowed the same
// way, with a few gouges down to bare steel where it bit hardest.
function scuffTexture() {
  return drawTexture("scuff", () => [1024, 512], (context) => {
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const scratch = (from: number, to: number, offset: number, width: number, color: string, alpha: number) => {
      const steps = 60;
      for (let index = 0; index < steps; index++) {
        const at = (t: number): [number, number] => [70 + (from + (to - from) * t) * 880, 330 - (from + (to - from) * t) * 150 - Math.sin((from + (to - from) * t) * 2.6) * 34 + offset];
        const t = index / steps;
        // It bites in quickly, skips, then trails off.
        const press = Math.min(1, t * 7) * (1 - t) ** 0.55 * (0.5 + random() * 0.7);
        context.globalAlpha = Math.min(1, alpha * press);
        context.strokeStyle = color;
        context.lineWidth = width * (0.5 + press * 0.6);
        context.beginPath();
        context.moveTo(...at(t));
        context.lineTo(...at(t + 1.4 / steps));
        context.stroke();
      }
    };
    for (let index = 0; index < 150; index++) {
      const from = random() * 0.45;
      const spread = (random() + random() + random() - 1.5) * 78;
      scratch(from, Math.min(1, from + 0.2 + random() * 0.55), spread, 0.8 + random() * 1.8, random() > 0.4 ? "#4d4a47" : "#8d8983", 0.75);
    }
    for (const [from, to, offset, width] of [[0.02, 0.8, -14, 13], [0.1, 0.96, 16, 10], [0.2, 0.7, -40, 6], [0.3, 0.88, 38, 5]]) {
      scratch(from, to, offset - width * 0.4, width * 1.15, "#2f2c2a", 1);
      scratch(from, to, offset + width * 0.1, width * 0.7, "#8f8b86", 1);
      scratch(from + 0.02, to - 0.04, offset + width * 0.42, width * 0.3, "#f6f5f1", 1);
    }
    context.globalAlpha = 1;
  }).texture;
}

function meterTexture(hours: string) {
  return drawTexture(`meter:${hours}`, () => [768, 512], (context, width, height) => {
    context.fillStyle = "#0f1518";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#1c262b";
    context.fillRect(0, 0, width, 96);
    context.fillStyle = "#8fa0a8";
    context.fillRect(40, 38, 120, 20);
    context.fillRect(width - 100, 38, 60, 20);
    context.fillStyle = "#f4f6f5";
    context.font = `600 164px ${pageFont()}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(hours, width / 2, 254);
    for (let index = 0; index < 10; index++) {
      context.fillStyle = index < 7 ? "#8fa0a8" : "#2a363c";
      context.fillRect(56 + index * 67, 400, 52, 44);
    }
  }).texture;
}

export type Selection = Partial<Record<"tracks" | "body" | "sidePanel" | "meter" | "arm" | "coupler" | "tool", boolean>>;

function Bucket({ selected, instant }: { selected?: boolean; instant: boolean }) {
  const { bucket } = getKit();
  return (
    <>
      <Panel geometry={bucket.shell} base={M.cast} selected={selected} instant={instant} />
      <Part geometry={bucket.steel} material={M.darkSteel} />
      <Part geometry={bucket.tips} material={M.wear} />
    </>
  );
}

type BreakerProps = { selected?: boolean; bracketSelected?: boolean; worn?: boolean; instant: boolean; machine?: RefObject<Machine> };

export function Breaker({ selected, bracketSelected, worn, instant, machine }: BreakerProps) {
  const { breaker } = getKit();
  const point = useRef<THREE.Group>(null);
  useFrame(() => { if (point.current && machine) point.current.position.x = -machine.current.strike; });
  return (
    <>
      <Panel geometry={breaker.bracket} base={M.steel} selected={bracketSelected ?? selected} instant={instant} />
      <Panel geometry={breaker.housing} base={M.trim} selected={selected} instant={instant} />
      <Part geometry={breaker.slots} material={M.recess} shadow={false} />
      <Part geometry={breaker.steel} material={M.darkSteel} />
      {worn && (
        <mesh position={[1.12, -0.135, ARM_Z + 0.2525]} rotation={[0, 0, 0.12]} renderOrder={3} receiveShadow>
          <planeGeometry args={[0.78, 0.26]} />
          <meshStandardMaterial map={scuffTexture()} transparent roughness={0.6} depthWrite={false} polygonOffset polygonOffsetFactor={-3} />
        </mesh>
      )}
      <group ref={point}><Part geometry={worn ? breaker.wornChisel : breaker.chisel} material={worn ? M.wear : M.steel} /></group>
      <Decal text={BREAKER} position={[1.02, 0, ARM_Z + 0.2515]} height={0.17} color={selected ? "#17191a" : "#e9e8e3"} />
      <Decal text={BREAKER} position={[1.02, 0, ARM_Z - 0.2515]} rotation={[0, Math.PI, 0]} height={0.17} color={selected ? "#17191a" : "#e9e8e3"} />
    </>
  );
}

const shoeMatrix = new THREE.Matrix4();

function Tracks({ machine, selected, instant }: { machine: RefObject<Machine>; selected?: boolean; instant: boolean }) {
  const { track } = getKit();
  const shoes = useRef<THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const grousers = useRef<THREE.InstancedMesh>(null);
  const idler = useRef<THREE.Group>(null);
  const sprocket = useRef<THREE.Group>(null);
  const laid = useRef(Number.NaN);
  const material = useMemo(() => cloneSurface(M.shoe), []);
  const marked = useSpring(selected ? 1 : 0, instant, { time: 0.6 });
  useFrame(() => {
    if (shoes.current) {
      shoes.current.material.color.copy(M.shoe.color).lerp(SELECT, marked.current.value * 0.8);
      shoes.current.material.metalness = M.shoe.metalness * (1 - marked.current.value * 0.7);
    }
    const { travel } = machine.current;
    if (laid.current === travel || !shoes.current || !grousers.current) return;
    laid.current = travel;
    for (let index = 0; index < SHOE_COUNT * 2; index++) {
      const { x, y, turn } = shoePlace(((index % SHOE_COUNT) / SHOE_COUNT) * LOOP + travel);
      shoeMatrix.makeRotationZ(turn).setPosition(x, y, index < SHOE_COUNT ? TRACK.gauge / 2 : -TRACK.gauge / 2);
      shoes.current.setMatrixAt(index, shoeMatrix);
      grousers.current.setMatrixAt(index, shoeMatrix);
    }
    shoes.current.instanceMatrix.needsUpdate = true;
    grousers.current.instanceMatrix.needsUpdate = true;
    if (idler.current) idler.current.rotation.z = -travel / LOOP_RADIUS;
    if (sprocket.current) sprocket.current.rotation.z = -travel / LOOP_RADIUS;
  });
  return (
    <>
      <instancedMesh ref={shoes} args={[track.shoe, material, SHOE_COUNT * 2]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={grousers} args={[track.grousers, M.wear, SHOE_COUNT * 2]} receiveShadow frustumCulled={false} />
      <Part geometry={track.frames} material={M.frame} />
      <Part geometry={track.rollers} material={M.darkSteel} shadow={false} />
      <group ref={idler} position={[REACH, TRACK.height / 2, 0]}><Part geometry={track.idler} material={M.darkSteel} /></group>
      <group ref={sprocket} position={[-REACH, TRACK.height / 2, 0]}><Part geometry={track.sprocket} material={M.darkSteel} /></group>
      <Part geometry={track.swing} material={M.frame} shadow={false} />
    </>
  );
}

/* Flexible hoses are re-laid whenever the joints move. */

const HOSE_RINGS = 22;
const HOSE_SIDES = 8;
function hoseGeometry(count: number) {
  const geometry = new THREE.BufferGeometry();
  const vertices = count * (HOSE_RINGS + 1) * HOSE_SIDES;
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  const index: number[] = [];
  for (let hose = 0; hose < count; hose++) for (let ring = 0; ring < HOSE_RINGS; ring++) for (let side = 0; side < HOSE_SIDES; side++) {
    const a = (hose * (HOSE_RINGS + 1) + ring) * HOSE_SIDES + side;
    const b = (hose * (HOSE_RINGS + 1) + ring) * HOSE_SIDES + ((side + 1) % HOSE_SIDES);
    index.push(a, b, a + HOSE_SIDES, b, b + HOSE_SIDES, a + HOSE_SIDES);
  }
  geometry.setIndex(index);
  return geometry;
}

const tangent = new THREE.Vector3();
const across = new THREE.Vector3();
const upward = new THREE.Vector3();
const zAxis = new THREE.Vector3(0, 0, 1);
function layHoses(geometry: THREE.BufferGeometry, routes: Point[][], radius: number) {
  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normals = geometry.getAttribute("normal") as THREE.BufferAttribute;
  let vertex = 0;
  for (const route of routes) {
    const line = new THREE.CatmullRomCurve3(route.map((point) => new THREE.Vector3(...point)), false, "centripetal").getPoints(HOSE_RINGS);
    line.forEach((center, ring) => {
      tangent.copy(line[Math.min(HOSE_RINGS, ring + 1)]).sub(line[Math.max(0, ring - 1)]).normalize();
      across.crossVectors(tangent, zAxis).normalize();
      upward.crossVectors(across, tangent);
      for (let side = 0; side < HOSE_SIDES; side++, vertex++) {
        const angle = (side / HOSE_SIDES) * Math.PI * 2;
        const nx = across.x * Math.cos(angle) + upward.x * Math.sin(angle);
        const ny = across.y * Math.cos(angle) + upward.y * Math.sin(angle);
        const nz = across.z * Math.cos(angle) + upward.z * Math.sin(angle);
        normals.setXYZ(vertex, nx, ny, nz);
        positions.setXYZ(vertex, center.x + nx * radius, center.y + ny * radius, center.z + nz * radius);
      }
    });
  }
  positions.needsUpdate = true;
  normals.needsUpdate = true;
}

function hoseRoutes(frame: ArmFrame, breaker: Placement | null): Point[][] {
  const boom = (point: Vec) => onBoom(frame, point);
  const stick = (point: Vec) => onStick(frame, point);
  const at = ([x, y]: Vec, side: number): Point => [x, y, ARM_Z + side];
  const [first, second] = BOOM_PIPE;
  const last = BOOM_PIPE[BOOM_PIPE.length - 1];
  const before = BOOM_PIPE[BOOM_PIPE.length - 2];
  const bulge = (frame.boomAngle + frame.stickAngle) / 2 + Math.PI / 2;
  const round = (turn: number, reach: number): Vec => [frame.stickPivot[0] + Math.cos(bulge + turn) * reach, frame.stickPivot[1] + Math.sin(bulge + turn) * reach];
  return [-1, 1].flatMap((side) => [
    [at([0.05, 1.62], side * 0.2), at([0.1, 1.98], side * 0.2), at(boom([0.1, 0.46]), side * 0.18), at(boom(first), side * 0.17), at(boom(second), side * 0.17)],
    [at(boom(before), side * 0.17), at(boom(last), side * 0.17), at(round(0.75, 0.66), side * 0.3), at(round(0, 0.74), side * 0.33), at(round(-0.62, 0.66), side * 0.28), at(stick(STICK_PIPE[0]), side * 0.14), at(stick(STICK_PIPE[1]), side * 0.14)],
    ...(breaker ? [[
      at(stick(STICK_PIPE[1]), side * 0.14), at(stick(STICK_PIPE[2]), side * 0.14), at(stick([2.45, 0.42]), side * 0.31),
      at([breaker.x + rotate([0.3, 0.66], breaker.angle)[0], breaker.y + rotate([0.3, 0.66], breaker.angle)[1]], side * 0.28),
      at([breaker.x + rotate([0.7, 0.58], breaker.angle)[0], breaker.y + rotate([0.7, 0.58], breaker.angle)[1]], side * 0.12),
      at([breaker.x + rotate([0.72, 0.34], breaker.angle)[0], breaker.y + rotate([0.72, 0.34], breaker.angle)[1]], side * 0.1),
    ] as Point[]] : []),
  ]);
}

const HOSES = { idle: 4, breaker: 6 };

function Arm({ machine, selection, instant }: { machine: RefObject<Machine>; selection: Selection; instant: boolean }) {
  const { arm, cylinders } = getKit();
  const boom = useRef<THREE.Group>(null);
  const stick = useRef<THREE.Group>(null);
  const coupler = useRef<THREE.Group>(null);
  const rocker = useRef<THREE.Group>(null);
  const link = useRef<THREE.Group>(null);
  const barrels = useRef<(THREE.Group | null)[]>([]);
  const rods = useRef<(THREE.Group | null)[]>([]);
  const hoses = useRef<THREE.Mesh>(null);
  const laid = useRef("");
  const hose = useMemo(() => hoseGeometry(HOSES.breaker), []);
  useFrame(() => {
    const pose = currentPose(machine.current);
    const frame = armFrame(pose);
    const put = (group: THREE.Group | null, [x, y]: Vec, angle: number, z = 0) => {
      if (!group) return;
      group.position.set(x, y, z);
      group.rotation.z = angle;
    };
    const toward = (a: Vec, b: Vec) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    put(boom.current, BOOM_PIVOT, frame.boomAngle);
    put(stick.current, frame.stickPivot, frame.stickAngle);
    put(coupler.current, frame.toolPivot, frame.toolAngle);
    CYLINDERS.forEach(({ pair, z }, index) => {
      const [from, to] = frame.cylinders[pair];
      put(barrels.current[index], from, toward(from, to), z);
      put(rods.current[index], to, toward(from, to), z);
    });
    const rodEnd = frame.cylinders.tool[1];
    put(rocker.current, frame.rockerPivot, toward(frame.rockerPivot, rodEnd));
    put(link.current, rodEnd, toward(rodEnd, frame.linkPin));
    const connected = machine.current.tool === "breaker" && !machine.current.down.breaker;
    const key = `${pose.boom.toFixed(4)}:${pose.stick.toFixed(4)}:${pose.tool.toFixed(4)}:${connected}`;
    if (hoses.current && laid.current !== key) {
      laid.current = key;
      layHoses(hoses.current.geometry, hoseRoutes(frame, connected ? placementOf(pose) : null), 0.024);
      const count = connected ? HOSES.breaker : HOSES.idle;
      hoses.current.geometry.setDrawRange(0, count * HOSE_RINGS * HOSE_SIDES * 6);
    }
  });
  return (
    <>
      <group ref={boom}>
        <Panel geometry={arm.boom} base={M.body} selected={selection.arm} instant={instant} />
        <Part geometry={arm.boomSteel} material={M.darkSteel} />
        <Part geometry={arm.boomPipes} material={M.darkSteel} shadow={false} />
      </group>
      <group ref={stick}>
        <Panel geometry={arm.stick} base={M.body} selected={selection.arm} instant={instant} />
        <Part geometry={arm.stickSteel} material={M.darkSteel} />
        <Part geometry={arm.stickPipes} material={M.darkSteel} shadow={false} />
      </group>
      {cylinders.map((parts, index) => (
        <group key={index}>
          <group ref={(group) => { barrels.current[index] = group; }}><Part geometry={parts.barrel} material={M.barrel} /></group>
          <group ref={(group) => { rods.current[index] = group; }}>
            <Part geometry={parts.rod} material={M.chrome} />
            <Part geometry={parts.eye} material={M.darkSteel} />
          </group>
        </group>
      ))}
      <group ref={rocker}><Part geometry={arm.rocker} material={M.darkSteel} /></group>
      <group ref={link}><Part geometry={arm.link} material={M.darkSteel} /></group>
      <mesh ref={hoses} geometry={hose} material={M.rubber} castShadow receiveShadow frustumCulled={false} />
      <group ref={coupler}><Panel geometry={arm.coupler} base={M.steel} selected={selection.coupler} instant={instant} /></group>
    </>
  );
}

function House({ machine, id, selection, worn, hours, instant, pick }: { machine: RefObject<Machine>; id: string; selection: Selection; worn?: boolean; hours: string; instant: boolean; pick: (part: keyof Selection) => ReturnType<typeof pickHandlers> }) {
  const { house, cab } = getKit();
  const lid = useRef<THREE.Group>(null);
  const door = useRef<THREE.Group>(null);
  useFrame(() => {
    if (lid.current) lid.current.rotation.z = machine.current.lid * 1.05;
    if (door.current) door.current.rotation.y = machine.current.door * 2.5;
  });
  return (
    <>
      <group {...pick("body")}>
        <Part geometry={house.deck} material={M.frame} />
        <Part geometry={house.tread} material={M.recess} shadow={false} />
        <Panel geometry={house.body} base={M.body} selected={selection.body} instant={instant} strength={0.72} />
        <group ref={lid} position={[LID_HINGE[0], LID_HINGE[1], 0]}>
          <Panel geometry={house.lid} base={M.body} selected={selection.body} instant={instant} strength={0.72} />
          <Part geometry={house.lidGrille} material={M.recess} shadow={false} />
          <Part geometry={house.lidLouvres} material={M.trim} shadow={false} />
        </group>
        <Part geometry={house.engine} material={M.darkSteel} />
        <Part geometry={house.filters} material={M.trim} />
        <Part geometry={house.grilles} material={M.recess} shadow={false} />
        <Part geometry={house.louvres} material={M.trim} shadow={false} />
        <Part geometry={house.hardware} material={M.darkSteel} />
        <Part geometry={house.counterweight} material={M.cast} />
        <Part geometry={house.tailLights} material={M.tail} shadow={false} />
        <Part geometry={house.exhaust} material={M.darkSteel} />
        <Part geometry={house.intake} material={M.trim} />
        <Part geometry={house.rails} material={M.trim} />
        <Part geometry={house.lampHousings} material={M.trim} />
        <Part geometry={house.lamps} material={M.lens} shadow={false} />
      </group>
      <group {...pick("sidePanel")}>
        <Panel geometry={house.sidePanel} base={M.body} selected={selection.sidePanel || selection.body} instant={instant} strength={0.72} />
        <Part geometry={house.panelHardware} material={M.darkSteel} shadow={false} />
        {worn && (
          <mesh position={[0.58, 1.52, 1.2765]} renderOrder={3} receiveShadow>
            <planeGeometry args={[1.02, 0.51]} />
            <meshStandardMaterial map={scuffTexture()} transparent roughness={0.6} depthWrite={false} polygonOffset polygonOffsetFactor={-3} />
          </mesh>
        )}
      </group>
      <group {...pick("body")}>
        <Part geometry={cab.frame} material={M.trim} />
        <Part geometry={cab.roof} material={M.body} />
        <Part geometry={cab.lowerPanel} material={M.body} />
        <Part geometry={cab.seat} material={M.seat} />
        <Part geometry={cab.controls} material={M.rubber} />
        <Part geometry={cab.mirror} material={M.trim} />
        <Part geometry={cab.wiper} material={M.rubber} shadow={false} />
        <mesh geometry={cab.glass} material={M.glass} />
        <group ref={door} position={[0, 0, CAB_LEFT]}>
          <Part geometry={cab.doorFrame} material={M.trim} />
          <Part geometry={cab.doorSkin} material={M.body} />
          <Part geometry={cab.doorHandle} material={M.darkSteel} />
          <mesh geometry={cab.doorGlass} material={M.glass} />
        </group>
        <group position={MONITOR.at} rotation={[0, MONITOR.turn, 0]}>
          <Panel geometry={cab.monitor} base={M.trim} selected={selection.meter} instant={instant} strength={1} />
          <mesh position={[0, 0, 0.002]}>
            <planeGeometry args={[0.3, 0.2]} />
            <meshBasicMaterial map={meterTexture(hours)} toneMapped={false} />
          </mesh>
        </group>
      </group>
      <Decal text={id} position={[-1.956, 1.62, 0]} rotation={[0, -Math.PI / 2, 0]} height={0.34} color="#e9e8e3" />
      <Decal text={id} position={[-0.43, 1.82, 1.2235]} height={0.15} />
      <Decal text={id} position={[-0.43, 1.82, -1.2235]} rotation={[0, Math.PI, 0]} height={0.15} />
    </>
  );
}

const NAME_AT: Vec = [3.85, 0.52];

export type ExcavatorProps = {
  id: string;
  machine: RefObject<Machine>;
  tools: Tool[];
  hours?: string;
  selection?: Selection;
  worn?: boolean;
  instant: boolean;
  // Render layer, for split views that show two machines in the same spot.
  layer?: number;
  onPick?: (part: keyof Selection) => void;
};

export function Excavator({ id, machine, tools, hours = "6,318 h", selection = {}, worn, instant, layer, onPick }: ExcavatorProps) {
  const root = useRef<THREE.Group>(null);
  const lower = useRef<THREE.Group>(null);
  const upper = useRef<THREE.Group>(null);
  const name = useRef<THREE.Group>(null);
  const toolGroups = useRef<Partial<Record<Tool, THREE.Group | null>>>({});
  const pick = (part: keyof Selection) => pickHandlers(onPick && (() => onPick(part)));
  useLayoutEffect(() => { if (layer !== undefined) root.current?.traverse((object) => object.layers.set(layer)); }, [layer]);
  useFrame(() => {
    const { place, joints, rock, down } = machine.current;
    root.current?.position.set(place.x, place.y, place.z);
    root.current?.rotation.set(0, place.heading, place.incline);
    lower.current?.rotation.set(0, 0, rock.value * 0.35);
    upper.current?.rotation.set(0, joints.swing.value, rock.value);
    if (name.current) name.current.rotation.z = joints.boom.value;
    for (const tool of tools) {
      const group = toolGroups.current[tool];
      if (!group) continue;
      const at = down[tool] ?? heldTool(machine.current);
      group.position.set(at.x * Math.cos(at.swing), at.y, -at.x * Math.sin(at.swing));
      group.rotation.set(0, at.swing, at.angle);
    }
  });
  return (
    <group ref={root}>
      <group ref={lower} {...pick("tracks")}><Tracks machine={machine} selected={selection.tracks} instant={instant} /></group>
      <group ref={upper}>
        <House machine={machine} id={id} selection={selection} worn={worn} hours={hours} instant={instant} pick={pick} />
        <group {...pick("arm")}><Arm machine={machine} selection={selection} instant={instant} /></group>
        <group ref={name} position={[BOOM_PIVOT[0], BOOM_PIVOT[1], 0]}>
          <Decal text={id} position={[NAME_AT[0], NAME_AT[1], ARM_Z + 0.2015]} rotation={[0, 0, -0.2]} height={0.3} />
          <Decal text={id} position={[NAME_AT[0], NAME_AT[1], ARM_Z - 0.2015]} rotation={[0, Math.PI, 0.2]} height={0.3} />
        </group>
      </group>
      {tools.map((tool) => (
        <group key={tool} ref={(group) => { toolGroups.current[tool] = group; }} {...pick("tool")}>
          {tool === "bucket"
            ? <Bucket selected={selection.tool} instant={instant} />
            : <Breaker selected={selection.tool} bracketSelected={selection.tool || selection.coupler} worn={worn} instant={instant} machine={machine} />}
        </group>
      ))}
    </group>
  );
}
