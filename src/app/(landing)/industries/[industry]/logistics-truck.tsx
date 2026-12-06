"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, type RefObject } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CARGO, laneY, ROWS, rowX } from "./logistics-load-plan";
import { beat, easeInOut, easeSettle, grain, matte, metal, paint, type Point } from "./stage";

/* World axes: x runs from the front bulkhead to the rear door (the plan's x),
   z across the body (the plan's y), y up. The truck is backed onto a dock at
   deck height, so pallets leave the door level and stay on the plan's paths.
   The roof and near wall are cut away; dark caps mark the cut. */

export const DECK = 1.25;
const L = CARGO.length;
const W = CARGO.width;
const TOP = DECK + CARGO.height;
const DOCK_FACE = L + 0.12;
const DOCK_FAR = -1.6;

/* Geometry helpers. Everything is merged by material, so it is all non-indexed. */

export function block(min: Point, max: Point, radius = 0): THREE.BufferGeometry {
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as const;
  const geometry = radius ? new RoundedBoxGeometry(...size, 3, radius) : new THREE.BoxGeometry(...size).toNonIndexed();
  return geometry.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
}
export const merged = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts) ?? new THREE.BufferGeometry();

function cylinder(radius: number, length: number, at: Point, axis: "x" | "y" | "z", sides = 24) {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, sides).toNonIndexed();
  if (axis === "x") geometry.rotateZ(Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return geometry.translate(...at);
}

const shapeOf = (points: [number, number][]) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));

// A polygon with its corners rounded off.
function softShape(points: [number, number][], radius: number) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    const toward = ([nx, ny]: [number, number]): [number, number] => {
      const reach = radius / Math.hypot(nx - x, ny - y);
      return [x + (nx - x) * reach, y + (ny - y) * reach];
    };
    const enter = toward(points[(index + points.length - 1) % points.length]);
    const leave = toward(points[(index + 1) % points.length]);
    if (index === 0) shape.moveTo(...enter);
    else shape.lineTo(...enter);
    shape.quadraticCurveTo(x, y, ...leave);
  });
  shape.closePath();
  return shape;
}

// A side profile drawn in x and y, given width across the truck and soft edges.
function extruded(shape: THREE.Shape, z: [number, number], bevel = 0, crease = 0.5) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: z[1] - z[0] - bevel * 2, curveSegments: 20,
    bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 5,
  }).translate(0, 0, z[0] + bevel);
  return toCreasedNormals(geometry, crease);
}

// Lays a flat shape drawn as (across, up) onto a raked face of the cab.
function onFace(shape: THREE.Shape, foot: Point, up: [number, number], depth: number, proud: number) {
  const v = new THREE.Vector3(up[0], up[1], 0).normalize();
  const u = new THREE.Vector3(0, 0, 1);
  const normal = u.clone().cross(v);
  const basis = new THREE.Matrix4().makeBasis(u, v, normal).setPosition(new THREE.Vector3(...foot).addScaledVector(normal, proud));
  return toCreasedNormals(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }), 0.4).applyMatrix4(basis);
}

const bothSides = (make: (side: 1 | -1) => THREE.BufferGeometry[]) => ([1, -1] as const).flatMap(make);
// z measured outward from the truck's centreline, on either side.
const across = (side: 1 | -1, from: number, to: number): [number, number] => {
  const a = W / 2 + side * from;
  const b = W / 2 + side * to;
  return [Math.min(a, b), Math.max(a, b)];
};

// A box on both flanks of the truck, with z given as distance out from the centreline.
const flanks = (x: [number, number], y: [number, number], out: [number, number], radius = 0) => bothSides((side) => {
  const z = across(side, ...out);
  return [block([x[0], y[0], z[0]], [x[1], y[1], z[1]], radius)];
});

