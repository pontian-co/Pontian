"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import styles from "./equipment-rental.module.css";
import { ARM_Z, POSES, TRANSPORT_DUNNAGE, reachTo } from "./equipment-rental-geometry";
import { BREAKER, EX014, EX027, METER_AT_HANDOFF, METER_AT_RETURN, TRANSPORT } from "./equipment-rental-fleet";
import {
  Breaker, Excavator, M, METER_AT, Part, createMachine, driveArm, driveTo, heldTool, pickHandlers, placementOf, rbox, rod, toWorld, toolPoint,
  type ArmGoal, type Machine, type Place, type Placement, type Selection,
} from "./equipment-rental-machine";
import { BOULDER_TOP, BayFill, BayLine, Boulder, DECK_Y, Fence, Gate, GhostTruck, LowLoader, Quarry, Road, RockSpray, SECTION, Shed, TRUCK, YardSlab, type QuarryArea, type Truck } from "./equipment-rental-site";
import { Finish, StageFloor, Studio, TileCamera, advance, beat, clamp01, easeInOut, easeOut, moveCamera, useEntrance, useFinish, useSpring, useStory, type CameraMove, type CameraPose, type Point, type Spring, type TileProps } from "./stage";

export type MatchFocus = "attachment" | "capability" | "availability";
export type DeliveryFocus = "overview" | "machine" | "attachment" | "transport" | "site";
export type RentalFocus = "ex014" | "ex027" | "both";
export type ReturnArea = "overall" | "sidePanel" | "attachment" | "undercarriage" | "meter";
export type MachineId = typeof EX014 | typeof EX027;

export type SceneProps = { onReady: () => void; active: boolean; instant: boolean } & (
  | { kind: "match"; focus: MatchFocus; machine: MachineId; documented: boolean; onPick: (machine: MachineId, focus?: MatchFocus) => void }
  | { kind: "delivery"; focus: DeliveryFocus; transport: boolean; site: boolean; onPick: (focus: DeliveryFocus) => void }
  | { kind: "rental"; focus: RentalFocus; conflict: boolean; onPick: (focus: RentalFocus) => void }
  | { kind: "return"; area: ReturnArea; stage: number; stacked: boolean }
);

/* Shared conventions: yellow for selection, blue for proposed or OK, red for
   blocked, white HTML chips with an ink leader. */

const INK = "#17191a";
const OK = "#007dfe";
const BLOCKED = "#f51625";

type Progress = RefObject<number>;

/* Timelines: a clock that walks to its goal, forward or back, so every story
   beat is a function of one number and can be interrupted anywhere. */

const frameTime = (delta: number) => Math.min(delta, 1 / 30);

function useTimeline(goal: number, instant: boolean, after: Progress, longest = Infinity) {
  const clock = useRef(instant ? goal : 0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [goal, invalidate]);
  useFrame((state, delta) => {
    if (instant) { clock.current = goal; return; }
    if (after.current < 1 || clock.current === goal) return;
    const left = Math.abs(goal - clock.current);
    // Going back is brisk, and skipping a step ahead doesn't make anyone wait twice as long.
    const rate = goal < clock.current ? 2.2 : 1 + clamp01((left - longest) / 3) * 0.8;
    const step = Math.min(left, frameTime(delta) * rate);
    clock.current += goal > clock.current ? step : -step;
    state.invalidate();
  }, -2);
  return clock;
}

type Key = [seconds: number, pose: ArmGoal];
const arm = (pose: { boom: number; stick: number; tool: number }, swing = 0): ArmGoal => ({ ...pose, swing });
const mixGoal = (a: ArmGoal, b: ArmGoal, t: number): ArmGoal => ({
  boom: a.boom + (b.boom - a.boom) * t, stick: a.stick + (b.stick - a.stick) * t, tool: a.tool + (b.tool - a.tool) * t, swing: a.swing + (b.swing - a.swing) * t,
});

// Straight lines between keys; the arm's own springs round them off.
function poseAt(keys: Key[], seconds: number): ArmGoal {
  const next = keys.findIndex(([at]) => at > seconds);
  if (next === 0) return keys[0][1];
  if (next < 0) return keys[keys.length - 1][1];
  return mixGoal(keys[next - 1][1], keys[next][1], beat(seconds, keys[next - 1][0], keys[next][0]));
}

const near = (a: Placement, b: Placement) => Math.hypot(a.x - b.x, a.y - b.y) + Math.abs(a.swing - b.swing) * a.x < 0.03 && Math.abs(a.angle - b.angle) < 0.03;

// Unfolding from how it travels: boom up, stick out, then the tool down to the ground.
const UNFOLD: Key[] = [[0.1, arm(POSES.transport)], [0.75, arm({ boom: 0.5, stick: -2.25, tool: -0.55 })], [1.55, arm(POSES.display)]];

/* Labels: HTML chips positioned every rendered frame from 3D anchors. Parts
   that move keep their chip through the anchors ref. */

export type SceneLabel = { id: string; at: Point; title: string; detail?: string; state?: "ok" | "blocked"; lift?: number; view?: 0 | 1 };
type Anchors = RefObject<Record<string, THREE.Vector3>>;
type Layered = { layer: RefObject<HTMLDivElement | null>; labels: SceneLabel[] };

function LabelLayer({ labels, layer }: Layered) {
  return (
    <div ref={layer} className={styles.sceneLabels} aria-hidden="true">
      {labels.map((label) => (
        <div key={label.id} className={styles.sceneLabel} data-label={label.id} data-state={label.state} style={{ "--lift": `${label.lift ?? 30}px` } as CSSProperties}>
          <span className={styles.labelChip}><strong>{label.title}</strong>{label.detail && <span>{label.detail}</span>}</span>
          <i className={styles.labelLeader} />
        </div>
      ))}
    </div>
  );
}

const scratch = new THREE.Vector3();
const EDGE = 8;
type Rect = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Rect, b: Rect) => a.left < b.right + 4 && a.right > b.left - 4 && a.top < b.bottom + 4 && a.bottom > b.top - 4;

