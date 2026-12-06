/* Shapes for the property scenes, in metres: x west to east, z north to south,
   street at +z. Parts sharing a material are merged, and every vertex carries a
   shade so single tiles, slabs and leaves can differ in tone. */

import * as THREE from "three";
import type { Point, StopId } from "./property-services-model";

export type Range = [number, number];
export type Rect = { x: Range; z: Range };
export type Box = { x: Range; y: Range; z: Range };
export type Outline = [number, number][];
export type Parts = Record<string, THREE.BufferGeometry>;

// Repeatable randomness, so the same tree grows on every visit.
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const matrix = new THREE.Matrix4();
function facing([a, b, c]: Point[]): Point {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cross = new THREE.Vector3(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx).normalize();
  return [cross.x, cross.y, cross.z];
}
const UP = new THREE.Vector3(0, 1, 0);

function mesher() {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const triangle = (a: Point, b: Point, c: Point, normal: Point, shade: number) => {
    positions.push(...a, ...b, ...c);
    for (let corner = 0; corner < 3; corner++) { normals.push(...normal); colors.push(shade, shade, shade); }
  };
  // A flat convex face, wound anticlockwise as seen from outside.
  const face = (points: Point[], shade = 1, normal = facing(points)) => {
    for (let index = 1; index < points.length - 1; index++) triangle(points[0], points[index], points[index + 1], normal, shade);
  };
  // A box whose top edges are chamfered, so they catch the light.
  const box = ({ x: [x0, x1], y: [y0, y1], z: [z0, z1] }: Box, { shade = 1, bevel = 0 } = {}) => {
    const shoulder = y1 - bevel;
    const [a0, a1, c0, c1] = [x0 + bevel, x1 - bevel, z0 + bevel, z1 - bevel];
    face([[a0, y1, c1], [a1, y1, c1], [a1, y1, c0], [a0, y1, c0]], shade);
    face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], shade);
    face([[x0, y0, z1], [x1, y0, z1], [x1, shoulder, z1], [x0, shoulder, z1]], shade);
    face([[x1, y0, z0], [x0, y0, z0], [x0, shoulder, z0], [x1, shoulder, z0]], shade);
    face([[x1, y0, z1], [x1, y0, z0], [x1, shoulder, z0], [x1, shoulder, z1]], shade);
    face([[x0, y0, z0], [x0, y0, z1], [x0, shoulder, z1], [x0, shoulder, z0]], shade);
    if (!bevel) return;
    face([[x0, shoulder, z1], [x1, shoulder, z1], [a1, y1, c1], [a0, y1, c1]], shade);
    face([[x1, shoulder, z0], [x0, shoulder, z0], [a0, y1, c0], [a1, y1, c0]], shade);
    face([[x1, shoulder, z1], [x1, shoulder, z0], [a1, y1, c0], [a1, y1, c1]], shade);
    face([[x0, shoulder, z0], [x0, shoulder, z1], [a0, y1, c1], [a0, y1, c0]], shade);
  };
  const add = (geometry: THREE.BufferGeometry, shade = 1) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const position = flat.getAttribute("position");
    const normal = flat.getAttribute("normal");
    for (let index = 0; index < position.count; index++) {
      positions.push(position.getX(index), position.getY(index), position.getZ(index));
      normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
      colors.push(shade, shade, shade);
    }
    if (flat !== geometry) flat.dispose();
    geometry.dispose();
  };
  // A round bar between two points, with its own radius at each end.
  const rod = (from: Point, to: Point, start: number, end = start, { shade = 1, sides = 10 } = {}) => {
    const a = new THREE.Vector3(...from);
    const along = new THREE.Vector3(...to).sub(a);
    const length = along.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, along.clone().normalize());
    const geometry = new THREE.CylinderGeometry(end, start, length, sides);
    add(geometry.applyMatrix4(matrix.compose(a.addScaledVector(along, 0.5), turn, new THREE.Vector3(1, 1, 1))), shade);
  };
  const build = () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    return geometry;
  };
  return { triangle, face, box, add, rod, build };
}
type Mesher = ReturnType<typeof mesher>;

// One mesher per material name.
function partBook() {
  const meshers = new Map<string, Mesher>();
  const part = (name: string) => {
    const existing = meshers.get(name);
    if (existing) return existing;
    const created = mesher();
    meshers.set(name, created);
    return created;
  };
  const build = (): Parts => Object.fromEntries([...meshers].map(([name, item]) => [name, item.build()]));
  return { part, build };
}
type Book = ReturnType<typeof partBook>;

/* Layout. The 2D plan draws the same property at 1 unit = 10 cm. */

export const DRIVEWAY: Rect = { x: [-5, 1.5], z: [6.9, 13.1] };
export const PATIO: Rect = { x: [-1, 10], z: [-8.7, -4.1] };
export const PATH_OUTLINE: Outline = [[-8.4, -6.9], [-5.6, -6.9], [-5.6, 6.9], [-5, 6.9], [-5, 8.5], [-8.4, 8.5]];
const HOUSE: Rect = { x: [-5, 13], z: [-4.1, 4.5] };
const GARAGE: Rect = { x: [-5, 1.5], z: [4.5, 6.9] };
export const FENCE_Z = -1.3;
export const GATE: Range = [-8.4, -5.6];
export const STREET_Z: Range = [13.1, 18.1];
const FENCE_RUNS: [Outline[number], Outline[number]][] = [
  [[-8.4, FENCE_Z], [-17.6, FENCE_Z]],
  [[-17.6, FENCE_Z], [-17.6, -10.7]],
  [[-17.6, -10.7], [17.6, -10.7]],
  [[17.6, -10.7], [17.6, FENCE_Z]],
  [[17.6, FENCE_Z], [13, FENCE_Z]],
];
export const rectOutline = ({ x, z }: Rect): Outline => [[x[0], z[0]], [x[1], z[0]], [x[1], z[1]], [x[0], z[1]]];

/* Walls. A face is a wall plane; depth is measured outwards from it. */

type Face = { runs: "x" | "z"; at: number; out: 1 | -1 };
type Opening = { along: Range; y: Range };
const WALL = 0.3;

function on({ runs, at, out }: Face, along: Range, y: Range, [near, far]: Range): Box {
  const across: Range = out === 1 ? [at + near, at + far] : [at - far, at - near];
  return runs === "x" ? { x: along, y, z: across } : { x: across, y, z: along };
}
const widen = ([from, to]: Range, by: number): Range => [from - by, to + by];

function wall(book: Book, face: Face, along: Range, top: number, openings: Opening[], name = "wall") {
  const { box } = book.part(name);
  const depth: Range = [-WALL, 0];
  let cursor = along[0];
  for (const opening of [...openings].sort((a, b) => a.along[0] - b.along[0])) {
    if (opening.along[0] > cursor) box(on(face, [cursor, opening.along[0]], [0, top], depth));
    if (opening.y[0] > 0) box(on(face, opening.along, [0, opening.y[0]], depth));
    if (opening.y[1] < top) box(on(face, opening.along, [opening.y[1], top], depth));
    cursor = opening.along[1];
  }
  if (cursor < along[1]) box(on(face, [cursor, along[1]], [0, top], depth));
}

function plinth(book: Book, face: Face, along: Range, gaps: Range[]) {
  let cursor = along[0];
  const run = (from: number, to: number) => { if (to - from > 0.05) book.part("plinth").box(on(face, [from, to], [0, 0.34], [0, 0.035]), { bevel: 0.02 }); };
  for (const gap of [...gaps].sort((a, b) => a[0] - b[0])) { run(cursor, gap[0]); cursor = gap[1]; }
  run(cursor, along[1]);
}

// Frame, glazing bars and glass set back in the reveal, with a lit sill outside
// and curtains in front of a dark room inside.
function windowUnit(book: Book, face: Face, { along, y }: Opening, lights = 2, dressed = true) {
  const frame = book.part("frame");
  const depth: Range = [-0.17, -0.09];
  const bar = 0.07;
  frame.box(on(face, [along[0], along[0] + bar], y, depth));
  frame.box(on(face, [along[1] - bar, along[1]], y, depth));
  frame.box(on(face, along, [y[0], y[0] + bar], depth));
  frame.box(on(face, along, [y[1] - bar, y[1]], depth));
  for (let light = 1; light < lights; light++) {
    const at = along[0] + ((along[1] - along[0]) * light) / lights;
    frame.box(on(face, [at - 0.03, at + 0.03], y, depth));
  }
  book.part("glass").box(on(face, widen(along, -bar), widen(y, -bar), [-0.135, -0.125]));
  book.part("room").box(on(face, along, y, [-WALL - 0.02, -WALL + 0.02]));
  if (!dressed) return;
  const drape = (along[1] - along[0]) * 0.17;
  for (const [index, from] of [along[0] + bar, along[1] - bar - drape].entries()) {
    for (let fold = 0; fold < 4; fold++) {
      const at = from + (drape * fold) / 4;
      book.part("curtain").box(on(face, [at, at + drape / 4], widen(y, -bar), [-0.25 + ((fold + index) % 2) * 0.03, -0.2 + ((fold + index) % 2) * 0.03]), { shade: fold % 2 ? 0.92 : 1 });
    }
  }
  book.part("stone").box(on(face, widen(along, 0.09), [y[0] - 0.09, y[0]], [-0.1, 0.08]), { bevel: 0.02 });
}

