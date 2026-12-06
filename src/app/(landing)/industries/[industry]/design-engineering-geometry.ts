import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Point } from "./stage";

/* Geometry for the four Design & Engineering models, in metres. Each builder
   returns one merged geometry per material, so a scene stays a handful of draws. */

export type Range = [number, number];
type Geometry = THREE.BufferGeometry;

// A box with a softened arris, so edges catch light the way made things do.
export function box(x: Range, y: Range, z: Range, radius = 0.01): Geometry {
  const size: Point = [x[1] - x[0], y[1] - y[0], z[1] - z[0]];
  const soft = Math.min(radius, ...size.map((side) => side / 2.2));
  return new RoundedBoxGeometry(...size, 2, soft).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
}

export function block(x: Range, y: Range, z: Range): Geometry {
  return new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
}

export function cylinder(radius: number, length: number, axis: "x" | "y" | "z", center: Point, segments = 24): Geometry {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, segments);
  if (axis === "x") geometry.rotateZ(-Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return geometry.translate(...center);
}

const ring = (radius: number, tube: number, center: Point, segments = 48): Geometry =>
  new THREE.TorusGeometry(radius, tube, 8, segments).rotateX(Math.PI / 2).translate(...center);

export function merge(parts: Geometry[]): Geometry {
  const flat = parts.map((part) => {
    const plain = part.index ? part.toNonIndexed() : part;
    for (const name of Object.keys(plain.attributes)) if (name !== "position" && name !== "normal") plain.deleteAttribute(name);
    return plain;
  });
  return mergeGeometries(flat) ?? new THREE.BufferGeometry();
}

const series = (from: number, to: number, count: number) => Array.from({ length: count }, (_, index) => from + ((to - from) * index) / Math.max(1, count - 1));

/* Sheet metal is creased corner to corner to stop it drumming: four shallow
   triangles per face. Corners run anticlockwise seen from outside. */