const SURFACES = {
  cab: paint("#335a52", 0.34),
  body: paint("#dfe0dc", 0.5),
  headboard: paint("#4a5255", 0.55),
  lining: matte("#c9cbc6", 0.62),
  rib: matte("#b4b7b3", 0.55),
  cut: matte("#2f3335", 0.75),
  plank: grain(new THREE.MeshStandardMaterial({ color: "#a5814f", roughness: 0.78, vertexColors: true }), [0.9, 16, 16], 0.2),
  bay: matte("#dcd3bf", 0.85),
  steel: metal("#9da2a5", 0.42),
  alloy: metal("#c6cacc", 0.34),
  chassis: paint("#25292b", 0.55),
  plastic: matte("#2b2e30", 0.66),
  rubber: grain(matte("#1c1e1f", 0.9), [9, 9, 9], 0.14),
  rim: new THREE.MeshPhysicalMaterial({ color: "#c4c8ca", roughness: 0.36, metalness: 0.55, clearcoat: 0.4 }),
  glazing: new THREE.MeshPhysicalMaterial({ roughness: 0.09, ior: 2, envMapIntensity: 1.2, vertexColors: true }),
  lamp: new THREE.MeshPhysicalMaterial({ color: "#eef1f2", roughness: 0.12, clearcoat: 1, emissive: "#ffffff", emissiveIntensity: 0.12 }),
  amber: new THREE.MeshPhysicalMaterial({ color: "#d27a17", roughness: 0.2, clearcoat: 1 }),
  lens: new THREE.MeshPhysicalMaterial({ color: "#7d1017", roughness: 0.2, clearcoat: 1 }),
  concrete: grain(matte("#a6a5a0", 0.94), [7, 7, 7], 0.1),
  joint: matte("#75746f", 0.95),
  safety: grain(matte("#d8a51a", 0.7), [7, 7, 7], 0.12),
};
type Surface = keyof typeof SURFACES;
type Parts = Partial<Record<Surface, THREE.BufferGeometry>>;
// Flat glass mirrors one even patch of the studio, so the sheen across it is painted in.
const GLASS = { low: new THREE.Color("#0a1013"), high: new THREE.Color("#6f8189") };
function sheen(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let index = 0; index < position.count; index++) {
    const level = THREE.MathUtils.clamp((position.getY(index) - 1.9 + (position.getX(index) + 1.9) * 0.45) * 0.95, 0, 1);
    color.copy(GLASS.low).lerp(GLASS.high, level).toArray(colors, index * 3);
  }
  return geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}
const partsOf = (groups: Partial<Record<Surface, THREE.BufferGeometry[]>>): Parts =>
  Object.fromEntries(Object.entries(groups).map(([surface, list]) => [surface, merged(list.map(plain))]));
function plain(geometry: THREE.BufferGeometry) {
  geometry.deleteAttribute("uv");
  return geometry;
}

function Solid({ parts }: { parts: Parts }) {
  return Object.entries(parts).map(([surface, geometry]) => <mesh key={surface} geometry={geometry} material={SURFACES[surface as Surface]} castShadow receiveShadow />);
}

/* Cab */

const AXLE = { front: -1.45, rear: 4.3 };
const WHEEL = 0.5;
const SCREEN_FOOT: [number, number] = [-2.4, 1.7];
const SCREEN_RAKE: [number, number] = [0.27, 0.92];
const CAB_HALF = 1.15;

function cabProfile() {
  const shape = new THREE.Shape();
  const arch = 0.63;
  const sill = 0.76;
  const start = Math.asin((sill - WHEEL) / arch);
  shape.moveTo(-0.24, sill);
  shape.lineTo(AXLE.front + Math.cos(start) * arch, sill);
  shape.absarc(AXLE.front, WHEEL, arch, start, Math.PI - start, false);
  shape.lineTo(-2.4, sill);
  shape.lineTo(-2.44, 1.5);
  shape.quadraticCurveTo(-2.445, 1.6, ...SCREEN_FOOT);
  shape.lineTo(SCREEN_FOOT[0] + SCREEN_RAKE[0], SCREEN_FOOT[1] + SCREEN_RAKE[1]);
  shape.quadraticCurveTo(-2.06, 2.83, -1.82, 2.85);
  shape.lineTo(-0.42, 2.9);
  shape.quadraticCurveTo(-0.24, 2.9, -0.24, 2.74);
  shape.closePath();
  return shape;
}

