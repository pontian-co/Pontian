"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import styles from "./construction.module.css";
import {
  BOARD_STACK, CORE_X, CORRIDOR, DOOR_HEAD, DOOR_WIDTH, DOORS, FLOOR, LIFT, LIFT_DOOR, QUOTED, UNQUOTED, WALL_HEIGHT, WALLS,
  doorById, doorCenter, planPieces, wallBox, wallBoxes, type Box, type Door, type Range, type Wall,
} from "./construction-floor";
import {
  Finish, StageFloor, Studio, TileCamera, beat, cloneSurface, easeInOut, easeOut, easeSettle, glass, grain, matte, metal, moveCamera, paint,
  useEntrance, useFinish, useSpring, useStory, type CameraMove, type CameraPose, type Point, type TileProps,
} from "./stage";

export type BidMode = "drawing" | "quote";
export type SceneKind = { kind: "bid"; mode: BidMode } | { kind: "change"; revised: boolean } | { kind: "site"; stacked: boolean };
export type SceneProps = SceneKind & { active: boolean; instant: boolean; onReady: () => void };

/* Shared 3D conventions: yellow tint plus ink edges for selection, blue for
   proposed or OK, white HTML chips with an ink leader. */

const INK = "#17191a";
const SELECT = "#fed603";

// The site capture is the same geometry, unfinished and darker, so the only
// thing that reads as different between the two views is the doorway itself.
function palette(capture: boolean) {
  const tone = (model: string, scan: string) => (capture ? scan : model);
  const rough = capture ? 0.1 : 0.03;
  return {
    slab: grain(matte(tone("#b3b4b1", "#7d7e7c"), 0.95), [1.4, 1.4, 1.4], 0.08),
    floor: grain(matte(tone("#cdc6b9", "#8c8c89"), capture ? 0.8 : 0.62), capture ? [1.6, 1, 1.6] : [0.5, 1, 9], capture ? 0.16 : 0.07),
    corridor: grain(matte(tone("#a9adaf", "#858583"), capture ? 0.62 : 0.5), capture ? [1.1, 1, 1.1] : [14, 1, 14], capture ? 0.2 : 0.06),
    exterior: grain(matte(tone("#d6d7d4", "#a3a4a2"), 0.88), [1.2, 1.2, 1.2], 0.05),
    partition: grain(matte(tone("#f7f7f4", "#b9b7b0"), 0.9), [0.9, 0.9, 0.9], rough),
    core: grain(matte(tone("#a9acac", "#93938f"), 0.86), [0.8, 0.8, 0.8], capture ? 0.14 : 0.06),
    cap: matte("#2f3335", 0.75),
    frame: paint(tone("#4b5053", "#585b5c"), 0.45),
    leaf: grain(new THREE.MeshPhysicalMaterial({ color: tone("#b98f5f", "#a9aaa7"), roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 }), [26, 1.3, 26], 0.13),
    handle: metal("#b9bcbe", 0.25),
    glass: glass(tone("#3d5563", "#3a4046"), 0.42),
    mullion: paint("#3c4144", 0.45),
    stair: grain(matte(tone("#c2c3bf", "#9c9d9b"), 0.9), [1.5, 1.5, 1.5], 0.06),
    ceiling: grain(matte(tone("#ecebe7", "#9b9a96"), 0.95), [1, 1, 1], rough),
    skirting: matte(tone("#54595c", "#8c8b87"), 0.6),
    fixture: new THREE.MeshBasicMaterial({ color: tone("#ffffff", "#f3efe4"), toneMapped: false }),
    liftDoor: metal(tone("#9a9ea1", "#707275"), 0.35),
  };
}
type Palette = ReturnType<typeof palette>;
const MODEL = palette(false);
const CAPTURE = palette(true);

const tint = <T extends THREE.MeshStandardMaterial>(material: T, color: string, strength: number) => {
  const copy = cloneSurface(material);
  copy.color.lerp(new THREE.Color(color), strength);
  return copy;
};
const ADDED_WALL = tint(MODEL.partition, SELECT, 0.42);
const LEAF_COLOR = {
  neutral: MODEL.leaf.color,
  ok: new THREE.Color("#2f8bf5"),
  selected: new THREE.Color("#fbd21e"),
  ghost: new THREE.Color("#fbd21e"),
};
const EDGE_INK = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.85 });
const EDGE_DASHED = new THREE.LineDashedMaterial({ color: INK, dashSize: 0.1, gapSize: 0.07 });
const SWING_LINE = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.28 });
// The core beyond C-14 was unlit, so the capture shows a framed opening, not a door.
const UNLIT_LOBBY = new THREE.MeshBasicMaterial({ color: "#141618", toneMapped: false });
const BARE_STUD = metal("#c9cdd0", 0.42);
// Lit rather than flat, so wall shadows still fall across a highlighted room.
const ROOM_MARK = new THREE.MeshStandardMaterial({ color: "#f8cf00", roughness: 0.8 });
const TIMBER = grain(matte("#b08d5e", 0.85), [1.2, 14, 14], 0.16);
const BOARD = matte("#dcd6c8", 0.9);
const STUD = metal("#b4b9bd", 0.38);

/* Geometry: everything is laid out in metres from construction-floor. */

function block({ x, y, z }: Box) {
  return new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
}
function merged(boxes: Box[]) {
  return (boxes.length ? mergeGeometries(boxes.map(block)) : null) ?? new THREE.BufferGeometry();
}

const JAMB = 0.05;