// The leader stays on its anchor; the chip slides along it to stay in frame, and
// later chips move up or down their leader to clear earlier ones.
function placeLabels(layer: HTMLDivElement | null, labels: SceneLabel[], project: (label: SceneLabel) => { x: number; y: number; visible: boolean; top?: number }) {
  if (!layer) return;
  const width = layer.clientWidth;
  const placed: Rect[] = [];
  for (const label of labels) {
    const element = layer.querySelector<HTMLElement>(`[data-label="${label.id}"]`);
    const chip = element?.firstElementChild as HTMLElement | null;
    const leader = element?.lastElementChild as HTMLElement | null;
    if (!element || !chip || !leader) continue;
    const { x, y, visible, top = 0 } = project(label);
    const half = chip.offsetWidth / 2;
    const tall = chip.offsetHeight;
    const middle = Math.min(Math.max(x, EDGE + half), width - EDGE - half);
    const room = y - top - EDGE - tall;
    const rest = Math.max(12, Math.min(label.lift ?? 30, room));
    const rect = (lift: number): Rect => ({ left: middle - half, right: middle + half, top: y - lift - tall, bottom: y - lift });
    const clear = (lift: number) => lift <= Math.max(12, room) && !placed.some((other) => overlaps(rect(lift), other));
    const lift = [rest, 12, ...placed.map((other) => y - other.top + 6)].find((option) => option >= 12 && clear(option)) ?? rest;
    if (visible) placed.push(rect(lift));
    leader.style.height = `${lift.toFixed(0)}px`;
    element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    chip.style.transform = `translateX(${(middle - x).toFixed(1)}px)`;
    element.style.opacity = visible ? "1" : "0";
  }
}

// Chips wait until the model has finished arriving.
function showLabels(layer: HTMLDivElement | null, entrance: number) {
  if (layer) layer.dataset.shown = String(entrance > 0.9);
}

/* Camera */

type Frame = { position: Point; target: Point };
type View = Frame & { narrow?: Frame };

function fit(view: View, aspect: number, [ox, oy, oz]: Point = [0, 0, 0]): CameraPose {
  const frame = aspect < 1.5 && view.narrow ? view.narrow : view;
  const target = new THREE.Vector3(...frame.target);
  const offset = new THREE.Vector3(...frame.position).sub(target);
  if (aspect < 1.5 && !view.narrow) offset.multiplyScalar(Math.min(2.1, Math.pow(1.5 / aspect, 0.85)));
  target.add(new THREE.Vector3(ox, oy, oz));
  return { position: target.clone().add(offset), target };
}

type RigProps = Layered & { view: View; origin?: Point; instant: boolean; entrance: Progress; anchors: Anchors };

function Rig({ view, origin, labels, layer, instant, entrance, anchors }: RigProps) {
  const { camera, size, invalidate } = useThree();
  const move = useRef<CameraMove | null>(null);
  const goal = useMemo(() => fit(view, size.width / size.height, origin), [view, size.width, size.height, origin]);
  useEffect(() => { invalidate(); }, [goal, labels, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, goal, instant, delta, 1.5);
    // It eases in from a little further round as the model arrives.
    const arriving = 1 - easeInOut(entrance.current);
    scratch.copy(current.position).sub(current.target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -0.14 * arriving).multiplyScalar(1 + 0.07 * arriving);
    camera.position.copy(current.target).add(scratch);
    camera.lookAt(current.target);
    camera.updateMatrixWorld();
    showLabels(layer.current, entrance.current);
    placeLabels(layer.current, labels, (label) => {
      const anchor = anchors.current[label.id];
      if (anchor) scratch.copy(anchor);
      else scratch.set(...label.at);
      scratch.project(camera);
      return { x: (scratch.x * 0.5 + 0.5) * size.width, y: (-scratch.y * 0.5 + 0.5) * size.height, visible: scratch.z < 1 && Math.abs(scratch.x) < 1.02 && Math.abs(scratch.y) < 1.02 };
    });
    if (moving) state.invalidate();
  });
  return null;
}

function aim(camera: THREE.PerspectiveCamera, aspect: number, target: THREE.Vector3, offset: THREE.Vector3) {
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  camera.position.copy(target).add(offset);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

// Two cameras on one canvas, always framed identically. Each sees the shared
// floor and light plus its own machine, which stands on its own layer.
function SplitRig({ view, stacked, labels, layer, instant, entrance }: Layered & { view: View; stacked: boolean; instant: boolean; entrance: Progress }) {
  const { size, invalidate } = useThree();
  const draw = useFinish({ reach: 0.5 });
  const cameras = useMemo(() => [1, 2].map((own) => {
    const camera = new THREE.PerspectiveCamera(24, 1, 0.4, 110);
    camera.layers.enable(own);
    return camera;
  }), []);
  const move = useRef<CameraMove | null>(null);
  const width = stacked ? size.width : size.width / 2;
  const height = stacked ? size.height / 2 : size.height;
  const goal = useMemo(() => fit(view, width / height), [view, width, height]);
  useEffect(() => { invalidate(); }, [goal, labels, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, goal, instant, delta, 1.35);
    const arriving = 1 - easeInOut(entrance.current);
    scratch.copy(current.position).sub(current.target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -0.12 * arriving).multiplyScalar(1 + 0.06 * arriving);
    draw(cameras.map((camera, index) => {
      aim(camera, width / height, current.target, scratch);
      return { camera, x: stacked ? 0 : index * width, y: stacked && index === 0 ? height : 0, width, height };
    }));
    showLabels(layer.current, entrance.current);
    placeLabels(layer.current, labels, (label) => {
      const index = label.view ?? 0;
      scratch.set(...label.at).project(cameras[index]);
      const offsetX = stacked ? 0 : index * width;
      const offsetY = stacked ? index * height : 0;
      return { x: offsetX + (scratch.x * 0.5 + 0.5) * width, y: offsetY + (-scratch.y * 0.5 + 0.5) * height, top: offsetY, visible: scratch.z < 1 && Math.abs(scratch.x) < 1 && Math.abs(scratch.y) < 1 };
    });
    if (moving) state.invalidate();
  }, 1);
  return null;
}

/* Shared pieces */

const CAB_TOP: Point = [0.5, 3.08, -0.77];
const cabTop = (place: Place) => toWorld(place, new THREE.Vector3(...CAB_TOP));
const at = (x: number, z: number, heading = 0): Place => ({ x, y: 0, z, heading, incline: 0 });
const TIMBER = rbox([-0.13, 0.13], [0, 0.22], [-0.5, 0.5], 0.02);
const BREAKER_REST = 0.48;

/* 1. Match the machine */

const LINEUP = -0.2;
const PLACE_014 = at(0, 0, LINEUP);
const PLACE_027 = at(5.4, -7.8, LINEUP);
const ORIGIN_027: Point = [PLACE_027.x, 0, PLACE_027.z];
const TOWARD_027: Point = [0.35, 0, -0.9];