function crossBreak(corners: Point[], rise: Point): Geometry {
  const middle = corners.reduce<Point>((sum, corner) => [sum[0] + corner[0] / 4, sum[1] + corner[1] / 4, sum[2] + corner[2] / 4], [0, 0, 0]);
  const apex = middle.map((value, axis) => value + rise[axis]);
  const positions = corners.flatMap((corner, index) => [...corner, ...corners[(index + 1) % 4], ...apex]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// A length of rectangular duct starting at x = 0, centred on its own axis.
export function ductSection(length: number, height: number, width: number): Geometry {
  const h = height / 2;
  const w = width / 2;
  const margin = 0.035;
  const x0 = margin;
  const x1 = length - margin;
  const y = h - margin * 0.6;
  const z = w - margin * 0.6;
  const crease = 0.01;
  return merge([
    box([0, length], [-h, h], [-w, w], 0.008),
    crossBreak([[x0, -y, w], [x1, -y, w], [x1, y, w], [x0, y, w]], [0, 0, crease]),
    crossBreak([[x0, y, -w], [x1, y, -w], [x1, -y, -w], [x0, -y, -w]], [0, 0, -crease]),
    crossBreak([[x0, h, z], [x1, h, z], [x1, h, -z], [x0, h, -z]], [0, crease, 0]),
    crossBreak([[x0, -h, -z], [x1, -h, -z], [x1, -h, z], [x0, -h, z]], [0, -crease, 0]),
    // The lock seam down one corner.
    box([0.01, length - 0.01], [h - 0.004, h + 0.011], [w - 0.016, w - 0.002], 0.003),
  ]);
}

// Two angle frames bolted face to face with a gasket between them.
export function ductFlange(height: number, width: number) {
  const h = height / 2;
  const w = width / 2;
  const lip = 0.032;
  const frame = (x: Range) => [
    box(x, [h, h + lip], [-w - lip, w + lip], 0.003),
    box(x, [-h - lip, -h], [-w - lip, w + lip], 0.003),
    box(x, [-h, h], [w, w + lip], 0.003),
    box(x, [-h, h], [-w - lip, -w], 0.003),
  ];
  const bolts = [-1, 1].flatMap((side) => [-1, 1].map((up) => cylinder(0.011, 0.05, "x", [0, up * (h + lip / 2), side * (w + lip / 2)], 6)));
  const cleats = [-0.5, 0, 0.5].map((at) => box([-0.02, 0.02], [h + lip - 0.012, h + lip + 0.006], [at * width * 0.6 - 0.035, at * width * 0.6 + 0.035], 0.003));
  return {
    steel: merge([...frame([-0.015, -0.003]), ...frame([0.003, 0.015]), ...bolts, ...cleats]),
    gasket: merge([block([-0.004, 0.004], [-h - lip + 0.004, h + lip - 0.004], [-w - lip + 0.004, w + lip - 0.004])]),
  };
}

const CHANNEL = 0.042;

// The trapeze under the duct: slotted channel, rubber pad, nuts and washers.
// The origin sits at the underside of the duct.
export function trapeze(reach: number) {
  const top = -0.008;
  const nut = (y: number, z: number) => [cylinder(0.018, 0.016, "y", [0, y, z], 6), cylinder(0.024, 0.004, "y", [0, y + (y > top - CHANNEL / 2 ? -0.01 : 0.01), z], 20)];
  return {
    channel: merge([
      box([-0.021, 0.021], [top - CHANNEL, top - CHANNEL + 0.005], [-reach - 0.06, reach + 0.06], 0.002),
      box([-0.021, -0.016], [top - CHANNEL, top], [-reach - 0.06, reach + 0.06], 0.002),
      box([0.016, 0.021], [top - CHANNEL, top], [-reach - 0.06, reach + 0.06], 0.002),
      box([-0.02, 0.02], [top - 0.004, top], [-reach - 0.05, reach + 0.05], 0.002),
    ]),
    nuts: merge([-reach, reach].flatMap((z) => [...nut(top + 0.013, z), ...nut(top - CHANNEL - 0.013, z)])),
    pad: box([-0.024, 0.024], [top, 0], [-reach + 0.09, reach - 0.09], 0.003),
  };
}
export const ROD_BELOW_DUCT = 0.008 + CHANNEL + 0.05;

// Anchor plate and nut where each rod meets the soffit; origin at the soffit.
export const rodAnchors = (reach: number) => merge([-reach, reach].flatMap((z) => [
  box([-0.03, 0.03], [-0.006, 0], [z - 0.03, z + 0.03], 0.002),
  cylinder(0.018, 0.016, "y", [0, -0.015, z], 6),
]));

// Cast beam with chamfered bottom corners.
export function castBeam(x: Range, y: Range, z: Range): Geometry {
  const chamfer = 0.022;
  const shape = new THREE.Shape([
    new THREE.Vector2(x[0], y[1]), new THREE.Vector2(x[0], y[0] + chamfer), new THREE.Vector2(x[0] + chamfer, y[0]),
    new THREE.Vector2(x[1] - chamfer, y[0]), new THREE.Vector2(x[1], y[0] + chamfer), new THREE.Vector2(x[1], y[1]),
  ]);
  return new THREE.ExtrudeGeometry(shape, { depth: z[1] - z[0], bevelEnabled: false }).translate(0, 0, z[0]);
}

// Cut ends of the reinforcement: main bars inside one link.
export function beamSteel(x: Range, y: Range, z: number): Geometry {
  const cover = 0.045;
  const inner = { x0: x[0] + cover, x1: x[1] - cover, y0: y[0] + cover, y1: y[1] - cover };
  const bars = (height: number, count: number) => series(inner.x0 + 0.02, inner.x1 - 0.02, count).map((at) => cylinder(0.0125, 0.012, "z", [at, height, z], 16));
  return merge([
    ...bars(inner.y0 + 0.02, 4), ...bars(inner.y1 - 0.02, 3),
    block([inner.x0 - 0.005, inner.x0], [inner.y0, inner.y1], [z - 0.004, z + 0.002]),
    block([inner.x1, inner.x1 + 0.005], [inner.y0, inner.y1], [z - 0.004, z + 0.002]),
    block([inner.x0, inner.x1], [inner.y0 - 0.005, inner.y0], [z - 0.004, z + 0.002]),
    block([inner.x0, inner.x1], [inner.y1, inner.y1 + 0.005], [z - 0.004, z + 0.002]),
  ]);
}

export const barEnds = (span: Range, y: number, z: number, spacing = 0.2) =>
  merge(Array.from({ length: Math.floor((span[1] - span[0]) / spacing) }, (_, index) => cylinder(0.007, 0.01, "z", [span[0] + (index + 0.5) * spacing, y, z], 12)));

/* Plant unit: origin at the middle of its base. */

type Fan = { x: number; z: number; radius: number };
export type UnitSize = { width: number; depth: number; height: number; fans: Fan[]; stubs: { y: number; z: number }[] };
export const STUB = 0.14;

function fanGuard({ x, z, radius }: Fan, y: number) {
  const rings = series(radius * 0.3, radius * 0.97, 7).map((size) => ring(size, 0.0035, [x, y, z]));
  const spokes = Array.from({ length: 4 }, (_, index) => new THREE.CylinderGeometry(0.004, 0.004, radius * 1.96, 8).rotateZ(Math.PI / 2).rotateY((index * Math.PI) / 4).translate(x, y - 0.005, z));
  return [...rings, ...spokes, cylinder(radius * 0.2, 0.012, "y", [x, y, z], 32)];
}

export function fanBlades(radius: number): Geometry {
  const blades = Array.from({ length: 5 }, (_, index) =>
    new THREE.BoxGeometry(radius * 0.66, 0.005, radius * 0.42).rotateX(0.42).translate(radius * 0.58, 0, 0).rotateY((index * Math.PI * 2) / 5));
  return merge([...blades, cylinder(radius * 0.26, 0.05, "y", [0, 0, 0], 32)]);
}

export function plantUnit({ width, depth, height, fans, stubs }: UnitSize) {
  const w = width / 2;
  const d = depth / 2;
  const base = 0.14;
  const deck = height - 0.05;
  const post = 0.045;
  const doorX = w - 0.4;
  const louvre: Range = [-w + 0.1, doorX - 0.05];
  const slatCount = Math.round((deck - base - 0.2) / 0.062);
  const slats = series(base + 0.12, deck - 0.1, slatCount).map((y) =>
    new THREE.BoxGeometry(louvre[1] - louvre[0], 0.056, 0.006).rotateX(-0.72).translate((louvre[0] + louvre[1]) / 2, y, d + 0.004));
  const coil: Range = [base + height * 0.5, deck - 0.08];
  const fins = series(-d + 0.11, d - 0.11, Math.round(depth * 17)).map((z) => block([w - 0.004, w + 0.006], coil, [z - 0.007, z + 0.007]));
  const posts = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(
    sx > 0 ? [w - post, w + 0.008] : [-w - 0.008, -w + post], [base, deck], sz > 0 ? [d - post, d + 0.008] : [-d - 0.008, -d + post], 0.008)));
  return {
    casing: merge([
      box([-w, w], [base, deck], [-d, d], 0.012),
      // Service door, proud of the casing.
      box([doorX, w - 0.07], [base + 0.06, deck - 0.06], [d, d + 0.014], 0.008),
      box([louvre[0] - 0.035, louvre[1] + 0.035], [base + 0.06, base + 0.085], [d - 0.01, d + 0.022], 0.005),
      box([louvre[0] - 0.035, louvre[1] + 0.035], [deck - 0.085, deck - 0.06], [d - 0.01, d + 0.022], 0.005),
      box([louvre[0] - 0.035, louvre[0]], [base + 0.06, deck - 0.06], [d - 0.01, d + 0.022], 0.005),
      box([louvre[1], louvre[1] + 0.035], [base + 0.06, deck - 0.06], [d - 0.01, d + 0.022], 0.005),
      ...slats,
    ]),
    trim: merge([
      ...posts,
      box([-w - 0.014, w + 0.014], [deck, height], [-d - 0.014, d + 0.014], 0.01),
      ...fans.map(({ x, z, radius }) => new THREE.LatheGeometry([[radius + 0.035, 0], [radius + 0.02, 0.02], [radius + 0.02, 0.085], [radius + 0.01, 0.092], [radius, 0.085], [radius, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 64).translate(x, height, z)),
    ]),
    dark: merge([
      box([-w + 0.005, w - 0.005], [0.035, base], [-d + 0.005, d - 0.005], 0.006),
      block([louvre[0], louvre[1]], [base + 0.08, deck - 0.08], [d - 0.002, d + 0.001]),
      block([w - 0.002, w + 0.0015], [coil[0] - 0.01, coil[1] + 0.01], [-d + 0.09, d - 0.09]),
      ...fans.map(({ x, z, radius }) => cylinder(radius, 0.004, "y", [x, height + 0.002, z], 64)),
    ]),
    steel: merge([
      ...fins,
      ...fans.flatMap((fan) => fanGuard(fan, height + 0.094)),
      box([doorX + 0.028, doorX + 0.046], [height * 0.5 - 0.06, height * 0.5 + 0.06], [d + 0.014, d + 0.04], 0.006),
      ...[0.2, 0.8].map((at) => cylinder(0.009, 0.07, "y", [w - 0.066, base + (deck - base) * at, d + 0.014], 12)),
    ]),
    rubber: merge([-1, 1].flatMap((sx) => [-1, 1].map((sz) => cylinder(0.045, 0.035, "y", [sx * (w - 0.09), 0.0175, sz * (d - 0.09)], 20)))),
    stubs: merge(stubs.flatMap(({ y, z }) => [
      cylinder(0.042, STUB, "x", [w + STUB / 2, y, z], 28),
      cylinder(0.074, 0.016, "x", [w + STUB - 0.008, y, z], 32),
      cylinder(0.066, 0.012, "x", [w + 0.006, y, z], 32),
      ...flangeBolts(w + STUB - 0.008, y, z),
    ])),
  };
}

const flangeBolts = (x: number, y: number, z: number) => Array.from({ length: 6 }, (_, index) => {
  const angle = (index / 6) * Math.PI * 2 + 0.3;
  return cylinder(0.007, 0.034, "x", [x, y + Math.sin(angle) * 0.058, z + Math.cos(angle) * 0.058], 6);
});

// Flange on the end of a pipe run, mating face at x = 0.
export const pipeFlange = () => merge([cylinder(0.074, 0.016, "x", [0.008, 0, 0], 32), cylinder(0.052, 0.04, "x", [0.034, 0, 0], 28), ...flangeBolts(0.008, 0, 0)]);

// Four slings up to one hook, origin at the top of the load.
export function slings(width: number, depth: number, rise = 1.1): Geometry {
  const up = new THREE.Vector3(0, 1, 0);
  const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
    const foot = new THREE.Vector3(sx * (width / 2 - 0.03), 0, sz * (depth / 2 - 0.03));
    const along = new THREE.Vector3(0, rise, 0).sub(foot);
    const turn = new THREE.Quaternion().setFromUnitVectors(up, along.clone().normalize());
    return new THREE.CylinderGeometry(0.006, 0.006, along.length(), 8).applyQuaternion(turn).translate(...foot.addScaledVector(along, 0.5).toArray());
  }));
  return merge([...legs, new THREE.TorusGeometry(0.035, 0.009, 10, 28).translate(0, rise + 0.03, 0), cylinder(0.008, 6, "y", [0, rise + 3.06, 0], 8)]);
}

