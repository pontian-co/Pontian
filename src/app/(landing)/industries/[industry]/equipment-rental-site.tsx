"use client";

/* Everywhere the excavator goes: the rental yard, the road, the low-loader and
   the quarry. Each place is a cut section standing on the studio floor. */

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec } from "./equipment-rental-geometry";
import { M, Panel, Part, both, merge, plate, rail, rbox, rod, span, type Range } from "./equipment-rental-machine";
import { grain, matte, metal, paint, useSpring, type Point } from "./stage";

export const SECTION = 0.35;

const S = {
  concrete: grain(matte("#adaeab", 0.9), [0.9, 0.9, 0.9], 0.1),
  joint: matte("#7f817f", 0.95),
  asphalt: grain(matte("#6c6e6f", 0.92), [2.4, 2.4, 2.4], 0.12),
  line: matte("#e4e3de", 0.7),
  fence: paint("#4d5356", 0.5),
  cladding: paint("#c9cbc9", 0.55),
  shutter: grain(metal("#a9adaf", 0.5), [0.6, 8, 8], 0.06),
  roof: paint("#5d6366", 0.5),
  ground: grain(new THREE.MeshStandardMaterial({ roughness: 0.97, vertexColors: true }), [1.9, 1.9, 1.9], 0.13),
  rock: grain(new THREE.MeshStandardMaterial({ roughness: 0.93, vertexColors: true, flatShading: true, side: THREE.DoubleSide }), [2.2, 3.4, 2.2], 0.16),
  boulder: grain(new THREE.MeshStandardMaterial({ color: "#958d80", roughness: 0.92, flatShading: true }), [2.6, 2.6, 2.6], 0.16),
  truck: paint("#545e63", 0.34),
  truckGlass: new THREE.MeshPhysicalMaterial({ color: "#10171b", roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04 }),
  deck: grain(matte("#8d7551", 0.88), [1.1, 10, 14], 0.2),
  tyre: matte("#222425", 0.82),
  rim: metal("#b5b8ba", 0.36),
};

function randomFrom(start: number) {
  let seed = start;
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}
const hash = (x: number, y: number) => { const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return value - Math.floor(value); };
function noise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = (x - ix) ** 2 * (3 - 2 * (x - ix));
  const fy = (y - iy) ** 2 * (3 - 2 * (y - iy));
  return (hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx) * (1 - fy) + (hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx) * fy;
}

/* Quarry: beds of stone stepping back in two benches, broken along joints. */

const BEDS = ["#b1a898", "#978d7f", "#c0b8a9", "#877e72", "#a79d8d", "#b9b0a0", "#9b9284"].map((color) => new THREE.Color(color));
const DUST = new THREE.Color("#b5ab99");
const SPOIL = new THREE.Color("#9b907f");

class Quads {
  positions: number[] = [];
  colors: number[] = [];
  add(a: Point, b: Point, c: Point, d: Point, color: THREE.Color, shade = 1) {
    this.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let index = 0; index < 6; index++) this.colors.push(color.r * shade, color.g * shade, color.b * shade);
  }
  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

export type QuarryArea = { x: Range; z: Range; toe: number; seed: number };
const BENCHES = [{ back: 0, height: 2.5 }, { back: 1.75, height: 2.3 }];

function rockFace({ x: [x0, x1], z: [back], toe, seed }: QuarryArea) {
  const random = randomFrom(seed);
  const quads = new Quads();
  const joints: number[] = [x0];
  while (joints[joints.length - 1] < x1 - 1.2) joints.push(joints[joints.length - 1] + 0.45 + random() ** 1.6 * 1.3);
  joints.push(x1);
  const blocks = joints.slice(1).map((right, index) => ({ left: joints[index], right, middle: (joints[index] + right) / 2 }));
  let base = 0;
  let below: number[] | null = null;
  BENCHES.forEach((bench, benchIndex) => {
    // Joints run the full height of a bench, so a column of blocks stands forward or back together.
    const column = blocks.map(({ middle }, index) => (noise(middle * 0.4 + seed, benchIndex * 7 + 3) - 0.5) * 1.15 + (hash(index, benchIndex + seed) - 0.5) * 0.3);
    let y = 0;
    let bed = 0;
    while (y < bench.height - 0.01) {
      const rise = 0.2 + random() ** 1.5 * 0.62;
      const top = bench.height - y - rise < 0.22 ? bench.height : y + rise;
      const color = BEDS[(benchIndex * 3 + bed) % BEDS.length];
      const set = toe - bench.back - (y / bench.height) * 0.4 - random() * 0.14;
      // A third of the joints stop at this bed, which leaves long slabs among the blocks.
      const slab = blocks.map((_, index) => index);
      for (let index = 1; index < blocks.length; index++) if (hash(index * 11, bed * 13 + benchIndex * 5 + seed) < 0.42) slab[index] = slab[index - 1];
      const faces = slab.map((first) => set + column[first] + (hash(first * 7 + 1, bed * 3 + benchIndex * 31 + seed) - 0.5) * 0.34);
      const [low, high] = [base + y, base + top];
      blocks.forEach(({ left, right }, index) => {
        const z = faces[index];
        const shade = 0.9 + hash(slab[index] * 3 + 5, bed + benchIndex * 9 + seed) * 0.2;
        const skew = (x: number, up: number) => (noise(x * 1.7 + up * 5, bed * 5 + benchIndex * 17 + seed) - 0.5) * 0.16;
        quads.add([left, low, z + skew(left, 0)], [right, low, z + skew(right, 0)], [right, high, z + skew(right, 1) - 0.05], [left, high, z + skew(left, 1) - 0.05], color, shade);
        const beside = index < blocks.length - 1 ? faces[index + 1] : back;
        if (slab[index + 1] !== slab[index]) quads.add([right, low, z + 0.05], [right, low, beside - 0.06], [right, high, beside - 0.06], [right, high, z + 0.05], color, shade * (beside > z ? 0.9 : 0.97));
        if (index === 0) quads.add([left, low, back], [left, low, z], [left, high, z], [left, high, back], color, 0.97);
        if (below) quads.add([left, low, below[index] + 0.04], [right, low, below[index] + 0.04], [right, low, z - 0.1], [left, low, z - 0.1], y === 0 ? DUST : color, shade);
      });
      below = faces;
      y = top;
      bed++;
    }
    base += bench.height;
  });
  const crest: number[] = below ?? [];
  blocks.forEach(({ left, right }, index) => quads.add([left, base, crest[index]], [right, base, crest[index]], [right, base, back], [left, base, back], DUST, 1.02));
  quads.add([x1, 0, back], [x0, 0, back], [x0, base, back], [x1, base, back], SPOIL);
  return quads.geometry();
}