const MATCH_VIEWS: Record<MatchFocus, View> = {
  availability: { position: [15.4, 9.5, 21.4], target: [5.3, 1, -1.6], narrow: { position: [16.8, 12.4, 25], target: [5.1, 2.2, -1.6] } },
  attachment: { position: [1.6, 7.6, 20.5], target: [3.5, 1.95, 1.2], narrow: { position: [1.6, 11.6, 25.6], target: [4.4, 3.6, 0.8] } },
  capability: { position: [12.6, 6.4, 20], target: [3.4, 2.5, 0.5] },
};

// The breaker lies on timbers off to one side, pins toward the machine, so the
// house only has to slew and reach for it.
const BREAKER_STAND: Placement = { swing: -0.56, x: 6.1, y: BREAKER_REST, angle: 0 };
const BUCKET_STAND = placementOf(POSES.display);
const SWAP: Key[] = [
  [0, arm(POSES.display)],
  [0.5, arm(POSES.display)],
  [1.15, arm(reachTo([6, 2.35], -1.5))],
  [2.05, arm(reachTo([5.9, 1.75], -0.4), BREAKER_STAND.swing)],
  [2.7, arm(reachTo([BREAKER_STAND.x, BREAKER_STAND.y], 0), BREAKER_STAND.swing)],
  [3.1, arm(reachTo([BREAKER_STAND.x, BREAKER_STAND.y], 0), BREAKER_STAND.swing)],
  [3.75, arm(reachTo([5.9, 2.3], -0.25), BREAKER_STAND.swing)],
  [4.7, arm(POSES.parked, BREAKER_STAND.swing)],
];
const SWAP_END = 4.8;
type Held = "bucket" | "none" | "breaker";
const RELEASE = 0.45;
const COUPLE = 2.95;
const FULL_REACH = arm(reachTo([8.1, 2.9], -1.5));
const BREAKER_REACH = arm(reachTo([7.4, 4], -1.3), BREAKER_STAND.swing);

function matchLabels({ focus, documented }: Extract<SceneProps, { kind: "match" }>): SceneLabel[] {
  const labels: SceneLabel[] = [
    { id: "ex014", at: cabTop(PLACE_014).toArray(), title: EX014, detail: "Inspected 6 Oct", state: "ok" },
    { id: "ex027", at: cabTop(PLACE_027).toArray(), title: EX027, detail: "Not inspected", state: "blocked" },
  ];
  if (focus === "attachment") labels.push({ id: "at112", at: [0, 1, 0], title: BREAKER, detail: documented ? "Documented fit" : "Fit not checked", state: documented ? "ok" : undefined, lift: 34 });
  return labels;
}

// Tools only change hands while the coupler is sitting on their pins, so the
// clock waits for the arm if it has to.
function changeTool(machine: Machine, held: RefObject<Held>, clock: Progress, instant: boolean) {
  const wanted: Held = clock.current < RELEASE ? "bucket" : clock.current < COUPLE ? "none" : "breaker";
  if (instant) held.current = wanted;
  else if (wanted !== held.current) {
    const atBucket = held.current === "bucket" || (held.current === "none" && wanted === "bucket");
    const next: Held = held.current === "none" ? wanted : "none";
    if (near(heldTool(machine), atBucket ? BUCKET_STAND : BREAKER_STAND)) held.current = next;
    else clock.current = atBucket ? RELEASE : COUPLE;
  }
  machine.tool = held.current === "breaker" ? "breaker" : "bucket";
  machine.down = { ...(held.current !== "bucket" && { bucket: BUCKET_STAND }), ...(held.current !== "breaker" && { breaker: BREAKER_STAND }) };
}

function MatchScene({ focus, machine: chosen, documented, instant, onPick, layer, labels }: Extract<SceneProps, { kind: "match" }> & Layered) {
  const entrance = useEntrance(instant, 2.4);
  const swap = useTimeline(documented ? SWAP_END : 0, instant, entrance);
  const held = useRef<Held>("bucket");
  const ex014 = useRef(createMachine(POSES.transport, { place: PLACE_014 }));
  const ex027 = useRef(createMachine(POSES.transport, { place: PLACE_027 }));
  const anchors = useRef<Record<string, THREE.Vector3>>({});
  const reach014 = useSpring(focus === "capability" && chosen === EX014 ? 1 : 0, instant, { time: 0.8 });
  const reach027 = useSpring(focus === "capability" && chosen === EX027 ? 1 : 0, instant, { time: 0.8 });
  useFrame((state, delta) => {
    const seconds = entrance.current * 2.4;
    const first = ex014.current;
    const second = ex027.current;
    changeTool(first, held, swap, instant);
    const unfolding = entrance.current < 1 && !instant;
    const working = unfolding ? poseAt(UNFOLD, seconds) : poseAt(SWAP, swap.current);
    first.pace = second.pace = 0.6;
    first.ground = second.ground = 0;
    first.goal = mixGoal(working, held.current === "breaker" ? BREAKER_REACH : FULL_REACH, swap.current > 0 && swap.current < SWAP_END ? 0 : reach014.current.value);
    second.goal = mixGoal(unfolding ? poseAt(UNFOLD, seconds - 0.35) : arm(POSES.display), FULL_REACH, reach027.current.value);
    const moving = [first, second].map((machine) => driveArm(machine, delta, instant));
    if (moving.includes(true)) state.invalidate();
    anchors.current.at112 = toolPoint(first, first.down.breaker ?? heldTool(first), [0.4, 0.36]);
  }, -1);

  const selection = (id: MachineId): Selection => {
    if (id !== chosen) return {};
    if (focus === "attachment") return { coupler: true };
    if (focus === "capability") return { arm: true };
    // The machine that can go is the starting point; only the one in question gets marked.
    return id === EX027 ? { body: true } : {};
  };
  const pickPart = (id: MachineId) => (part: keyof Selection) => onPick(id, part === "coupler" || part === "tool" ? "attachment" : part === "arm" ? "capability" : undefined);
  const origin = chosen === EX027 ? (focus === "availability" ? TOWARD_027 : ORIGIN_027) : undefined;
  return (
    <>
      <Studio extent={13} center={[5, 0, -2]} from={[0.5, 1.25, 0.9]} />
      <StageFloor radius={34} center={[5, 0, -2]} cell={2} />
      <group rotation-y={LINEUP}>
        <BayLine x={[-2.7, 7.4]} z={[-2, 2]} color={OK} shown instant={instant} delay={0.5} />
        <group rotation-y={BREAKER_STAND.swing}>
          {[0.8, 1.62].map((along) => <group key={along} position={[BREAKER_STAND.x + along, 0, 0.15]}><Part geometry={TIMBER} material={M.timber} /></group>)}
        </group>
      </group>
      <group position={ORIGIN_027} rotation-y={LINEUP}>
        <BayLine x={[-2.7, 7.4]} z={[-2, 2]} color={BLOCKED} dashed shown instant={instant} delay={0.8} />
      </group>
      <Excavator id={EX014} machine={ex014} tools={["bucket", "breaker"]} selection={selection(EX014)} instant={instant} onPick={pickPart(EX014)} />
      <Excavator id={EX027} machine={ex027} tools={["bucket"]} selection={selection(EX027)} instant={instant} onPick={pickPart(EX027)} />
      <Rig view={MATCH_VIEWS[focus]} origin={origin} labels={labels} layer={layer} instant={instant} entrance={entrance} anchors={anchors} />
      <Finish reach={0.6} />
    </>
  );
}