/* Sectional water tank, origin at the middle of its base. */

export function sectionalTank(width: number, depth: number, height: number) {
  const w = width / 2;
  const d = depth / 2;
  const foot = 0.08;
  const lid = height - 0.05;
  const columns = 3;
  const rows = 2;
  const column = width / columns;
  const row = (lid - foot) / rows;
  const plate = (u: Range, v: Range, side: "front" | "back" | "right" | "left") => [[0.05, 0.012], [0.11, 0.026]].map(([inset, proud]) => {
    const a: Range = [u[0] + inset, u[1] - inset];
    const b: Range = [v[0] + inset, v[1] - inset];
    if (side === "front") return box(a, b, [d - 0.02, d + proud], 0.011);
    if (side === "back") return box(a, b, [-d - proud, -d + 0.02], 0.011);
    return side === "right" ? box([w - 0.02, w + proud], b, a, 0.011) : box([-w - proud, -w + 0.02], b, a, 0.011);
  });
  const rowsAt = Array.from({ length: rows }, (_, index): Range => [foot + index * row, foot + (index + 1) * row]);
  const columnsAt = Array.from({ length: columns }, (_, index): Range => [-w + index * column, -w + (index + 1) * column]);
  const ribs = [
    ...series(-w, w, columns + 1).map((x) => box([x - 0.012, x + 0.012], [foot, lid], [-d - 0.03, d + 0.03], 0.004)),
    ...series(foot, lid, rows + 1).map((y) => box([-w - 0.03, w + 0.03], [y - 0.012, y + 0.012], [-d - 0.03, d + 0.03], 0.004)),
  ];
  const bolts = columnsAt.flatMap((_, index) => index === 0 ? [] : series(foot + 0.07, lid - 0.07, 12).map((y) => cylinder(0.008, 0.044, "x", [-w + index * column, y, d + 0.02], 6)));
  return {
    body: merge([
      box([-w, w], [foot, lid], [-d, d], 0.01),
      ...rowsAt.flatMap((v) => [...columnsAt.flatMap((u) => plate(u, v, "front")), ...plate([-d, d], v, "right"), ...plate([-d, d], v, "left")]),
      ...ribs,
      box([-w - 0.035, w + 0.035], [lid, height], [-d - 0.035, d + 0.035], 0.014),
    ]),
    hatch: merge([
      cylinder(0.2, 0.05, "y", [-w + 0.45, height + 0.025, 0], 48),
      cylinder(0.215, 0.018, "y", [-w + 0.45, height + 0.055, 0], 48),
      box([-w + 0.38, -w + 0.52], [height + 0.06, height + 0.085], [-0.012, 0.012], 0.006),
      cylinder(0.035, 0.12, "y", [w - 0.3, height + 0.06, -0.12], 24),
      cylinder(0.055, 0.02, "y", [w - 0.3, height + 0.125, -0.12], 24),
    ]),
    steel: merge([
      ...bolts,
      cylinder(0.036, 0.2, "x", [w + 0.1, 0.24, 0.05], 24),
      cylinder(0.06, 0.016, "x", [w + 0.045, 0.24, 0.05], 28),
      cylinder(0.06, 0.016, "x", [w + 0.2, 0.24, 0.05], 28),
      cylinder(0.044, 0.07, "x", [w + 0.12, 0.24, 0.05], 24),
      cylinder(0.01, 0.08, "y", [w + 0.12, 0.3, 0.05], 12),
    ]),
    skid: merge([
      ...[-0.8, -0.25, 0.3, 0.85].map((at) => box([at * w * 0.94 - 0.03, at * w * 0.94 + 0.03], [0, foot], [-d - 0.02, d + 0.02], 0.005)),
      box([w + 0.11, w + 0.25], [0.335, 0.349], [0.042, 0.058], 0.005),
    ]),
  };
}