function frameBoxes(wall: Wall): Box[] {
  return wall.openings.filter((opening) => opening.sill === undefined).flatMap((opening) => {
    const reveal = { ...wall, thickness: wall.thickness + 0.024 };
    return [
      wallBox(reveal, [opening.from, opening.from + JAMB], [0, opening.head]),
      wallBox(reveal, [opening.to - JAMB, opening.to], [0, opening.head]),
      wallBox(reveal, [opening.from, opening.to], [opening.head - JAMB, opening.head]),
    ];
  });
}

function windowBoxes(wall: Wall) {
  const glass: Box[] = [];
  const mullions: Box[] = [];
  for (const opening of wall.openings) {
    if (opening.sill === undefined) continue;
    const pane = (along: Range, y: Range, depth: number) => wallBox({ ...wall, thickness: depth }, along, y);
    const middle = (opening.from + opening.to) / 2;
    glass.push(pane([opening.from, opening.to], [opening.sill, opening.head], 0.02));
    mullions.push(
      pane([opening.from, opening.from + 0.05], [opening.sill, opening.head], 0.08),
      pane([opening.to - 0.05, opening.to], [opening.sill, opening.head], 0.08),
      pane([middle - 0.025, middle + 0.025], [opening.sill, opening.head], 0.08),
      pane([opening.from, opening.to], [opening.sill, opening.sill + 0.05], 0.08),
      pane([opening.from, opening.to], [opening.head - 0.05, opening.head], 0.08),
    );
  }
  return { glass, mullions };
}

function stairBoxes(): Box[] {
  const rise = 0.17;
  const going = 0.28;
  const start = CORE_X + 0.35;
  const landing = start + 8 * going;
  const steps: Box[] = [];
  for (let index = 0; index < 8; index++) steps.push({ x: [start + index * going, start + (index + 1) * going], y: [0, (index + 1) * rise], z: [2.6, 4.9] });
  steps.push({ x: [landing, FLOOR.length], y: [0, 8 * rise], z: [0, 4.9] });
  for (let index = 0; index < 7; index++) steps.push({ x: [landing - (index + 1) * going, landing - index * going], y: [0, (9 + index) * rise], z: [0, 2.4] });
  return steps;
}

// Studs and a dark recess, set just inside the core so the opening reads as empty.
function bareOpening() {
  const face = CORE_X + 0.06;
  // Thick enough to read from the corridor. Real studs would disappear at this distance.
  const studs = [6.66, 6.94, 7.22];
  const boxes: Box[] = studs.map((z): Box => ({ x: [face, face + 0.08], y: [0.08, DOOR_HEAD - 0.1], z: [z, z + 0.12] }));
  boxes.push({ x: [face, face + 0.08], y: [0, 0.08], z: [6.58, 7.42] });
  boxes.push({ x: [face, face + 0.08], y: [DOOR_HEAD - 0.12, DOOR_HEAD - 0.02], z: [6.58, 7.42] });
  return {
    studs: merged(boxes),
    recess: block({ x: [CORE_X + 0.22, CORE_X + 2.4], y: [0.02, WALL_HEIGHT - 0.08], z: [5.7, 8.3] }),
  };
}

function roomSlab(id: string) {
  const door = doorById(id);
  const x0 = door.hinge[0] - 0.5;
  const north = door.swing === 1;
  return block({
    x: [x0 + 0.16, x0 + 3.84],
    y: [0.02, 0.028],
    z: north ? [0.16, CORRIDOR.north - 0.12] : [CORRIDOR.south + 0.12, FLOOR.depth - 0.16],
  });
}

function boardStack() {
  const { x, z } = BOARD_STACK;
  const pallet: Box[] = [
    ...[0.05, 0.6, 1.15].map((offset): Box => ({ x: [x, x + 2.4], y: [0, 0.1], z: [z + offset - 0.05, z + offset + 0.05] })),
    ...[0, 0.2, 0.4, 0.6, 0.8, 1.0].map((offset): Box => ({ x: [x, x + 2.4], y: [0.1, 0.13], z: [z + offset + 0.02, z + offset + 0.18] })),
  ];
  const sheets: Box[] = Array.from({ length: 9 }, (_, index): Box => ({ x: [x + 0.01, x + 2.39], y: [0.13 + index * 0.04, 0.13 + index * 0.04 + 0.034], z: [z + 0.01, z + 1.19] }));
  const studs: Box[] = [
    ...[0.2, 2.2].map((offset): Box => ({ x: [x + offset, x + offset + 0.12], y: [0, 0.08], z: [z + 1.5, z + 2.3] })),
    ...Array.from({ length: 10 }, (_, index): Box => ({ x: [x - 0.3, x + 2.7], y: [0.08 + Math.floor(index / 5) * 0.08, 0.15 + Math.floor(index / 5) * 0.08], z: [z + 1.52 + (index % 5) * 0.15, z + 1.57 + (index % 5) * 0.15] })),
  ];
  return { pallet: merged(pallet), sheets: merged(sheets), studs: merged(studs) };
}

// One wall with everything fixed to it, so walls can go up one at a time.
function wallParts(wall: Wall, capped: (boxes: Box[]) => Box[]) {
  const boxes = wallBoxes(wall);
  const windows = windowBoxes(wall);
  const frames = frameBoxes(wall);
  const middle = (wall.from + wall.to) / 2;
  return {
    kind: wall.kind,
    axis: wall.axis,
    x: wall.axis === "x" ? middle : wall.at,
    solid: merged(boxes),
    caps: merged(capped(boxes)),
    frames: frames.length ? merged(frames) : null,
    glass: windows.glass.length ? merged(windows.glass) : null,
    mullions: windows.mullions.length ? merged(windows.mullions) : null,
  };
}