// Worked ground: level along the haul road, loose and uneven either side of it.
function quarryGround({ x: [x0, x1], z: [z0, z1], seed }: QuarryArea) {
  const columns = Math.round((x1 - x0) / 0.35);
  const rows = Math.round((z1 - z0) / 0.35);
  const top = new THREE.PlaneGeometry(x1 - x0, z1 - z0, columns, rows).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const positions = top.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(positions.count * 3);
  const color = new THREE.Color();
  const height = (x: number, z: number) => {
    const loose = THREE.MathUtils.smoothstep(Math.abs(z), 2.4, 4);
    return -0.02 + (noise(x * 0.8 + seed, z * 0.8) * 0.16 + noise(x * 2.3, z * 2.3 + seed) * 0.05 - 0.07) * loose;
  };
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index);
    const z = positions.getZ(index);
    positions.setY(index, height(x, z));
    const track = Math.max(0, 1 - Math.abs(Math.abs(z - 0.2) - 1) * 2.2) * 0.35;
    color.copy(DUST).lerp(SPOIL, THREE.MathUtils.clamp(noise(x * 0.5 + 9, z * 0.5 + seed) * 0.8 + track, 0, 1));
    colors.set([color.r, color.g, color.b], index * 3);
  }
  top.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  top.computeVertexNormals();
  const skirt = new Quads();
  const edge = (ax: number, az: number, bx: number, bz: number) => {
    const steps = Math.round(Math.hypot(bx - ax, bz - az) / 0.35);
    for (let index = 0; index < steps; index++) {
      const at = (t: number): [number, number] => [ax + (bx - ax) * t, az + (bz - az) * t];
      const [xa, za] = at(index / steps);
      const [xb, zb] = at((index + 1) / steps);
      skirt.add([xa, -SECTION, za], [xb, -SECTION, zb], [xb, -0.17, zb], [xa, -0.17, za], BEDS[3], 0.92);
      skirt.add([xa, -0.17, za], [xb, -0.17, zb], [xb, height(xb, zb), zb], [xa, height(xa, za), za], BEDS[1], 1.04);
    }
  };
  edge(x0, z1, x1, z1);
  edge(x1, z1, x1, z0);
  edge(x0, z0, x0, z1);
  return { top, skirt: skirt.geometry() };
}

// Broken stone: the hull round a scatter of points, so every face is a flat break.
function rockGeometry(seed: number, corners = 15) {
  const random = randomFrom(seed);
  const points = Array.from({ length: corners }, (_, index) => {
    // Spread evenly over a ball first, then knocked out of true.
    const up = 1 - (2 * (index + 0.5)) / corners;
    const round = index * 2.399963 + random() * 0.7;
    const flat = Math.sqrt(1 - up * up);
    return new THREE.Vector3(Math.cos(round) * flat, up, Math.sin(round) * flat).multiplyScalar(0.74 + random() * 0.32);
  });
  return new ConvexGeometry(points);
}
const ROCKS = [11, 23, 37].map((seed) => rockGeometry(seed));