function deflectorProfile() {
  const shape = new THREE.Shape();
  shape.moveTo(-1.95, 2.82);
  shape.bezierCurveTo(-1.7, 3.2, -1.1, 3.5, -0.42, TOP - 0.08);
  shape.lineTo(-0.3, TOP - 0.1);
  shape.lineTo(-0.3, 2.82);
  shape.closePath();
  return shape;
}

const rect = (x: [number, number], y: [number, number]): [number, number][] => [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]];

function cabParts(): Parts {
  const side = (points: [number, number][], radius: number, proud: number) =>
    bothSides((hand) => [extruded(softShape(points, radius), across(hand, CAB_HALF + proud - 0.012, CAB_HALF + proud))]);
  const screen = (shape: THREE.Shape, depth: number, proud: number) => onFace(shape, [...SCREEN_FOOT, W / 2], SCREEN_RAKE, depth, proud);
  const arch = new THREE.Shape();
  arch.absarc(AXLE.front, WHEEL, 0.69, 0.4, Math.PI - 0.4, false);
  arch.absarc(AXLE.front, WHEEL, 0.6, Math.PI - 0.4, 0.4, true);
  return partsOf({
    cab: [
      extruded(cabProfile(), across(1, -CAB_HALF, CAB_HALF), 0.085, 0.6),
      extruded(deflectorProfile(), across(1, -0.98, 0.98), 0.1, 0.6),
      block([-2.56, 0.66, 0.06], [-2.2, 1.0, W - 0.06], 0.07),
    ],
    plastic: [
      block([-2.53, 0.36, 0.08], [-2.1, 0.68, W - 0.08], 0.06),
      block([-2.462, 1.08, 0.5], [-2.41, 1.6, W - 0.5], 0.02),
      ...side([[-2.25, 1.72], [-2, 2.62], [-1.07, 2.62], [-1.07, 1.72]], 0.07, 0.004),
      ...bothSides((hand) => [extruded(arch, across(hand, CAB_HALF - 0.12, CAB_HALF + 0.028))]),
      // Entry steps, door shut lines and handle.
      ...flanks([-2.36, -2.1], [0.38, 0.8], [CAB_HALF - 0.28, CAB_HALF + 0.015], 0.02),
      ...flanks([-0.985, -0.97], [1.0, 2.7], [CAB_HALF - 0.01, CAB_HALF + 0.002]),
      ...flanks([-2.0, -0.97], [2.69, 2.702], [CAB_HALF - 0.01, CAB_HALF + 0.002]),
      ...flanks([-1.28, -1.06], [1.5, 1.555], [CAB_HALF, CAB_HALF + 0.035], 0.015),
      // Black sill and rear quarter vent.
      ...flanks([-0.86, -0.25], [0.6, 0.94], [CAB_HALF - 0.2, CAB_HALF + 0.012], 0.02),
      ...[0, 1, 2, 3, 4].flatMap((slat) => flanks([-0.76, -0.4], [2.28 + slat * 0.05, 2.305 + slat * 0.05], [CAB_HALF - 0.01, CAB_HALF + 0.006])),
      // Headlamp surrounds.
      ...flanks([-2.568, -2.4], [0.715, 0.945], [0.66, 1.12], 0.03),
      // Mirrors on two arms.
      ...[1.88, 2.46].flatMap((y) => flanks([-2.22, -2.18], [y, y + 0.035], [CAB_HALF - 0.08, CAB_HALF + 0.2])),
      ...flanks([-2.28, -2.12], [1.82, 2.56], [CAB_HALF + 0.12, CAB_HALF + 0.34], 0.045),
      // Windscreen surround, sun visor and wipers.
      screen(softShape(rect([-1.06, 1.06], [0, 0.94]), 0.08), 0.008, 0.002),
      screen(softShape(rect([-1.02, 1.02], [0.9, 1.02]), 0.04), 0.11, 0),
      ...[-0.62, 0.12].map((z) => screen(shapeOf([[z, 0.07], [z + 0.72, 0.2], [z + 0.72, 0.222], [z, 0.1]]), 0.014, 0.016)),
    ],
    glazing: [
      screen(softShape(rect([-1, 1], [0.05, 0.89]), 0.06), 0.012, 0.006),
      ...side([[-2.19, 1.765], [-1.965, 2.58], [-1.11, 2.58], [-1.11, 1.765]], 0.05, 0.01),
    ].map(sheen),
    alloy: [
      ...[1.15, 1.245, 1.34, 1.435].map((y) => block([-2.478, y, 0.55], [-2.448, y + 0.03, W - 0.55], 0.008)),
      block([-2.475, 1.51, 1.1], [-2.445, 1.565, W - 1.1], 0.01),
      ...[0.46, 0.7].flatMap((y) => flanks([-2.34, -2.12], [y, y + 0.022], [CAB_HALF - 0.1, CAB_HALF + 0.03])),
      ...flanks([-2.122, -2.114], [1.87, 2.51], [CAB_HALF + 0.145, CAB_HALF + 0.315]),
    ],
    lamp: [
      ...flanks([-2.585, -2.4], [0.75, 0.91], [0.7, 0.98], 0.03),
      ...flanks([-2.545, -2.4], [0.46, 0.55], [0.8, 0.94], 0.02),
    ],
    amber: [
      ...flanks([-2.58, -2.4], [0.76, 0.9], [1.0, 1.09], 0.02),
      ...flanks([-2.06, -1.98], [1.5, 1.54], [CAB_HALF, CAB_HALF + 0.014], 0.006),
      ...[0.42, 0.86].flatMap((z) => flanks([-1.83, -1.74], [2.83, 2.885], [z, z + 0.1], 0.015)),
    ],
  });
}