// Metal framing inside the added walls, seen while they go up.
function studBoxes(wall: Wall): Box[] {
  const slim = { ...wall, thickness: 0.075 };
  return planPieces(wall).flatMap((piece) => {
    const [from, to] = wall.axis === "x" ? piece.x : piece.z;
    const bays = Math.max(1, Math.round((to - from) / 0.6));
    const uprights = Array.from({ length: bays + 1 }, (_, index) => from + ((to - from - 0.05) * index) / bays);
    return [
      ...uprights.map((at) => wallBox(slim, [at, at + 0.05], [0, WALL_HEIGHT - 0.02])),
      wallBox(slim, [from, to], [WALL_HEIGHT - 0.07, WALL_HEIGHT - 0.02]),
    ];
  });
}

// Skirting down both sides of the corridor, broken at the doors.
function skirtingBoxes(): Box[] {
  return WALLS.filter((wall) => wall.kind === "partition" && wall.axis === "x").flatMap((wall) =>
    planPieces(wall).map((piece): Box => ({ x: piece.x, y: [0.006, 0.11], z: [piece.z[0] - 0.012, piece.z[1] + 0.012] })));
}

function buildKit() {
  const solid = (walls: Wall[]) => walls.flatMap(wallBoxes);
  const caps = (boxes: Box[]) => boxes.filter((item) => item.y[1] >= WALL_HEIGHT - 0.001).map((item): Box => ({ ...item, y: [WALL_HEIGHT, WALL_HEIGHT + 0.016] }));
  const added = WALLS.filter((wall) => wall.kind === "added");
  const lobby: Box = { x: [CORE_X, FLOOR.length], y: [0.006, 0.01], z: [5.1, 9] };
  const corridor: Box = { x: [CORRIDOR.west, CORE_X - 0.25], y: [0.006, 0.01], z: [CORRIDOR.north + 0.06, CORRIDOR.south - 0.06] };
  const fixtures: Box[] = Array.from({ length: 8 }, (_, index): Box => {
    const center = CORRIDOR.west + 2 + index * 3;
    return { x: [center - 0.6, center + 0.6], y: [WALL_HEIGHT - 0.012, WALL_HEIGHT], z: [6.7, 7.3] };
  });
  return {
    walls: WALLS.filter((wall) => wall.kind !== "added").map((wall) => wallParts(wall, caps)),
    lift: block(LIFT),
    skirting: merged(skirtingBoxes()),
    added: merged(solid(added)),
    addedCaps: merged(caps(solid(added))),
    addedFrames: merged(added.flatMap(frameBoxes)),
    addedStuds: merged(added.flatMap(studBoxes)),
    slab: block({ x: [-0.3, FLOOR.length + 0.3], y: [-0.35, 0], z: [-0.3, FLOOR.depth + 0.3] }),
    floor: block({ x: [0, FLOOR.length], y: [0, 0.006], z: [0, FLOOR.depth] }),
    corridor: merged([corridor, lobby]),
    stair: merged(stairBoxes()),
    liftDoor: block({ x: LIFT_DOOR, y: [0, DOOR_HEAD], z: [LIFT.z[0] - 0.02, LIFT.z[0]] }),
    ceiling: block({ x: [0, FLOOR.length], y: [WALL_HEIGHT + 0.016, WALL_HEIGHT + 0.06], z: [0, FLOOR.depth] }),
    fixtures: merged(fixtures),
    boards: boardStack(),
    bare: bareOpening(),
  };
}
type Kit = ReturnType<typeof buildKit>;
let kit: Kit | null = null;
const getKit = () => (kit ??= buildKit());

let addedEdges: THREE.EdgesGeometry | null = null;
const getAddedEdges = () => (addedEdges ??= new THREE.EdgesGeometry(getKit().added, 20));

/* Doors: the leaf hangs inside the jambs, on the side it swings into. */

const LEAF_WIDTH = DOOR_WIDTH - JAMB * 2;
const LEAF = new THREE.BoxGeometry(LEAF_WIDTH, DOOR_HEAD - JAMB - 0.01, 0.04).translate(LEAF_WIDTH / 2, (DOOR_HEAD - JAMB) / 2, 0);
// The core opening is a metre wide, so its leaf is too.
const CORE_LEAF = (1 - JAMB * 2) / LEAF_WIDTH;
const LEAF_EDGES = new THREE.EdgesGeometry(LEAF);
const HANDLE = mergeGeometries([
  new THREE.BoxGeometry(0.03, 0.03, 0.12).translate(LEAF_WIDTH - 0.08, 1.02, 0),
  new THREE.BoxGeometry(0.12, 0.022, 0.022).translate(LEAF_WIDTH - 0.13, 1.02, 0.06),
  new THREE.BoxGeometry(0.12, 0.022, 0.022).translate(LEAF_WIDTH - 0.13, 1.02, -0.06),
]) ?? new THREE.BufferGeometry();

function hinge(door: Door) {
  const depth = (door.kind === "core" ? 0.25 : 0.12) / 2 - 0.03;
  const along = door.closed;
  const into = door.closed + door.swing * (Math.PI / 2);
  return {
    x: door.hinge[0] + Math.cos(along) * JAMB + Math.cos(into) * depth,
    z: door.hinge[1] - Math.sin(along) * JAMB - Math.sin(into) * depth,
  };
}

type LeafState = "neutral" | "ok" | "selected" | "ghost";
type Progress = RefObject<number>;

// Partitions go up from west to east; each door rises with the wall it hangs in.
const WALL_RISE = 0.34;
const wallStart = (x: number) => 0.12 + (x / FLOOR.length) * 0.3;