function Rubble({ area, clear }: { area: QuarryArea; clear: (x: number, z: number) => boolean }) {
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const piles = useMemo(() => {
    const random = randomFrom(area.seed + 5);
    const color = new THREE.Color();
    const lists: { matrix: THREE.Matrix4; color: THREE.Color }[][] = ROCKS.map(() => []);
    const turn = new THREE.Quaternion();
    for (let index = 0; index < 190; index++) {
      const x = area.x[0] + 0.5 + random() * (area.x[1] - area.x[0] - 1);
      // Most of it lies at the foot of the face, thinning out across the floor.
      const z = area.toe - 0.1 + random() ** 2.6 * (area.z[1] - area.toe - 0.6);
      const near = 1 - (z - area.toe) / (area.z[1] - area.toe);
      const size = (0.07 + random() ** 3 * 0.5) * (0.35 + near * 0.85);
      if (!clear(x, z)) continue;
      turn.setFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6));
      lists[index % ROCKS.length].push({
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, size * 0.28, z), turn, new THREE.Vector3(size * (0.8 + random() * 0.5), size * 0.75, size)),
        color: color.clone().copy(BEDS[Math.floor(random() * BEDS.length)]).multiplyScalar(0.92 + random() * 0.2),
      });
    }
    return lists;
  }, [area, clear]);
  useEffect(() => {
    piles.forEach((pile, shape) => {
      const mesh = meshes.current[shape];
      if (!mesh) return;
      pile.forEach((rock, index) => { mesh.setMatrixAt(index, rock.matrix); mesh.setColorAt(index, rock.color); });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }, [piles]);
  return ROCKS.map((geometry, shape) => (
    <instancedMesh key={`${shape}:${piles[shape].length}`} ref={(mesh) => { meshes.current[shape] = mesh; }} args={[geometry, RUBBLE, piles[shape].length]} castShadow receiveShadow frustumCulled={false} />
  ));
}
const RUBBLE = grain(new THREE.MeshStandardMaterial({ roughness: 0.94, flatShading: true }), [1.6, 1.6, 1.6], 0.12);

export function Quarry({ area, clear }: { area: QuarryArea; clear: (x: number, z: number) => boolean }) {
  const face = useMemo(() => rockFace(area), [area]);
  const ground = useMemo(() => quarryGround(area), [area]);
  useEffect(() => () => { face.dispose(); ground.top.dispose(); ground.skirt.dispose(); }, [face, ground]);
  return (
    <>
      <Part geometry={ground.top} material={S.ground} shadow={false} />
      <Part geometry={ground.skirt} material={S.rock} />
      <Part geometry={face} material={S.rock} />
      <Rubble area={area} clear={clear} />
    </>
  );
}

// Set into the ground by however much puts its top, dead centre, at the chisel.
export const BOULDER_TOP = 1.28;
const BOULDER = (() => {
  const geometry = rockGeometry(143, 44).scale(1.32, 1.3, 1.16);
  const crown = new THREE.Raycaster(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0)).intersectObject(new THREE.Mesh(geometry))[0];
  return geometry.translate(0, BOULDER_TOP - (crown?.point.y ?? 0.8), 0);
})();
// Pieces already broken off it.
const SPALLS: { at: Point; size: number; turn: number }[] = [{ at: [1.42, 0.2, 0.5], size: 0.5, turn: 0.4 }, { at: [0.95, 0.14, 1.22], size: 0.34, turn: 1.7 }, { at: [-1.3, 0.12, 0.85], size: 0.3, turn: 2.6 }];
export function Boulder({ position }: { position: Point }) {
  return (
    <group position={position}>
      <Part geometry={BOULDER} material={S.boulder} />
      {SPALLS.map(({ at, size, turn }, index) => <mesh key={index} geometry={ROCKS[index]} material={S.boulder} position={at} scale={size} rotation={[turn, turn * 2, 0]} castShadow receiveShadow />)}
    </group>
  );
}

/* Yard and road */

type Apron = { x: Range; z: Range };

function apronKit({ x, z }: Apron) {
  const joints: THREE.BufferGeometry[] = [];
  for (let at = x[0] + 4; at < x[1] - 1; at += 4) joints.push(new THREE.BoxGeometry(0.035, 0.004, z[1] - z[0] - 0.06).translate(at, 0.001, (z[0] + z[1]) / 2));
  for (let at = z[0] + 4; at < z[1] - 1; at += 4) joints.push(new THREE.BoxGeometry(x[1] - x[0] - 0.06, 0.004, 0.035).translate((x[0] + x[1]) / 2, 0.001, at));
  return { slab: rbox(x, [-SECTION, 0], z, 0.03), joints: merge(joints) };
}

export function YardSlab({ area }: { area: Apron }) {
  const apron = useMemo(() => apronKit(area), [area]);
  useEffect(() => () => { apron.slab.dispose(); apron.joints.dispose(); }, [apron]);
  return (
    <>
      <Part geometry={apron.slab} material={S.concrete} />
      <Part geometry={apron.joints} material={S.joint} shadow={false} />
    </>
  );
}

// A run of steel fence between two points, with posts set into the slab.
function fenceGeometry([ax, az]: Vec, [bx, bz]: Vec, height = 1.9) {
  const length = Math.hypot(bx - ax, bz - az);
  const bays = Math.max(1, Math.round(length / 2.4));
  const parts: THREE.BufferGeometry[] = [];
  for (let index = 0; index <= bays; index++) parts.push(rbox([(index / bays) * length - 0.04, (index / bays) * length + 0.04], [0, height + 0.06], [-0.04, 0.04], 0.012));
  parts.push(rbox([0, length], [height - 0.18, height - 0.13], [-0.02, 0.02], 0.01), rbox([0, length], [0.16, 0.21], [-0.02, 0.02], 0.01));
  for (let at = 0.16; at < length; at += 0.16) parts.push(new THREE.BoxGeometry(0.022, height - 0.1, 0.022).translate(at, height / 2, 0));
  return merge(parts).rotateY(-Math.atan2(bz - az, bx - ax)).translate(ax, 0, az);
}

