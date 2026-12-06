"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import * as THREE from "three";
import styles from "./logistics.module.css";
import { shipments } from "./logistics-data";
import { CARGO, loadLayout, loadSceneItems, movesBetween, PALLET_BASE, sampleTrack, type FloorMark, type SceneItem, type SceneLayout, type SceneTone, type Timeline, type ViewId } from "./logistics-load-plan";
import {
  Finish, StageFloor, Studio, TileCamera, advance, beat, cloneSurface, easeInOut, grain, matte, moveCamera, useEntrance, useStory,
  type CameraMove, type CameraPose, type Point, type Spring, type TileProps,
} from "./stage";
import { ARRIVAL_SECONDS, backingFrom, backingPose, block, DECK, Dock, merged, PITCH_PIVOT, Truck } from "./logistics-truck";

const L = CARGO.length;
const W = CARGO.width;
const FOV = 26;

type Orbit = { azimuth: number; elevation: number };
const VIEWS: Record<ViewId, Orbit & { narrow?: Orbit }> = {
  angle: { azimuth: -31, elevation: 25, narrow: { azimuth: -44, elevation: 27 } },
  side: { azimuth: 0, elevation: 9 },
  rear: { azimuth: 78, elevation: 30 },
  top: { azimuth: 0, elevation: 88 },
  overhead: { azimuth: -13, elevation: 34, narrow: { azimuth: -24, elevation: 44 } },
};

const INK = new THREE.Color("#17191a");
const SELECT = new THREE.Color("#fbd00a");
const BLOCKED = new THREE.Color("#d5232f");
const BLOCKED_EDGE = new THREE.Color("#5e0a10");
// The brand blue and red, a shade deeper so they come back to themselves under the key light.
const PROPOSED = new THREE.Color("#0066dd");
const ALERT = new THREE.Color("#d20a18");

export type SceneChip = { title: string; detail: string; tone: "ok" | "alert" };
// How the scene opens: the loaded truck backs on to the dock, or the load rolls on board.
export type Arrival = "backing" | "loading";

type SceneProps = {
  items: SceneItem[];
  layout: SceneLayout;
  tones: Record<string, SceneTone>;
  anchor: string | null;
  marks: FloorMark[];
  view: ViewId | null;
  arrival: Arrival;
  active: boolean;
  reducedMotion: boolean;
  chip: SceneChip | null;
  label: string;
  onSelect: (shipment: string) => void;
  onFreeView: () => void;
  onReady: () => void;
};

/* Freight: cartons or crates on a timber pallet, some under stretch wrap. */

type Load = { color: string; grid: [number, number, number]; kind: "carton" | "crate"; wrapped: boolean };
const LOADS: Record<string, Load> = {
  "KV-2041": { color: "#d9d5ca", grid: [3, 4, 2], kind: "carton", wrapped: true },
  "KV-2042": { color: "#ab8a60", grid: [2, 2, 2], kind: "carton", wrapped: false },
  "KV-2043": { color: "#83898d", grid: [2, 6, 2], kind: "crate", wrapped: false },
  "KV-2044": { color: "#cbb48d", grid: [3, 3, 2], kind: "carton", wrapped: true },
  "KV-2045": { color: "#b3b1a8", grid: [2, 4, 2], kind: "carton", wrapped: true },
};

const loadHeight = (shipment: string) => shipments[shipment].pallet.height - PALLET_BASE - 0.004;