// Doors count themselves in: each one swings open and takes its colour in turn.
function Leaf({ door, state, materials, order = 0, opening, instant = true }: { door: Door; state: LeafState; materials: Palette; order?: number; opening?: Progress; instant?: boolean }) {
  const group = useRef<THREE.Group>(null);
  const panel = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const edges = useRef<THREE.LineSegments>(null);
  const marked = state === "selected" || state === "ghost";
  const material = useMemo(() => cloneSurface(materials.leaf), [materials]);
  useEffect(() => () => material.dispose(), [material]);
  const colour = useSpring(state === "neutral" ? 0 : 1, instant, { time: 0.5, delay: order * 0.035 });
  const ghost = useSpring(state === "ghost" ? 1 : 0, instant, { time: 0.5, delay: order * 0.035 });
  const goal = useRef(LEAF_COLOR.ok);
  const point = hinge(door);
  useEffect(() => { if (state !== "neutral") goal.current = LEAF_COLOR[state]; }, [state]);
  useFrame(() => {
    const start = 0.52 + order * 0.024;
    const open = opening ? easeSettle(beat(opening.current, start, start + 0.2)) : 1;
    if (group.current) {
      const height = opening ? easeOut(beat(opening.current, wallStart(door.hinge[0]), wallStart(door.hinge[0]) + WALL_RISE)) : 1;
      group.current.rotation.y = door.closed + door.swing * door.open * open;
      group.current.scale.y = Math.max(0.001, height);
      group.current.visible = height > 0.02;
    }
    if (panel.current) {
      const surface = panel.current.material;
      surface.color.copy(materials.leaf.color).lerp(goal.current, colour.current.value * 0.86);
      surface.opacity = 1 - 0.5 * ghost.current.value;
      const through = surface.opacity < 0.995;
      if (surface.transparent !== through) { surface.transparent = through; surface.needsUpdate = true; }
    }
    if (edges.current) edges.current.visible = open > 0.98;
  });
  return (
    <group ref={group} position={[point.x, 0.01, point.z]} rotation={[0, door.closed + door.swing * door.open, 0]}>
      <mesh ref={panel} scale-x={door.kind === "core" ? CORE_LEAF : 1} geometry={LEAF} material={material} castShadow={state !== "ghost"} receiveShadow={state !== "ghost"} />
      {state !== "ghost" && <mesh geometry={HANDLE} position-x={door.kind === "core" ? LEAF_WIDTH * (CORE_LEAF - 1) : 0} material={materials.handle} />}
      {marked && <lineSegments ref={edges} key={state} geometry={LEAF_EDGES} material={state === "ghost" ? EDGE_DASHED : EDGE_INK} onUpdate={(line) => line.computeLineDistances()} />}
    </group>
  );
}

// The swing drawn on the floor, the way a plan shows it.
function Swing({ door, after }: { door: Door; after?: Progress }) {
  const arc = useRef<THREE.LineSegments>(null);
  useFrame(() => { if (arc.current) arc.current.visible = !after || after.current > 0.8; });
  const point = hinge(door);
  const start = Math.min(door.closed, door.closed + door.swing * door.open);
  const line = useMemo(() => {
    const point = (index: number) => {
      const angle = start + (door.open * index) / 24;
      return new THREE.Vector3(Math.cos(angle) * LEAF_WIDTH, 0, -Math.sin(angle) * LEAF_WIDTH);
    };
    return new THREE.BufferGeometry().setFromPoints(Array.from({ length: 24 }, (_, index) => [point(index), point(index + 1)]).flat());
  }, [start, door.open]);
  useEffect(() => () => line.dispose(), [line]);
  return <lineSegments ref={arc} position={[point.x, 0.014, point.z]} geometry={line} material={SWING_LINE} />;
}

/* The floor: slab, finishes, walls with cut tops, windows, stair and lift. */

const SURFACE = { exterior: "exterior", partition: "partition", core: "core", added: "partition" } as const;

function Floor({ materials, ceiling = false, rising }: { materials: Palette; ceiling?: boolean; rising?: Progress }) {
  const k = getKit();
  const walls = useRef<(THREE.Group | null)[]>([]);
  const core = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!rising) return;
    const lift = (group: THREE.Group | null, start: number) => {
      if (!group) return;
      const height = easeOut(beat(rising.current, start, start + WALL_RISE));
      group.scale.y = Math.max(0.001, height);
      group.visible = height > 0.002;
    };
    k.walls.forEach((wall, index) => lift(walls.current[index], wall.kind === "exterior" ? 0.02 : wall.axis === "x" ? 0.12 : wallStart(wall.x)));
    lift(core.current, 0.4);
  });
  return (
    <group>
      <mesh geometry={k.slab} material={materials.slab} castShadow receiveShadow />
      <mesh geometry={k.floor} material={materials.floor} receiveShadow />
      <mesh geometry={k.corridor} material={materials.corridor} receiveShadow />
      {k.walls.map((wall, index) => (
        <group key={index} ref={(group) => { walls.current[index] = group; }}>
          <mesh geometry={wall.solid} material={materials[SURFACE[wall.kind]]} castShadow receiveShadow />
          {!ceiling && <mesh geometry={wall.caps} material={materials.cap} />}
          {wall.frames && <mesh geometry={wall.frames} material={materials.frame} castShadow receiveShadow />}
          {wall.mullions && <mesh geometry={wall.mullions} material={materials.mullion} castShadow />}
          {wall.glass && <mesh geometry={wall.glass} material={materials.glass} />}
        </group>
      ))}
      <group ref={core}>
        <mesh geometry={k.lift} material={materials.core} castShadow receiveShadow />
        <mesh geometry={k.stair} material={materials.stair} castShadow receiveShadow />
        <mesh geometry={k.liftDoor} material={materials.liftDoor} />
      </group>
      {ceiling && (
        <>
          <mesh geometry={k.skirting} material={materials.skirting} />
          <mesh geometry={k.ceiling} material={materials.ceiling} />
          <mesh geometry={k.fixtures} material={materials.fixture} />
        </>
      )}
    </group>
  );
}