export function Fence({ from, to, height }: { from: Vec; to: Vec; height?: number }) {
  const [ax, az] = from;
  const [bx, bz] = to;
  const geometry = useMemo(() => fenceGeometry([ax, az], [bx, bz], height), [ax, az, bx, bz, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <Part geometry={geometry} material={S.fence} />;
}

const SHED = { x: [0, 11] as Range, y: 4.6, z: [-5, 0] as Range };
let shed: { walls: THREE.BufferGeometry; shutters: THREE.BufferGeometry; frames: THREE.BufferGeometry; roof: THREE.BufferGeometry } | null = null;
function shedKit() {
  if (shed) return shed;
  const ribs: THREE.BufferGeometry[] = [];
  for (let at = 0.15; at < 11; at += 0.3) if (at < 1.1 || (at > 4.7 && at < 5.9) || at > 9.5) ribs.push(new THREE.BoxGeometry(0.07, SHED.y - 0.1, 0.05).translate(at, SHED.y / 2, 0.02));
  else ribs.push(new THREE.BoxGeometry(0.07, SHED.y - 3.5, 0.05).translate(at, (SHED.y + 3.4) / 2, 0.02));
  for (let at = -4.85; at < 0; at += 0.3) ribs.push(new THREE.BoxGeometry(0.05, SHED.y - 0.1, 0.07).translate(11.02, SHED.y / 2, at), new THREE.BoxGeometry(0.05, SHED.y - 0.1, 0.07).translate(-0.02, SHED.y / 2, at));
  const doors: Range[] = [[1.2, 4.6], [6, 9.4]];
  shed = {
    walls: merge([rbox(SHED.x, [0, SHED.y], SHED.z, 0.03), ...ribs]),
    shutters: merge(doors.flatMap(([a, b]) => Array.from({ length: 16 }, (_, index) => rbox([a, b], [0.04 + index * 0.205, 0.235 + index * 0.205], [0.0, 0.05], 0.02)))),
    frames: merge(doors.flatMap(([a, b]) => [rbox([a - 0.1, a], [0, 3.42], [0, 0.1], 0.015), rbox([b, b + 0.1], [0, 3.42], [0, 0.1], 0.015), rbox([a - 0.1, b + 0.1], [3.32, 3.62], [0, 0.16], 0.02)])),
    roof: merge([rbox([-0.15, 11.15], [SHED.y, SHED.y + 0.14], [-5.15, 0.2], 0.03)]),
  };
  return shed;
}

export function Shed({ position }: { position: Point }) {
  const { walls, shutters, frames, roof } = shedKit();
  return (
    <group position={position}>
      <Part geometry={walls} material={S.cladding} />
      <Part geometry={shutters} material={S.shutter} />
      <Part geometry={frames} material={S.fence} />
      <Part geometry={roof} material={S.roof} />
    </group>
  );
}

export function Road({ x, half }: { x: Range; half: number }) {
  const [x0, x1] = x;
  const { slab, lines } = useMemo(() => ({
    slab: rbox([x0, x1], [-SECTION, -0.005], [-half, half], 0.02),
    lines: merge([
      ...[-half + 0.3, half - 0.3].map((z) => new THREE.BoxGeometry(x1 - x0 - 0.2, 0.004, 0.11).translate((x0 + x1) / 2, -0.002, z)),
    ]),
  }), [x0, x1, half]);
  useEffect(() => () => { slab.dispose(); lines.dispose(); }, [slab, lines]);
  return (
    <>
      <Part geometry={slab} material={S.asphalt} />
      <Part geometry={lines} material={S.line} shadow={false} />
    </>
  );
}

/* Painted ground lines. They are laid down along their length, like a line marker would. */

type LineProps = { x: Range; z: Range; y?: number; color: string; dashed?: boolean; shown: boolean; instant: boolean; delay?: number };

function bayGeometry([x0, x1]: Range, [z0, z1]: Range, dashed: boolean) {
  const corner = 0.7;
  const shape = new THREE.Shape();
  shape.moveTo(x1 - corner, z1).lineTo(x0 + corner, z1).quadraticCurveTo(x0, z1, x0, z1 - corner).lineTo(x0, z0 + corner).quadraticCurveTo(x0, z0, x0 + corner, z0)
    .lineTo(x1 - corner, z0).quadraticCurveTo(x1, z0, x1, z0 + corner).lineTo(x1, z1 - corner).quadraticCurveTo(x1, z1, x1 - corner, z1);
  const length = shape.getLength();
  const steps = Math.round(length / 0.12);
  const points = shape.getSpacedPoints(steps);
  const half = 0.055;
  const positions: number[] = [];
  const dash = 0.62;
  const pairs = Math.round(length / (dash * 1.7));
  for (let index = 0; index < steps; index++) {
    if (dashed && ((index / steps) * pairs) % 1 > 0.6) continue;
    const a = points[index];
    const b = points[index + 1];
    const size = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / size) * half;
    const nz = ((b.x - a.x) / size) * half;
    positions.push(a.x - nx, 0, a.y - nz, a.x + nx, 0, a.y + nz, b.x + nx, 0, b.y + nz, a.x - nx, 0, a.y - nz, b.x + nx, 0, b.y + nz, b.x - nx, 0, b.y - nz);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(positions.map((_, index) => (index % 3 === 1 ? 1 : 0)), 3));
  return geometry;
}

export function BayLine({ x, z, y = 0.006, color, dashed = false, shown, instant, delay = 0 }: LineProps) {
  const mesh = useRef<THREE.Mesh>(null);
  const [x0, x1] = x;
  const [z0, z1] = z;
  const geometry = useMemo(() => bayGeometry([x0, x1], [z0, z1], dashed), [x0, x1, z0, z1, dashed]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const laid = useSpring(shown ? 1 : 0, instant, { time: 1.1, delay: shown ? delay : 0, from: 0 });
  useFrame(() => {
    if (!mesh.current) return;
    const quads = Math.round(mesh.current.geometry.getAttribute("position").count / 6 * laid.current.value);
    mesh.current.geometry.setDrawRange(0, quads * 6);
    mesh.current.visible = quads > 0;
  });
  return (
    <mesh ref={mesh} geometry={geometry} position={[0, y, 0]} receiveShadow>
      <meshStandardMaterial color={color} roughness={0.65} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
  );
}

const FILL = { ok: new THREE.Color("#007dfe"), selected: new THREE.Color("#fed603") };

// Diagonal hatching cut off square at the bay's edges.
function hatchGeometry([x0, x1]: Range, [z0, z1]: Range) {
  const depth = z1 - z0;
  const inside = (x: number) => Math.min(x1 - x0, Math.max(0, x));
  const shapes: THREE.Shape[] = [];
  for (let at = -depth; at < x1 - x0; at += 1.15) {
    const edge = (from: number): [Vec, Vec] => [[inside(from), inside(from) - from], [inside(from + depth), inside(from + depth) - from]];
    const [a, b] = edge(at);
    const [d, e] = edge(at + 0.42);
    if (b[0] - a[0] > 0.2) shapes.push(new THREE.Shape([a, b, e, d].map(([x, z]) => new THREE.Vector2(x, -Math.min(depth, z) + depth / 2))));
  }
  return new THREE.ShapeGeometry(shapes).rotateX(-Math.PI / 2);
}

// Ground set aside for a delivery, hatched from the gate end.
export function BayFill({ x, z, selected, shown, instant }: { x: Range; z: Range; selected: boolean; shown: boolean; instant: boolean }) {
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const [x0, x1] = x;
  const [z0, z1] = z;
  const geometry = useMemo(() => hatchGeometry([x0 + 0.35, x1 - 0.35], [z0 + 0.35, z1 - 0.35]), [x0, x1, z0, z1]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const spread = useSpring(shown ? 1 : 0, instant, { time: 0.9, from: 0 });
  const marked = useSpring(selected ? 1 : 0, instant, { time: 0.5 });
  useFrame(() => {
    if (!mesh.current) return;
    mesh.current.scale.x = Math.max(0.001, spread.current.value);
    mesh.current.visible = spread.current.value > 0.01;
    mesh.current.material.color.copy(FILL.ok).lerp(FILL.selected, marked.current.value);
  });
  return (
    <mesh ref={mesh} geometry={geometry} position={[x0 + 0.35, 0.003, (z0 + z1) / 2]} receiveShadow>
      <meshStandardMaterial roughness={0.9} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </mesh>
  );
}

/* Quarry gate: two steel leaves hung on concrete posts. */

const LEAF = 3.05;
let leaf: THREE.BufferGeometry | null = null;
function leafGeometry() {
  if (leaf) return leaf;
  const frame = [
    rail([[0, 0.18, 0], [LEAF, 0.18, 0], [LEAF, 1.75, 0], [0, 1.75, 0], [0, 0.18, 0]], 0.042, 0.1),
    rail([[0.03, 0.22, 0], [LEAF - 0.05, 1.7, 0]], 0.028),
    rod(0.03, 1.57, "y", [LEAF / 2, 0.965, 0], 10),
  ];
  for (let at = 0.17; at < LEAF - 0.1; at += 0.17) frame.push(rod(0.013, 1.55, "y", [at, 0.965, 0], 6));
  leaf = merge(frame);
  return leaf;
}
const POSTS = merge(both((side) => [rbox([-0.2, 0.2], [0, 2.25], span(side * (LEAF + 0.1), side * (LEAF + 0.5)), 0.03), rbox([-0.25, 0.25], [2.25, 2.36], span(side * (LEAF + 0.05), side * (LEAF + 0.55)), 0.02)]));

export function Gate({ x, open }: { x: number; open: RefObject<number> }) {
  const leaves = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => leaves.current.forEach((group, index) => {
    if (group) group.rotation.y = index === 0 ? Math.PI / 2 - open.current * 1.72 : -Math.PI / 2 + open.current * 1.72;
  }));
  return (
    <group position={[x, 0, 0]}>
      <Part geometry={POSTS} material={S.concrete} />
      {[1, -1].map((side, index) => (
        <group key={side} ref={(group) => { leaves.current[index] = group; }} position={[0, 0, side * (LEAF + 0.06)]}>
          <Part geometry={leafGeometry()} material={S.fence} />
        </group>
      ))}
    </group>
  );
}

/* Low-loader. Built once as parts, and once as a single skin for the ghost. */

export const DECK_Y = 0.95;
export const TRUCK = { tail: -6.4, nose: 11.95, load: -1.1, cradle: 6.35, cradleY: 1.65, ramp: 2.4 };
const RAMP_DOWN = Math.asin((DECK_Y - 0.02) / TRUCK.ramp);
const RAMP_UP = -1.32;
const AXLES = [...[-5.5, -4.45, -3.4].map((x) => ({ x, radius: 0.38, z: 1.02 })), ...[6.2, 7.55, 10.75].map((x) => ({ x, radius: 0.52, z: 0.98 }))];

function tyre(radius: number) {
  const width = radius * 0.46;
  const profile: Vec[] = [[radius * 0.58, -width], [radius * 0.86, -width * 1.04], [radius * 0.97, -width * 0.86], [radius, -width * 0.6], [radius, width * 0.6], [radius * 0.97, width * 0.86], [radius * 0.86, width * 1.04], [radius * 0.58, width]];
  return toCreasedNormals(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 36), 0.5).rotateX(Math.PI / 2);
}
function rim(radius: number, side: number) {
  const face = side * radius * 0.3;
  return [
    rod(radius * 0.6, radius * 0.7, "z", [0, 0, 0], 30), rod(radius * 0.22, radius * 0.3, "z", [0, 0, face + side * radius * 0.16], 18),
    ...Array.from({ length: 8 }, (_, index) => rod(radius * 0.045, 0.04, "z", [Math.cos((index / 8) * Math.PI * 2) * radius * 0.36, Math.sin((index / 8) * Math.PI * 2) * radius * 0.36, face + side * radius * 0.07], 6)),
  ];
}

function rampGeometry() {
  return merge(both((side) => {
    const z = span(side * 0.62, side * 1.36);
    return [
      rbox([-TRUCK.ramp, 0], [-0.1, -0.02], [z[0], z[0] + 0.07], 0.015), rbox([-TRUCK.ramp, 0], [-0.1, -0.02], [z[1] - 0.07, z[1]], 0.015),
      ...Array.from({ length: 14 }, (_, index) => rbox([-0.1 - index * 0.168, -0.04 - index * 0.168], [-0.06, 0], z, 0.012)),
    ];
  }));
}

function truckKit() {
  const gooseneck: Vec[] = [[3.6, 0.66], [3.6, DECK_Y - 0.03], [4.15, DECK_Y - 0.03], [5.15, 1.62], [7.7, 1.62], [7.7, 1.32], [5.5, 1.28], [4.7, 0.66]];
  const cab: Vec[] = [[9.75, 0.95], [11.72, 0.95], [11.84, 1.35], [11.82, 2.12], [11.56, 3.28], [11.2, 3.56], [9.95, 3.56], [9.75, 3.36]];
  const window: Vec[] = [[10.45, 2.12], [11.66, 2.12], [11.45, 3.06], [10.45, 3.06]];
  const windscreen = new THREE.BoxGeometry(0.03, 1.08, 2.16).rotateZ(Math.atan2(1.16, -0.26) - Math.PI / 2).translate(11.72, 2.68, 0);
  const guard = (x: number, radius: number, z: Range) => {
    const arch = (r: number) => Array.from({ length: 13 }, (_, index): Vec => { const angle = 0.25 + (index / 12) * (Math.PI - 0.5); return [x + Math.cos(angle) * r, 0.52 + Math.sin(angle) * r]; });
    return plate([...arch(radius), ...arch(radius - 0.03).reverse()], z, { bevel: 0.005, radius: 0.01 });
  };
  const parts = {
    chassis: merge([
      rbox([TRUCK.tail, 4.0], [0.74, DECK_Y - 0.06], [-1.28, 1.28], 0.03), rbox([TRUCK.tail + 0.3, 4.0], [0.5, 0.74], [-0.62, -0.46], 0.02), rbox([TRUCK.tail + 0.3, 4.0], [0.5, 0.74], [0.46, 0.62], 0.02),
      plate(gooseneck, [-1.15, -0.95], { bevel: 0.02, radius: 0.1 }), plate(gooseneck, [0.95, 1.15], { bevel: 0.02, radius: 0.1 }), rbox([5.1, 7.7], [1.5, 1.63], [-1.2, 1.2], 0.03),
      rbox([5.3, 11.5], [0.72, 0.96], [-0.46, -0.34], 0.02), rbox([5.3, 11.5], [0.72, 0.96], [0.34, 0.46], 0.02),
      rod(0.5, 0.12, "y", [6.9, 1.22, 0], 28), rbox([6.4, 7.4], [0.96, 1.18], [-0.45, 0.45], 0.04),
      ...AXLES.map(({ x, radius }) => rod(0.07, 1.9, "z", [x, radius, 0], 12)),
      ...both((side) => [guard(6.2, 0.64, span(side * 0.72, side * 1.24)), guard(7.55, 0.64, span(side * 0.72, side * 1.24)), guard(10.75, 0.66, span(side * 0.9, side * 1.25))]),
      rbox([TRUCK.tail - 0.04, TRUCK.tail + 0.06], [0.58, 0.9], [-1.35, 1.35], 0.02),
    ]),
    // The deck's edge beams, which take the highlight when the truck is selected.
    edge: merge([...both((side) => [rbox([TRUCK.tail, 4.1], [0.7, DECK_Y - 0.005], span(side * 1.28, side * 1.37), 0.02)]), rbox([5.12, 7.72], [1.48, 1.64], [1.12, 1.22], 0.02), rbox([5.12, 7.72], [1.48, 1.64], [-1.22, -1.12], 0.02)]),
    timber: merge([
      ...Array.from({ length: 7 }, (_, index) => rbox([TRUCK.tail + 0.1, 3.9], [DECK_Y - 0.06, DECK_Y], [-1.28 + index * 0.366, -0.93 + index * 0.366], 0.012)),
    ]),
    steel: merge([
      ...both((side) => [-5.9, -4.7, -3.5, -2.3, -1.1, 0.1, 1.3, 2.5, 3.6].map((x) => new THREE.TorusGeometry(0.06, 0.016, 8, 16).translate(x, 0.8, side * 1.37))),
      ...both((side) => [rod(0.28, 1.25, "x", [8.95, 0.72, side * 0.88], 26)]),
      rail([[9.55, 1.0, -0.95], [9.55, 3.3, -0.95], [9.5, 3.5, -0.95]], 0.075, 0.1),
    ]),
    cab: merge([
      plate(cab, [-1.23, 1.23], { bevel: 0.07, radius: 0.18 }),
      rbox([9.62, 9.78], [1.3, 3.3], [-1.05, 1.05], 0.05),
      rbox([11.5, 11.9], [3.24, 3.3], [-1.15, 1.15], 0.02),
    ]),
    trim: merge([
      rbox([11.55, 11.95], [0.5, 1.02], [-1.24, 1.24], 0.07, 3),
      rbox([11.78, 11.86], [1.22, 1.96], [-0.86, 0.86], 0.03),
      ...Array.from({ length: 5 }, (_, index) => rbox([11.84, 11.88], [1.28 + index * 0.14, 1.34 + index * 0.14], [-0.82, 0.82], 0.01)),
      ...both((side) => [
        rbox([10.36, 10.372], [1.2, 3.1], span(side * 1.2, side * 1.2335), 0.002), rbox([11.5, 11.512], [1.2, 2.1], span(side * 1.2, side * 1.2335), 0.002),
        rbox([10.44, 10.62], [1.86, 1.9], span(side * 1.23, side * 1.255), 0.008),
        rbox([10.9, 11.5], [0.52, 0.56], span(side * 1.0, side * 1.26), 0.01),
        rail([[11.6, 3.1, side * 1.2], [11.78, 3.1, side * 1.44], [11.78, 2.3, side * 1.44], [11.7, 2.25, side * 1.22]], 0.018, 0.06), rbox([11.74, 11.82], [2.36, 2.98], span(side * 1.36, side * 1.56), 0.03),
      ]),
    ]),
    glass: merge([windscreen, ...both((side) => [plate(window, span(side * 1.22, side * 1.236), { bevel: 0.004, radius: 0.08 })])]),
    lamps: merge(both((side) => [rbox([11.9, 11.96], [0.72, 0.92], span(side * 0.78, side * 1.12), 0.02)])),
    tails: merge(both((side) => [rbox([TRUCK.tail - 0.06, TRUCK.tail - 0.03], [0.66, 0.8], span(side * 0.95, side * 1.28), 0.01)])),
  };
  const ramp = rampGeometry();
  const wheels = AXLES.map(({ radius, z }) => ({
    tyre: merge(both((side) => [tyre(radius).translate(0, 0, side * z)])),
    rim: merge(both((side) => rim(radius, side).map((part) => part.translate(0, 0, side * z)))),
  }));
  const skin = merge([
    ...Object.values(parts).map((part) => part.clone()),
    ...wheels.flatMap((wheel, index) => [wheel.tyre, wheel.rim].map((part) => part.clone().translate(AXLES[index].x, AXLES[index].radius, 0))),
  ]);
  return { parts, ramp, wheels, skin };
}
let truckParts: ReturnType<typeof truckKit> | null = null;
const getTruck = () => (truckParts ??= truckKit());

export type Truck = { x: number; ramp: number; nod: number; lashed: number; shown: boolean };

// Chains run from the deck rings to the track frames, and are pulled tight one by one.
const CHAINS: { from: Point; to: Point }[] = both((side) => [
  { from: [-5.2, 0.97, side * 1.3] as Point, to: [-3.1, 1.48, side * 1.2] as Point },
  { from: [3.0, 0.97, side * 1.3] as Point, to: [0.98, 1.48, side * 1.2] as Point },
]);
const CHAIN = (() => {
  const links = Array.from({ length: 15 }, (_, index) => new THREE.TorusGeometry(0.04, 0.014, 6, 10).scale(1, 1.5, 1).rotateZ(Math.PI / 2).rotateX(index % 2 ? Math.PI / 2 : 0).translate((index + 0.5) / 15, 0, 0).scale(2.15, 1, 1));
  return merge(links);
})();

export function LowLoader({ truck, selected, instant }: { truck: RefObject<Truck>; selected: boolean; instant: boolean }) {
  const { parts, ramp, wheels } = getTruck();
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const tailgate = useRef<THREE.Group>(null);
  const axles = useRef<(THREE.Group | null)[]>([]);
  const chains = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const { x, ramp: lowered, nod, lashed, shown } = truck.current;
    if (root.current) { root.current.position.x = x; root.current.visible = shown; }
    if (body.current) body.current.rotation.z = nod;
    if (tailgate.current) tailgate.current.rotation.z = RAMP_UP + (RAMP_DOWN - RAMP_UP) * lowered;
    axles.current.forEach((axle, index) => { if (axle) axle.rotation.z = -x / AXLES[index].radius; });
    chains.current.forEach((chain, index) => {
      if (!chain) return;
      const pulled = Math.min(1, Math.max(0, lashed * 2.2 - index * 0.4));
      chain.visible = pulled > 0.01;
      chain.scale.x = Math.max(0.001, pulled);
    });
  });
  return (
    <group ref={root}>
      <group ref={body}>
        <Part geometry={parts.chassis} material={M.frame} />
        <Panel geometry={parts.edge} base={M.trim} selected={selected} instant={instant} strength={1} />
        <Part geometry={parts.timber} material={S.deck} />
        <Part geometry={parts.steel} material={M.steel} />
        <Part geometry={parts.cab} material={S.truck} />
        <Part geometry={parts.trim} material={M.trim} />
        <Part geometry={parts.glass} material={S.truckGlass} shadow={false} />
        <Part geometry={parts.lamps} material={M.lens} shadow={false} />
        <Part geometry={parts.tails} material={M.tail} shadow={false} />
        <group ref={tailgate} position={[TRUCK.tail, DECK_Y, 0]}><Part geometry={ramp} material={M.darkSteel} /></group>
      </group>
      {wheels.map((wheel, index) => (
        <group key={index} ref={(group) => { axles.current[index] = group; }} position={[AXLES[index].x, AXLES[index].radius, 0]}>
          <Part geometry={wheel.tyre} material={S.tyre} />
          <Part geometry={wheel.rim} material={S.rim} />
        </group>
      ))}
      {CHAINS.map(({ from, to }, index) => (
        <group key={index} ref={(group) => { chains.current[index] = group; }} position={from} rotation={[0, -Math.atan2(to[2] - from[2], to[0] - from[0]), Math.atan2(to[1] - from[1], Math.hypot(to[0] - from[0], to[2] - from[2])), "YXZ"]}>
          <Part geometry={CHAIN} material={M.steel} />
        </group>
      ))}
    </group>
  );
}