function panelledDoor(book: Book, face: Face, { along, y }: Opening) {
  const frame = book.part("frame");
  const bar = 0.07;
  const depth: Range = [-0.16, -0.08];
  frame.box(on(face, [along[0], along[0] + bar], y, depth));
  frame.box(on(face, [along[1] - bar, along[1]], y, depth));
  frame.box(on(face, along, [y[1] - bar, y[1]], depth));
  const leaf: Range = widen(along, -bar);
  const boards = 7;
  const width = (leaf[1] - leaf[0]) / boards;
  for (let index = 0; index < boards; index++) {
    book.part("timber").box(on(face, [leaf[0] + index * width + 0.005, leaf[0] + (index + 1) * width - 0.005], [0.02, y[1] - bar], [-0.15, -0.11]), { shade: 0.94 + (index % 3) * 0.05 });
  }
  book.part("room").box(on(face, leaf, y, [-0.16, -0.145]));
  book.part("steel").box(on(face, [leaf[1] - 0.14, leaf[1] - 0.11], [0.75, 1.35], [-0.08, -0.05]));
}

function garageDoor(book: Book, face: Face, { along, y }: Opening) {
  book.part("frame").box(on(face, [along[0], along[0] + 0.08], y, [-0.14, -0.02]));
  book.part("frame").box(on(face, [along[1] - 0.08, along[1]], y, [-0.14, -0.02]));
  book.part("frame").box(on(face, along, [y[1] - 0.08, y[1]], [-0.14, -0.02]));
  book.part("room").box(on(face, along, y, [-0.2, -0.132]));
  const leaf: Range = widen(along, -0.09);
  const sections = 4;
  const columns = 4;
  const height = (y[1] - 0.1) / sections;
  const width = (leaf[1] - leaf[0]) / columns;
  for (let row = 0; row < sections; row++) {
    const from = 0.02 + row * height;
    book.part("door").box(on(face, leaf, [from, from + height - 0.018], [-0.16, -0.12]));
    for (let column = 0; column < columns; column++) {
      const at = leaf[0] + column * width;
      book.part("door").box(on(face, [at + 0.12, at + width - 0.12], [from + 0.1, from + height - 0.12], [-0.12, -0.117]), { shade: 0.88 });
    }
  }
  const middle = (along[0] + along[1]) / 2;
  book.part("steel").box(on(face, [middle - 0.16, middle + 0.16], [0.28, 0.31], [-0.1, -0.06]));
}

/* Roofs: real tiles, laid in courses that overlap the one below and cut to the hips. */

const TILE = { width: 0.36, course: 0.33, lift: 0.034, gap: 0.006 };

// Keeps the part of a convex polygon on the inner side of every edge of another.
function clip(subject: Outline, region: Outline): Outline {
  let output = subject;
  for (let index = 0; index < region.length && output.length; index++) {
    const a = region[index];
    const b = region[(index + 1) % region.length];
    const side = ([x, y]: Outline[number]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const input = output;
    output = [];
    input.forEach((point, at) => {
      const previous = input[(at + input.length - 1) % input.length];
      const inside = side(point);
      const before = side(previous);
      if (inside >= 0 !== before >= 0) {
        const t = before / (before - inside);
        output.push([previous[0] + (point[0] - previous[0]) * t, previous[1] + (point[1] - previous[1]) * t]);
      }
      if (inside >= 0) output.push(point);
    });
  }
  return output;
}

// `corners` starts with the two ends of the eave.
function tiledPlane(book: Book, corners: Point[], random: () => number) {
  const points = corners.map((corner) => new THREE.Vector3(...corner));
  const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
  if (normal.y < 0) normal.negate();
  let origin = points[0];
  let across = points[1].clone().sub(origin).normalize();
  let up = normal.clone().cross(across);
  if (up.y < 0) { origin = points[1]; across = across.negate(); up = normal.clone().cross(across); }
  let region: Outline = points.map((point) => {
    const offset = point.clone().sub(origin);
    return [offset.dot(across), offset.dot(up)];
  });
  const area = region.reduce((sum, [x, y], index) => { const [nx, ny] = region[(index + 1) % region.length]; return sum + x * ny - nx * y; }, 0);
  if (area < 0) region = region.reverse();
  const place = (u: number, v: number, lift: number): Point => [
    origin.x + across.x * u + up.x * v + normal.x * lift,
    origin.y + across.y * u + up.y * v + normal.y * lift,
    origin.z + across.z * u + up.z * v + normal.z * lift,
  ];
  book.part("underlay").face(region.map(([u, v]) => place(u, v, 0)));
  const tiles = book.part("tile");
  // Each tile kicks up slightly at its lower edge. Given outright, because a tile cut to a sliver has no reliable normal.
  const kick = normal.clone().addScaledVector(up, (TILE.lift - 0.004) / TILE.course).normalize();
  const tilted: Point = [kick.x, kick.y, kick.z];
  const reach = Math.max(...region.map(([u]) => u));
  const start = Math.min(...region.map(([u]) => u));
  const rise = Math.max(...region.map(([, v]) => v));
  for (let course = 0; course * TILE.course < rise; course++) {
    const low = course * TILE.course;
    const high = low + TILE.course;
    const lift = (v: number) => TILE.lift - ((v - low) / TILE.course) * (TILE.lift - 0.004);
    for (let u = start - (course % 2 ? TILE.width / 2 : 0); u < reach; u += TILE.width) {
      const tile = clip([[u + TILE.gap, low], [u + TILE.width - TILE.gap, low], [u + TILE.width - TILE.gap, high], [u + TILE.gap, high]], region);
      if (tile.length < 3) continue;
      const shade = 0.9 + random() * 0.18 + (random() > 0.94 ? 0.09 : 0);
      tiles.face(tile.map(([x, v]) => place(x, v, lift(v))), shade, tilted);
      const butt = tile.filter(([, v]) => v - low < 0.001).map(([x]) => x);
      if (butt.length < 2) continue;
      const [left, right] = [Math.min(...butt), Math.max(...butt)];
      tiles.face([place(left, low, 0), place(right, low, 0), place(right, low, TILE.lift), place(left, low, TILE.lift)], shade * 0.8);
    }
  }
}

// Ridge and hip cappings: short overlapping rounds running downhill.
function capping(book: Book, from: Point, to: Point, random: () => number) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const count = Math.max(1, Math.round(a.distanceTo(b) / 0.4));
  for (let index = 0; index < count; index++) {
    const start = a.clone().lerp(b, index / count);
    const end = a.clone().lerp(b, (index + 1.08) / count);
    book.part("tile").rod([start.x, start.y, start.z], [end.x, end.y, end.z], 0.085, 0.105, { shade: 0.86 + random() * 0.14, sides: 12 });
  }
}

type Eave = { along: "x" | "z"; from: number; to: number; at: number; out: 1 | -1; y: number };

// Fascia board with a square gutter hung on it.
function eaveTrim(book: Book, { along, from, to, at, out, y }: Eave, gutter = true) {
  const face: Face = { runs: along, at, out };
  book.part("trim").box(on(face, [from, to], [y - 0.21, y - 0.005], [-0.03, 0]));
  if (!gutter) return;
  book.part("gutter").box(on(face, [from, to], [y - 0.14, y - 0.035], [0, 0.115]));
  book.part("trough").box(on(face, widen([from, to], -0.015), [y - 0.036, y - 0.03], [0.012, 0.1]));
}

function downpipe(book: Book, points: Point[]) {
  const pipe = book.part("gutter");
  for (let index = 0; index < points.length - 1; index++) {
    pipe.rod(points[index], points[index + 1], 0.042, 0.042, { sides: 10 });
    pipe.add(new THREE.SphereGeometry(0.044, 10, 8).translate(...points[index + 1]));
  }
}

const EDGE = 0.05;

function hipRoof(book: Book, walls: Rect, top: number, rise: number, overhang: number, random: () => number) {
  const half = (walls.z[1] - walls.z[0]) / 2;
  const slope = rise / half;
  const reach = overhang + EDGE;
  const [x0, x1] = widen(walls.x, reach);
  const [z0, z1] = widen(walls.z, reach);
  const low = top - reach * slope;
  const eave = top - overhang * slope;
  const middle = (z0 + z1) / 2;
  const inset = half + reach;
  const A: Point = [x0, low, z0], B: Point = [x1, low, z0], C: Point = [x1, low, z1], D: Point = [x0, low, z1];
  const west: Point = [x0 + inset, top + rise, middle], east: Point = [x1 - inset, top + rise, middle];
  tiledPlane(book, [D, C, east, west], random);
  tiledPlane(book, [B, A, west, east], random);
  tiledPlane(book, [A, D, west], random);
  tiledPlane(book, [C, B, east], random);
  for (const corner of [A, D]) capping(book, west, corner, random);
  for (const corner of [B, C]) capping(book, east, corner, random);
  capping(book, west, east, random);
  book.part("trim").box({ x: widen(walls.x, overhang - 0.02), y: [eave - 0.2, eave - 0.17], z: widen(walls.z, overhang - 0.02) });
  return { eave, outer: { x: widen(walls.x, overhang), z: widen(walls.z, overhang) } };
}