type Shade = [number, number, number];
const grey = (level: number): Shade => [level, level, level];
function shaded(geometry: THREE.BufferGeometry, shade: Shade) {
  geometry.deleteAttribute("uv");
  const colors = new Float32Array(geometry.getAttribute("position").count * 3);
  for (let index = 0; index < colors.length; index += 3) colors.set(shade, index);
  return geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

const LOAD_X: [number, number] = [0.012, 1.188];
const LOAD_Z: [number, number] = [0.012, 0.988];

function carton(min: Point, max: Point, level: number) {
  const middle = (min[0] + max[0]) / 2;
  const drop = Math.min(0.09, (max[1] - min[1]) * 0.3);
  return [
    shaded(block(min, max, 0.007), grey(level)),
    // Tape along the flaps, folded down the ends.
    shaded(block([middle - 0.026, max[1] - drop, min[2] - 0.0015], [middle + 0.026, max[1] + 0.0012, max[2] + 0.0015]), [level * 0.8, level * 0.77, level * 0.7]),
    shaded(block([middle - 0.0025, max[1], min[2]], [middle + 0.0025, max[1] + 0.002, max[2]]), [0.45, 0.42, 0.36]),
  ];
}

function crate(min: Point, max: Point, level: number) {
  const rim = max[1] - 0.045;
  const middle = (min[0] + max[0]) / 2;
  return [
    shaded(block([min[0] + 0.012, min[1], min[2] + 0.012], [max[0] - 0.012, rim, max[2] - 0.012], 0.01), grey(level * 0.86)),
    shaded(block([min[0], rim, min[2]], max, 0.008), grey(level * 1.08)),
    ...[min[2] + 0.009, max[2] - 0.012].map((z) => shaded(block([middle - 0.07, rim - 0.07, z], [middle + 0.07, rim - 0.03, z + 0.004]), grey(0.3))),
  ];
}

function stackOf({ grid: [nx, ny, nz], kind }: Load, height: number) {
  const parts: THREE.BufferGeometry[] = [];
  const size = [(LOAD_X[1] - LOAD_X[0]) / nx, height / ny, (LOAD_Z[1] - LOAD_Z[0]) / nz];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    // Hand-stacked: no two sit quite flush or are quite the same colour.
    const random = (seed: number) => { const value = Math.sin((i * 12.9 + j * 78.2 + k * 37.7 + seed) * 43.7) * 4375.5; return value - Math.floor(value); };
    const gap = 0.003 + random(2) * 0.003;
    const min: Point = [LOAD_X[0] + i * size[0] + gap, j * size[1] + 0.001, LOAD_Z[0] + k * size[2] + gap];
    const max: Point = [LOAD_X[0] + (i + 1) * size[0] - gap, (j + 1) * size[1] - 0.003, LOAD_Z[0] + (k + 1) * size[2] - gap];
    parts.push(...(kind === "crate" ? crate : carton)(min, max, 0.93 + random(1) * 0.11));
  }
  if (kind === "crate") for (const x of [0.3, 0.9]) parts.push(shaded(block([x - 0.012, 0, LOAD_Z[0] - 0.002], [x + 0.012, height + 0.002, LOAD_Z[1] + 0.002]), grey(0.24)));
  return merged(parts);
}

// Twelve square bars, so a marked load keeps a crisp, lit edge at any distance.
function edgeFrame(height: number) {
  const bar = 0.0085;
  const x = [LOAD_X[0] - 0.004, LOAD_X[1] + 0.004];
  const y = [bar, height + 0.004];
  const z = [LOAD_Z[0] - 0.004, LOAD_Z[1] + 0.004];
  return merged([
    ...y.flatMap((cy) => z.map((cz) => block([x[0] - bar, cy - bar, cz - bar], [x[1] + bar, cy + bar, cz + bar]))),
    ...y.flatMap((cy) => x.map((cx) => block([cx - bar, cy - bar, z[0] - bar], [cx + bar, cy + bar, z[1] + bar]))),
    ...x.flatMap((cx) => z.map((cz) => block([cx - bar, y[0], cz - bar], [cx + bar, y[1], cz + bar]))),
  ]);
}

function labelQuads(height: number) {
  const card = () => new THREE.PlaneGeometry(0.36, 0.225);
  const y = height * 0.64;
  return merged([
    card().translate(0.6, y, LOAD_Z[1] + 0.007),
    card().rotateY(-Math.PI / 2).translate(LOAD_X[0] - 0.007, y, 0.5),
    card().rotateY(Math.PI / 2).translate(LOAD_X[1] + 0.007, y, 0.5),
    card().rotateX(-Math.PI / 2).translate(0.6, height + 0.005, 0.5),
  ]);
}

function palletBase() {
  const spans = [0.0725, 0.6, 1.1275];
  const edges = [0.05, 0.5, 0.95];
  const board = (min: Point, max: Point, index: number) => shaded(block(min, max, 0.004), grey(0.9 + ((index * 5) % 7) * 0.03));
  return merged([
    ...edges.map((z, index) => board([0, 0, z - 0.05], [1.2, 0.022, z + 0.05], index)),
    ...spans.flatMap((x, row) => edges.map((z, index) => board([x - 0.0725, 0.022, z - 0.05], [x + 0.0725, 0.1, z + 0.05], row + index + 2))),
    ...spans.map((x, index) => board([x - 0.0725, 0.1, 0], [x + 0.0725, 0.122, 1], index + 4)),
    ...[0.05, 0.275, 0.5, 0.725, 0.95].map((z, index) => board([0, 0.122, z - 0.05], [1.2, 0.144, z + 0.05], index * 3 + 1)),
  ]);
}

