/* Seventeen pieces that lie in a yard and add up to a bridge: 13 to pay for (5 spans,
   4 piers, 2 abutments, the railings and the gate) and 4 that are free (the ramp).
   Metres. The bridge runs along x over a river between the two banks. */

import * as THREE from "three";
import { box, cylinder, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import type { Point } from "@/app/(landing)/industries/[industry]/stage";

export const SPAN = 4.2;
export const EDGE = (SPAN * 5) / 2;
export const DECK = 1.5;
export const WIDE = 3.4;
// The near bank sits 0.83 m below the deck, which a 10 m ramp climbs at 1 in 12.
export const RAMP = 10;
export const BANK = DECK - RAMP / 12;
export const WATER = -2.6;
const GIRDER = 0.56;
const SLAB = 0.22;
const SEAT = DECK - SLAB - GIRDER;
const HALF = WIDE / 2;

type Parts = { steel?: THREE.BufferGeometry; bars?: THREE.BufferGeometry; concrete?: THREE.BufferGeometry; mark?: THREE.BufferGeometry };
export type Pose = { at: Point; turn: Point };
export type Piece = { kind: "span" | "pier" | "abutment" | "ramp" | "rail" | "gate"; parts: Parts; yard: Pose; built: Pose; start: number; product: number; tall: number };

// Two plate girders with stiffeners and cross frames under a concrete deck.
function spanParts(): Parts {
  const steel: THREE.BufferGeometry[] = [];
  const reach = SPAN / 2 - 0.03;
  for (const z of [-HALF * 0.62, HALF * 0.62]) {
    steel.push(box([-reach, reach], [0, 0.045], [z - 0.15, z + 0.15], 0.006), box([-reach, reach], [GIRDER - 0.045, GIRDER], [z - 0.15, z + 0.15], 0.006), box([-reach, reach], [0.04, GIRDER - 0.04], [z - 0.014, z + 0.014], 0.004));
    for (let index = 0; index <= 6; index++) { const x = -reach + 0.06 + (index * (reach * 2 - 0.12)) / 6; steel.push(box([x - 0.012, x + 0.012], [0.04, GIRDER - 0.04], [z - 0.13, z + 0.13], 0.003)); }
  }
  for (const x of [-reach * 0.66, 0, reach * 0.66]) steel.push(box([x - 0.03, x + 0.03], [0.1, 0.16], [-HALF * 0.62, HALF * 0.62], 0.004), box([x - 0.03, x + 0.03], [GIRDER - 0.16, GIRDER - 0.1], [-HALF * 0.62, HALF * 0.62], 0.004));
  const concrete = [box([-SPAN / 2 + 0.01, SPAN / 2 - 0.01], [GIRDER, GIRDER + SLAB], [-HALF, HALF], 0.012)];
  for (const side of [-1, 1]) concrete.push(box([-SPAN / 2 + 0.01, SPAN / 2 - 0.01], [GIRDER + SLAB, GIRDER + SLAB + 0.12], side < 0 ? [-HALF, -HALF + 0.16] : [HALF - 0.16, HALF], 0.012));
  return { steel: merge(steel), concrete: merge(concrete) };
}

// Hammerhead pier: the cap carries both girders, one column goes down to the bed.
function pierParts(): Parts {
  const cap = new THREE.Shape([[-1.55, 0], [1.55, 0], [1.55, -0.3], [0.5, -0.72], [-0.5, -0.72], [-1.55, -0.3]].map(([x, y]) => new THREE.Vector2(x, y)));
  const head = new THREE.ExtrudeGeometry(cap, { depth: 0.74, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 }).translate(0, 0, -0.37).rotateY(Math.PI / 2);
  return {
    concrete: merge([head, new THREE.CylinderGeometry(0.42, 0.42, 3, 28).scale(0.8, 1, 1.15).translate(0, -2.1, 0), box([-0.6, 0.6], [-3.9, -3.5], [-0.9, 0.9], 0.02)]),
    steel: merge([-HALF * 0.62, HALF * 0.62].flatMap((z) => [-0.16, 0.16].map((x) => box([x - 0.1, x + 0.1], [0, 0.04], [z - 0.16, z + 0.16], 0.006)))),
    mark: merge([box([-0.39, 0.39], [-1.1, -1.02], [-0.5, 0.5], 0.01)]),
  };
}

const abutmentParts = (): Parts => ({
  concrete: merge([box([-0.6, 0.6], [-2.2, 0], [-HALF - 0.3, HALF + 0.3], 0.02), box([-0.6, -0.1], [0, GIRDER + SLAB], [-HALF - 0.3, HALF + 0.3], 0.02)]),
  mark: merge([box([0.6, 0.612], [-0.5, -0.4], [-HALF, HALF], 0.002)]),
});

// A quarter of the ramp, rising 1 in 12.
function rampParts(quarter: number): Parts {
  const length = RAMP / 4;
  const low = (quarter * length) / 12;
  const high = low + length / 12;
  const side = new THREE.Shape([[-length / 2 + 0.01, -0.3], [length / 2 - 0.01, -0.3], [length / 2 - 0.01, high], [-length / 2 + 0.01, low]].map(([x, y]) => new THREE.Vector2(x, y)));
  const kerb = new THREE.Shape([[-length / 2 + 0.01, low], [length / 2 - 0.01, high], [length / 2 - 0.01, high + 0.12], [-length / 2 + 0.01, low + 0.12]].map(([x, y]) => new THREE.Vector2(x, y)));
  const body = new THREE.ExtrudeGeometry(side, { depth: WIDE, bevelEnabled: false }).translate(0, 0, -HALF);
  const edges = [-HALF, HALF - 0.16].map((z) => new THREE.ExtrudeGeometry(kerb, { depth: 0.16, bevelEnabled: false }).translate(0, 0, z));
  const line = new THREE.BoxGeometry(length * 0.5, 0.012, 0.1).rotateZ(Math.atan(1 / 12)).translate(0, (low + high) / 2 + 0.006, 0);
  return { concrete: merge([body, ...edges]), mark: merge([line]) };
}

function railParts(): Parts {
  // A yellow handrail over plain galvanised bars.
  const top = box([-SPAN / 2 + 0.02, SPAN / 2 - 0.02], [1.0, 1.06], [-0.03, 0.03], 0.01);
  const bars: THREE.BufferGeometry[] = [box([-SPAN / 2 + 0.02, SPAN / 2 - 0.02], [0.1, 0.14], [-0.02, 0.02], 0.006)];
  for (let index = 0; index <= 3; index++) { const x = -SPAN / 2 + 0.06 + (index * (SPAN - 0.12)) / 3; bars.push(box([x - 0.03, x + 0.03], [0, 1.02], [-0.03, 0.03], 0.006)); }
  for (let index = 1; index < 33; index++) bars.push(cylinder(0.008, 0.88, "y", [-SPAN / 2 + (index * SPAN) / 33, 0.56, 0], 6));
  return { steel: top, bars: merge(bars) };
}

const gateParts = (): Parts => ({
  steel: merge([-HALF - 0.16, HALF + 0.16].flatMap((z) => [box([-0.1, 0.1], [0, 3.3], [z - 0.1, z + 0.1], 0.014), box([-0.22, 0.22], [0, 0.05], [z - 0.22, z + 0.22], 0.01)]).concat([box([-0.12, 0.12], [3.06, 3.36], [-HALF - 0.26, HALF + 0.26], 0.014)])),
  mark: merge([box([-0.135, -0.12], [3.14, 3.28], [-HALF, HALF], 0.002), box([0.12, 0.135], [3.14, 3.28], [-HALF, HALF], 0.002)]),
});

export function bridgePieces(): Piece[] {
  const span = spanParts();
  const pier = pierParts();
  const abutment = abutmentParts();
  const rail = railParts();
  const flat = Math.PI / 2;
  const yard = BANK + 0.16;
  const pieces: Omit<Piece, "start">[] = [];
  const add = (piece: Omit<Piece, "start" | "product">, product: number) => pieces.push({ ...piece, product });
  let product = 0;

  const abutments: Pose[] = [{ at: [-28.2, yard + 2.2, 2.3], turn: [0, 0.1, 0] }, { at: [-25, yard + 2.2, 2.6], turn: [0, -0.06, 0] }];
  abutments.forEach((pose, index) => add({ kind: "abutment", parts: abutment, yard: pose, built: { at: [index ? EDGE + 0.5 : -EDGE - 0.5, SEAT, 0], turn: [0, index ? Math.PI : 0, 0] }, tall: 1 }, product++));
  const piers: Point[] = [[-18.2, 0, -1.6], [-18, 0, 0.9], [-13.9, 0, -6.4], [-13.7, 0, -3.9]];
  piers.forEach(([x, , z], index) => add({ kind: "pier", parts: pier, yard: { at: [x + 1.9, yard + 0.5, z], turn: [0, 0, -flat] }, built: { at: [-EDGE + SPAN * (index + 1), SEAT - 0.04, 0], turn: [0, 0, 0] }, tall: 0.4 }, product++));
  const spans: [number, number, number][] = [[-29, -6.6, 0.05], [-24, -6.9, -0.04], [-19, -6.5, 0.03], [-28.8, -1.8, -0.05], [-23.8, -2.1, 0.06]];
  spans.forEach(([x, z, turn], index) => add({ kind: "span", parts: span, yard: { at: [x, yard, z], turn: [0, turn, 0] }, built: { at: [-EDGE + SPAN * (index + 0.5), SEAT, 0], turn: [0, 0, 0] }, tall: 0.9 }, product++));
  const ramps: [number, number, number][] = [[-21.6, 2.5, 0.08], [-18.2, 4.5, -0.1], [-23.6, 6.4, 0.04], [-20.4, 6.9, -0.05]];
  ramps.forEach(([x, z, turn], index) => add({ kind: "ramp", parts: rampParts(index), yard: { at: [x, yard + 0.3, z], turn: [0, turn, 0] }, built: { at: [-EDGE - 1.1 - RAMP + (RAMP / 4) * (index + 0.5), BANK, 0], turn: [0, 0, 0] }, tall: 0.8 }, product++));
  // One product, ten panels.
  for (let panel = 0; panel < 10; panel++) add({ kind: "rail", parts: rail, yard: { at: [-14.2, yard + 0.04 + panel * 0.075, -0.9 - (panel % 2) * 0.05], turn: [-flat, 0, 0] }, built: { at: [-EDGE + SPAN * ((panel % 5) + 0.5), DECK + 0.12, panel < 5 ? HALF - 0.08 : -HALF + 0.08], turn: [0, 0, 0] }, tall: 0.1 }, product);
  product++;
  add({ kind: "gate", parts: gateParts(), yard: { at: [-29.8, yard + 0.12, 6], turn: [0, 0, -flat] }, built: { at: [-EDGE - 0.4, DECK, 0], turn: [0, 0, 0] }, tall: 0.2 }, product++);

  const order: Record<Piece["kind"], number> = { abutment: 0.4, pier: 0.95, span: 2, ramp: 3.4, rail: 4.5, gate: 5.3 };
  const count: Partial<Record<Piece["kind"], number>> = {};
  return pieces.map((piece) => {
    const nth = count[piece.kind] ?? 0;
    count[piece.kind] = nth + 1;
    return { ...piece, start: order[piece.kind] + nth * (piece.kind === "rail" ? 0.09 : 0.27) };
  });
}
export const BUILT_BY = 7.1;

// How high someone's feet are on the way across.
export function pathHeight(x: number) {
  const foot = -EDGE - 1.1 - RAMP;
  return x < foot ? BANK : x < foot + RAMP ? BANK + (x - foot) / 12 : DECK;
}