// Ridge runs along `ridge`; both ends are gables with barge boards.
function gableRoof(book: Book, walls: Rect, top: number, rise: number, overhang: number, ridge: "x" | "z", ends: Range, random: () => number) {
  const across = ridge === "x" ? walls.z : walls.x;
  const half = (across[1] - across[0]) / 2;
  const slope = rise / half;
  const middle = (across[0] + across[1]) / 2;
  const at = (side: number, end: number, y: number): Point => (ridge === "x" ? [end, y, side] : [side, y, end]);
  for (const out of [-1, 1] as const) {
    const edge = middle + out * (half + overhang + EDGE);
    const low = top - (overhang + EDGE) * slope;
    tiledPlane(book, [at(edge, ends[0], low), at(edge, ends[1], low), at(middle, ends[1], top + rise), at(middle, ends[0], top + rise)], random);
    eaveTrim(book, { along: ridge, from: ends[0], to: ends[1], at: middle + out * (half + overhang), out, y: top - overhang * slope });
  }
  capping(book, at(middle, ends[0], top + rise), at(middle, ends[1], top + rise), random);
  return { eave: top - overhang * slope, slope, middle, half };
}

// Barge boards and upright timber cladding in a gable facing +z.
function cladGable(book: Book, walls: Rect, top: number, rise: number, overhang: number, reach: number) {
  const half = (walls.x[1] - walls.x[0]) / 2;
  const slope = rise / half;
  const middle = (walls.x[0] + walls.x[1]) / 2;
  const plane = walls.z[1];
  book.part("underlay").face([[walls.x[0], top, plane - 0.01], [walls.x[1], top, plane - 0.01], [middle, top + rise, plane - 0.01]]);
  const boards = 34;
  const width = (half * 2) / boards;
  for (let index = 0; index < boards; index++) {
    const left = walls.x[0] + index * width + 0.008;
    const right = left + width - 0.016;
    const height = (x: number) => Math.max(0.02, (half - Math.abs(x - middle)) * slope);
    const shade = 0.9 + ((index * 7) % 5) * 0.045;
    const [yl, yr] = [top + height(left), top + height(right)];
    const front = plane + 0.035;
    book.part("timber").face([[left, top - 0.05, front], [right, top - 0.05, front], [right, yr, front], [left, yl, front]], shade);
    book.part("timber").face([[right, top - 0.05, front], [right, top - 0.05, plane], [right, yr, plane], [right, yr, front]], shade * 0.85);
  }
  bargeBoards(book, (side, y, depth) => [middle + side, y, plane + reach - depth], half + overhang + EDGE, top + rise, slope, reach);
}

// The boards that finish a gable end. `place` puts a point on that end: how far
// from the middle, how high, and how far back towards the wall.
function bargeBoards(book: Book, place: (side: number, y: number, depth: number) => Point, span: number, peak: number, slope: number, reach: number) {
  const board = book.part("trim");
  const drop = 0.2;
  for (const out of [-1, 1]) {
    const low = peak - span * slope;
    const strip = (depth: number): Point[] => [place(out * span, low, depth), place(0, peak, depth), place(0, peak - drop, depth), place(out * span, low - drop, depth)];
    const under: Point[] = [place(out * span, low - drop, 0), place(0, peak - drop, 0), place(0, peak - drop, reach), place(out * span, low - drop, reach)];
    const end: Point[] = [place(out * span, low, 0), place(out * span, low - drop, 0), place(out * span, low - drop, 0.04), place(out * span, low, 0.04)];
    // Seen from either side depending on which way the gable faces, so both windings go in.
    for (const face of [strip(0), strip(0.04), under, end]) { board.face(face); board.face([...face].reverse()); }
  }
}

/* The Alder Lane house */

const SOUTH: Opening[] = [{ along: [5, 6.8], y: [0.95, 2.3] }, { along: [8, 9.8], y: [0.95, 2.3] }, { along: [11, 12.4], y: [0.95, 2.3] }];
const NORTH: Opening[] = [{ along: [-3.4, -1.8], y: [0.95, 2.3] }, { along: [0.5, 2.1], y: [0.95, 2.3] }, { along: [7, 8.6], y: [0.95, 2.3] }, { along: [10.5, 12.1], y: [0.95, 2.3] }];
const FRONT_DOOR: Opening = { along: [2.3, 3.4], y: [0, 2.2] };
const SIDELIGHT: Opening = { along: [3.4, 3.8], y: [0, 2.2] };
const PATIO_DOOR: Opening = { along: [3.6, 6], y: [0, 2.2] };
const GARAGE_DOOR: Opening = { along: [-4.4, 0.9], y: [0, 2.3] };

function alderHouse() {
  const body = partBook();
  const roof = partBook();
  const garage = partBook();
  const random = seeded(11);
  const top = 3;
  const south: Face = { runs: "x", at: HOUSE.z[1], out: 1 };
  const north: Face = { runs: "x", at: HOUSE.z[0], out: -1 };
  const west: Face = { runs: "z", at: HOUSE.x[0], out: -1 };
  const east: Face = { runs: "z", at: HOUSE.x[1], out: 1 };
  const garageFront: Face = { runs: "x", at: GARAGE.z[1], out: 1 };
  const garageEast: Face = { runs: "z", at: GARAGE.x[1], out: 1 };
  const westWindows: Opening[] = [{ along: [-3.4, -2], y: [1, 2.25] }, { along: [1.2, 2.4], y: [1, 2.25] }];
  const eastWindows: Opening[] = [{ along: [-2.4, -0.6], y: [0.95, 2.3] }];

  wall(body, south, HOUSE.x, top, [...SOUTH, FRONT_DOOR, SIDELIGHT]);
  wall(body, north, HOUSE.x, top, [...NORTH, PATIO_DOOR]);
  wall(body, west, HOUSE.z, top, westWindows);
  wall(body, east, HOUSE.z, top, eastWindows);
  wall(body, garageFront, GARAGE.x, 2.6, [GARAGE_DOOR]);
  wall(body, west, [HOUSE.z[1], GARAGE.z[1]], 2.6, []);
  wall(body, garageEast, GARAGE.z, 2.6, []);
  plinth(body, south, [GARAGE.x[1], HOUSE.x[1]], [[2.3, 3.8]]);
  plinth(body, north, HOUSE.x, [PATIO_DOOR.along]);
  plinth(body, west, [HOUSE.z[0], GARAGE.z[1]], []);
  plinth(body, east, HOUSE.z, []);
  plinth(body, garageFront, GARAGE.x, [GARAGE_DOOR.along]);
  plinth(body, garageEast, GARAGE.z, []);
  for (const opening of SOUTH) windowUnit(body, south, opening, 3);
  for (const opening of NORTH) windowUnit(body, north, opening);
  for (const opening of westWindows) windowUnit(body, west, opening);
  for (const opening of eastWindows) windowUnit(body, east, opening);
  windowUnit(body, south, SIDELIGHT, 1, false);
  windowUnit(body, north, PATIO_DOOR, 2, false);
  panelledDoor(body, south, FRONT_DOOR);
  garageDoor(body, garageFront, GARAGE_DOOR);
  body.part("stone").box({ x: [2, 4.1], y: [0, 0.16], z: [4.5, 5.7] }, { bevel: 0.025 });
  body.part("stone").box({ x: [3.5, 6.1], y: [0, 0.17], z: [-4.75, -4.1] }, { bevel: 0.025 });
  // Wall light by the front door, meter box on the side.
  body.part("frame").box({ x: [1.86, 1.98], y: [1.75, 2.05], z: [4.5, 4.62] });
  body.part("door").box({ x: [-5.12, -5], y: [0.75, 1.35], z: [5.1, 5.6] });

  const main = hipRoof(roof, HOUSE, top, 2.4, 0.42, random);
  const { outer, eave } = main;
  // The garage roof runs up into the middle of this eave.
  eaveTrim(roof, { along: "x", from: outer.x[0], to: -4.5, at: outer.z[1], out: 1, y: eave });
  eaveTrim(roof, { along: "x", from: 1, to: outer.x[1], at: outer.z[1], out: 1, y: eave });
  eaveTrim(roof, { along: "x", from: outer.x[0], to: outer.x[1], at: outer.z[0], out: -1, y: eave });
  eaveTrim(roof, { along: "z", from: outer.z[0], to: outer.z[1], at: outer.x[0], out: -1, y: eave });
  eaveTrim(roof, { along: "z", from: outer.z[0], to: outer.z[1], at: outer.x[1], out: 1, y: eave });
  const stack: Rect = { x: [7.2, 8.1], z: [-1.5, -0.8] };
  roof.part("plinth").box({ ...stack, y: [4.2, 6.35] });
  roof.part("stone").box({ x: widen(stack.x, 0.07), y: [6.35, 6.45], z: widen(stack.z, 0.07) }, { bevel: 0.025 });
  for (const x of [7.43, 7.87]) {
    roof.part("pot").rod([x, 6.44, -1.15], [x, 6.8, -1.15], 0.13, 0.1, { sides: 18 });
    roof.part("pot").rod([x, 6.8, -1.15], [x, 6.85, -1.15], 0.125, 0.125, { sides: 18 });
  }
  roof.part("gutter").rod([0.4, 4.2, -2], [0.4, 4.85, -2], 0.05);
  for (const [x, z, out] of [[HOUSE.x[1] - 0.16, HOUSE.z[1], 1], [HOUSE.x[0] + 0.16, HOUSE.z[0], -1], [HOUSE.x[1] - 0.16, HOUSE.z[0], -1]]) {
    downpipe(roof, [[x, eave - 0.12, z + out * 0.47], [x, eave - 0.26, z + out * 0.47], [x, eave - 0.5, z + out * 0.07], [x, 0.16, z + out * 0.07], [x, 0.07, z + out * 0.2]]);
  }

  const low = gableRoof(garage, GARAGE, 2.6, 1.5, 0.35, "z", [2.2, GARAGE.z[1] + 0.35], random);
  cladGable(garage, GARAGE, 2.6, 1.5, 0.35, 0.35);
  downpipe(garage, [[-5.4, low.eave - 0.12, 6.7], [-5.4, low.eave - 0.24, 6.7], [-5.07, low.eave - 0.46, 6.7], [-5.07, 0.16, 6.7], [-5.2, 0.07, 6.7]]);
  return { body: body.build(), roof: roof.build(), garage: garage.build() };
}