function canvasTexture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

function labelTexture(shipment: string, stop: string) {
  const texture = canvasTexture(320, 200, (context) => {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 320, 200);
    context.fillStyle = "#17191a";
    context.font = "600 112px system-ui, sans-serif";
    context.textBaseline = "middle";
    context.fillText(stop, 22, 92);
    context.font = "600 34px system-ui, sans-serif";
    context.fillText(shipment, 120, 70);
    context.font = "400 28px system-ui, sans-serif";
    context.fillText(stop === "–" ? "Unassigned" : `Stop ${stop}`, 120, 118);
    context.fillRect(22, 168, 276, 6);
  });
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Stretch film goes on in overlapping turns, and the overlaps catch the light.
const filmTexture = () => canvasTexture(256, 256, (context) => {
  context.fillStyle = "#4a4a4a";
  context.fillRect(0, 0, 256, 256);
  for (let turn = 0; turn < 9; turn++) {
    const y = turn * 30;
    context.fillStyle = turn % 2 ? "#707070" : "#5c5c5c";
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(256, y + 9);
    context.lineTo(256, y + 26);
    context.lineTo(0, y + 17);
    context.fill();
    context.strokeStyle = "#d0d0d0";
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(256, y + 9);
    context.stroke();
  }
});

const TIMBER = grain(new THREE.MeshStandardMaterial({ color: "#b4935f", roughness: 0.85, vertexColors: true }), [1.6, 14, 14], 0.18);

function buildFreight() {
  const shapes = Object.fromEntries(Object.entries(LOADS).map(([shipment, load]) => {
    const height = loadHeight(shipment);
    const surface = load.kind === "crate"
      ? new THREE.MeshStandardMaterial({ color: load.color, roughness: 0.5, vertexColors: true })
      : grain(new THREE.MeshStandardMaterial({ color: load.color, roughness: 0.82, vertexColors: true }), [9, 26, 9], 0.045);
    const film = load.wrapped ? new THREE.BoxGeometry(LOAD_X[1] - LOAD_X[0] + 0.004, height, LOAD_Z[1] - LOAD_Z[0] + 0.004).translate(0.6, height / 2, 0.5) : null;
    return [shipment, { height, surface, film, stack: stackOf(load, height), frame: edgeFrame(height), labels: labelQuads(height) }];
  }));
  const film = new THREE.MeshPhysicalMaterial({ color: "#f2f5f6", roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.1, transparent: true, opacity: 0.3, alphaMap: filmTexture(), depthWrite: false, envMapIntensity: 1.3 });
  return { shapes, film, base: palletBase() };
}
let freight: ReturnType<typeof buildFreight> | null = null;
const getFreight = () => (freight ??= buildFreight());

/* Imperative scene state lives outside React so animation frames can move
   pallets and the camera without re-rendering the tree. */

type PalletHandle = {
  group: THREE.Group; frame: THREE.Mesh; load: THREE.MeshStandardMaterial; edge: THREE.MeshStandardMaterial;
  own: THREE.Color; height: number; tone: SceneTone; select: Spring; block: Spring;
};

class SceneStore {
  handles = new Map<string, PalletHandle>();
  anchor: string | null = null;
  goal: Orbit = { ...VIEWS.angle };
  moving = false;
  // Freight is out on the dock, or on its way there, so the camera has to take the dock in.
  out = false;
  dragged = false;
  invalidate: () => void = () => undefined;
  register(key: string, handle: PalletHandle | null) {
    if (handle) this.handles.set(key, handle);
    else this.handles.delete(key);
  }
  setAnchor(key: string | null) { this.anchor = key; this.invalidate(); }
  setGoal(orbit: Orbit) { this.goal = orbit; this.invalidate(); }
  setDragged(value: boolean) { this.dragged = value; }
  setInvalidate(invalidate: () => void) { this.invalidate = invalidate; }
  setMotion(moving: boolean, out: boolean) { this.moving = moving; this.out = out; }
  setTone(key: string, tone: SceneTone) { const handle = this.handles.get(key); if (handle) handle.tone = tone; }
}