// A highlighted room floor that spreads out from its middle.
function RoomMark({ geometry, shown, instant, delay = 0, after }: { geometry: THREE.BufferGeometry; shown: boolean; instant: boolean; delay?: number; after?: Progress }) {
  const mesh = useRef<THREE.Mesh>(null);
  const spread = useSpring(shown ? 1 : 0, instant, { time: 0.65, delay: shown ? delay : 0, from: 0 });
  const center = useMemo(() => {
    geometry.computeBoundingBox();
    return (geometry.boundingBox ?? new THREE.Box3()).getCenter(new THREE.Vector3());
  }, [geometry]);
  useFrame(() => {
    if (!mesh.current) return;
    const size = Math.max(0.001, spread.current.value * (after ? easeInOut(beat(after.current, 0.78, 0.98)) : 1));
    mesh.current.visible = size > 0.01;
    mesh.current.scale.set(size, 1, size);
    mesh.current.position.set(center.x * (1 - size), 0, center.z * (1 - size));
  });
  return <mesh ref={mesh} geometry={geometry} material={ROOM_MARK} receiveShadow />;
}

function useBuild(revised: boolean, instant: boolean, entrance: Progress) {
  const build = useRef(instant && revised ? 1 : 0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [revised, invalidate]);
  useFrame((state, delta) => {
    const goal = revised && entrance.current > 0.72 ? 1 : 0;
    const step = Math.min(delta, 1 / 30) / (goal ? 1.9 : 0.8);
    if (instant) build.current = revised ? 1 : 0;
    else if (build.current !== goal) {
      build.current = goal ? Math.min(1, build.current + step) : Math.max(0, build.current - step);
      state.invalidate();
    }
  }, -1);
  return build;
}

// The two requested rooms are marked out, framed in studs, boarded, then hung with doors.
function AddedRooms({ revised, instant, build }: { revised: boolean; instant: boolean; build: Progress }) {
  const k = getKit();
  const studs = useRef<THREE.Group>(null);
  const boards = useRef<THREE.Group>(null);
  const doors = useRef<THREE.Group>(null);
  const hang = useRef(0);
  useFrame(() => {
    const rise = (group: THREE.Group | null, height: number) => {
      if (!group) return;
      group.scale.y = Math.max(0.001, height);
      group.visible = height > 0.002;
    };
    rise(studs.current, easeOut(beat(build.current, 0.12, 0.5)));
    rise(boards.current, easeInOut(beat(build.current, 0.42, 0.85)));
    // Doors only play the swing: by 0.5 on the shared timeline their wall is already up.
    hang.current = 0.5 + 0.5 * beat(build.current, 0.78, 1);
    if (doors.current) doors.current.visible = build.current > 0.78;
  });
  return (
    <group>
      {ADDED_SLABS.map((slab, index) => <RoomMark key={slab.id} geometry={slab.geometry} shown={revised} instant={instant} delay={index * 0.12} />)}
      <group ref={studs}><mesh geometry={k.addedStuds} material={STUD} castShadow receiveShadow /></group>
      <group ref={boards}>
        <mesh geometry={k.added} material={ADDED_WALL} castShadow receiveShadow />
        <lineSegments geometry={getAddedEdges()} material={EDGE_INK} />
        <mesh geometry={k.addedCaps} material={MODEL.cap} />
        <mesh geometry={k.addedFrames} material={MODEL.frame} castShadow />
      </group>
      <group ref={doors}>
        {DOORS.filter((door) => door.kind === "added").map((door, index) => <Leaf key={door.id} door={door} state="neutral" materials={MODEL} opening={hang} order={index} />)}
      </group>
    </group>
  );
}

function BoardStack() {
  const { boards } = getKit();
  return (
    <group>
      <mesh geometry={boards.pallet} material={TIMBER} castShadow receiveShadow />
      <mesh geometry={boards.sheets} material={BOARD} castShadow receiveShadow />
      <mesh geometry={boards.studs} material={STUD} castShadow receiveShadow />
    </group>
  );
}

/* Labels: HTML chips positioned every rendered frame from 3D anchors. A chip
   can point at more than one part, with one leader per anchor. */

export type SceneLabel = { id: string; at: Point[]; title: string; detail?: string; state?: "ok" | "finding"; lift?: number; view?: 0 | 1 };

function LabelLayer({ labels, layer }: { labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={layer} className={styles.sceneLabels} aria-hidden="true">
      <svg className={styles.sceneLeaders}>
        {labels.map((label) => (
          <g key={label.id} data-leader={label.id}>
            {label.at.map((_, index) => <line key={index} />)}
            {label.at.map((_, index) => <circle key={index} r={3.5} />)}
          </g>
        ))}
      </svg>
      {labels.map((label) => (
        <div key={label.id} className={styles.sceneChip} data-chip={label.id} data-state={label.state}>
          <strong>{label.title}</strong>
          {label.detail && <span>{label.detail}</span>}
        </div>
      ))}
    </div>
  );
}

const scratch = new THREE.Vector3();
const EDGE = 8;

type Rect = { left: number; top: number; right: number; bottom: number };
const GAP = 6;
const overlaps = (a: Rect, b: Rect) => a.left < b.right + GAP && a.right > b.left - GAP && a.top < b.bottom + GAP && a.bottom > b.top - GAP;