// The other two stops: same construction, plainer plans. Both face the side road.
function neighbourHouse(walls: Rect, roofed: "hip" | "gable", front: 1 | -1, seed: number) {
  const book = partBook();
  const random = seeded(seed);
  const top = 2.9;
  const street: Face = { runs: "z", at: front === 1 ? walls.x[1] : walls.x[0], out: front };
  const rear: Face = { runs: "z", at: front === 1 ? walls.x[0] : walls.x[1], out: front === 1 ? -1 : 1 };
  const south: Face = { runs: "x", at: walls.z[1], out: 1 };
  const north: Face = { runs: "x", at: walls.z[0], out: -1 };
  const [z0, z1] = walls.z;
  const [x0, x1] = walls.x;
  const door: Opening = { along: [z0 + 3.2, z0 + 4.3], y: [0, 2.2] };
  const streetWindows: Opening[] = [{ along: [z0 + 0.9, z0 + 2.5], y: [0.95, 2.3] }, { along: [z1 - 2.9, z1 - 0.9], y: [0.95, 2.3] }];
  const sides: Opening[] = [{ along: [x0 + 1.2, x0 + 2.8], y: [0.95, 2.3] }, { along: [x1 - 2.8, x1 - 1.2], y: [0.95, 2.3] }];
  wall(book, street, walls.z, top, [door, ...streetWindows]);
  wall(book, rear, walls.z, top, []);
  wall(book, south, walls.x, top, sides);
  wall(book, north, walls.x, top, []);
  for (const opening of streetWindows) windowUnit(book, street, opening);
  for (const opening of sides) windowUnit(book, south, opening);
  panelledDoor(book, street, door);
  plinth(book, street, walls.z, [door.along]);
  plinth(book, south, walls.x, []);
  const step = on(street, widen(door.along, 0.3), [0, 0.15], [0, 1]);
  book.part("stone").box(step, { bevel: 0.025 });
  if (roofed === "hip") {
    const { outer, eave } = hipRoof(book, walls, top, 2.3, 0.4, random);
    eaveTrim(book, { along: "x", from: outer.x[0], to: outer.x[1], at: outer.z[1], out: 1, y: eave });
    eaveTrim(book, { along: "x", from: outer.x[0], to: outer.x[1], at: outer.z[0], out: -1, y: eave });
    eaveTrim(book, { along: "z", from: outer.z[0], to: outer.z[1], at: outer.x[0], out: -1, y: eave });
    eaveTrim(book, { along: "z", from: outer.z[0], to: outer.z[1], at: outer.x[1], out: 1, y: eave });
  } else {
    gableRoof(book, walls, top, 2.4, 0.35, "x", widen(walls.x, 0.3), random);
    const middle = (z0 + z1) / 2;
    book.part("wall").face([[x1, top, z1], [x1, top, z0], [x1, top + 2.4, middle]]);
    book.part("wall").face([[x0, top, z0], [x0, top, z1], [x0, top + 2.4, middle]]);
    const half = (z1 - z0) / 2;
    for (const [end, out] of [[x1 + 0.3, 1], [x0 - 0.3, -1]]) bargeBoards(book, (side, y, depth) => [end - out * depth, y, middle + side], half + 0.35 + EDGE, top + 2.4, 2.4 / half, 0.3);
  }
  return book.build();
}

// Houses that aren't on the round: plain card massing, as on an architect's site model.
function contextHouse(walls: Rect) {
  const card = mesher();
  const reach = 0.35;
  const top = 2.8;
  const rise = 2;
  card.box({ ...walls, y: [0, top] });
  const [x0, x1] = widen(walls.x, reach);
  const [z0, z1] = widen(walls.z, reach);
  const middle = (z0 + z1) / 2;
  const inset = (z1 - z0) / 2;
  const A: Point = [x0, top, z0], B: Point = [x1, top, z0], C: Point = [x1, top, z1], D: Point = [x0, top, z1];
  const west: Point = [x0 + inset, top + rise, middle], east: Point = [x1 - inset, top + rise, middle];
  for (const face of [[D, C, east, west], [B, A, west, east], [A, D, west], [C, B, east], [A, B, C, D]] as Point[][]) card.face(face, 0.94);
  return card.build();
}

/* Hard landscaping: separate slabs with real joints, over a darker bed. */

function slabGrid(m: Mesher, area: Rect, columns: number, rows: number, y: Range, gap: number, bevel: number, spread: number, random: () => number) {
  const width = (area.x[1] - area.x[0]) / columns;
  const depth = (area.z[1] - area.z[0]) / rows;
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const x = area.x[0] + column * width;
      const z = area.z[0] + row * depth;
      m.box({ x: [x + gap / 2, x + width - gap / 2], y, z: [z + gap / 2, z + depth - gap / 2] }, { bevel, shade: 1 - spread / 2 + random() * spread });
    }
  }
}

const bed = (outline: Outline, top: number) => {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  return new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false }).rotateX(-Math.PI / 2);
};

function landscaping() {
  const random = seeded(5);
  const drive = mesher();
  slabGrid(drive, DRIVEWAY, 2, 3, [0, 0.06], 0.045, 0.018, 0.05, random);
  const patio = mesher();
  slabGrid(patio, PATIO, 18, 8, [0, 0.075], 0.026, 0.012, 0.16, random);
  const path = mesher();
  for (let index = 0; index < 10; index++) {
    const z = -6.72 + index * 1.36;
    slabGrid(path, { x: [-8.22, -5.78], z: [z, z + 1.2] }, 2, 1, [0, 0.07], 0.035, 0.014, 0.12, random);
  }
  slabGrid(path, { x: [-8.22, -5.1], z: [7.05, 8.34] }, 2, 1, [0, 0.07], 0.035, 0.014, 0.12, random);
  const gravel = mesher();
  gravel.add(bed(PATH_OUTLINE, 0.035));
  gravel.add(bed([[4.4, 4.5], [12.8, 4.5], [12.8, 5.75], [4.4, 5.75]], 0.05));
  const joints = mesher();
  joints.add(bed(rectOutline(DRIVEWAY), 0.048));
  joints.add(bed(rectOutline(PATIO), 0.064));
  const stones = mesher();
  // The floor slab, seen before the roof goes on.
  stones.box({ x: widen(HOUSE.x, -0.2), y: [0, 0.03], z: widen(HOUSE.z, -0.2) });
  stones.box({ x: widen(GARAGE.x, -0.2), y: [0, 0.03], z: [GARAGE.z[0] - 0.2, GARAGE.z[1] - 0.2] });
  for (const [x, z, turn] of [[2.95, 6.35, 0.05], [2.85, 7.25, -0.08], [2.55, 8.1, 0.12]]) {
    const stone = new THREE.BoxGeometry(1, 0.05, 0.62).rotateY(turn).translate(x, 0.02, z);
    stones.add(stone, 0.92 + random() * 0.12);
  }
  return { drive: drive.build(), patio: patio.build(), path: path.build(), gravel: gravel.build(), joints: joints.build(), stones: stones.build() };
}

/* Fence and gate */

export const PICKET_HEIGHT = 1.2;

function picketShape(width: number, height: number, depth: number) {
  const half = width / 2;
  const shape = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(half, height - half * 1.1), new THREE.Vector2(0, height), new THREE.Vector2(-half, height - half * 1.1)]);
  return new THREE.ExtrudeGeometry(shape, { depth: depth - 0.008, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelOffset: -0.004, bevelSegments: 1 }).translate(0, 0, -depth / 2 + 0.004);
}