function Pallet({ item, store, onPick }: { item: SceneItem; store: SceneStore; onPick: (event: ThreeEvent<MouseEvent>) => void }) {
  const { shapes, film, base } = getFreight();
  const shape = shapes[item.shipment];
  const group = useRef<THREE.Group>(null);
  const frame = useRef<THREE.Mesh>(null);
  const surfaces = useMemo(() => ({
    load: cloneSurface(shape.surface),
    edge: matte("#17191a", 0.55),
    label: new THREE.MeshStandardMaterial({ map: labelTexture(item.shipment, item.label), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }),
  }), [shape, item.shipment, item.label]);
  useLayoutEffect(() => {
    if (!group.current || !frame.current) return;
    store.register(item.key, {
      group: group.current, frame: frame.current, load: surfaces.load, edge: surfaces.edge, own: shape.surface.color,
      height: PALLET_BASE + shape.height, tone: "none", select: { value: 0, velocity: 0 }, block: { value: 0, velocity: 0 },
    });
    return () => store.register(item.key, null);
  }, [item.key, store, surfaces, shape]);
  return (
    <group ref={group} onClick={onPick}>
      <mesh geometry={base} material={TIMBER} castShadow receiveShadow />
      <group position-y={PALLET_BASE + 0.004}>
        <mesh geometry={shape.stack} material={surfaces.load} castShadow receiveShadow />
        {shape.film && <mesh geometry={shape.film} material={film} />}
        <mesh geometry={shape.labels} material={surfaces.label} receiveShadow />
        <mesh ref={frame} geometry={shape.frame} material={surfaces.edge} receiveShadow visible={false} />
      </group>
    </group>
  );
}

// Yellow or red goes into the load's own lit surface, and the edge frame rises round it.
function paintPallet(handle: PalletHandle, tone: SceneTone, instant: boolean, delta: number) {
  const goals = { select: tone === "selected" ? 1 : 0, block: tone === "blocking" ? 1 : 0 };
  let moving = false;
  for (const name of ["select", "block"] as const) {
    if (instant) { handle[name].value = goals[name]; handle[name].velocity = 0; }
    else if (advance(handle[name], goals[name], delta, 0.45)) moving = true;
  }
  const select = handle.select.value;
  const blocked = handle.block.value;
  handle.load.color.copy(handle.own).lerp(BLOCKED, blocked * 0.9).lerp(SELECT, select * 0.92);
  handle.edge.color.copy(select >= blocked ? INK : BLOCKED_EDGE);
  const rise = Math.max(select, blocked);
  handle.frame.visible = rise > 0.02;
  handle.frame.scale.y = Math.max(0.001, rise);
  return moving;
}

/* Moving freight: one timeline at a time. Asked to go back, it runs backwards
   from where it is; asked for something else, it hurries to finish first. */

type Run = { from: SceneLayout; to: SceneLayout; moves: Timeline; time: number; pace: number };
const HURRY = 3.2;
const RAISE = 0.03;

function advanceRun(run: Run, wanted: SceneLayout, seconds: number) {
  const back = wanted.key === run.from.key;
  const pace = back ? -1 : wanted.key === run.to.key ? 1 : HURRY;
  run.pace += (pace - run.pace) * (1 - Math.exp(-seconds * 9));
  run.time += seconds * 1000 * run.pace;
  if (run.time <= 0 && run.pace < 0) return run.from;
  return run.time >= run.moves.total ? run.to : null;
}

// The queue on the dock rolls in, headboard first, both lanes together.
const LOADING_SECONDS = 2.6;
const LOADING_RUN = 8.2;
function loadingOffset(t: number, row: number, lane: number) {
  const start = row * 0.075 + lane * 0.03;
  return LOADING_RUN * (1 - easeInOut(beat(t, start, start + 0.5)));
}

const isOut = (layout: SceneLayout) => Object.values(layout.placements).some((place) => place.gone || place.staged);