/* The truck that isn't booked yet: only its nearest surface, drawn like frosted
   acrylic with darker edges, so it reads as planned and not as wireframe. */

const DEPTH_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const ghostMaterial = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uFill: { value: new THREE.Color("#d5dee2") }, uEdge: { value: new THREE.Color("#1f2a30") }, uLevel: { value: 0 }, uFront: { value: 1 } },
  vertexShader: /* glsl */ `varying vec3 vNormalView; varying vec3 vToEye; varying vec3 vAt;
    void main() { vec4 seen = modelViewMatrix * vec4(position, 1.0); vNormalView = normalMatrix * normal; vToEye = -seen.xyz; vAt = position; gl_Position = projectionMatrix * seen; }`,
  fragmentShader: /* glsl */ `varying vec3 vNormalView; varying vec3 vToEye; varying vec3 vAt; uniform vec3 uFill; uniform vec3 uEdge; uniform float uLevel; uniform float uFront;
    void main() {
      vec3 n = normalize(vNormalView);
      float facing = abs(dot(n, normalize(vToEye)));
      float rim = pow(1.0 - facing, 1.7);
      float shape = 0.5 + 0.5 * dot(n, normalize(vec3(0.35, 0.85, 0.4)));
      float drawn = smoothstep(uFront, uFront - 1.4, 12.0 - vAt.x);
      gl_FragColor = vec4(mix(mix(uEdge, uFill, 0.3 + 0.7 * shape), uEdge, rim * 0.85), (0.58 + 0.4 * rim) * uLevel * drawn);
      #include <colorspace_fragment>
    }`,
});