/* 2. Prepare the delivery: one road from the yard to the quarry gate. */

const YARD = { x: [-21, 13] as [number, number], z: [-6.6, 3.6] as [number, number] };
const GATE_X = 19;
const DELIVERY_QUARRY: QuarryArea = { x: [GATE_X, 38], z: [-9.5, 4.6], toe: -5.2, seed: 41 };
const PAD = { x: [GATE_X + 1.2, GATE_X + 13.2] as [number, number], z: [-2.3, 2.3] as [number, number] };
const clearRoad = (_: number, z: number) => Math.abs(z) > 2.9;
const DRIVE = 13.6;

// Seconds on the delivery clock.
const T = { hook: 1.15, ramp: 1.9, climb: 2.5, up: 4.9, unhook: 5.55, loaded: 7, gate: 7.1, off: 7.2, there: 10.3 };

const START = new THREE.Vector2(-16.3, -3.8);
const ROUTE = new THREE.CubicBezierCurve(START, new THREE.Vector2(-13.2, -3.85), new THREE.Vector2(-13.6, 0), new THREE.Vector2(-10.6, 0));
const ROUTE_LENGTH = ROUTE.getLength();
const CLIMB = TRUCK.load + 10.6;
const RAMP_FOOT = TRUCK.tail - Math.sqrt(TRUCK.ramp ** 2 - DECK_Y ** 2);
const surfaceAt = (x: number) => DECK_Y * beat(x, RAMP_FOOT, TRUCK.tail);

// Across the yard, square up behind the trailer, then up the ramps.
function loadingPlace(progress: number): Place {
  const travelled = progress * (ROUTE_LENGTH + CLIMB);
  if (travelled < ROUTE_LENGTH) {
    const point = ROUTE.getPointAt(travelled / ROUTE_LENGTH);
    const ahead = ROUTE.getTangentAt(travelled / ROUTE_LENGTH);
    return at(point.x, point.y, -Math.atan2(ahead.y, ahead.x));
  }
  const x = -10.6 + travelled - ROUTE_LENGTH;
  const front = surfaceAt(x + 1.5);
  const back = surfaceAt(x - 1.5);
  return { x, y: (front + back) / 2, z: 0, heading: 0, incline: Math.atan2(front - back, 3) };
}

const SLING = 1.15;
const HOOK_DROP = 0.3;
const YARD_BREAKER = 7.5;
const overBreaker = (x: number, centre: number) => arm(reachTo([x, centre + SLING + HOOK_DROP], -1.75));
const CRADLE_CENTRE = TRUCK.cradleY + BREAKER_REST - DECK_Y;
const LOADING: Key[] = [
  [0, arm(POSES.display)],
  [0.2, arm(POSES.display)],
  [0.8, overBreaker(YARD_BREAKER, BREAKER_REST)],
  [1.3, overBreaker(YARD_BREAKER, BREAKER_REST)],
  [2.1, arm(reachTo([5.9, 3.9], -1.75))],
  [4.5, arm(reachTo([5.9, 3.9], -1.75))],
  [5.1, overBreaker(TRUCK.cradle - TRUCK.load, CRADLE_CENTRE)],
  [5.7, overBreaker(TRUCK.cradle - TRUCK.load, CRADLE_CENTRE)],
  [6.1, arm(reachTo([5.6, 3.4], -1.9))],
  [6.6, arm(POSES.transport)],
];
const DUNNAGE = rbox([-0.4, 0.4], [0, TRANSPORT_DUNNAGE], [-0.5, 0.5], 0.015);
const SLING_LEG = rod(0.016, 1, "y", [0, 0.5, 0], 8);

const DELIVERY_VIEWS: Record<DeliveryFocus, View> = {
  overview: { position: [27.2, 19.4, 36.5], target: [6.9, 2.5, -2], narrow: { position: [43.5, 28.4, 36.2], target: [7.4, 3.7, -1.6] } },
  machine: { position: [13, 5.6, 16], target: [1.8, 1.4, 0] },
  attachment: { position: [5.6, 3.6, 8.6], target: [0, 0.5, 0] },
  transport: { position: [17, 10.8, 26], target: [-0.6, 1.7, -0.8], narrow: { position: [25, 18, 29], target: [1.6, 3.5, -0.6] } },
  site: { position: [GATE_X + 14.5, 9.5, 24], target: [GATE_X + 2.4, 1.1, -0.9], narrow: { position: [GATE_X + 21, 14, 26], target: [GATE_X + 0.6, 1.8, -0.9] } },
};

// Parts that ride on the truck are looked at wherever the truck will end up.
function deliveryOrigin(focus: DeliveryFocus, transport: boolean, site: boolean): Point | undefined {
  const shift = site ? DRIVE : 0;
  if (focus === "machine") return transport ? [TRUCK.load + shift, DECK_Y, 0] : [START.x, 0, START.y];
  if (focus === "attachment") return transport ? [TRUCK.cradle + shift, TRUCK.cradleY, 0] : [START.x + YARD_BREAKER, 0, START.y];
  if (focus === "transport") return [shift, 0, 0];
  return undefined;
}

function deliveryLabels({ transport, site }: Extract<SceneProps, { kind: "delivery" }>): SceneLabel[] {
  return [
    { id: "yard", at: [-9.9, 4.7, -6.4], title: "Yard", detail: `${EX014} ready`, state: "ok", lift: 14 },
    { id: "transport", at: [10.6, 3.6, 0], title: TRANSPORT, detail: transport ? "Booked" : "Not booked", state: transport ? "ok" : undefined },
    { id: "site", at: [GATE_X + 2.3, 0.02, 3.9], title: "Quarry gate", detail: site ? "07:00–09:00" : "No time yet", state: site ? "ok" : undefined, lift: 16 },
  ];
}