function Cargo({ items, layout, tones, anchor, arrival, entrance, reducedMotion, onPick, store }: {
  items: SceneItem[];
  layout: SceneLayout;
  tones: Record<string, SceneTone>;
  anchor: string | null;
  arrival: Arrival;
  entrance: RefObject<number>;
  reducedMotion: boolean;
  onPick: (shipment: string) => void;
  store: SceneStore;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const run = useRef<Run | null>(null);
  const rest = useRef(layout);

  useLayoutEffect(() => {
    store.setAnchor(anchor && !layout.placements[anchor]?.gone ? anchor : null);
    for (const { key } of items) {
      const tone = tones[key] ?? "none";
      store.setTone(key, layout.placements[key].gone && tone === "blocking" ? "none" : tone);
    }
    invalidate();
  }, [items, layout, tones, anchor, store, invalidate]);

  useFrame((state, delta) => {
    if (reducedMotion) { run.current = null; rest.current = layout; }
    if (!run.current && rest.current.key !== layout.key) run.current = { from: rest.current, to: layout, moves: movesBetween(rest.current, layout), time: 0, pace: 1 };
    if (run.current) {
      const arrived = advanceRun(run.current, layout, Math.min(delta, 1 / 30));
      if (arrived) { rest.current = arrived; run.current = null; }
      state.invalidate();
    }
    const moving = run.current;
    const truck = backingPose(arrival === "backing" ? entrance.current : 1);
    for (const { key } of items) {
      const handle = store.handles.get(key);
      if (!handle) continue;
      const track = moving?.moves.tracks.find((entry) => entry.key === key);
      const at = track && moving ? sampleTrack(track, moving.time) : { ...(moving?.from ?? rest.current).placements[key], raised: 0 };
      const aboard = at.x < L - 0.5;
      const queued = aboard && arrival === "loading" && entrance.current < 1 ? loadingOffset(entrance.current, Math.round(at.x / 1.22), at.y > 1 ? 1 : 0) : 0;
      handle.group.position.set(
        at.x + queued + (aboard ? truck.x : 0),
        DECK + at.raised * RAISE + (aboard ? (at.x - PITCH_PIVOT.x) * truck.pitch : 0),
        at.y,
      );
      handle.group.rotation.z = aboard ? truck.pitch : 0;
      // Ordinary freight until it has arrived; then the finding lights up.
      if (paintPallet(handle, entrance.current > 0.74 ? handle.tone : "none", reducedMotion, delta)) state.invalidate();
    }
    store.setMotion(Boolean(moving), Boolean(moving) || isOut(rest.current));
  }, -1);

  return items.map((item) => <Pallet key={item.key} item={item} store={store} onPick={(event) => { event.stopPropagation(); onPick(item.shipment); }} />);
}

/* Deck marks: free spaces and clear paths, painted on the boards. They roll
   out towards the door once the freight has settled, and back up before it moves. */

const BARE_DECK = new THREE.Color("#b59563");
const markKey = (mark: FloorMark) => `${mark.x.toFixed(2)}:${mark.y.toFixed(2)}:${mark.length.toFixed(2)}`;

type MarkProps = { entrance: RefObject<number>; store: SceneStore; reducedMotion: boolean };

function DeckMark({ mark, shown, entrance, store, reducedMotion }: { mark: FloorMark; shown: boolean } & MarkProps) {
  const group = useRef<THREE.Group>(null);
  const fill = useRef<THREE.MeshStandardMaterial>(null);
  const line = useRef<THREE.MeshStandardMaterial>(null);
  const springs = useRef({ spread: { value: 0, velocity: 0 }, alert: { value: mark.tone === "alert" ? 1 : 0, velocity: 0 } });
  const length = mark.length - 0.03;
  const { width } = mark;
  const border = useMemo(() => merged([
    block([0, 0, 0.02], [length, 0.003, 0.075]),
    block([0, 0, width - 0.075], [length, 0.003, width - 0.02]),
    block([0, 0, 0.075], [0.055, 0.003, width - 0.075]),
    block([length - 0.055, 0, 0.075], [length, 0.003, width - 0.075]),
  ]), [length, width]);
  useFrame((state, delta) => {
    const goals = { spread: shown && entrance.current > 0.86 && !store.moving ? 1 : 0, alert: mark.tone === "alert" ? 1 : 0 };
    for (const name of ["spread", "alert"] as const) {
      const spring = springs.current[name];
      if (reducedMotion) { spring.value = goals[name]; spring.velocity = 0; }
      else if (advance(spring, goals[name], delta, 0.55)) state.invalidate();
    }
    const { spread, alert } = springs.current;
    if (!group.current || !fill.current || !line.current) return;
    group.current.visible = spread.value > 0.01;
    group.current.scale.x = Math.max(0.001, spread.value);
    line.current.color.copy(PROPOSED).lerp(ALERT, alert.value);
    fill.current.color.copy(BARE_DECK).lerp(line.current.color, 0.88);
  });
  return (
    <group ref={group} position={[mark.x + 0.015, DECK + 0.003, mark.y]} visible={false}>
      <mesh position={[length / 2, 0.0005, width / 2]} receiveShadow>
        <boxGeometry args={[length, 0.001, width - 0.04]} />
        <meshStandardMaterial ref={fill} roughness={0.8} />
      </mesh>
      <mesh geometry={border} receiveShadow><meshStandardMaterial ref={line} roughness={0.6} /></mesh>
    </group>
  );
}

function FloorMarks({ marks, ...props }: { marks: FloorMark[] } & MarkProps) {
  // Marks that are no longer wanted stay mounted, so they can roll back up.
  const [known, setKnown] = useState<FloorMark[]>(marks);
  const added = marks.filter((mark) => !known.some((entry) => markKey(entry) === markKey(mark)));
  if (added.length) setKnown([...known, ...added]);
  const current = new Map(marks.map((mark) => [markKey(mark), mark]));
  return known.map((mark) => {
    const id = markKey(mark);
    return <DeckMark key={id} mark={current.get(id) ?? mark} shown={current.has(id)} {...props} />;
  });
}

/* Camera: every angle is fitted to what has to be in shot, so the truck fills
   the frame from any side and at any shape of canvas. */

type Bounds = { x: [number, number]; y: [number, number]; z: [number, number] };
const TRUCK: Bounds = { x: [-2.6, L], y: [0.05, 3.75], z: [-0.05, W + 0.05] };
const FRAMED = {
  truck: [TRUCK, { x: [L, 7.3], y: [DECK, DECK], z: [0, W] }],
  stop: [TRUCK, { x: [L, 11.4], y: [DECK, 2.9], z: [-0.9, W + 0.95] }],
  recovery: [TRUCK, { x: [L, 9.8], y: [DECK, 2.7], z: [0, 5.8] }],
} satisfies Record<string, Bounds[]>;

// `sky` is the share of the frame above the centre line left clear for the label.
function fitCamera({ azimuth, elevation }: Orbit, boxes: Bounds[], aspect: number, sky: number): CameraPose {
  const a = THREE.MathUtils.degToRad(azimuth);
  const e = THREE.MathUtils.degToRad(elevation);
  const back = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
  const right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
  const up = back.clone().cross(right);
  const tall = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const wide = tall * aspect * 0.95;
  const above = tall * (1 - sky);
  const below = tall * 0.94;
  let [left, rightmost, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  const corner = new THREE.Vector3();
  for (const box of boxes) for (const x of box.x) for (const y of box.y) for (const z of box.z) {
    corner.set(x, y, z);
    const depth = -corner.dot(back);
    left = Math.min(left, corner.dot(right) + wide * depth);
    rightmost = Math.max(rightmost, corner.dot(right) - wide * depth);
    low = Math.min(low, corner.dot(up) + below * depth);
    high = Math.max(high, corner.dot(up) - above * depth);
  }
  const distance = Math.max((rightmost - left) / (2 * wide), (high - low) / (above + below));
  const slack = distance * (above + below) - (high - low);
  const position = new THREE.Vector3()
    .addScaledVector(right, (left + rightmost) / 2)
    .addScaledVector(up, high - above * distance + slack * 0.58)
    .addScaledVector(back, distance);
  const reach = position.clone().sub(new THREE.Vector3((TRUCK.x[0] + boxes[1].x[1]) / 2, 1.4, W / 2)).dot(back);
  return { position, target: position.clone().addScaledVector(back, -reach) };
}

const offset = new THREE.Vector3();
const orbit = new THREE.Spherical();

function CameraRig({ store, view, arrival, entrance, reducedMotion }: { store: SceneStore; view: ViewId | null; arrival: Arrival; entrance: RefObject<number>; reducedMotion: boolean }) {
  const { camera, size } = useThree();
  const move = useRef<CameraMove | null>(null);
  // A tall frame looks along the truck more, or its length would leave most of the height empty.
  const narrow = size.width / size.height < 1.2;
  useLayoutEffect(() => { if (view) store.setGoal({ ...((narrow && VIEWS[view].narrow) || VIEWS[view]) }); }, [view, narrow, store]);
  useFrame((state, delta) => {
    const boxes = FRAMED[arrival === "loading" ? "recovery" : store.out ? "stop" : "truck"];
    // Freight standing on the dock is seen from higher up, so the near pallets don't hide the far ones.
    const orbitGoal = view === "angle" && store.out ? { ...store.goal, elevation: 35 } : store.goal;
    const goal = fitCamera(orbitGoal, boxes, size.width / size.height, arrival === "loading" ? 0.12 : 0.2);
    const { current, moving } = moveCamera(move, goal, reducedMotion, delta, view ? 1.3 : 0.4);
    // The camera settles in from a little further round as the scene arrives.
    const arriving = 1 - easeInOut(entrance.current);
    orbit.setFromVector3(offset.copy(current.position).sub(current.target));
    orbit.theta -= arriving * 0.14;
    orbit.radius *= 1 + arriving * 0.06;
    camera.position.setFromSpherical(orbit).add(current.target);
    camera.lookAt(current.target);
    camera.updateMatrixWorld();
    if (moving) state.invalidate();
  });
  return null;
}

type Overlay = { chip: HTMLDivElement | null; dot: HTMLSpanElement | null; line: SVGLineElement | null };

function hideOverlay(overlay: Overlay) {
  overlay.chip?.style.setProperty("opacity", "0");
  overlay.dot?.style.setProperty("opacity", "0");
  overlay.line?.style.setProperty("opacity", "0");
}

function placeOverlay(overlay: Overlay, x: number, y: number, lift: number, bounds: { width: number; height: number }) {
  const { chip, dot, line } = overlay;
  if (!chip || !dot || !line) return;
  const width = chip.offsetWidth;
  const height = chip.offsetHeight;
  const left = Math.min(Math.max(x - width * 0.35, 12), bounds.width - width - 12);
  const top = Math.max(y - height - lift, 12);
  chip.style.setProperty("transform", `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`);
  dot.style.setProperty("transform", `translate(${(x - 3.5).toFixed(1)}px, ${(y - 3.5).toFixed(1)}px)`);
  line.setAttribute("x1", x.toFixed(1));
  line.setAttribute("y1", y.toFixed(1));
  line.setAttribute("x2", Math.min(Math.max(x, left + 12), left + width - 12).toFixed(1));
  line.setAttribute("y2", (top + height).toFixed(1));
  for (const element of [chip, dot, line]) element.style.setProperty("opacity", "1");
}

// Projects one of the selected shipment's pallets to the overlay, so the HTML
// chip and its leader line stay with it from any angle. What the chip says is only
// true of the finished layout, so it waits for the freight to settle.
function ChipProjector({ store, entrance, overlay, lift }: { store: SceneStore; entrance: RefObject<number>; overlay: RefObject<Overlay>; lift: number }) {
  const { camera, size } = useThree();
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const handle = store.anchor ? store.handles.get(store.anchor) : undefined;
    if (!overlay.current.chip || !handle || entrance.current < 0.9 || store.moving) { hideOverlay(overlay.current); return; }
    const { position } = handle.group;
    point.set(position.x + 0.6, position.y + handle.height + 0.01, position.z + 0.5).project(camera);
    placeOverlay(overlay.current, (point.x * 0.5 + 0.5) * size.width, (-point.y * 0.5 + 0.5) * size.height, lift, size);
  });
  return null;
}