// Later chips step out of the way of earlier ones: up if there's room, else below.
function placeLabels(layer: HTMLDivElement | null, labels: SceneLabel[], project: (point: Point, view: 0 | 1) => { x: number; y: number; visible: boolean }) {
  if (!layer) return;
  const width = layer.clientWidth;
  const placed: Rect[] = [];
  for (const label of labels) {
    const chip = layer.querySelector<HTMLElement>(`[data-chip="${label.id}"]`);
    const leader = layer.querySelector<SVGGElement>(`[data-leader="${label.id}"]`);
    if (!chip || !leader) continue;
    const anchors = label.at.map((point) => project(point, label.view ?? 0));
    const visible = anchors.every((anchor) => anchor.visible);
    const center = anchors.reduce((sum, anchor) => sum + anchor.x, 0) / anchors.length;
    const highest = Math.min(...anchors.map((anchor) => anchor.y));
    const chipWidth = chip.offsetWidth;
    const chipHeight = chip.offsetHeight;
    const left = Math.min(Math.max(center - chipWidth / 2, EDGE), width - chipWidth - EDGE);
    let top = Math.max(highest - (label.lift ?? 36) - chipHeight, EDGE);
    if (visible) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const rect = { left, top, right: left + chipWidth, bottom: top + chipHeight };
        const hit = placed.find((other) => overlaps(rect, other));
        if (!hit) break;
        top = hit.top - chipHeight - GAP * 2 >= EDGE ? hit.top - chipHeight - GAP * 2 : hit.bottom + GAP * 2;
      }
      placed.push({ left, top, right: left + chipWidth, bottom: top + chipHeight });
    }
    const below = top > highest;
    chip.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
    chip.style.opacity = visible ? "1" : "0";
    leader.style.opacity = visible ? "1" : "0";
    const lines = leader.querySelectorAll("line");
    const dots = leader.querySelectorAll("circle");
    anchors.forEach((anchor, index) => {
      const line = lines[index];
      const dot = dots[index];
      line.setAttribute("x1", Math.min(Math.max(anchor.x, left + 12), left + chipWidth - 12).toFixed(1));
      line.setAttribute("y1", (below ? top : top + chipHeight).toFixed(1));
      line.setAttribute("x2", anchor.x.toFixed(1));
      line.setAttribute("y2", anchor.y.toFixed(1));
      dot.setAttribute("cx", anchor.x.toFixed(1));
      dot.setAttribute("cy", anchor.y.toFixed(1));
    });
  }
}

/* Camera: eased transitions between framed viewpoints (homepage ease-out),
   with a small, clamped turn when the visitor drags. */

type Frame = { position: Point; target: Point };
type View = Frame & { narrow?: Frame };
type Orbit = { yaw: number; pitch: number };

function fit(view: View, aspect: number): CameraPose {
  const frame = aspect < 1.5 && view.narrow ? view.narrow : view;
  const target = new THREE.Vector3(...frame.target);
  const offset = new THREE.Vector3(...frame.position).sub(target);
  if (aspect < 1.5 && !view.narrow) offset.multiplyScalar(Math.min(2.1, Math.pow(1.5 / aspect, 0.85)));
  return { position: target.clone().add(offset), target };
}

// Chips wait until the model has finished arriving.
function showLabels(layer: HTMLDivElement | null, entrance: number) {
  if (layer) layer.dataset.shown = String(entrance > 0.86);
}

const spherical = new THREE.Spherical();
const offsetVector = new THREE.Vector3();

function Rig({ view, labels, layer, instant, orbit, entrance, arrived = entrance }: { view: View; instant: boolean; entrance: Progress; arrived?: Progress } & Layered) {
  const { camera, size, invalidate } = useThree();
  const move = useRef<CameraMove | null>(null);
  const turn = useRef<Orbit>({ yaw: 0, pitch: 0 });
  const goal = useMemo(() => fit(view, size.width / size.height), [view, size.width, size.height]);
  useEffect(() => { invalidate(); }, [goal, labels, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, goal, instant, delta);
    const target = orbit.current;
    const k = instant ? 1 : 1 - Math.exp(-Math.min(delta, 1 / 30) * 10);
    turn.current.yaw += (target.yaw - turn.current.yaw) * k;
    turn.current.pitch += (target.pitch - turn.current.pitch) * k;
    spherical.setFromVector3(offsetVector.copy(current.position).sub(current.target));
    // The camera settles in from a little further round as the model goes up.
    const arriving = 1 - easeInOut(entrance.current);
    spherical.theta += turn.current.yaw - arriving * 0.16;
    spherical.radius *= 1 + arriving * 0.07;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi - turn.current.pitch, 0.2, 1.4);
    camera.position.copy(current.target).add(offsetVector.setFromSpherical(spherical));
    camera.lookAt(current.target);
    camera.updateMatrixWorld();
    showLabels(layer.current, arrived.current);
    placeLabels(layer.current, labels, (point) => {
      scratch.set(...point).project(camera);
      return { x: (scratch.x * 0.5 + 0.5) * size.width, y: (-scratch.y * 0.5 + 0.5) * size.height, visible: scratch.z < 1 && Math.abs(scratch.x) < 1.05 && Math.abs(scratch.y) < 1.05 };
    });
    const turning = Math.abs(target.yaw - turn.current.yaw) > 0.0005 || Math.abs(target.pitch - turn.current.pitch) > 0.0005;
    if (moving || turning) state.invalidate();
  });
  return null;
}

const SPLIT_OFFSET = 60;