type Load = { at: THREE.Vector3; heading: number; hung: boolean; sway: { x: Spring; z: Spring } };

function driveTruck(truck: Truck, nod: Spring, speed: { current: number }, seconds: number, delta: number, instant: boolean) {
  const arriving = 1 - easeOut(beat(seconds, 0, T.ramp));
  const x = -42 * arriving + DRIVE * easeInOut(beat(seconds, T.off, T.there));
  const now = (x - truck.x) / Math.max(0.001, frameTime(delta));
  const push = instant || !truck.shown ? 0 : THREE.MathUtils.clamp((now - speed.current) * 0.004, -0.007, 0.007);
  speed.current = instant || !truck.shown ? 0 : now;
  truck.x = x;
  truck.shown = seconds > 0;
  truck.ramp = easeInOut(beat(seconds, T.ramp - 0.05, T.climb)) * (1 - easeInOut(beat(seconds, T.up + 0.4, T.up + 1.2)));
  truck.lashed = beat(seconds, T.loaded - 0.7, T.loaded);
  if (instant) { nod.value = 0; nod.velocity = 0; truck.nod = 0; return false; }
  const moving = advance(nod, push, delta, 0.7, 0.55);
  truck.nod = nod.value;
  return moving;
}

const YARD_LOAD = toWorld(loadingPlace(0), new THREE.Vector3(YARD_BREAKER, BREAKER_REST, ARM_Z));
const hookPoint = (machine: Machine) => toolPoint(machine, { ...heldTool(machine), angle: 0 }, [0, -HOOK_DROP]);

// The breaker goes on first, slung from the bucket, and is set down on the
// gooseneck. Like the coupler, the hook only lets go once the load is down.
function carryBreaker(load: Load, machine: Machine, clock: Progress, truck: Truck, delta: number, instant: boolean) {
  const loading = clock.current > T.climb;
  const spot = loading ? scratch.set(truck.x + TRUCK.cradle, TRUCK.cradleY + BREAKER_REST + truck.nod * TRUCK.cradle, ARM_Z).clone() : YARD_LOAD;
  const wanted = !instant && clock.current >= T.hook && clock.current < T.unhook;
  const hook = hookPoint(machine);
  if (instant) load.hung = false;
  else if (wanted !== load.hung) {
    if (Math.hypot(hook.x - spot.x, hook.z - spot.z, hook.y - SLING - spot.y) < 0.04) {
      load.hung = wanted;
      load.sway = { x: { value: hook.x, velocity: 0 }, z: { value: hook.z, velocity: 0 } };
    } else clock.current = loading ? T.unhook : T.hook;
  }
  if (!load.hung) {
    load.at.copy(spot);
    load.heading = loading ? 0 : loadingPlace(0).heading;
    return false;
  }
  // It trails the hook a little and swings back under it.
  const swaying = [advance(load.sway.x, hook.x, delta, 0.8, 0.42), advance(load.sway.z, hook.z, delta, 0.8, 0.42)].includes(true);
  const trail = (value: number, hooked: number) => hooked + THREE.MathUtils.clamp(value - hooked, -0.3, 0.3);
  load.at.set(trail(load.sway.x.value, hook.x), hook.y - SLING, trail(load.sway.z.value, hook.z));
  load.heading = machine.place.heading;
  return swaying;
}