/* Box body, cut open on the near side */

function plankParts() {
  const count = 12;
  const width = W / count;
  return merged(Array.from({ length: count }, (_, index) => {
    const plank = plain(block([0, DECK - 0.03, index * width + 0.003], [L + 0.02, DECK, (index + 1) * width - 0.003]));
    const shade = 0.88 + ((index * 37) % 11) * 0.022;
    return plank.setAttribute("color", new THREE.Float32BufferAttribute(new Array(plank.getAttribute("position").count * 3).fill(shade), 3));
  }));
}

// The ten pallet spaces, lined out on the boards.
function bayMarks() {
  const line = 0.009;
  const middle = (laneY[0] + 1 + laneY[1]) / 2;
  const [far, near] = [laneY[0] - 0.05, laneY[1] + 1.05];
  return [
    ...[far, middle, near].map((z) => block([0.04, DECK, z - line], [rowX(ROWS) - 0.02, DECK + 0.002, z + line])),
    ...Array.from({ length: ROWS }, (_, row) => block([rowX(row + 1) - 0.01 - line, DECK, far], [rowX(row + 1) - 0.01 + line, DECK + 0.002, near])),
  ];
}

function bodyParts(): Parts {
  const ribs = Array.from({ length: 10 }, (_, index) => 0.3 + index * 0.61);
  const rails = [0.62, 1.5];
  const slots = Array.from({ length: 50 }, (_, index) => 0.12 + index * 0.12);
  const markers = [0.5, 2.1, 3.7, 5.3];
  return {
    plank: plankParts(),
    ...partsOf({
      bay: bayMarks(),
      lining: [
        block([0, DECK, -0.02], [L, TOP, 0]),
        block([-0.02, DECK, 0], [0, TOP, W]),
      ],
      body: [
        block([-0.06, DECK - 0.17, -0.06], [L, TOP, -0.02]),
        block([-0.02, DECK, W], [L, DECK + 0.045, W + 0.05]),
        // The far rear door, folded flat against the body side.
        block([L - 1.2, DECK + 0.03, -0.14], [L + 0.04, TOP - 0.03, -0.09]),
      ],
      rib: [
        ...ribs.map((x) => block([x, DECK + 0.26, 0], [x + 0.05, TOP, 0.022])),
        ...[0.36, 0.8, 1.24, 1.68, 2.12].map((z) => block([0, DECK + 0.26, z - 0.025], [0.022, TOP, z + 0.025])),
      ],
      headboard: [block([-0.06, DECK - 0.17, -0.02], [-0.02, TOP, W + 0.05])],
      cut: [
        block([-0.06, TOP, -0.06], [L, TOP + 0.014, 0]),
        block([-0.06, TOP, 0], [0, TOP + 0.014, W + 0.05]),
        block([-0.06, DECK + 0.045, W + 0.05], [0, TOP + 0.014, W + 0.062]),
        block([0, DECK + 0.045, W], [L, DECK + 0.057, W + 0.05]),
        ...rails.flatMap((y) => slots.map((x) => block([x, DECK + y + 0.035, 0.03], [x + 0.05, DECK + y + 0.065, 0.0455]))),
      ],
      alloy: [
        // Kick plates, side rails and the rear door frame.
        block([0, DECK, 0], [L, DECK + 0.26, 0.012]),
        block([0, DECK, 0], [0.012, DECK + 0.26, W]),
        ...flanks([-0.06, L + 0.02], [DECK - 0.16, DECK - 0.01], [W / 2, W / 2 + 0.06], 0.012),
        ...flanks([L - 0.05, L + 0.07], [DECK - 0.16, TOP + 0.13], [W / 2 - 0.02, W / 2 + 0.075], 0.014),
        block([L - 0.05, TOP - 0.02, -0.07], [L + 0.07, TOP + 0.13, W + 0.07], 0.014),
      ],
      steel: [
        ...rails.map((y) => block([0.06, DECK + y, 0.022], [L - 0.08, DECK + y + 0.1, 0.044])),
        block([L - 0.03, DECK - 0.15, 0], [L + 0.055, DECK + 0.002, W]),
        ...bothSides((hand) => [0.3, 0.95, 1.6, 2.2].map((y) => cylinder(0.022, 0.14, [L + 0.075, DECK + y, W / 2 + hand * (W / 2 + 0.06)], "y", 12))),
      ],
      amber: markers.map((x) => block([x, DECK - 0.115, W + 0.055], [x + 0.1, DECK - 0.06, W + 0.072], 0.008)),
      lens: [0.2, W / 2 - 0.06, W - 0.32].map((z) => block([L + 0.06, TOP + 0.03, z], [L + 0.082, TOP + 0.08, z + 0.12], 0.01)),
    }),
  };
}