// Two cameras on one canvas: the model on the left (or top), the capture on
// the right (or bottom), always framed identically.
function SplitRig({ view, stacked, labels, layer, entrance }: { view: Frame; stacked: boolean; entrance: Progress } & Omit<Layered, "orbit">) {
  const { size, invalidate } = useThree();
  const draw = useFinish({ reach: 0.55, strength: 0.95 });
  const cameras = useMemo(() => [new THREE.PerspectiveCamera(40, 1, 0.05, 200), new THREE.PerspectiveCamera(40, 1, 0.05, 200)], []);
  const width = stacked ? size.width : size.width / 2;
  const height = stacked ? size.height / 2 : size.height;
  useEffect(() => { invalidate(); }, [stacked, labels, size.width, size.height, invalidate]);
  useFrame(() => {
    // Both cameras walk the last few metres to the opening together.
    const walk = (1 - easeInOut(entrance.current)) * 7.5;
    draw(cameras.map((camera, index) => {
      const shift = new THREE.Vector3(index * SPLIT_OFFSET, 0, 0);
      camera.fov = stacked ? 46 : 40;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      camera.position.set(...view.position).add(shift);
      camera.position.x -= walk;
      camera.lookAt(new THREE.Vector3(...view.target).add(shift));
      camera.updateMatrixWorld();
      return { camera, x: stacked ? 0 : index * width, y: stacked && index === 0 ? height : 0, width, height };
    }));
    showLabels(layer.current, entrance.current);
    placeLabels(layer.current, labels, (point, index) => {
      scratch.set(point[0] + index * SPLIT_OFFSET, point[1], point[2]).project(cameras[index]);
      const offsetX = stacked ? 0 : index * width;
      const offsetY = stacked ? index * height : 0;
      return { x: offsetX + (scratch.x * 0.5 + 0.5) * width, y: offsetY + (-scratch.y * 0.5 + 0.5) * height, visible: scratch.z < 1 && Math.abs(scratch.x) < 1 && Math.abs(scratch.y) < 1 };
    });
  }, 1);
  return null;
}

/* Scenes */

const VIEWS: Record<"bid" | "change", View> = {
  bid: { position: [26, 36, 47], target: [18.1, 0, 6.6], narrow: { position: [37.5, 15.5, 24], target: [26.8, 0, 8.6] } },
  change: { position: [-4, 17, 25], target: [5.8, 0.2, 6], narrow: { position: [4, 30, 30], target: [5, 0.2, 4] } },
};
const SITE_VIEW: Frame = { position: [25.6, 1.6, 7.2], target: [CORE_X, 1.2, 7] };

const fitoutDoors = DOORS.filter((door) => door.kind === "fitout");
const C14 = doorById("C-14");
const MISSING_SLABS = UNQUOTED.map((id) => ({ id, geometry: roomSlab(id) }));
const ADDED_SLABS = ["A", "B"].map((id) => ({ id, geometry: roomSlab(id) }));

function doorTop(id: string, lift = DOOR_HEAD + 0.1): Point {
  const [x, z] = doorCenter(doorById(id));
  return [x, lift, z];
}

function bidLabels(mode: BidMode): SceneLabel[] {
  return [{
    id: "unquoted",
    at: UNQUOTED.map((id) => doorTop(id)),
    title: "D11 and D12",
    detail: mode === "quote" ? "Not in the quote" : "On the drawing",
    state: mode === "quote" ? "finding" : undefined,
    lift: 44,
  }];
}

function changeLabels(revised: boolean): SceneLabel[] {
  if (!revised) return [];
  return [
    { id: "walls", at: [[6.3, WALL_HEIGHT, CORRIDOR.north]], title: "New walls and doors", detail: "Not in quote Q-2047", lift: 30 },
    { id: "boards", at: [[BOARD_STACK.x + 1.2, 0.5, BOARD_STACK.z + 0.6]], title: "Studs and boards", detail: "Not on order MO-112", lift: 40 },
    { id: "power", at: [[4, WALL_HEIGHT, 1.6]], title: "Electrical first fix", detail: "Booked for the current rooms", lift: 54 },
  ];
}

const siteLabels: SceneLabel[] = [
  { id: "planned", at: [[CORE_X - 0.125, DOOR_HEAD - 0.4, 7]], title: "C-14", detail: "Door in the model", state: "ok", lift: 28, view: 0 },
  { id: "captured", at: [[CORE_X - 0.125, DOOR_HEAD - 0.4, 7]], title: "C-14", detail: "No door visible", state: "finding", lift: 28, view: 1 },
];

// Ceiling panels light the corridor. Only the few nearest the camera matter.
function CorridorLights({ level, color }: { level: number; color: string }) {
  return [23, 26, 29].map((x) => (
    <pointLight key={x} color={color} intensity={level} position={[x, WALL_HEIGHT - 0.45, 7]} decay={1.6} distance={9} />
  ));
}

function BidScene({ mode, instant, labels, layer, orbit }: { mode: BidMode; instant: boolean } & Layered) {
  const leafState = (door: Door): LeafState => {
    if (door.kind !== "fitout") return "neutral";
    const unquoted = !QUOTED.has(door.id);
    if (mode === "drawing") return unquoted ? "selected" : "neutral";
    return unquoted ? "ghost" : "ok";
  };
  const entrance = useEntrance(instant, 2.6);
  return (
    <>
      <Studio extent={24} center={[18, 0, 7]} />
      <StageFloor radius={46} center={[18, -0.35, 7]} cell={2} />
      <Rig view={VIEWS.bid} labels={labels} layer={layer} instant={instant} orbit={orbit} entrance={entrance} />
      <Finish reach={1.1} />
      <Floor materials={MODEL} rising={entrance} />
      {MISSING_SLABS.map((slab, index) => <RoomMark key={slab.id} geometry={slab.geometry} shown={mode === "quote"} instant={instant} delay={0.3 + index * 0.08} after={entrance} />)}
      <Leaf door={C14} state="neutral" materials={MODEL} opening={entrance} />
      {fitoutDoors.map((door, index) => <Leaf key={door.id} door={door} state={leafState(door)} materials={MODEL} order={index} opening={entrance} instant={instant} />)}
      {fitoutDoors.map((door) => <Swing key={door.id} door={door} after={entrance} />)}
    </>
  );
}