function Ready({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(onReady);
  });
  return null;
}

type ModelProps = Pick<SceneProps, "items" | "layout" | "tones" | "anchor" | "marks" | "view" | "arrival" | "reducedMotion"> & {
  store: SceneStore;
  overlay: RefObject<Overlay>;
  onPick: (shipment: string) => void;
};

function Model({ items, layout, tones, anchor, marks, view, arrival, reducedMotion, store, overlay, onPick }: ModelProps) {
  const backs = arrival === "backing";
  const entrance = useEntrance(reducedMotion, backs ? ARRIVAL_SECONDS : LOADING_SECONDS);
  return (
    <>
      <Studio extent={10.5} center={[4.6, 0.6, 1.6]} from={[-0.4, 1.55, 0.62]} />
      <StageFloor radius={17} center={[3.6, 0, 1.2]} cell={1} grid={0.45} shadow={0.46} />
      <CameraRig store={store} view={view} arrival={arrival} entrance={entrance} reducedMotion={reducedMotion} />
      <Finish reach={0.4} strength={0.9} />
      <Truck entrance={entrance} backs={backs} />
      <Dock near={backs ? 3.75 : 6.15} entrance={entrance} backs={backs} />
      <Cargo items={items} layout={layout} tones={tones} anchor={anchor} arrival={arrival} entrance={entrance} reducedMotion={reducedMotion} store={store} onPick={onPick} />
      <FloorMarks marks={marks} entrance={entrance} store={store} reducedMotion={reducedMotion} />
      {/* Freight queues behind Fairholt's four, so their chip stands clear above it. */}
      <ChipProjector store={store} entrance={entrance} overlay={overlay} lift={backs ? 56 : 102} />
    </>
  );
}