function DeliveryScene(props: Extract<SceneProps, { kind: "delivery" }> & Layered) {
  const { focus, transport, site, instant, onPick, layer, labels } = props;
  const entrance = useEntrance(instant, 2.2);
  const clock = useTimeline(site ? T.there : transport ? T.loaded : 0, instant, entrance, T.loaded);
  const machine = useRef(createMachine(POSES.display, { place: loadingPlace(0) }));
  const truck = useRef<Truck>({ x: -42, ramp: 0, nod: 0, lashed: 0, shown: false });
  const nod = useRef<Spring>({ value: 0, velocity: 0 });
  const speed = useRef(0);
  const load = useRef<Load>({ at: YARD_LOAD.clone(), heading: 0, hung: false, sway: { x: { value: 0, velocity: 0 }, z: { value: 0, velocity: 0 } } });
  const anchors = useRef<Record<string, THREE.Vector3>>({ transport: new THREE.Vector3(10.6, 3.6, 0) });
  const open = useRef(0);
  const ghost = useRef(0);
  const drawn = useRef(0);
  const breaker = useRef<THREE.Group>(null);
  const slings = useRef<(THREE.Group | null)[]>([]);
  const dressing = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    const excavator = machine.current;
    const rolling = driveTruck(truck.current, nod.current, speed, clock.current, delta, instant);
    const seconds = clock.current;
    const { x, nod: lean } = truck.current;
    const base = loadingPlace(easeInOut(beat(seconds, T.climb, T.up)));
    const riding = seconds >= T.loaded;
    // It tracks the last few metres into its bay as the scene opens.
    const roll = (1 - easeOut(beat(entrance.current, 0, 0.75))) * 3.2;
    driveTo(excavator, { ...base, x: base.x + (riding ? x : 0) - (seconds === 0 ? roll : 0), y: base.y + (riding ? lean * base.x : 0), incline: base.incline + (riding ? lean : 0) }, delta);
    const waiting = arm(reachTo([6.4, 2.3], -2));
    excavator.goal = entrance.current < 1 && !instant ? (entrance.current < 0.5 ? waiting : arm(POSES.display)) : poseAt(LOADING, seconds);
    excavator.pace = 0.5;
    excavator.ground = seconds < 0.1 ? 0 : null;
    const reaching = driveArm(excavator, delta, instant);
    const swaying = carryBreaker(load.current, excavator, clock, truck.current, delta, instant);
    open.current = easeInOut(beat(seconds, T.gate, T.gate + 1.5));
    ghost.current = 1 - easeInOut(beat(seconds, 1.0, 1.7));
    drawn.current = easeInOut(beat(entrance.current, 0.15, 0.95));
    anchors.current.transport.set(10.6 + (seconds > T.ramp ? x : 0), 3.6, 0);
    if (breaker.current) {
      breaker.current.position.copy(load.current.at);
      breaker.current.rotation.y = load.current.heading + Math.PI / 2;
    }
    const hook = hookPoint(excavator);
    slings.current.forEach((sling, index) => {
      if (!sling) return;
      sling.visible = load.current.hung;
      const along = index === 0 ? -0.75 : 0.5;
      const turned = load.current.heading + Math.PI / 2;
      const end = scratch.copy(load.current.at);
      end.add(hook.clone().set(Math.cos(turned) * along, 0.24, -Math.sin(turned) * along));
      sling.position.copy(end);
      sling.scale.y = end.distanceTo(hook);
      sling.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, hook.clone().sub(end).normalize());
    });
    if (dressing.current) { dressing.current.position.x = x; dressing.current.visible = truck.current.shown; }
    if (rolling || reaching || swaying) state.invalidate();
  }, -1);
  const origin = useMemo(() => deliveryOrigin(focus, transport, site), [focus, transport, site]);
  return (
    <>
      <Studio extent={27} center={[7, 0, -1]} from={[0.45, 1.2, 0.85]} />
      <StageFloor radius={58} center={[8, -SECTION, -1]} cell={4} />
      <YardSlab area={YARD} />
      <Shed position={[-20.4, 0, -6.6]} />
      <Fence from={[-8.8, -6.45]} to={[12.9, -6.45]} />
      <Road x={[YARD.x[1], GATE_X]} half={3.6} />
      <BayLine x={[TRUCK.tail - 1, TRUCK.nose + 0.5]} z={[-2, 2]} color="#e9e8e3" shown instant={instant} delay={0.3} />
      <group {...pickHandlers(() => onPick("site"))}>
        <Quarry area={DELIVERY_QUARRY} clear={clearRoad} />
        <Gate x={GATE_X} open={open} />
        <Fence from={[GATE_X, -4]} to={[GATE_X, -5.2]} />
        <Fence from={[GATE_X, 3.5]} to={[GATE_X, 4.55]} />
        <BayFill {...PAD} selected={focus === "site"} shown={site || focus === "site"} instant={instant} />
        <BayLine {...PAD} color={INK} dashed shown={!site} instant={instant} delay={0.8} />
        <BayLine {...PAD} color={OK} shown={site} instant={instant} />
      </group>
      <group {...pickHandlers(() => onPick("transport"))}>
        <GhostTruck level={ghost} drawn={drawn} selected={focus === "transport"} instant={instant} />
        <LowLoader truck={truck} selected={focus === "transport"} instant={instant} />
        <group ref={dressing}>
          {[-0.72, 0.48].map((z) => <group key={z} position={[TRUCK.cradle, TRUCK.cradleY, ARM_Z + z]} rotation-y={Math.PI / 2}><Part geometry={TIMBER} material={M.timber} /></group>)}
          <group position={[TRUCK.load + 3.1, DECK_Y, 0.15]}><Part geometry={DUNNAGE} material={M.timber} /></group>
        </group>
      </group>
      <Excavator id={EX014} machine={machine} tools={["bucket"]} selection={focus === "machine" ? { body: true } : {}} instant={instant} onPick={() => onPick("machine")} />
      {[-0.72, 0.48].map((z) => <group key={z} position={[YARD_LOAD.x, 0, YARD_LOAD.z + z]} rotation-y={Math.PI / 2}><Part geometry={TIMBER} material={M.timber} /></group>)}
      <group ref={breaker} {...pickHandlers(() => onPick("attachment"))}>
        <group position={[-1.16, 0, -0.15]}><Breaker selected={focus === "attachment"} instant={instant} /></group>
      </group>
      {[0, 1].map((index) => <group key={index} ref={(group) => { slings.current[index] = group; }}><Part geometry={SLING_LEG} material={M.steel} /></group>)}
      <Rig view={DELIVERY_VIEWS[focus]} origin={origin} labels={labels} layer={layer} instant={instant} entrance={entrance} anchors={anchors} />
      <Finish reach={0.9} />
    </>
  );
}

/* 3. Manage the rental */

const RENTAL_QUARRY: QuarryArea = { x: [-7.6, 10], z: [-9, 5.2], toe: -4.7, seed: 17 };
const RENTAL_PLACE = at(-2.6, -0.4, -0.16);
const RENTAL_YARD = { x: [14, 26.8] as [number, number], z: [-4.6, 5.2] as [number, number] };
const PLACE_IN_YARD = at(17.6, 0.4, -0.16);
const BOULDER_REACH = 6.15;
const BOULDER_AT = toWorld(RENTAL_PLACE, new THREE.Vector3(BOULDER_REACH, 0, ARM_Z));
const TIP = 2.45;
const onBoulder = (offset: number, lift: number) => reachTo([BOULDER_REACH + offset, BOULDER_TOP + lift + TIP], -Math.PI / 2);
const HELD_OFF = arm(POSES.parked, 0.5);
const POISED = arm(reachTo([5.2, 4.4], -1.2), -0.4);
const clearMachine = (x: number, z: number) => !(x > -6.4 && x < 8.4 && z > -2.9 && z < 3.4);

const RENTAL_VIEWS: Record<RentalFocus, View> = {
  ex014: { position: [11.8, 8.9, 17], target: [2.2, 2.95, -0.5] },
  ex027: { position: [29.4, 7.4, 17], target: [20, 1.7, 0.1] },
  both: { position: [16, 14.4, 31.5], target: [10, 1.3, -0.9], narrow: { position: [33, 18.5, 36], target: [10.2, 2.6, -1.2] } },
};

function rentalLabels({ focus, conflict }: Extract<SceneProps, { kind: "rental" }>): SceneLabel[] {
  const labels: SceneLabel[] = [{ id: "ex014", at: cabTop(RENTAL_PLACE).toArray(), title: `${EX014} · On rent`, detail: conflict ? "Booked again from 25 Oct" : "At the quarry", state: conflict ? "blocked" : "ok" }];
  if (focus !== "ex014") labels.push({ id: "ex027", at: cabTop(PLACE_IN_YARD).toArray(), title: EX027, detail: "In the yard, not inspected", state: "blocked", lift: focus === "both" ? 64 : 30 });
  return labels;
}

/* One working cycle: set the point down, hammer, ease off, then stand still long
   enough that the page stops drawing until the next one. */
const CYCLE = { contact: 1.5, blows: 1.7, end: 4.9 };
const PAUSE_MS = 2800;
// The arm holds still until the camera has started to settle.
const SETTLING = 0.15;