const GHOST_FILL = { plain: new THREE.Color("#d5dee2"), selected: new THREE.Color("#fde25a") };

// `drawn` sweeps it in from cab to tail; `level` fades it once the real truck stands there.
export function GhostTruck({ level, drawn, selected, instant }: { level: RefObject<number>; drawn: RefObject<number>; selected: boolean; instant: boolean }) {
  const root = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const material = useMemo(() => ghostMaterial(), []);
  useEffect(() => () => material.dispose(), [material]);
  const marked = useSpring(selected ? 1 : 0, instant, { time: 0.6 });
  useFrame(() => {
    if (!mesh.current || !root.current) return;
    const surface = mesh.current.material;
    const front = drawn.current * 21;
    surface.uniforms.uLevel.value = level.current;
    surface.uniforms.uFront.value = front;
    surface.uniforms.uFill.value.copy(GHOST_FILL.plain).lerp(GHOST_FILL.selected, marked.current.value);
    // Mirrored into opacity because that is what the finish watches for change.
    surface.opacity = level.current * 0.4 + front * 0.02 + marked.current.value * 0.1;
    root.current.visible = level.current > 0.01 && front > 0.5;
  });
  const { skin } = getTruck();
  return (
    <group ref={root}>
      <mesh geometry={skin} material={DEPTH_ONLY} renderOrder={5} />
      <mesh ref={mesh} geometry={skin} material={material} renderOrder={6} />
    </group>
  );
}