/* Walls with openings, extruded towards +z from z = 0. */

type Opening = { u: Range; v: Range };
export function wallPanel(u: Range, v: Range, thickness: number, openings: Opening[] = []): Geometry {
  const rectangle = (a: Range, b: Range) => [new THREE.Vector2(a[0], b[0]), new THREE.Vector2(a[1], b[0]), new THREE.Vector2(a[1], b[1]), new THREE.Vector2(a[0], b[1])];
  const shape = new THREE.Shape(rectangle(u, v));
  shape.holes = openings.map((opening) => new THREE.Path(rectangle(opening.u, opening.v).reverse()));
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
}

/* A window in its own frame: x along the wall from the middle of the opening,
   y up, z out of the wall, with z = 0 on the wall face. */

export function windowParts(width: number, sill: number, head: number) {
  const w = width / 2;
  const back = -0.15;
  const frame = (a: Range, b: Range, bar: number, z: Range) => [
    box(a, [b[1] - bar, b[1]], z, 0.006), box(a, [b[0], b[0] + bar], z, 0.006),
    box([a[0], a[0] + bar], b, z, 0.006), box([a[1] - bar, a[1]], b, z, 0.006),
  ];
  const lights: Range[] = width > 1 ? [[-w + 0.05, -0.022], [0.022, w - 0.05]] : [[-w + 0.05, w - 0.05]];
  return {
    frame: merge([
      ...frame([-w, w], [sill, head], 0.055, [back, back + 0.075]),
      ...(width > 1 ? [box([-0.03, 0.03], [sill, head], [back, back + 0.07], 0.006)] : []),
      ...lights.flatMap((light) => frame(light, [sill + 0.05, head - 0.05], 0.038, [back + 0.008, back + 0.052])),
    ]),
    glass: merge(lights.map((light) => block([light[0] + 0.03, light[1] - 0.03], [sill + 0.08, head - 0.08], [back + 0.026, back + 0.034]))),
    sill: box([-w, w], [sill - 0.07, sill + 0.004], [back + 0.06, 0.055], 0.01),
    blind: merge([
      block([-w + 0.05, w - 0.05], [head - 0.46, head - 0.04], [back - 0.05, back - 0.046]),
      cylinder(0.012, width - 0.1, "x", [0, head - 0.46, back - 0.048], 12),
    ]),
    room: merge([
      block([-w - 0.5, w + 0.5], [sill - 0.6, head + 0.3], [-1.5, -1.45]),
      block([-w - 0.5, w + 0.5], [sill - 0.62, sill - 0.6], [-1.5, -0.33]),
      block([-w - 0.52, -w - 0.5], [sill - 0.6, head + 0.3], [-1.5, -0.33]),
      block([w + 0.5, w + 0.52], [sill - 0.6, head + 0.3], [-1.5, -0.33]),
    ]),
  };
}