// `order` is how far round the fence a part stands, from the gate, as 0 to 1.
export type FencePart = { x: number; z: number; turn: number; order: number };

function fence() {
  const pickets: FencePart[] = [];
  const posts: FencePart[] = [];
  const rails: { box: Box; order: number }[] = [];
  const lengths = FENCE_RUNS.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let passed = 0;
  FENCE_RUNS.forEach(([[x0, z0], [x1, z1]], run) => {
    const length = lengths[run];
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const at = (k: number): FencePart => ({ x: x0 + (x1 - x0) * k, z: z0 + (z1 - z0) * k, turn: alongX ? 0 : Math.PI / 2, order: (passed + length * k) / total });
    const bays = Math.max(1, Math.round(length / 2.3));
    for (let bay = 0; bay < bays; bay++) {
      if (bay > 0 || run === 0) posts.push(at(bay / bays));
      if (run > 0 && bay === 0) posts.push(at(0));
      const count = Math.round(length / bays / 0.165) - 1;
      for (let index = 1; index <= count; index++) pickets.push(at((bay + index / (count + 1)) / bays));
      const from = at(bay / bays);
      const to = at((bay + 1) / bays);
      for (const y of [0.3, 0.92]) {
        rails.push({
          order: from.order,
          box: alongX
            ? { x: [Math.min(from.x, to.x), Math.max(from.x, to.x)], y: [y, y + 0.08], z: [z0 - 0.055, z0 - 0.015] }
            : { x: [x0 + 0.015, x0 + 0.055], y: [y, y + 0.08], z: [Math.min(from.z, to.z), Math.max(from.z, to.z)] },
        });
      }
    }
    passed += length;
  });
  posts.push({ x: 13.08, z: FENCE_Z, turn: 0, order: 1 });

  const reach = mesher();
  for (const [[x0, z0], [x1, z1]] of FENCE_RUNS) reach.box({ x: widen([Math.min(x0, x1), Math.max(x0, x1)], 0.25), y: [0, 1.4], z: widen([Math.min(z0, z1), Math.max(z0, z1)], 0.25) });

  const post = mesher();
  post.box({ x: [-0.055, 0.055], y: [0, 1.3], z: [-0.055, 0.055] });
  post.box({ x: [-0.075, 0.075], y: [1.3, 1.345], z: [-0.075, 0.075] });
  post.face([[-0.06, 1.345, 0.06], [0.06, 1.345, 0.06], [0, 1.4, 0]]);
  post.face([[0.06, 1.345, 0.06], [0.06, 1.345, -0.06], [0, 1.4, 0]]);
  post.face([[0.06, 1.345, -0.06], [-0.06, 1.345, -0.06], [0, 1.4, 0]]);
  post.face([[-0.06, 1.345, -0.06], [-0.06, 1.345, 0.06], [0, 1.4, 0]]);
  return { pickets, posts, rails, reach: reach.build(), picket: picketShape(0.085, PICKET_HEIGHT, 0.024), post: post.build() };
}

// Ticks on the grass just outside the fence line: a strip to keep out of.
function exclusionTicks(offset: number) {
  const ticks = mesher();
  for (const [[x0, z0], [x1, z1]] of FENCE_RUNS) {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [dx, dz] = [(x1 - x0) / length, (z1 - z0) / length];
    for (let at = 0.3 + offset; at < length - 0.5; at += 1) {
      const corner = (along: number, across: number): Point => [x0 + dx * along - dz * across, 0.03, z0 + dz * along + dx * across];
      const points: Point[] = [corner(at, 0.14), corner(at + 0.2, 0.14), corner(at + 0.56, 0.6), corner(at + 0.36, 0.6)];
      ticks.face(orientUp(points));
    }
  }
  return ticks.build();
}
const orientUp = (points: Point[]) => (facing(points)[1] > 0 ? points : [...points].reverse());
function flatQuad(points: Point[]) {
  const [a, b, c, d] = orientUp(points);
  return [...a, ...b, ...c, ...a, ...c, ...d];
}
function flatGeometry(positions: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(positions.map((_, index) => (index % 3 === 1 ? 1 : 0)), 3));
  return geometry;
}

// Gate leaf, drawn closed along +x from its hinge at the origin.
function gate() {
  const width = GATE[1] - GATE[0] - 0.16;
  const leaf = mesher();
  const iron = mesher();
  const rail = (y: number) => leaf.box({ x: [0.02, width], y: [y, y + 0.09], z: [-0.045, -0.005] });
  rail(0.22);
  rail(0.92);
  leaf.rod([0.1, 0.3, -0.025], [width - 0.1, 0.95, -0.025], 0.034, 0.034, { sides: 4 });
  const count = 16;
  for (let index = 0; index < count; index++) leaf.add(picketShape(0.095, PICKET_HEIGHT - 0.06, 0.024).translate(0.07 + ((width - 0.12) * index) / (count - 1), 0.08, 0.01));
  for (const y of [0.265, 0.965]) {
    iron.box({ x: [-0.05, 0.62], y: [y - 0.022, y + 0.022], z: [0.022, 0.034] });
    iron.rod([-0.045, y - 0.06, 0.01], [-0.045, y + 0.06, 0.01], 0.022);
  }
  iron.box({ x: [width - 0.2, width + 0.05], y: [0.98, 1.02], z: [0.022, 0.045] });
  iron.add(new THREE.TorusGeometry(0.045, 0.011, 8, 18).translate(width - 0.16, 0.9, 0.045));
  const posts = mesher();
  for (const x of GATE) {
    posts.box({ x: [x - 0.08, x + 0.08], y: [0, 1.5], z: [FENCE_Z - 0.08, FENCE_Z + 0.08] });
    posts.box({ x: [x - 0.1, x + 0.1], y: [1.5, 1.56], z: [FENCE_Z - 0.1, FENCE_Z + 0.1] }, { bevel: 0.03 });
  }
  // The short panel that closes the gap between the gate and the house.
  posts.box({ x: [-5.52, -5.035], y: [0.3, 0.38], z: [FENCE_Z - 0.055, FENCE_Z - 0.015] });
  posts.box({ x: [-5.52, -5.035], y: [0.92, 1], z: [FENCE_Z - 0.055, FENCE_Z - 0.015] });
  for (const x of [-5.4, -5.26, -5.12]) posts.add(picketShape(0.085, PICKET_HEIGHT, 0.024).translate(x, 0, FENCE_Z));
  return { leaf: leaf.build(), iron: iron.build(), posts: posts.build() };
}

/* Planting: canopies of folded leaves over a dark core, shaded by how deep and
   how low each leaf sits. */

type Clump = { at: THREE.Vector3; radius: number };

function foliage(clumps: Clump[], count: number, size: number, random: () => number) {
  const leaves = mesher();
  const low = Math.min(...clumps.map(({ at, radius }) => at.y - radius));
  const high = Math.max(...clumps.map(({ at, radius }) => at.y + radius));
  const middle = clumps.reduce((sum, { at }) => sum.add(at), new THREE.Vector3()).divideScalar(clumps.length);
  const volume = clumps.reduce((sum, { radius }) => sum + radius * radius, 0);
  for (const { at, radius } of clumps) leaves.add(new THREE.IcosahedronGeometry(radius * 0.8, 2).translate(at.x, at.y, at.z), 0.5);
  const out = new THREE.Vector3();
  const point = new THREE.Vector3();
  const along = new THREE.Vector3();
  const side = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (const { at, radius } of clumps) {
    const share = Math.round((count * radius * radius) / volume);
    for (let index = 0; index < share; index++) {
      const up = random() * 2 - 1;
      const angle = random() * Math.PI * 2;
      const flat = Math.sqrt(1 - up * up);
      out.set(flat * Math.cos(angle), up, flat * Math.sin(angle));
      const depth = 0.78 + random() ** 0.6 * 0.3;
      point.copy(at).addScaledVector(out, radius * depth);
      if (clumps.some((other) => other.at !== at && point.distanceTo(other.at) < other.radius * 0.82)) continue;
      normal.copy(point).sub(middle).normalize().multiplyScalar(0.55).add(out);
      normal.x += (random() - 0.5) * 0.7; normal.y += (random() - 0.3) * 0.7; normal.z += (random() - 0.5) * 0.7;
      normal.normalize();
      along.set(random() - 0.5, random() - 0.6, random() - 0.5).cross(normal).normalize();
      side.copy(normal).cross(along);
      const length = size * (0.75 + random() * 0.6);
      const tip = (forward: number, across: number, lift: number): Point => [
        point.x + along.x * forward + side.x * across + normal.x * lift,
        point.y + along.y * forward + side.y * across + normal.y * lift,
        point.z + along.z * forward + side.z * across + normal.z * lift,
      ];
      const [a, b, c, d] = [tip(-length, 0, 0), tip(0, -length * 0.5, length * 0.16), tip(length, 0, -length * 0.1), tip(0, length * 0.5, length * 0.16)];
      const height = (point.y - low) / (high - low);
      const shade = (0.62 + height * 0.36) * (0.72 + (depth - 0.78) * 1.1) * (0.86 + random() * 0.3);
      const facing: Point = [normal.x, normal.y, normal.z];
      // Both windings share the outward normal, so a leaf seen from behind isn't lit as if upside down.
      leaves.triangle(a, b, c, facing, shade); leaves.triangle(a, c, d, facing, shade);
      leaves.triangle(a, c, b, facing, shade); leaves.triangle(a, d, c, facing, shade);
    }
  }
  return leaves.build();
}