// Homepage tile: the truck backs on to the dock and the first drop comes off.
const NO_TONES: Record<string, SceneTone> = {};
export function LogisticsTile({ playing }: TileProps) {
  const [store] = useState(() => new SceneStore());
  const story = useStory(playing, 6);
  const entrance = useRef(0);
  const [docked, setDocked] = useState(false);
  useFrame(() => {
    entrance.current = backingFrom(easeInOut(beat(story.current, 0.2, 2.1)), beat(story.current, 2.1, 3));
    if (!docked && entrance.current >= 1) setDocked(true);
  }, -2);
  return (
    <>
      <Studio extent={10.5} center={[4.6, 0.6, 1.6]} from={[-0.4, 1.55, 0.62]} />
      <StageFloor radius={17} center={[3.6, 0, 1.2]} cell={1} grid={0.45} shadow={0.46} />
      <TileCamera
        wide={[{ position: [-10.2, 9.5, 24], target: [0.9, 2.1, 1] }, { position: [-6.7, 9.3, 21.4], target: [3.4, 2, 1] }]}
        tall={[{ position: [-19.2, 13.6, 25], target: [-2.1, 2.9, 1] }, { position: [-15.4, 14.8, 26.4], target: [3, 2.9, 1] }]}
        story={story} seconds={2.6}
      />
      <Finish reach={0.4} strength={0.9} />
      <Truck entrance={entrance} backs />
      <Dock near={3.75} entrance={entrance} backs />
      <Cargo items={loadSceneItems} layout={loadLayout("proposed", docked ? 1 : 0)} tones={NO_TONES} anchor={null} arrival="backing" entrance={entrance} reducedMotion={false} store={store} onPick={() => undefined} />
    </>
  );
}