function useBreaking(working: boolean, instant: boolean, entrance: Progress) {
  const cycle = useRef({ seconds: CYCLE.end, spot: 0 });
  const timer = useRef(0);
  const invalidate = useThree((state) => state.invalidate);
  const begin = useCallback(() => {
    cycle.current = { seconds: 0, spot: (cycle.current.spot + 1) % 3 };
    invalidate();
  }, [invalidate]);
  useEffect(() => {
    if (!working || instant) return;
    begin();
    return () => window.clearTimeout(timer.current);
  }, [working, instant, begin]);
  useFrame((state, delta) => {
    if (instant || cycle.current.seconds >= CYCLE.end || entrance.current < SETTLING) return;
    cycle.current.seconds = Math.min(CYCLE.end, cycle.current.seconds + frameTime(delta));
    if (cycle.current.seconds < CYCLE.end) state.invalidate();
    else if (working) timer.current = window.setTimeout(begin, PAUSE_MS);
  }, -2);
  return cycle;
}

type Cycle = { seconds: number; spot: number };

// Puts the arm where the cycle has it, and shakes the machine while it hammers.
function workBoulder(machine: Machine, { seconds, spot }: Cycle, { working, waiting, instant }: { working: boolean; waiting: boolean; instant: boolean }, delta: number) {
  const offset = (spot - 1) * 0.09;
  const hammer = beat(seconds, CYCLE.contact, CYCLE.contact + 0.12) * (1 - beat(seconds, CYCLE.contact + CYCLE.blows - 0.12, CYCLE.contact + CYCLE.blows));
  const striking = working && hammer > 0 && !instant;
  const down = seconds < CYCLE.contact + CYCLE.blows ? 0 : 0.16 * easeInOut(beat(seconds, CYCLE.contact + CYCLE.blows + 0.15, CYCLE.end - 1));
  machine.goal = waiting ? POISED : working ? arm(onBoulder(offset, down)) : HELD_OFF;
  machine.pace = working ? 0.7 : 1.1;
  machine.ground = working ? null : 0;
  const blow = Math.abs(Math.sin(seconds * 29));
  machine.strike = striking ? blow * 0.07 * hammer : 0;
  const moving = driveArm(machine, delta, instant);
  if (striking) {
    // Recoil travels back up the arm and into the tracks.
    machine.joints.boom.value += blow * 0.0016 * hammer;
    machine.joints.tool.value += Math.sin(seconds * 29) * 0.003 * hammer;
    machine.rock.value += Math.sin(seconds * 58) * 0.0007 * hammer;
  }
  return moving;
}

function RentalScene({ focus, conflict, instant, onPick, layer, labels }: Extract<SceneProps, { kind: "rental" }> & Layered) {
  const entrance = useEntrance(instant, 2.2);
  const working = !conflict && focus === "ex014";
  const cycle = useBreaking(working, instant, entrance);
  const ex014 = useRef(createMachine(POISED, { place: RENTAL_PLACE, tool: "breaker", swing: POISED.swing }));
  const ex027 = useRef(createMachine(POSES.display, { place: PLACE_IN_YARD }));
  const anchors = useRef<Record<string, THREE.Vector3>>({});
  const burst = useRef(CYCLE.end);
  useFrame((state, delta) => {
    const { seconds } = cycle.current;
    const moving = workBoulder(ex014.current, cycle.current, { working, instant, waiting: !instant && entrance.current < SETTLING }, delta);
    burst.current = working ? seconds - CYCLE.contact : CYCLE.end;
    driveArm(ex027.current, delta, instant);
    if (moving) state.invalidate();
  }, -1);
  return (
    <>
      <Studio extent={18} center={[8, 0, -1]} from={[0.55, 1.1, 0.95]} />
      <StageFloor radius={44} center={[7, -SECTION, -1]} cell={2} />
      <Quarry area={RENTAL_QUARRY} clear={clearMachine} />
      <Boulder position={BOULDER_AT.toArray()} />
      <RockSpray at={[BOULDER_AT.x, BOULDER_TOP, BOULDER_AT.z]} burst={burst} blows={CYCLE.blows} />
      <Excavator id={EX014} machine={ex014} tools={["breaker"]} instant={instant} onPick={() => onPick("ex014")} />
      <YardSlab area={RENTAL_YARD} />
      <Fence from={[14.2, -4.45]} to={[26.6, -4.45]} />
      <Fence from={[26.65, -4.45]} to={[26.65, 5]} />
      <group position={[PLACE_IN_YARD.x, 0, PLACE_IN_YARD.z]} rotation-y={PLACE_IN_YARD.heading}>
        <BayLine x={[-2.6, 7.2]} z={[-2, 2]} color={BLOCKED} dashed shown={focus !== "ex014"} instant={instant} delay={0.4} />
      </group>
      <Excavator id={EX027} machine={ex027} tools={["bucket"]} selection={focus === "ex027" ? { body: true } : {}} instant={instant} onPick={() => onPick("ex027")} />
      <Rig view={RENTAL_VIEWS[focus]} labels={labels} layer={layer} instant={instant} entrance={entrance} anchors={anchors} />
      <Finish reach={0.7} />
    </>
  );
}

// Homepage tile: the breaker swings over, goes to work on a boulder and eases off.
export function EquipmentTile({ playing }: TileProps) {
  const story = useStory(playing, CYCLE.end + 0.4);
  const machine = useRef(createMachine(POISED, { place: RENTAL_PLACE, tool: "breaker", swing: POISED.swing }));
  const burst = useRef(0);
  useFrame((state, delta) => {
    const seconds = Math.max(0, story.current - 0.4);
    if (workBoulder(machine.current, { seconds, spot: 1 }, { working: true, waiting: seconds === 0, instant: false }, delta)) state.invalidate();
    burst.current = seconds - CYCLE.contact;
  }, -1);
  return (
    <>
      <Studio extent={14} center={[1.5, 0, -1]} from={[0.55, 1.1, 0.95]} />
      <StageFloor radius={44} center={[1.5, -SECTION, -1]} cell={2} />
      <TileCamera
        wide={[{ position: [10.4, 8.8, 21.4], target: [-1.5, 3.7, -0.6] }, { position: [7.6, 7, 19.4], target: [-0.3, 3.5, -0.6] }]}
        tall={[{ position: [14.5, 11.5, 28], target: [-0.2, 5.3, -0.6] }, { position: [10.5, 9.4, 26], target: [0.9, 4.9, -0.6] }]}
        story={story} seconds={CYCLE.end}
      />
      <Finish reach={0.7} />
      <Quarry area={RENTAL_QUARRY} clear={clearMachine} />
      <Boulder position={BOULDER_AT.toArray()} />
      <RockSpray at={[BOULDER_AT.x, BOULDER_TOP, BOULDER_AT.z]} burst={burst} blows={CYCLE.blows} />
      <Excavator id={EX014} machine={machine} tools={["breaker"]} instant={false} />
    </>
  );
}