/* Chassis */

function chassisParts(): Parts {
  const rails = [0.82, W - 0.82];
  const floor = DECK - 0.16;
  const guard = new THREE.Shape();
  guard.absarc(AXLE.rear, WHEEL, 0.6, 0.12, Math.PI - 0.12, false);
  guard.absarc(AXLE.rear, WHEEL, 0.575, Math.PI - 0.12, 0.12, true);
  return partsOf({
    chassis: [
      ...rails.map((z) => block([-2.2, 0.82, z - 0.04], [L - 0.15, floor - 0.02, z + 0.04])),
      ...Array.from({ length: 11 }, (_, index) => block([0.1 + index * 0.6, floor - 0.02, 0.03], [0.17 + index * 0.6, DECK - 0.03, W - 0.03])),
      ...[0.3, 1.9, 3.2, 5.4].map((x) => block([x, 0.86, rails[0]], [x + 0.1, 1.0, rails[1]])),
      block([-2.2, 0.62, 0.75], [-0.35, 1.0, W - 0.75]),
      // Rear underrun bar on its hangers.
      block([L - 0.24, 0.44, 0.06], [L - 0.14, 0.56, W - 0.06], 0.015),
      ...rails.map((z) => block([L - 0.34, 0.5, z - 0.04], [L - 0.2, 0.9, z + 0.04])),
    ],
    plastic: [
      ...bothSides((hand) => [extruded(guard, across(hand, W / 2 - 0.66, W / 2 - 0.01))]),
      ...flanks([AXLE.rear + 0.6, AXLE.rear + 0.615], [0.24, 0.62], [W / 2 - 0.62, W / 2 - 0.05]),
      // Battery box, and the fuel tank's straps.
      block([1.95, 0.5, W - 0.6], [2.6, 0.98, W - 0.1], 0.03),
      ...[0.72, 1.42].map((x) => block([x, 0.43, W - 0.645], [x + 0.06, 0.965, W - 0.075], 0.14)),
    ],
    steel: [
      ...Object.values(AXLE).flatMap((x) => [
        cylinder(0.075, W - 0.4, [x, WHEEL, W / 2], "z"),
        ...rails.flatMap((z) => [0, 1, 2].map((leaf) => block([x - 0.5 + leaf * 0.11, 0.585 + leaf * -0.022 + 0.03, z - 0.035], [x + 0.5 - leaf * 0.11, 0.603 + leaf * -0.022 + 0.03, z + 0.035]))),
      ]),
      new THREE.SphereGeometry(0.2, 20, 14).toNonIndexed().translate(AXLE.rear, WHEEL, W / 2),
      cylinder(0.05, AXLE.rear + 0.6, [AXLE.rear / 2 - 0.4, 0.62, W / 2], "x", 14),
      cylinder(0.11, 0.9, [1.1, 0.72, 0.36], "x"),
      cylinder(0.11, 0.9, [2.2, 0.72, 0.36], "x"),
    ],
    alloy: [
      block([0.5, 0.44, W - 0.635], [1.75, 0.955, W - 0.085], 0.13),
      cylinder(0.05, 0.05, [0.62, 0.96, W - 0.22], "y"),
      // Side underrun bars.
      ...[0.46, 0.76].flatMap((y) => flanks([0.22, 3.58], [y, y + 0.09], [W / 2 - 0.035, W / 2 + 0.005], 0.012)),
      ...[0.4, 1.86, 3.3].flatMap((x) => flanks([x, x + 0.05], [0.44, floor], [W / 2 - 0.075, W / 2 - 0.035])),
    ],
    lens: flanks([L - 0.15, L - 0.1], [0.62, 0.74], [0.82, 1.14], 0.015),
  });
}