export default function LoadScene({ items, layout, tones, anchor, marks, view, arrival, active, reducedMotion, chip, label, onSelect, onFreeView, onReady }: SceneProps) {
  const [store] = useState(() => new SceneStore());
  const drag = useRef<{ x: number; y: number; orbit: Orbit; moved: boolean } | null>(null);
  const overlay = useRef<Overlay>({ chip: null, dot: null, line: null });

  const clampOrbit = (orbit: Orbit): Orbit => ({ ...orbit, azimuth: THREE.MathUtils.clamp(orbit.azimuth, -60, 115), elevation: THREE.MathUtils.clamp(orbit.elevation, 6, 88) });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    store.setDragged(false);
    drag.current = { x: event.clientX, y: event.clientY, orbit: { ...store.goal }, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 5) return;
    if (!start.moved) { start.moved = true; store.setDragged(true); event.currentTarget.setPointerCapture(event.pointerId); onFreeView(); }
    store.setGoal(clampOrbit({ ...start.orbit, azimuth: start.orbit.azimuth - dx * 0.3, elevation: event.pointerType === "touch" ? start.orbit.elevation : start.orbit.elevation + dy * 0.25 }));
  };
  const onPointerEnd = () => { drag.current = null; };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const turns: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] };
    const turn = turns[event.key];
    if (!turn) return;
    event.preventDefault();
    store.setGoal(clampOrbit({ ...store.goal, azimuth: store.goal.azimuth + turn[0], elevation: store.goal.elevation + turn[1] }));
    onFreeView();
  };

  return (
    <div
      className={styles.sceneLive}
      role="group"
      aria-roledescription="3D cargo view"
      aria-label={label}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      <Canvas
        frameloop={active ? "demand" : "never"}
        dpr={[1, 2]}
        shadows="percentage"
        camera={{ fov: FOV, near: 0.5, far: 400, position: [-10, 10, 24] }}
        gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        onCreated={(state) => store.setInvalidate(() => state.invalidate())}
      >
        <Model
          items={items} layout={layout} tones={tones} anchor={anchor} marks={marks} view={view} arrival={arrival} reducedMotion={reducedMotion}
          store={store} overlay={overlay} onPick={(shipment) => { if (!store.dragged) onSelect(shipment); }}
        />
        <Ready onReady={onReady} />
      </Canvas>
      <svg className={styles.leader} aria-hidden="true"><line ref={(element) => { overlay.current.line = element; }} /></svg>
      <span ref={(element) => { overlay.current.dot = element; }} className={styles.leaderDot} aria-hidden="true" />
      {chip && (
        <div ref={(element) => { overlay.current.chip = element; }} className={styles.sceneChip} aria-hidden="true">
          <strong>{chip.title}</strong>
          <span data-tone={chip.tone}>{chip.detail}</span>
        </div>
      )}
    </div>
  );
}