/* 4. Return it to service */

const RETURN_VIEWS: Record<ReturnArea, View> = {
  overall: { position: [11.5, 6, 15.2], target: [2.15, 1.8, 0] },
  sidePanel: { position: [2.3, 2.5, 6.7], target: [0.5, 1.68, 1.25] },
  attachment: { position: [9.9, 3, 6.4], target: [5.4, 1.5, 0.15], narrow: { position: [10.4, 2.75, 7], target: [5.62, 1.2, 0.15] } },
  undercarriage: { position: [4, 2.0, 8.6], target: [0.1, 0.72, 1] },
  meter: { position: [-0.62, 2.5, -2.35], target: [0.94, 2.0, -0.5] },
};

const STAGE_CHIPS: { title: string; detail?: string; state?: "ok" | "blocked" }[] = [
  { title: "Returned" },
  { title: "Awaiting inspection" },
  { title: "Maintenance hold", detail: "Service due on hours", state: "blocked" },
  { title: "Released", detail: "Signed off", state: "ok" },
  { title: "Ready for rental", state: "ok" },
];

function returnLabels({ area, stage }: Extract<SceneProps, { kind: "return" }>): SceneLabel[] {
  const breakerAt = toolPoint(createMachine(POSES.parked), placementOf(POSES.parked), [0.35, 0.3], 0.46).toArray() as Point;
  const pair = (point: Point, before: Omit<SceneLabel, "id" | "at" | "view">, after: Omit<SceneLabel, "id" | "at" | "view">): SceneLabel[] => [
    { id: "before", at: point, view: 0, ...before }, { id: "after", at: point, view: 1, ...after },
  ];
  switch (area) {
    case "sidePanel": return pair([0.72, 1.72, 1.28], { title: "No marks" }, { title: "Possible new mark", detail: "Inspector to check" });
    case "attachment": return pair(breakerAt, { title: BREAKER, detail: "Fitted" }, { title: BREAKER, detail: "Back with the machine", state: "ok" });
    case "undercarriage": return pair([0.4, 0.88, 1.3], { title: "Tracks" }, { title: "Tracks", detail: "No visible change" });
    case "meter": return pair(METER_AT, { title: METER_AT_HANDOFF }, { title: METER_AT_RETURN });
    default: return [{ id: "stage", at: CAB_TOP, view: 1, ...STAGE_CHIPS[stage] }];
  }
}

const AREA_PART: Record<ReturnArea, Selection> = { overall: {}, sidePanel: { sidePanel: true }, attachment: { tool: true }, undercarriage: { tracks: true }, meter: { meter: true } };

// Keeps everything inside it to one of the two cameras.
function OnLayer({ layer, children }: { layer: number; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => { group.current?.traverse((object) => object.layers.set(layer)); });
  return <group ref={group}>{children}</group>;
}

function ReturnScene({ area, stage, stacked, instant, layer, labels }: Extract<SceneProps, { kind: "return" }> & Layered) {
  const entrance = useEntrance(instant, 2.3);
  const handoff = useRef(createMachine(reachTo([5, 2.9], -1.1), { tool: "breaker", place: at(-4, 0) }));
  const returned = useRef(createMachine(reachTo([5, 2.9], -1.1), { tool: "breaker", place: at(-4, 0) }));
  const door = useSpring(area === "meter" ? 1 : 0, instant, { time: 1.1, bounce: 0.12 });
  const lid = useSpring(stage === 2 ? 1 : 0, instant, { time: 1.4, bounce: 0.1, delay: stage === 2 ? 0.35 : 0 });
  useFrame((state, delta) => {
    const roll = instant ? 0 : (1 - easeInOut(beat(entrance.current, 0, 0.62))) * 4;
    const arrived = instant || entrance.current > 0.5;
    const moving = [handoff.current, returned.current].map((machine) => {
      driveTo(machine, at(-roll, 0), delta);
      machine.goal = arm(arrived ? POSES.parked : reachTo([5, 2.9], -1.1));
      machine.pace = 0.75;
      machine.ground = 0;
      machine.door = door.current.value;
      return driveArm(machine, delta, instant);
    });
    returned.current.lid = lid.current.value;
    if (moving.includes(true)) state.invalidate();
  }, -1);
  return (
    <>
      <Studio extent={8.5} center={[1.8, 0, 0]} from={[0.6, 1.1, 0.9]} ambient={0.72} />
      <StageFloor radius={30} center={[2, 0, 0]} cell={2} />
      <Excavator id={EX014} machine={handoff} tools={["breaker"]} hours={METER_AT_HANDOFF} selection={AREA_PART[area]} instant={instant} layer={1} />
      <Excavator id={EX014} machine={returned} tools={["breaker"]} hours={METER_AT_RETURN} selection={AREA_PART[area]} worn instant={instant} layer={2} />
      <OnLayer layer={2}>
        <BayLine x={[-2.6, 6.8]} z={[-1.9, 1.9]} color={BLOCKED} dashed shown={area === "overall" && stage === 2} instant={instant} />
        <BayLine x={[-2.6, 6.8]} z={[-1.9, 1.9]} color={OK} shown={area === "overall" && stage >= 3} instant={instant} />
      </OnLayer>
      <SplitRig view={RETURN_VIEWS[area]} stacked={stacked} labels={labels} layer={layer} instant={instant} entrance={entrance} />
    </>
  );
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

function SceneContent(props: SceneProps & Layered) {
  switch (props.kind) {
    case "match": return <MatchScene {...props} />;
    case "delivery": return <DeliveryScene {...props} />;
    case "rental": return <RentalScene {...props} />;
    case "return": return <ReturnScene {...props} />;
  }
}

function labelsFor(props: SceneProps): SceneLabel[] {
  switch (props.kind) {
    case "match": return matchLabels(props);
    case "delivery": return deliveryLabels(props);
    case "rental": return rentalLabels(props);
    case "return": return returnLabels(props);
  }
}

export default function ExcavatorScene(props: SceneProps) {
  const layer = useRef<HTMLDivElement>(null);
  const labels = labelsFor(props);
  return (
    <>
      <Canvas
        frameloop={props.active ? "demand" : "never"}
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 24, near: 2, far: 170, position: [14, 9, 16] }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        style={{ position: "absolute", inset: 0 }}
        aria-hidden="true"
      >
        <SceneContent {...props} layer={layer} labels={labels} />
        <Ready onReady={props.onReady} />
      </Canvas>
      <LabelLayer labels={labels} layer={layer} />
    </>
  );
}