/* Wheels: ribbed tyres on steel rims, the rear pairs dished inward. */

const lathe = (points: [number, number][], sides = 72) => toCreasedNormals(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides), 0.5).rotateX(Math.PI / 2);

function tyre() {
  const tread = [-0.07, -0.024, 0.024, 0.07].flatMap((y): [number, number][] => [[0.5, y - 0.007], [0.484, y - 0.005], [0.484, y + 0.005], [0.5, y + 0.007]]);
  return lathe([[0.285, -0.12], [0.33, -0.138], [0.41, -0.142], [0.468, -0.13], [0.494, -0.108], ...tread, [0.494, 0.108], [0.468, 0.13], [0.41, 0.142], [0.33, 0.138], [0.285, 0.12]]);
}

function wheelParts(dished: boolean): Parts {
  const seat = dished ? -0.03 : 0.085;
  const ring = (count: number, radius: number, make: (x: number, y: number) => THREE.BufferGeometry) =>
    Array.from({ length: count }, (_, index) => make(Math.cos((index / count) * Math.PI * 2) * radius, Math.sin((index / count) * Math.PI * 2) * radius));
  return partsOf({
    rubber: [tyre()],
    rim: [lathe([[0.3, -0.12], [0.272, -0.1], [0.268, 0.02], [0.285, 0.128], [0.302, 0.134], [0.305, 0.126]]), lathe([[0.275, dished ? 0.0 : 0.02], [0.205, seat], [0.13, seat], [0.122, seat + 0.01]])],
    steel: [
      lathe([[0.118, seat], [0.11, seat + (dished ? 0.13 : 0.045)], [0.085, seat + (dished ? 0.155 : 0.07)], [0.0001, seat + (dished ? 0.16 : 0.074)]], 40),
      ...ring(8, 0.163, (x, y) => cylinder(0.015, 0.045, [x, y, seat + 0.015], "z", 6)),
    ],
    chassis: ring(8, 0.238, (x, y) => cylinder(0.023, 0.012, [x, y, (seat + (dished ? 0 : 0.02)) / 2 + (dished ? 0.002 : 0.004)], "z", 18)),
  });
}

function buildTruck() {
  return { cab: cabParts(), body: bodyParts(), chassis: chassisParts(), steer: wheelParts(false), drive: wheelParts(true) };
}
let truck: ReturnType<typeof buildTruck> | null = null;
const getTruck = () => (truck ??= buildTruck());

const WHEELS = [
  { x: AXLE.front, z: 0.2, far: true, drive: false }, { x: AXLE.front, z: W - 0.2, far: false, drive: false },
  { x: AXLE.rear, z: 0.17, far: true, drive: true }, { x: AXLE.rear, z: W - 0.17, far: false, drive: true },
  { x: AXLE.rear, z: 0.48, far: false, drive: true }, { x: AXLE.rear, z: W - 0.48, far: true, drive: true },
];