function tree(seed: number, radius: number, trunk: number) {
  const random = seeded(seed);
  const wood = mesher();
  const clumps: Clump[] = [{ at: new THREE.Vector3(0, trunk + radius * 1.02, 0), radius: radius * 0.72 }];
  const limbs = 7;
  for (let index = 0; index < limbs; index++) {
    const angle = (index / limbs) * Math.PI * 2 + random() * 0.5;
    const reach = radius * (0.5 + random() * 0.16);
    const height = trunk + radius * (0.38 + random() * 0.95);
    clumps.push({ at: new THREE.Vector3(Math.cos(angle) * reach, height, Math.sin(angle) * reach), radius: radius * (0.4 + random() * 0.16) });
  }
  clumps.push({ at: new THREE.Vector3(radius * 0.12, trunk + radius * 1.62, -radius * 0.08), radius: radius * 0.42 });
  const fork: Point = [0.04, trunk * 0.72, -0.03];
  wood.rod([0, 0, 0], [0.01, trunk * 0.1, 0], radius * 0.125, radius * 0.085, { sides: 12 });
  wood.rod([0.01, trunk * 0.1, 0], fork, radius * 0.085, radius * 0.062, { sides: 12 });
  for (const clump of clumps) wood.rod(fork, [clump.at.x, clump.at.y, clump.at.z], radius * 0.045, radius * 0.016, { sides: 7 });
  return { wood: wood.build(), leaves: foliage(clumps, 4200, 0.1, random) };
}

function shrub(seed: number) {
  const random = seeded(seed);
  const clumps: Clump[] = Array.from({ length: 5 }, (_, index) => {
    const angle = (index / 5) * Math.PI * 2 + random();
    const reach = index === 0 ? 0 : 0.26;
    return { at: new THREE.Vector3(Math.cos(angle) * reach, 0.24 + random() * 0.12, Math.sin(angle) * reach), radius: 0.28 + random() * 0.08 };
  });
  return foliage(clumps, 900, 0.052, random);
}

/* Marks laid on the ground. Quads run in order round the outline, so drawing
   the first part of the index draws the first part of the line. */

export type StrokeStyle = "thin" | "full" | "dashed" | "corners";
const STROKE: Record<StrokeStyle, { width: number; dash?: [number, number] }> = {
  thin: { width: 0.09 }, full: { width: 0.2 }, dashed: { width: 0.11, dash: [0.42, 0.3] }, corners: { width: 0.2 },
};

export function strokeOutline(outline: Outline, style: StrokeStyle, y: number) {
  const { width, dash } = STROKE[style];
  const area = outline.reduce((sum, [x, z], index) => { const [nx, nz] = outline[(index + 1) % outline.length]; return sum + x * nz - nx * z; }, 0);
  const inward = area > 0 ? 1 : -1;
  const positions: number[] = [];
  let travelled = 0;
  outline.forEach(([x0, z0], index) => {
    const [x1, z1] = outline[(index + 1) % outline.length];
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [dx, dz] = [(x1 - x0) / length, (z1 - z0) / length];
    const step = 0.05;
    const reach = Math.min(1.1, length * 0.28);
    for (let at = 0; at < length; at += step) {
      const end = Math.min(length, at + step);
      const drawn = style === "corners" ? at < reach || at > length - reach - step : !dash || (travelled + at) % (dash[0] + dash[1]) < dash[0];
      if (!drawn) continue;
      const point = (along: number, across: number): Point => [x0 + dx * along - dz * inward * across, y, z0 + dz * along + dx * inward * across];
      positions.push(...flatQuad([point(at, 0), point(end, 0), point(end, width), point(at, width)]));
    }
    travelled += length;
  });
  return flatGeometry(positions);
}

/* Service van, facing +x */

export const WHEELBASE: Range = [-1.72, 1.78];
export const WHEEL_RADIUS = 0.37;
const VAN_SIDE = 0.98;

function van() {
  const book = partBook();
  const side = new THREE.Shape();
  side.moveTo(-2.74, 0.5);
  side.lineTo(-2.2, 0.4);
  side.absarc(WHEELBASE[0], WHEEL_RADIUS, 0.47, Math.PI * 0.98, 0.02 * Math.PI, true);
  side.lineTo(1.3, 0.4);
  side.absarc(WHEELBASE[1], WHEEL_RADIUS, 0.47, Math.PI * 0.98, 0.02 * Math.PI, true);
  side.lineTo(2.68, 0.42);
  side.quadraticCurveTo(2.84, 0.46, 2.84, 0.7);
  side.quadraticCurveTo(2.84, 1.02, 2.66, 1.12);
  side.lineTo(2.18, 1.34);
  side.lineTo(1.42, 2.14);
  side.quadraticCurveTo(1.28, 2.3, 0.98, 2.33);
  side.lineTo(-2.5, 2.36);
  side.quadraticCurveTo(-2.74, 2.36, -2.76, 2.12);
  side.closePath();
  const bevel = 0.1;
  const shell = new THREE.ExtrudeGeometry(side, { depth: VAN_SIDE * 2 - bevel * 2, bevelEnabled: true, bevelSize: bevel * 0.8, bevelThickness: bevel, bevelOffset: -bevel * 0.8, bevelSegments: 4, curveSegments: 18 });
  book.part("van").add(shell.translate(0, 0, -VAN_SIDE + bevel));

  // Glass follows the slope of the screen, then wraps the cab doors.
  const slope = new THREE.Vector3(2.18 - 1.42, 1.34 - 2.14, 0).normalize();
  const lift = new THREE.Vector3(-slope.y, slope.x, 0).multiplyScalar(0.012);
  const screen = (t: number, z: number): Point => [1.42 + (2.18 - 1.42) * t + lift.x, 2.14 + (1.34 - 2.14) * t + lift.y, z];
  book.part("screen").face([screen(0.97, 0.86), screen(0.97, -0.86), screen(0.06, -0.78), screen(0.06, 0.78)]);
  for (const out of [-1, 1]) {
    const pane = new THREE.Shape([new THREE.Vector2(2, 1.37), new THREE.Vector2(1.36, 2.05), new THREE.Vector2(0.62, 2.07), new THREE.Vector2(0.62, 1.33)]);
    book.part("screen").add(new THREE.ExtrudeGeometry(pane, { depth: 0.012, bevelEnabled: false }).translate(0, 0, out === 1 ? VAN_SIDE - 0.004 : -VAN_SIDE - 0.008));
    const strip = (x: Range, y: Range, name = "seam", proud = 0.006) => book.part(name).box({ x, y, z: out === 1 ? [VAN_SIDE - 0.01, VAN_SIDE + proud] : [-VAN_SIDE - proud, -VAN_SIDE + 0.01] });
    strip([0.5, 0.52], [0.48, 2.16]);
    strip([-0.92, -0.9], [0.48, 2.16]);
    strip([-2.36, -0.92], [1.5, 1.52]);
    strip([0.56, 0.74], [1.16, 1.2], "rubber", 0.03);
    strip([0.3, 0.46], [1.16, 1.2], "rubber", 0.03);
    strip([-1.15, 1.25], [0.5, 0.66], "rubber", 0.02);
    strip([-2.66, -2.26], [0.5, 0.66], "rubber", 0.02);
    book.part("rubber").box({ x: [1.74, 1.92], y: [1.36, 1.62], z: out === 1 ? [1.04, 1.24] : [-1.24, -1.04] });
    book.part("rubber").box({ x: [1.8, 1.86], y: [1.4, 1.46], z: out === 1 ? [0.9, 1.06] : [-1.06, -0.9] });
    book.part("lamp").box({ x: [2.6, 2.815], y: [0.86, 1.02], z: out === 1 ? [0.5, 0.86] : [-0.86, -0.5] });
    book.part("tail").box({ x: [-2.79, -2.7], y: [0.95, 1.5], z: out === 1 ? [0.78, 0.89] : [-0.89, -0.78] });
    // Roof bars and a ladder, so it reads as a trade van from above.
    book.part("rack").rod([-2.2, 2.5, out * 0.78], [0.7, 2.5, out * 0.78], 0.022);
    book.part("steel").rod([-2.35, 2.58, out * 0.2 - 0.3], [0.85, 2.58, out * 0.2 - 0.3], 0.028);
  }
  for (const x of [-2, -0.75, 0.5]) {
    book.part("rack").rod([x, 2.5, -0.82], [x, 2.5, 0.82], 0.022);
    for (const z of [-0.78, 0.78]) book.part("rack").rod([x, 2.3, z], [x, 2.5, z], 0.018);
  }
  for (let rung = 0; rung < 11; rung++) book.part("steel").rod([-2.2 + rung * 0.29, 2.58, -0.5], [-2.2 + rung * 0.29, 2.58, -0.1], 0.016);
  book.part("rubber").box({ x: [2.5, 2.88], y: [0.4, 0.62], z: [-0.88, 0.88] }, { bevel: 0.03 });
  book.part("rubber").box({ x: [-2.86, -2.5], y: [0.42, 0.6], z: [-0.88, 0.88] }, { bevel: 0.03 });
  book.part("rubber").box({ x: [2.7, 2.85], y: [0.7, 0.82], z: [-0.45, 0.45] });
  book.part("rubber").box({ x: [-2.4, 2.4], y: [0.3, 0.52], z: [-0.8, 0.8] });
  book.part("seam").box({ x: [-2.775, -2.7], y: [0.62, 2.1], z: [-0.01, 0.01] });
  return book.build();
}