/* Breaking rock: chips that fly and land, and a little dust. */

const CHIPS = 26;
const PUFFS = 12;
const chipMatrix = new THREE.Matrix4();
const chipTurn = new THREE.Quaternion();
const chipEuler = new THREE.Euler();
const chipAt = new THREE.Vector3();
const chipSize = new THREE.Vector3();

let puff: THREE.CanvasTexture | null = null;
function puffTexture() {
  if (puff) return puff;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const fade = context.createRadialGradient(64, 64, 4, 64, 64, 62);
    fade.addColorStop(0, "rgba(255,255,255,.7)");
    fade.addColorStop(0.45, "rgba(255,255,255,.3)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = fade;
    context.fillRect(0, 0, 128, 128);
  }
  puff = new THREE.CanvasTexture(canvas);
  return puff;
}

// `burst` is seconds since the hammer started; `blows` how long it ran.
export function RockSpray({ at, burst, blows }: { at: Point; burst: RefObject<number>; blows: number }) {
  const chips = useRef<THREE.InstancedMesh>(null);
  const puffs = useRef<(THREE.Sprite | null)[]>([]);
  const flights = useMemo(() => {
    const random = randomFrom(91);
    return {
      chips: Array.from({ length: CHIPS }, (_, index) => {
        const angle = random() * Math.PI * 2;
        const speed = 0.9 + random() * 1.9;
        return { start: (index / CHIPS) * blows, vx: Math.cos(angle) * speed, vz: Math.sin(angle) * speed, vy: 1.4 + random() * 2.4, size: 0.025 + random() ** 2 * 0.06, spin: random() * 14 };
      }),
      puffs: Array.from({ length: PUFFS }, (_, index) => ({ start: (index / PUFFS) * blows, x: random() - 0.5, z: random() - 0.5, rise: 0.22 + random() * 0.3, size: 0.6 + random() * 0.7 })),
    };
  }, [blows]);
  const materials = useMemo(() => Array.from({ length: PUFFS }, () => new THREE.SpriteMaterial({ map: puffTexture(), color: "#f1ebdf", transparent: true, opacity: 0, depthWrite: false })), []);
  useEffect(() => () => materials.forEach((material) => material.dispose()), [materials]);
  const drawn = useRef(Number.NaN);
  useFrame(() => {
    const now = burst.current;
    if (drawn.current === now) return;
    drawn.current = now;
    if (chips.current) {
      flights.chips.forEach((chip, index) => {
        const t = now - chip.start;
        // Solve for landing once, so a chip stays where it fell.
        const drop = at[1] - 0.03;
        const landing = (chip.vy + Math.sqrt(chip.vy ** 2 + 2 * 9.8 * drop)) / 9.8;
        const flown = Math.min(Math.max(t, 0), landing);
        chipAt.set(at[0] + chip.vx * flown, at[1] + chip.vy * flown - 4.9 * flown ** 2, at[2] + chip.vz * flown);
        chipTurn.setFromEuler(chipEuler.set(flown * chip.spin, flown * chip.spin * 0.7, index));
        chips.current?.setMatrixAt(index, chipMatrix.compose(chipAt, chipTurn, chipSize.setScalar(t > 0 ? chip.size : 0)));
      });
      chips.current.instanceMatrix.needsUpdate = true;
    }
    flights.puffs.forEach((cloud, index) => {
      const sprite = puffs.current[index];
      if (!sprite) return;
      const t = (now - cloud.start) / 1.9;
      const alive = t > 0 && t < 1;
      sprite.visible = alive;
      if (!alive) return;
      const out = 1 - (1 - t) ** 2;
      sprite.position.set(at[0] + cloud.x * (0.3 + out * 1.1), at[1] - 0.05 + cloud.rise * out, at[2] + cloud.z * (0.3 + out * 1.1));
      sprite.scale.setScalar(cloud.size * (0.5 + out * 1.7));
      sprite.material.opacity = Math.sin(Math.PI * t ** 0.55) * 0.62;
    });
  });
  return (
    <>
      <instancedMesh ref={chips} args={[ROCKS[1], S.boulder, CHIPS]} castShadow receiveShadow frustumCulled={false} />
      {materials.map((material, index) => <sprite key={index} ref={(sprite) => { puffs.current[index] = sprite; }} material={material} visible={false} renderOrder={8} />)}
    </>
  );
}