function ChangeScene({ revised, instant, labels, layer, orbit }: { revised: boolean; instant: boolean } & Layered) {
  const entrance = useEntrance(instant, 1.6);
  const build = useBuild(revised, instant, entrance);
  return (
    <>
      <Studio extent={20} center={[10, 0, 7]} />
      <StageFloor radius={34} center={[8, -0.35, 7]} cell={2} />
      <Rig view={VIEWS.change} labels={labels} layer={layer} instant={instant} orbit={orbit} entrance={entrance} arrived={build} />
      <Finish reach={1.1} />
      <Floor materials={MODEL} />
      <AddedRooms revised={revised} instant={instant} build={build} />
      <BoardStack />
      {[...fitoutDoors, C14].map((door) => <Leaf key={door.id} door={door} state="neutral" materials={MODEL} />)}
      {fitoutDoors.map((door) => <Swing key={door.id} door={door} />)}
    </>
  );
}

function SiteScene({ stacked, instant, labels, layer }: { stacked: boolean; instant: boolean } & Omit<Layered, "orbit">) {
  const entrance = useEntrance(instant, 2.2);
  return (
    <>
      <Studio extent={14} center={[28, 0, 7]} shadows={false} intensity={0.25} ambient={0.34} />
      <SplitRig view={SITE_VIEW} stacked={stacked} labels={labels} layer={layer} entrance={entrance} />
      <CorridorLights level={9} color="#fff8ee" />
      <Floor materials={MODEL} ceiling />
      {[...fitoutDoors, C14].map((door) => <Leaf key={door.id} door={door} state="neutral" materials={MODEL} />)}
      <group position={[SPLIT_OFFSET, 0, 0]}>
        <CorridorLights level={6.5} color="#fff0d8" />
        <Floor materials={CAPTURE} ceiling />
        {fitoutDoors.map((door) => <Leaf key={door.id} door={door} state="neutral" materials={CAPTURE} />)}
        <mesh geometry={getKit().bare.studs} material={BARE_STUD} castShadow />
        <mesh geometry={getKit().bare.recess} material={UNLIT_LOBBY} />
      </group>
    </>
  );
}

// Homepage tile: the two extra rooms go up on a finished floor.
export function ConstructionTile({ playing }: TileProps) {
  const story = useStory(playing, 5);
  const build = useRef(0);
  const [begun, setBegun] = useState(playing);
  if (playing && !begun) setBegun(true);
  useFrame(() => { build.current = beat(story.current, 0.5, 4); }, -2);
  return (
    <>
      <Studio extent={20} center={[10, 0, 7]} />
      <StageFloor radius={34} center={[8, -0.35, 7]} cell={2} />
      <TileCamera
        wide={[{ position: [-4, 20, 32], target: [6.6, 1.2, 5.6] }, { position: [-0.4, 17, 29], target: [5.8, 1, 5.3] }]}
        tall={[{ position: [-6, 25, 35], target: [5.4, 2.6, 4.6] }, { position: [-2, 23, 33], target: [5.2, 2.4, 4.4] }]}
        story={story} seconds={5}
      />
      <Finish reach={1.1} />
      <Floor materials={MODEL} />
      <AddedRooms revised={begun} instant={false} build={build} />
      <BoardStack />
      {[...fitoutDoors, C14].map((door) => <Leaf key={door.id} door={door} state="neutral" materials={MODEL} />)}
    </>
  );
}

type Layered = { labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null>; orbit: RefObject<Orbit> };

function Ready({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(onReady);
  });
  return null;
}

function labelsFor(props: SceneKind): SceneLabel[] {
  switch (props.kind) {
    case "bid": return bidLabels(props.mode);
    case "change": return changeLabels(props.revised);
    case "site": return siteLabels;
  }
}

export default function FloorScene(props: SceneProps) {
  const layer = useRef<HTMLDivElement>(null);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0 });
  const redraw = useRef<() => void>(() => undefined);
  const drag = useRef<{ x: number; y: number; start: Orbit; moved: boolean } | null>(null);
  const labels = labelsFor(props);
  const turnable = props.kind !== "site";

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!turnable) return;
    drag.current = { x: event.clientX, y: event.clientY, start: { ...orbit.current }, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 5) return;
    if (!start.moved) { start.moved = true; event.currentTarget.setPointerCapture(event.pointerId); }
    orbit.current = {
      yaw: THREE.MathUtils.clamp(start.start.yaw - dx * 0.005, -0.55, 0.55),
      pitch: event.pointerType === "touch" ? start.start.pitch : THREE.MathUtils.clamp(start.start.pitch + dy * 0.003, -0.25, 0.3),
    };
    redraw.current();
  };
  const onPointerEnd = () => { drag.current = null; };

  return (
    <div className={styles.sceneRoot} data-turnable={turnable || undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}>
      <Canvas
        frameloop={props.active ? "demand" : "never"}
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 26, near: 0.1, far: 500, position: [30, 30, 40] }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        style={{ position: "absolute", inset: 0 }}
        onCreated={(state) => { redraw.current = () => state.invalidate(); }}
        aria-hidden="true"
      >
        {props.kind === "bid" && <BidScene mode={props.mode} instant={props.instant} labels={labels} layer={layer} orbit={orbit} />}
        {props.kind === "change" && <ChangeScene revised={props.revised} instant={props.instant} labels={labels} layer={layer} orbit={orbit} />}
        {props.kind === "site" && <SiteScene stacked={props.stacked} instant={props.instant} labels={labels} layer={layer} />}
        <Ready onReady={props.onReady} />
      </Canvas>
      <LabelLayer labels={labels} layer={layer} />
    </div>
  );
}