function wheel() {
  const tyre = mesher();
  const profile = [[0.2, -0.11], [0.33, -0.12], [0.365, -0.09], [WHEEL_RADIUS, 0], [0.365, 0.09], [0.33, 0.12], [0.2, 0.11]].map(([x, y]) => new THREE.Vector2(x, y));
  tyre.add(new THREE.LatheGeometry(profile, 32).rotateX(Math.PI / 2));
  const rim = mesher();
  rim.add(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 16).rotateX(Math.PI / 2));
  rim.add(new THREE.TorusGeometry(0.21, 0.022, 8, 28).translate(0, 0, 0.09));
  rim.add(new THREE.TorusGeometry(0.21, 0.022, 8, 28).translate(0, 0, -0.09));
  for (let spoke = 0; spoke < 5; spoke++) rim.add(new THREE.BoxGeometry(0.2, 0.06, 0.17).translate(0.11, 0, 0).rotateZ((spoke / 5) * Math.PI * 2));
  tyre.add(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 24).rotateX(Math.PI / 2), 0.5);
  return { tyre: tyre.build(), rim: rim.build() };
}

/* Crew kit: the surface cleaner faces -z with its operator behind it. */

export const HIP = 0.9;
const KNEE = 0.43;

function crew() {
  const book = partBook();
  const hood = [[0, 0.2], [0.1, 0.2], [0.13, 0.165], [0.34, 0.145], [0.4, 0.11], [0.415, 0.035]].map(([x, y]) => new THREE.Vector2(x, y));
  book.part("hood").add(new THREE.LatheGeometry(hood.reverse(), 40));
  book.part("rubber").add(new THREE.CylinderGeometry(0.405, 0.4, 0.04, 40, 1, true).translate(0, 0.03, 0));
  book.part("steel").rod([0, 0.18, 0], [0, 0.28, 0], 0.035);
  for (const side of [-1, 1]) {
    book.part("steel").rod([side * 0.16, 0.15, 0.12], [side * 0.22, 0.98, 1.02], 0.016);
    book.part("rubber").rod([side * 0.22, 0.98, 1.02], [side * 0.22, 1.01, 1.16], 0.022);
    book.part("rubber").add(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16).rotateZ(Math.PI / 2).translate(side * 0.36, 0.05, 0.2));
  }
  book.part("steel").rod([-0.205, 0.78, 0.8], [0.205, 0.78, 0.8], 0.014);

  const back = 1.42;
  const torso = [[0.0, 0.86], [0.15, 0.87], [0.168, 0.95], [0.16, 1.08], [0.185, 1.25], [0.195, 1.37], [0.15, 1.46], [0.07, 1.5], [0.06, 1.54], [0, 1.54]].map(([x, y]) => new THREE.Vector2(x, y));
  book.part("jacket").add(new THREE.LatheGeometry(torso, 24).scale(1, 1, 0.66).translate(0, 0, back));
  for (const side of [-1, 1]) {
    book.part("jacket").add(new THREE.SphereGeometry(0.064, 14, 10).translate(side * 0.182, 1.39, back));
    book.part("jacket").rod([side * 0.19, 1.39, back], [side * 0.255, 1.14, back - 0.05], 0.06, 0.048, { sides: 14 });
    book.part("jacket").add(new THREE.SphereGeometry(0.049, 12, 8).translate(side * 0.255, 1.14, back - 0.05));
    book.part("jacket").rod([side * 0.255, 1.14, back - 0.05], [side * 0.222, 1.02, back - 0.27], 0.048, 0.036, { sides: 14 });
    book.part("rubber").add(new THREE.SphereGeometry(0.048, 12, 10).translate(side * 0.22, 1.01, back - 0.3));
  }
  book.part("skin").rod([0, 1.48, back], [0, 1.58, back - 0.01], 0.048);
  book.part("skin").add(new THREE.SphereGeometry(0.1, 20, 16).scale(0.92, 1.16, 1.04).translate(0, 1.65, back - 0.02));
  book.part("cap").add(new THREE.SphereGeometry(0.108, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.96, 0.95, 1.06).translate(0, 1.675, back - 0.015));
  book.part("cap").add(new THREE.CylinderGeometry(0.085, 0.085, 0.014, 18).scale(1, 1, 1.15).translate(0, 1.68, back - 0.12));

  const thigh = mesher();
  thigh.add(new THREE.SphereGeometry(0.09, 14, 10));
  thigh.rod([0, 0, 0], [0, -(HIP - KNEE), 0], 0.092, 0.066, { sides: 14 });
  const shin = mesher();
  shin.add(new THREE.SphereGeometry(0.067, 12, 10));
  shin.rod([0, 0, 0], [0, -KNEE + 0.07, 0], 0.066, 0.052, { sides: 14 });
  const boot = mesher();
  boot.add(new THREE.SphereGeometry(0.062, 14, 10).scale(0.9, 0.85, 1.9).translate(0, -KNEE + 0.055, -0.05));
  boot.rod([0, -KNEE + 0.06, 0], [0, -KNEE + 0.17, 0], 0.056, 0.058, { sides: 14 });
  return { body: book.build(), thigh: thigh.build(), shin: shin.build(), boot: boot.build(), back, knee: HIP - KNEE };
}

/* Camera on a tripod, looking along -z from the lens at the origin. */

function tripod(height: number) {
  const book = partBook();
  for (let leg = 0; leg < 3; leg++) {
    const angle = (leg / 3) * Math.PI * 2 + Math.PI / 2;
    const foot: Point = [Math.cos(angle) * 0.46, -height, Math.sin(angle) * 0.46 + 0.1];
    const head: Point = [Math.cos(angle) * 0.05, -0.3, Math.sin(angle) * 0.05 + 0.1];
    const middle: Point = [(foot[0] + head[0]) / 2, (foot[1] + head[1]) / 2, (foot[2] + head[2]) / 2];
    book.part("frame").rod(head, middle, 0.026, 0.026);
    book.part("steel").rod(middle, foot, 0.016, 0.016);
    book.part("rubber").add(new THREE.SphereGeometry(0.026, 10, 8).translate(...foot));
  }
  book.part("frame").rod([0, -0.36, 0.1], [0, -0.11, 0.1], 0.03);
  const body = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.16, -0.1), new THREE.Vector2(0.16, -0.1), new THREE.Vector2(0.16, 0.09), new THREE.Vector2(0.07, 0.09), new THREE.Vector2(0.045, 0.14), new THREE.Vector2(-0.045, 0.14), new THREE.Vector2(-0.07, 0.09), new THREE.Vector2(-0.16, 0.09)]), { depth: 0.1, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3 });
  book.part("camera").add(body.translate(0, 0, 0.06));
  book.part("camera").add(new THREE.CylinderGeometry(0.078, 0.085, 0.14, 28).rotateX(Math.PI / 2));
  book.part("steel").add(new THREE.TorusGeometry(0.076, 0.007, 8, 32).translate(0, 0, -0.07));
  book.part("screen").add(new THREE.SphereGeometry(0.068, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.35).rotateX(-Math.PI / 2).scale(1, 1, 0.5).translate(0, 0, -0.045));
  return book.build();
}

/* The neighbourhood: one block, with a back road so the van can always drive on. */

const ROAD = 5;
export const ROADS = { west: -22.5, east: 22.5, north: -29 };
export const BIRCH: Rect = { x: [-37, -28], z: [-19, -11.5] };
export const CEDAR: Rect = { x: [28.5, 37], z: [-25, -17.5] };
const CONTEXT: Rect[] = [{ x: [-16, -6], z: [-23, -16] }, { x: [3, 14], z: [-22.5, -15.5] }, { x: [-38, -30], z: [2, 9] }, { x: [30, 38.5], z: [0, 7] }];
const LANE = 1.15;
const STREET = (STREET_Z[0] + STREET_Z[1]) / 2;

// Driving on the right, anticlockwise. The van crosses to the near kerb for Alder Lane.
const CIRCUIT: Outline = [
  [ROADS.west - LANE, ROADS.north - LANE], [ROADS.west - LANE, STREET + LANE], [-15.4, STREET + LANE], [-5, STREET - LANE],
  [7.6, STREET - LANE], [15.4, STREET + LANE], [ROADS.east + LANE, STREET + LANE], [ROADS.east + LANE, ROADS.north - LANE],
];
export type Circuit = { length: number; step: number; x: number[]; z: number[]; heading: number[]; bend: number[]; stops: Record<StopId, number> };