/* Arrival: the truck backs the last few metres on to the dock and rocks on its
   springs, then the leveller reaches out and drops its lip on the deck. */

const BACKING = 4.8;
const STOP = 0.64;
export const ARRIVAL_SECONDS = 2.5;

export function backingPose(t: number) {
  const run = beat(t, 0, STOP);
  const x = -BACKING * (1 - run) ** 2.3;
  const since = Math.max(0, t - STOP) * ARRIVAL_SECONDS;
  const brake = 0.0095 * easeInOut(beat(t, STOP * 0.45, STOP));
  return {
    x: x + (since > 0 ? 0.018 * Math.exp(-7 * since) * Math.sin(16 * since) : 0),
    // Braking in reverse tips the body towards the tail; it swings back once stopped.
    pitch: -brake * Math.exp(-4.6 * since) * Math.cos(12 * since),
  };
}
// The point on the arrival where the truck has covered `travelled` of the run, and
// then `settled` of what follows. Lets a truck that starts from rest pull away gently.
export const backingFrom = (travelled: number, settled: number) => (travelled < 1 ? STOP * (1 - (1 - travelled) ** (1 / 2.3)) : STOP + (1 - STOP) * settled);
export const PITCH_PIVOT = { x: 1.6, y: 0.8 };

export function Truck({ entrance, backs }: { entrance: RefObject<number>; backs: boolean }) {
  const parts = getTruck();
  const whole = useRef<THREE.Group>(null);
  const sprung = useRef<THREE.Group>(null);
  const wheels = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const pose = backingPose(backs ? entrance.current : 1);
    if (whole.current) whole.current.position.x = pose.x;
    if (sprung.current) sprung.current.rotation.z = pose.pitch;
    for (const wheel of wheels.current) if (wheel) wheel.rotation.z = -pose.x / WHEEL;
  }, -1);
  return (
    <group ref={whole}>
      <group ref={sprung} position={[PITCH_PIVOT.x, PITCH_PIVOT.y, 0]}>
        <group position={[-PITCH_PIVOT.x, -PITCH_PIVOT.y, 0]}>
          <Solid parts={parts.cab} />
          <Solid parts={parts.body} />
          <Solid parts={parts.chassis} />
        </group>
      </group>
      {WHEELS.map(({ x, z, far, drive }, index) => (
        <group key={index} position={[x, WHEEL, z]} ref={(group) => { wheels.current[index] = group; }}>
          <group rotation-y={far ? Math.PI : 0}><Solid parts={drive ? parts.drive : parts.steer} /></group>
        </group>
      ))}
    </group>
  );
}

/* Dock */

const PIT = { x: [DOCK_FACE, DOCK_FACE + 2] as const, z: [0.18, W - 0.18] as const };
const PLATE = { length: PIT.x[1] - PIT.x[0] - 0.05, lip: 0.24 };
const DOCK_END = 24;

function dockParts(near: number): Parts {
  const [pitStart, pitEnd] = PIT.x;
  const [pitFar, pitNear] = PIT.z;
  const strips: [number, number][] = [[DOCK_FAR, pitFar], [pitNear, near]];
  const paintTop = DECK + 0.003;
  return partsOf({
    concrete: [
      ...strips.map(([z0, z1]) => block([pitStart, 0, z0], [DOCK_END, DECK, z1])),
      block([pitEnd, 0, pitFar], [DOCK_END, DECK, pitNear]),
      block([pitStart + 0.1, 0, pitFar], [pitEnd, 0.7, pitNear]),
    ],
    joint: [
      ...[10.6, 14.6, 18.6].map((x) => block([x, DECK, DOCK_FAR], [x + 0.012, DECK + 0.001, near])),
      block([pitEnd + 0.06, DECK, W / 2 - 0.006], [DOCK_END, DECK + 0.001, W / 2 + 0.006]),
    ],
    steel: [
      ...strips.map(([z0, z1]) => block([pitStart - 0.012, DECK - 0.1, z0], [pitStart + 0.06, DECK + 0.004, z1])),
      block([pitStart, DECK - 0.1, near - 0.06], [DOCK_END, DECK + 0.004, near + 0.012]),
      block([pitEnd, DECK - 0.02, pitFar], [pitEnd + 0.05, DECK + 0.004, pitNear]),
    ],
    safety: [
      ...strips.map(([z0, z1]) => block([pitStart + 0.06, DECK, z0], [pitStart + 0.2, paintTop, z1 - (z1 === near ? 0.06 : 0)])),
      ...[pitFar - 0.1, pitNear + 0.03].map((z) => block([pitStart + 0.2, DECK, z], [pitEnd + 0.05, paintTop, z + 0.07])),
    ],
    rubber: [0, 1, 2, 3].flatMap((layer) => flanks([pitStart - 0.085, pitStart - 0.012], [0.72 + layer * 0.105, 0.815 + layer * 0.105], [W / 2 + 0.1, W / 2 + 0.42], 0.012)),
  });
}

function treadTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#8f8f8f";
    context.fillRect(0, 0, 128, 128);
    context.fillStyle = "#ffffff";
    for (const [x, y, turn] of [[32, 32, 1], [96, 32, -1], [32, 96, -1], [96, 96, 1]]) {
      context.save();
      context.translate(x, y);
      context.rotate((turn * Math.PI) / 4);
      context.beginPath();
      context.ellipse(0, 0, 30, 8, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 14);
  texture.anisotropy = 8;
  return texture;
}

function buildLeveller() {
  const width: [number, number] = [PIT.z[0] + 0.025, PIT.z[1] - 0.025];
  const tread = treadTexture();
  const plate = new THREE.MeshStandardMaterial({ color: "#8e9396", roughness: 0.46, metalness: 0.75, map: tread, bumpMap: tread, bumpScale: 1.5 });
  return {
    plate,
    top: block([-PLATE.length, -0.02, width[0]], [0, 0.004, width[1]]),
    skirt: merged([[width[0], width[0] + 0.015], [width[1] - 0.015, width[1]]].map(([z0, z1]) => block([-PLATE.length, -0.3, z0], [-0.1, -0.02, z1]))),
    lip: block([-PLATE.lip, -0.008, width[0] + 0.04], [0, 0.008, width[1] - 0.04]),
    hinge: cylinder(0.016, width[1] - width[0] - 0.06, [0, -0.006, W / 2], "z", 14),
  };
}
let leveller: ReturnType<typeof buildLeveller> | null = null;
const getLeveller = () => (leveller ??= buildLeveller());

const docks = new Map<number, Parts>();
function getDock(near: number) {
  const known = docks.get(near) ?? dockParts(near);
  docks.set(near, known);
  return known;
}

export function Dock({ near, entrance, backs }: { near: number; entrance: RefObject<number>; backs: boolean }) {
  const kit = getLeveller();
  const ramp = useRef<THREE.Group>(null);
  const lip = useRef<THREE.Group>(null);
  useFrame(() => {
    const t = backs ? entrance.current : 1;
    const raised = easeInOut(beat(t, 0.46, 0.7)) * (1 - easeSettle(beat(t, 0.78, 0.97)));
    if (ramp.current) ramp.current.rotation.z = -0.15 * raised - 0.003;
    // The lip hangs down until the plate is up, then swings out over the gap.
    if (lip.current) lip.current.rotation.z = (Math.PI / 2) * (1 - easeInOut(beat(t, 0.62, 0.8)));
  }, -1);
  return (
    <>
      <Solid parts={getDock(near)} />
      <group ref={ramp} position={[PIT.x[1] - 0.01, DECK, 0]}>
        <mesh geometry={kit.top} material={kit.plate} castShadow receiveShadow />
        <mesh geometry={kit.skirt} material={SURFACES.chassis} castShadow receiveShadow />
        <group ref={lip} position={[-PLATE.length, 0.004, 0]}>
          <mesh geometry={kit.lip} material={SURFACES.steel} castShadow receiveShadow />
          <mesh geometry={kit.hinge} material={SURFACES.chassis} />
        </group>
      </group>
    </>
  );
}