function circuit(): Circuit {
  const path = new THREE.CurvePath<THREE.Vector2>();
  const points = CIRCUIT.map(([x, z]) => new THREE.Vector2(x, z));
  const rounded = points.map((point, index) => {
    const before = points[(index + points.length - 1) % points.length];
    const after = points[(index + 1) % points.length];
    const turn = Math.abs(before.clone().sub(point).angleTo(after.clone().sub(point)));
    const cut = turn < 2.2 ? 5.2 : 2.8;
    return { point, enter: point.clone().add(before.clone().sub(point).setLength(cut)), leave: point.clone().add(after.clone().sub(point).setLength(cut)) };
  });
  rounded.forEach((corner, index) => {
    const next = rounded[(index + 1) % rounded.length];
    // Pulling the handles in makes the bend closer to an arc than a plain quadratic.
    path.add(new THREE.CubicBezierCurve(corner.enter, corner.enter.clone().lerp(corner.point, 0.56), corner.leave.clone().lerp(corner.point, 0.56), corner.leave));
    path.add(new THREE.LineCurve(corner.leave, next.enter));
  });
  const length = path.getLength();
  const count = Math.round(length / 0.1);
  const step = length / count;
  const samples = path.getSpacedPoints(count);
  const x = samples.slice(0, count).map((point) => point.x);
  const z = samples.slice(0, count).map((point) => point.y);
  const heading = x.map((_, index) => Math.atan2(-(z[(index + 6) % count] - z[(index + count - 6) % count]), x[(index + 6) % count] - x[(index + count - 6) % count]));
  const bend = heading.map((_, index) => {
    const change = heading[(index + 8) % count] - heading[(index + count - 8) % count];
    return Math.atan2(Math.sin(change), Math.cos(change)) / (16 * step);
  });
  const nearest = (at: [number, number]) => x.reduce((best, _, index) => (Math.hypot(x[index] - at[0], z[index] - at[1]) < Math.hypot(x[best] - at[0], z[best] - at[1]) ? index : best), 0) * step;
  return {
    length, step, x, z, heading, bend,
    stops: { birch: nearest([ROADS.west - LANE, -12]), alder: nearest([4.2, STREET - LANE]), cedar: nearest([ROADS.east + LANE, -21]) },
  };
}

// The stretch of the circuit that is today's round, as a line down the lane.
function routeLine({ stops, step, x, z }: Circuit) {
  const positions: number[] = [];
  const first = Math.round(stops.birch / step);
  const last = Math.round(stops.cedar / step);
  const half = 0.17;
  const edge = (index: number, side: number): Point => {
    const [dx, dz] = [x[index + 1] - x[index - 1], z[index + 1] - z[index - 1]];
    const length = Math.hypot(dx, dz);
    return [x[index] - (dz / length) * half * side, 0.045, z[index] + (dx / length) * half * side];
  };
  for (let index = first; index < last; index++) {
    if ((index - first) % 16 > 10) continue;
    positions.push(...flatQuad([edge(index, -1), edge(index + 1, -1), edge(index + 1, 1), edge(index, 1)]));
  }
  return flatGeometry(positions);
}

/* The board everything stands on */

export type Board = { x: Range; z: Range };
export const PLOT_BOARD: Board = { x: [-20, 20], z: [-13.2, 17.4] };
export const BLOCK_BOARD: Board = { x: [-41, 41], z: [-34, 20.6] };
export const BOARD_DEPTH = 0.85;

function kerbLine(m: Mesher, along: "x" | "z", at: number, from: number, to: number, height = 0.11) {
  const count = Math.max(1, Math.round((to - from) / 0.95));
  const length = (to - from) / count;
  for (let index = 0; index < count; index++) {
    const run: Range = [from + index * length + 0.006, from + (index + 1) * length - 0.006];
    const across: Range = [at - 0.09, at + 0.09];
    m.box(along === "x" ? { x: run, y: [0, height], z: across } : { x: across, y: [0, height], z: run }, { bevel: 0.022, shade: 0.96 + ((index * 5) % 4) * 0.022 });
  }
}

function ground(board: Board, block: boolean) {
  const book = partBook();
  const [x0, x1] = board.x;
  book.part("lawn").box({ x: board.x, y: [-0.07, 0], z: board.z });
  book.part("base").box({ x: board.x, y: [-BOARD_DEPTH, -0.07], z: board.z });
  const road = book.part("road");
  const marking = book.part("marking");
  const kerb = book.part("kerb");
  const south = Math.min(STREET_Z[1], board.z[1]);
  road.box({ x: board.x, y: [0, 0.022], z: [STREET_Z[0], south] });
  for (let x = Math.ceil(x0 / 4) * 4 + 0.8; x < x1 - 2; x += 4) {
    if (block && Math.abs(Math.abs(x + 1) - ROADS.east) < ROAD / 2 + 0.4) continue;
    marking.box({ x: [x, x + 1.9], y: [0.022, 0.027], z: [STREET - 0.055, STREET + 0.055] });
  }
  const gaps: Range[] = [DRIVEWAY.x, ...(block ? [widen([ROADS.west, ROADS.west], ROAD / 2), widen([ROADS.east, ROADS.east], ROAD / 2)] : [])];
  const broken = (at: number, from: number, to: number, along: "x" | "z", breaks: Range[]) => {
    let cursor = from;
    for (const gap of [...breaks].sort((a, b) => a[0] - b[0])) { if (gap[0] > cursor) kerbLine(kerb, along, at, cursor, gap[0]); cursor = gap[1]; }
    if (cursor < to) kerbLine(kerb, along, at, cursor, to);
  };
  broken(STREET_Z[0] - 0.09, x0, x1, "x", gaps);
  kerbLine(kerb, "x", STREET_Z[0] - 0.09, DRIVEWAY.x[0], DRIVEWAY.x[1], 0.045);
  if (south === STREET_Z[1]) broken(STREET_Z[1] + 0.09, x0, x1, "x", []);
  if (!block) return book.build();

  const northEdge: Range = [ROADS.north - ROAD / 2, ROADS.north + ROAD / 2];
  for (const [center, house, out] of [[ROADS.west, BIRCH, -1], [ROADS.east, CEDAR, 1]] as const) {
    const span: Range = [center - ROAD / 2, center + ROAD / 2];
    road.box({ x: span, y: [0, 0.021], z: [northEdge[1], STREET_Z[0]] });
    for (let z = northEdge[1] + 2; z < STREET_Z[0] - 3; z += 4) marking.box({ x: [center - 0.055, center + 0.055], y: [0.021, 0.026], z: [z, z + 1.9] });
    const crossover: Range = [house.z[0] + 0.6, house.z[0] + 3.2];
    const outer = center + out * (ROAD / 2 + 0.09);
    broken(outer, northEdge[1] - ROAD, STREET_Z[0], "z", [[northEdge[0] - 0.1, northEdge[1]], crossover]);
    broken(center - out * (ROAD / 2 + 0.09), northEdge[1], STREET_Z[0], "z", []);
    kerbLine(kerb, "z", outer, crossover[0], crossover[1], 0.045);
    const near = out === -1 ? house.x[1] : house.x[0];
    const drive: Range = out === -1 ? [near + 0.9, outer - 0.1] : [outer + 0.1, near - 0.9];
    book.part("drive").box({ x: drive, y: [0, 0.05], z: crossover }, { bevel: 0.015 });
    book.part("drive").box({ x: out === -1 ? [near + 0.02, near + 0.9] : [near - 0.9, near - 0.02], y: [0, 0.05], z: [house.z[0] + 0.6, house.z[0] + 4.8] }, { bevel: 0.015, shade: 0.97 });
  }
  road.box({ x: board.x, y: [0, 0.022], z: northEdge });
  broken(northEdge[0] - 0.09, x0, x1, "x", []);
  broken(northEdge[1] + 0.09, x0, x1, "x", gaps.slice(1));
  return book.build();
}

/* Built once, the first time a scene needs them. */

const once = <T>(make: () => T) => {
  let value: T | undefined;
  return () => (value ??= make());
};

export const getHouse = once(alderHouse);
export const getLandscaping = once(landscaping);
export const getFence = once(fence);
export const getGate = once(gate);
export const getTicks = once(() => ({ sparse: exclusionTicks(0), dense: exclusionTicks(0.5) }));
export const getTrees = once(() => [tree(3, 2, 1.9), tree(19, 1.6, 1.6)]);
export const getShrubs = once(() => [shrub(4), shrub(9)]);
export const getVan = once(() => ({ body: van(), wheel: wheel() }));
export const getCrew = once(crew);
export const getTripod = once(() => tripod(1.55));
export const getPlot = once(() => ground(PLOT_BOARD, false));
export const getBlock = once(() => {
  const loop = circuit();
  return {
    ground: ground(BLOCK_BOARD, true), circuit: loop, route: routeLine(loop),
    birch: neighbourHouse(BIRCH, "gable", 1, 23), cedar: neighbourHouse(CEDAR, "hip", -1, 31), context: CONTEXT.map(contextHouse),
  };
});
