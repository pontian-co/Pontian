"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import {
  ROD_BELOW_DUCT, STUB, barEnds, beamSteel, block, box, castBeam, cylinder, ductFlange, ductSection, fanBlades, merge, pipeFlange, plantUnit,
  rodAnchors, sectionalTank, slings, trapeze, wallPanel, windowParts, type Range, type UnitSize,
} from "./design-engineering-geometry";
import {
  ACCESS_DEPTH, BEAMS, BUILDING, CLASH, CORRIDOR, DUCT, HOUSE, ISOLATOR_X, MISSING_WINDOW, PIPE_HEIGHT, PIPE_RUNS, PLINTH, ROOM, TANK, UNITS,
  WALL_HEIGHT, WALLS, WINDOWS, accessGap, wallById, type Wall, type WindowMark,
} from "./design-engineering-model";
import styles from "./design-engineering.module.css";
import {
  Finish, StageFloor, Studio, TileCamera, beat, clamp01, cloneSurface, easeInOut, easeOut, easeSettle, glass, grain, matte, metal, moveCamera, paint,
  useEntrance, useRunning, useSpring, useStory, type CameraMove, type CameraPose, type Point, type Spring, type TileProps,
} from "./stage";

export type PlantFocus = "space" | "connections" | "support";
type UnitKey = "approved" | "proposed";
export type SceneProps = { active: boolean; instant: boolean; onReady: () => void } & (
  | { kind: "model"; selected: string; confirmed: boolean; onSelect: (id: string) => void }
  | { kind: "clash"; structure: boolean; ventilation: boolean; reroute: boolean }
  | { kind: "plant"; focus: PlantFocus; unit: UnitKey }
  | { kind: "windows"; selected: string | null; corrected: boolean; onSelect: (mark: string) => void }
);
type Progress = RefObject<number>;
type SurfaceMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
type LineMesh = THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;

/* Shared conventions: yellow for selection, blue for proposed or OK, red for
   blocked, white HTML chips with an ink leader. */

const INK = "#17191a";
const YELLOW = new THREE.Color("#f8cf00");
// Deeper than the brand blue on paper: the studio light brings it back up.
const BLUE = new THREE.Color("#0068e0");
const lerp = THREE.MathUtils.lerp;

type Coursing = { length: number; height: number; joint: number; jointColor: string; vary: number; bond?: number };

// Brick, block and paving laid in the object's own space, so corners and
// openings line up without UVs. Joints thinner than a pixel fade to their average.
function coursed(material: THREE.MeshStandardMaterial, { length, height, joint, jointColor, vary, bond = 0.5 }: Coursing) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uUnit: { value: new THREE.Vector2(length, height) }, uJoint: { value: joint }, uBond: { value: bond }, uVary: { value: vary },
      uJointColor: { value: new THREE.Color(jointColor) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLaid; varying vec3 vFacing;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLaid = position; vFacing = abs(normal);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vLaid; varying vec3 vFacing; uniform vec2 uUnit; uniform float uJoint; uniform float uBond; uniform float uVary; uniform vec3 uJointColor;
        float laidHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 laid = vFacing.y > 0.6 ? vLaid.xz : vec2(vFacing.x > 0.6 ? vLaid.z : vLaid.x, vLaid.y);
        vec2 cell = laid / uUnit;
        cell.x += floor(cell.y) * uBond;
        vec2 inCell = fract(cell);
        vec2 edge = min(inCell, 1.0 - inCell) * uUnit;
        vec2 texel = fwidth(laid);
        float pixel = max(max(texel.x, texel.y), 0.00001);
        float seam = (1.0 - smoothstep(uJoint * 0.5 - pixel * 0.5, uJoint * 0.5 + pixel * 0.5, min(edge.x, edge.y))) * min(1.0, uJoint / pixel);
        float detail = 1.0 - smoothstep(0.35, 1.2, pixel / uUnit.y);
        diffuseColor.rgb *= 1.0 + (laidHash(floor(cell)) - 0.5) * 2.0 * uVary * detail;
        diffuseColor.rgb = mix(diffuseColor.rgb, uJointColor, seam);`);
  };
  material.customProgramCacheKey = () => "coursed";
  return material;
}

/* Building blocks */

const Solid = ({ geometry, material, cast = true }: { geometry: THREE.BufferGeometry; material: THREE.Material; cast?: boolean }) =>
  <mesh geometry={geometry} material={material} castShadow={cast} receiveShadow />;

const edgeCache = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();
function edgesOf(geometry: THREE.BufferGeometry) {
  let edges = edgeCache.get(geometry);
  if (!edges) {
    edges = new THREE.EdgesGeometry(geometry, 32);
    edgeCache.set(geometry, edges);
  }
  return edges;
}

// A part that takes the highlight as a change of paint, so it still shades and reflects.
function Marked({ geometry, material, on, instant, strength = 0.85 }: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; on: boolean; instant: boolean; strength?: number }) {
  const mesh = useRef<SurfaceMesh>(null);
  const surface = useMemo(() => cloneSurface(material), [material]);
  useEffect(() => () => surface.dispose(), [surface]);
  const level = useSpring(on ? 1 : 0, instant, { time: 0.5 });
  useFrame(() => {
    if (!mesh.current) return;
    const amount = clamp01(level.current.value) * strength;
    mesh.current.material.color.copy(material.color).lerp(YELLOW, amount);
    mesh.current.material.metalness = lerp(material.metalness, 0.15, amount);
  }, -1);
  return <mesh ref={mesh} geometry={geometry} material={surface} castShadow receiveShadow />;
}

// A 0–1 clock that runs forward while `on` and back while not, so a sequence
// interrupted halfway simply plays in reverse.
function useTimeline(on: boolean, instant: boolean, forward: number, back = forward) {
  const progress = useRef(on ? 1 : 0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [on, invalidate]);
  useFrame((state, delta) => {
    const goal = on ? 1 : 0;
    if (progress.current === goal) return;
    const step = Math.min(delta, 1 / 30);
    if (instant) progress.current = goal;
    else progress.current = on ? Math.min(1, progress.current + step / forward) : Math.max(0, progress.current - step / back);
    state.invalidate();
  }, -2);
  return progress;
}

function setCursor(event: ThreeEvent<PointerEvent>, cursor: string) {
  const target = event.nativeEvent.target;
  if (target instanceof HTMLElement) target.style.cursor = cursor;
}

// Parts wait below the stage floor before they rise; rays must not find them there.
function pickHandlers(onPick: () => void) {
  return {
    onClick: (event: ThreeEvent<MouseEvent>) => { if (event.point.y > 0) { event.stopPropagation(); onPick(); } },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => { if (event.point.y > 0) { event.stopPropagation(); setCursor(event, "pointer"); } },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => setCursor(event, ""),
  };
}

/* Labels: HTML chips positioned every rendered frame from 3D anchors. */

type SceneLabel = { id: string; at: Point; title: string; detail?: string; state?: "ok" | "blocked"; lift?: number };
// Where a moving part has carried a label's anchor to; null hides the chip for now.
type Anchors = Record<string, Point | null>;

function LabelLayer({ labels, layer }: { labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null> }) {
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

// The leader stays on its anchor; the chip slides along it to stay in frame.
function placeLabels(layer: HTMLDivElement | null, labels: SceneLabel[], project: (label: SceneLabel) => { x: number; y: number; visible: boolean }) {
  if (!layer) return;
  const width = layer.clientWidth;
  for (const label of labels) {
    const element = layer.querySelector<HTMLElement>(`[data-label="${label.id}"]`);
    const chip = element?.firstElementChild as HTMLElement | null;
    if (!element || !chip) continue;
    const { x, y, visible } = project(label);
    const half = chip.offsetWidth / 2;
    const shift = x - half < EDGE ? EDGE - (x - half) : x + half > width - EDGE ? width - EDGE - (x + half) : 0;
    element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    chip.style.transform = `translateX(${shift.toFixed(1)}px)`;
    element.style.opacity = visible ? "1" : "0";
  }
}

// Chips wait until the model has finished arriving.
function showLabels(layer: HTMLDivElement | null, entrance: number) {
  if (layer) layer.dataset.shown = String(entrance > 0.9);
}

/* Camera: framed viewpoints, with a small swing in as the model arrives. */

// `aspect` is the narrowest frame the view was composed for; narrower ones step back.
type View = { position: Point; target: Point; aspect: number };

function fit(view: View, aspect: number): CameraPose {
  const target = new THREE.Vector3(...view.target);
  const offset = new THREE.Vector3(...view.position).sub(target).multiplyScalar(Math.max(1, view.aspect / aspect) ** 0.9);
  return { position: target.clone().add(offset), target };
}

type Layered = { layer: RefObject<HTMLDivElement | null>; labels: SceneLabel[] };
type RigProps = Layered & { view: View; instant: boolean; entrance: Progress; anchors?: RefObject<Anchors>; time?: number };

const spherical = new THREE.Spherical();
const offsetVector = new THREE.Vector3();

function Rig({ view, labels, layer, instant, entrance, anchors, time }: RigProps) {
  const { camera, size, invalidate } = useThree();
  const move = useRef<CameraMove | null>(null);
  const goal = useMemo(() => fit(view, size.width / size.height), [view, size.width, size.height]);
  useEffect(() => { invalidate(); }, [goal, labels, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, goal, instant, delta, time);
    const arriving = 1 - easeInOut(entrance.current);
    spherical.setFromVector3(offsetVector.copy(current.position).sub(current.target));
    spherical.theta -= arriving * 0.14;
    spherical.radius *= 1 + arriving * 0.06;
    camera.position.copy(current.target).add(offsetVector.setFromSpherical(spherical));
    camera.lookAt(current.target);
    camera.updateMatrixWorld();
    showLabels(layer.current, entrance.current);
    placeLabels(layer.current, labels, (label) => {
      const at = anchors?.current[label.id];
      scratch.set(...(at ?? label.at)).project(camera);
      return { x: (scratch.x * 0.5 + 0.5) * size.width, y: (-scratch.y * 0.5 + 0.5) * size.height, visible: at !== null && scratch.z < 1 && Math.abs(scratch.x) < 1.05 && Math.abs(scratch.y) < 1.05 };
    });
    if (moving) state.invalidate();
  });
  return null;
}

/* 1. Plan to model --------------------------------------------------------
   A drawing unrolls on the stage and inks itself in. Confirming the height
   pulls each wall up out of its own footprint. */

const MODEL = {
  paper: new THREE.MeshStandardMaterial({ color: "#f1f0ea", roughness: 0.92, side: THREE.DoubleSide }),
  ink: matte("#24282a", 0.9),
  plate: grain(matte("#c4ad8c", 0.62), [1.1, 5, 16], 0.12),
  wall: grain(matte("#f5f5f2", 0.78), [1.3, 1.3, 1.3], 0.02),
  cap: matte("#2f3335", 0.75),
};
const EDGE_INK = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.85 });

const SHEET = { x: 7.1, z: 5.1 };
const PAPER_Y = 0.014;
const PLATE = { margin: 0.2, flat: PAPER_Y + 0.006, raised: PAPER_Y + BUILDING.slab };
const HALF = { x: BUILDING.width / 2, z: BUILDING.depth / 2 };
const toModel = (x: number, y: number): Range => [x - HALF.x, y - HALF.z];

const MODEL_VIEWS: Record<"pending" | "confirmed", View> = {
  pending: { position: [3.6, 28.5, 15.6], target: [0, 0, 0.25], aspect: 1.45 },
  confirmed: { position: [11.4, 18.4, 15.4], target: [0, 0.9, 0.3], aspect: 1.45 },
};

type Stroke = { from: Range; to: Range; width: number; start: number; end: number };
const line = (from: Range, to: Range, start: number, end: number, width = 0.028): Stroke => ({ from, to, width, start, end });
const path = (points: Range[], start: number, end: number, width?: number) => points.slice(1).map((point, index) => {
  const slot = (end - start) / (points.length - 1);
  return line(points[index], point, start + slot * index, start + slot * (index + 1), width);
});

// A dimension string: the line, then a slash and a witness line at each point it measures.
function dimension(points: Range[], witness: Range, start: number): Stroke[] {
  const ticks = points.flatMap((point): Stroke[] => [
    line([point[0] - 0.13, point[1] + 0.13], [point[0] + 0.13, point[1] - 0.13], start + 0.12, start + 0.16, 0.05),
    line([point[0] + witness[0] * 0.2, point[1] + witness[1] * 0.2], [point[0] - witness[0], point[1] - witness[1]], start + 0.04, start + 0.14, 0.016),
  ]);
  return [line(points[0], points[points.length - 1], start, start + 0.12, 0.02), ...ticks];
}

const SHEET_STROKES: Stroke[] = [
  ...path([[-6.7, -4.7], [6.7, -4.7], [6.7, 4.7], [-6.7, 4.7], [-6.7, -4.7]], 0.36, 0.62, 0.035),
  line([5.95, -4.7], [5.95, 4.7], 0.5, 0.6, 0.02),
  ...[-3.2, 1.6, 2.6, 3.7].map((z, index) => line([5.95, z], [6.7, z], 0.56 + index * 0.02, 0.62 + index * 0.02, 0.02)),
  ...dimension([[-HALF.x, -4], [HALF.x, -4]], [0, -0.75], 0.5),
  ...dimension([[-HALF.x, 4], [1, 4], [HALF.x, 4]], [0, 0.75], 0.54),
  ...dimension([[-5.95, -HALF.z], [-5.95, HALF.z]], [-0.7, 0], 0.52),
];
const PLATE_STROKES: Stroke[] = WALLS.flatMap((wall, index) => {
  const [x0, z0] = toModel(wall.x0, wall.y0);
  const [x1, z1] = toModel(wall.x1, wall.y1);
  return path([[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]], 0.42 + index * 0.05, 0.64 + index * 0.05, 0.03);
});
const FIGURES: { text: string; at: Range; turn?: boolean }[] = [
  { text: "10.00", at: [0, -4.27] }, { text: "6.00", at: [-2, 4.28] }, { text: "4.00", at: [3, 4.28] }, { text: "6.00", at: [-6.24, 0], turn: true },
];

const STROKE = new THREE.BoxGeometry(1, 0.002, 1).translate(0.5, 0, 0);
const strokeMatrix = new THREE.Matrix4();
const strokeTurn = new THREE.Quaternion();
const strokeScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function Strokes({ strokes, entrance }: { strokes: Stroke[]; entrance: Progress }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const drawn = useRef(-1);
  useFrame(() => {
    if (!mesh.current || drawn.current === entrance.current) return;
    drawn.current = entrance.current;
    strokes.forEach(({ from, to, width, start, end }, index) => {
      const dx = to[0] - from[0];
      const dz = to[1] - from[1];
      const length = Math.hypot(dx, dz);
      const inked = (length + width) * easeInOut(beat(entrance.current, start, end));
      strokeTurn.setFromAxisAngle(UP, -Math.atan2(dz, dx));
      // Half a nib past each end, so corners join.
      scratch.set(from[0] - (dx / length) * width * 0.5, 0, from[1] - (dz / length) * width * 0.5);
      mesh.current?.setMatrixAt(index, strokeMatrix.compose(scratch, strokeTurn, strokeScale.set(inked, inked > 0 ? 1 : 0, width)));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  }, -1);
  return <instancedMesh ref={mesh} args={[STROKE, MODEL.ink, strokes.length]} frustumCulled={false} receiveShadow />;
}

function figureTexture(text: string, fontFamily: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (context) {
    context.font = `500 64px ${fontFamily}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = INK;
    context.fillText(text, 128, 50);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function Figure({ text, at, turn, entrance }: (typeof FIGURES)[number] & { entrance: Progress }) {
  const mesh = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>>(null);
  const gl = useThree((state) => state.gl);
  const texture = useMemo(() => figureTexture(text, getComputedStyle(gl.domElement).fontFamily), [text, gl]);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => { if (mesh.current) mesh.current.material.opacity = beat(entrance.current, 0.68, 0.82); }, -1);
  return (
    <mesh ref={mesh} position={[at[0], PAPER_Y + 0.004, at[1]]} rotation={[-Math.PI / 2, 0, turn ? Math.PI / 2 : 0]}>
      <planeGeometry args={[1.2, 0.45]} />
      <meshStandardMaterial map={texture} transparent depthWrite={false} roughness={0.9} />
    </mesh>
  );
}

const ROLL_SEGMENTS = 360;

// Paper past the unrolling edge winds onto a roll; the last of it keeps a slight curl.
function Sheet({ entrance }: { entrance: Progress }) {
  const mesh = useRef<THREE.Mesh>(null);
  const shown = useRef(-1);
  const geometry = useMemo(() => new THREE.PlaneGeometry(SHEET.x * 2, SHEET.z * 2, ROLL_SEGMENTS, 1).rotateX(-Math.PI / 2), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    if (!mesh.current || shown.current === entrance.current) return;
    shown.current = entrance.current;
    const open = easeInOut(beat(entrance.current, 0, 0.46));
    const length = SHEET.x * 2;
    const front = lerp(0.8, length - 0.36, open);
    const roll = Math.sqrt(0.16 ** 2 + (length - front) * 0.012);
    const radius = lerp(roll, 0.9, easeInOut(beat(open, 0.93, 1)));
    const position = mesh.current.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let column = 0; column <= ROLL_SEGMENTS; column++) {
      const along = (column / ROLL_SEGMENTS) * length;
      const angle = Math.max(0, along - front) / radius;
      const wound = Math.max(radius * 0.35, radius - angle * 0.004);
      const x = -SHEET.x + (angle ? front + wound * Math.sin(angle) : along);
      const y = angle ? radius - wound * Math.cos(angle) : 0;
      for (const row of [0, 1]) position.setXYZ(column + row * (ROLL_SEGMENTS + 1), x, y, row ? SHEET.z : -SHEET.z);
    }
    position.needsUpdate = true;
    mesh.current.geometry.computeVertexNormals();
  }, -1);
  return <mesh ref={mesh} geometry={geometry} material={MODEL.paper} position-y={PAPER_Y} frustumCulled={false} castShadow receiveShadow />;
}

type ModelWallProps = {
  wall: Wall; index: number; selected: boolean; confirmed: boolean; instant: boolean; entrance: Progress; plate: RefObject<Spring>;
  onSelect: () => void; onHeight: (top: number) => void;
};

function ModelWall({ wall, index, selected, confirmed, instant, entrance, plate, onSelect, onHeight }: ModelWallProps) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<SurfaceMesh>(null);
  const cap = useRef<SurfaceMesh>(null);
  const edges = useRef<LineMesh>(null);
  const built = useMemo(() => {
    const [x0, z0] = toModel(wall.x0, wall.y0);
    const [x1, z1] = toModel(wall.x1, wall.y1);
    const long = x1 - x0 > z1 - z0;
    return {
      body: block([x0, x1], [-WALL_HEIGHT - 0.1, 0], [z0, z1]),
      cap: box([x0, x1], [0, 0.03], [z0, z1], 0.006),
      long,
      middle: long ? (x0 + x1) / 2 : (z0 + z1) / 2,
      surface: cloneSurface(MODEL.wall),
      capSurface: cloneSurface(MODEL.cap),
      edgeSurface: EDGE_INK.clone(),
    };
  }, [wall]);
  useEffect(() => () => { for (const item of [built.body, built.cap, built.surface, built.capSurface, built.edgeSurface]) item.dispose(); }, [built]);
  // Each wall waits for the one before it, going up and coming down.
  const height = useSpring(confirmed ? 1 : 0, instant, { time: 1.15, bounce: 0.05, delay: confirmed ? 0.45 + index * 0.17 : (WALLS.length - 1 - index) * 0.07 });
  const picked = useSpring(selected ? 1 : 0, instant, { time: 0.45 });
  useFrame(() => {
    if (!group.current || !body.current || !cap.current || !edges.current) return;
    const up = height.current.value;
    const pick = clamp01(picked.current.value);
    const top = lerp(PLATE.flat, PLATE.raised, plate.current.value) + WALL_HEIGHT * up;
    group.current.position.y = top;
    // The footprint is laid along its length, then rides up as the wall's cap.
    const laid = easeInOut(beat(entrance.current, 0.6 + index * 0.055, 0.76 + index * 0.055));
    cap.current.visible = laid > 0.001;
    cap.current.scale.set(built.long ? Math.max(laid, 0.001) : 1, 1, built.long ? 1 : Math.max(laid, 0.001));
    cap.current.position.set(built.long ? built.middle * (1 - laid) : 0, 0, built.long ? 0 : built.middle * (1 - laid));
    body.current.visible = up > 0.002;
    body.current.material.color.copy(MODEL.wall.color).lerp(YELLOW, pick * 0.75);
    cap.current.material.color.copy(BLUE).lerp(MODEL.cap.color, easeInOut(beat(up, 0.75, 1))).lerp(YELLOW, pick);
    edges.current.visible = pick > 0.02 && up > 0.002;
    edges.current.material.opacity = pick * 0.85;
    onHeight(top + 0.03);
  }, -1);
  return (
    <group ref={group} {...pickHandlers(onSelect)}>
      <mesh ref={body} geometry={built.body} material={built.surface} castShadow receiveShadow />
      <mesh ref={cap} geometry={built.cap} material={built.capSurface} castShadow receiveShadow />
      <lineSegments ref={edges} geometry={edgesOf(built.body)} material={built.edgeSurface} raycast={() => null} />
    </group>
  );
}

function modelLabels({ selected, confirmed }: Extract<SceneProps, { kind: "model" }>): SceneLabel[] {
  const wall = wallById(selected);
  const [x, z] = toModel((wall.x0 + wall.x1) / 2, (wall.y0 + wall.y1) / 2);
  const labels: SceneLabel[] = [{ id: wall.id, at: [x, PLATE.flat, z], title: `${wall.id} · ${wall.name}`, detail: confirmed ? `${wall.length}, 3.00 m high` : `${wall.length}, height not set` }];
  if (!confirmed) labels.push({ id: "height", at: [HALF.x - 0.15, PLATE.flat + 0.04, -HALF.z + 0.15], title: "Wall height", detail: "Not on the drawing", state: "blocked", lift: 34 });
  return labels;
}

function ModelScene({ selected, confirmed, onSelect, instant, layer, labels }: Extract<SceneProps, { kind: "model" }> & Layered) {
  const entrance = useEntrance(instant, 2.6);
  const anchors = useRef<Anchors>({});
  const plate = useRef<THREE.Group>(null);
  const board = useRef<SurfaceMesh>(null);
  const raised = useSpring(confirmed ? 1 : 0, instant, { time: 0.8, delay: confirmed ? 0.1 : 0.55 });
  const geometry = useMemo(() => box([-HALF.x - PLATE.margin, HALF.x + PLATE.margin], [-BUILDING.slab - 0.04, 0], [-HALF.z - PLATE.margin, HALF.z + PLATE.margin], 0.02), []);
  const surface = useMemo(() => cloneSurface(MODEL.plate), []);
  useEffect(() => () => { geometry.dispose(); surface.dispose(); }, [geometry, surface]);
  useFrame(() => {
    if (!plate.current || !board.current) return;
    plate.current.position.y = lerp(PLATE.flat, PLATE.raised, raised.current.value);
    plate.current.visible = entrance.current > 0.4;
    // After a reset the question comes back once the walls are down.
    anchors.current.height = raised.current.value < 0.3 ? [HALF.x - 0.15, plate.current.position.y + 0.03, -HALF.z + 0.15] : null;
    // Until there is a height it is still part of the drawing, so it stays paper.
    board.current.material.color.copy(MODEL.paper.color).lerp(MODEL.plate.color, clamp01(raised.current.value * 1.2));
  }, -1);
  return (
    <>
      <Studio extent={11} center={[0, 0.8, 0]} from={[0.5, 1.1, 0.95]} intensity={2.7} />
      <StageFloor radius={22} cell={1} grid={0.35} pool="#dfe1df" wall="#ced1d0" />
      <Rig view={MODEL_VIEWS[confirmed ? "confirmed" : "pending"]} labels={labels} layer={layer} instant={instant} entrance={entrance} anchors={anchors} time={1.6} />
      <Finish reach={0.5} strength={0.85} />
      <Sheet entrance={entrance} />
      <group position-y={PAPER_Y + 0.003}><Strokes strokes={SHEET_STROKES} entrance={entrance} /></group>
      {FIGURES.map((figure) => <Figure key={figure.at.join()} {...figure} entrance={entrance} />)}
      <group ref={plate}>
        <mesh ref={board} geometry={geometry} material={surface} castShadow receiveShadow />
        <group position-y={0.002}><Strokes strokes={PLATE_STROKES} entrance={entrance} /></group>
      </group>
      {WALLS.map((wall, index) => {
        const [x, z] = toModel((wall.x0 + wall.x1) / 2, (wall.y0 + wall.y1) / 2);
        return (
          <ModelWall
            key={wall.id} wall={wall} index={index} selected={wall.id === selected} confirmed={confirmed} instant={instant} entrance={entrance} plate={raised}
            onSelect={() => onSelect(wall.id)} onHeight={(top) => { anchors.current[wall.id] = [x, top, z]; }}
          />
        );
      })}
    </>
  );
}

/* 2. Duct and beam --------------------------------------------------------
   Two models brought together: the structure from above, the ductwork from
   below. The red volume is whatever the two really share at that moment. */

// Under the slab there is little for metal to reflect, so it takes more of the room.
function galvanised(color: string, roughness: number) {
  const surface = metal(color, roughness);
  surface.envMapIntensity = 1.9;
  return surface;
}

const CLASHING = {
  concrete: grain(matte("#a0a5a9", 0.93), [2.4, 2.4, 2.4], 0.12),
  cut: grain(matte("#7d8081", 0.96), [58, 58, 58], 0.13),
  screed: grain(matte("#b4b8ba", 0.9), [3, 3, 3], 0.06),
  plaster: grain(matte("#c3c8ca", 0.92), [0.7, 0.7, 0.7], 0.03),
  skirting: matte("#54595c", 0.6),
  floor: grain(matte("#868d91", 0.6), [1.2, 1.2, 1.2], 0.05),
  duct: grain(galvanised("#d3dbe0", 0.32), [11, 11, 11], 0.07),
  flange: galvanised("#b4bcc1", 0.34),
  steel: galvanised("#c6ccd0", 0.28),
  rubber: matte("#1d1f20", 0.8),
  rebar: metal("#7d6a5e", 0.55),
  shared: new THREE.MeshPhysicalMaterial({ color: "#d9101e", roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, emissive: "#f51625", emissiveIntensity: 0.08 }),
};

const toCorridor = (x: number) => x - CORRIDOR.length / 2;
const level = (depth: number) => CORRIDOR.soffit - depth;
const SPAN: Range = [-5.8, 7.6];
const BACK = -1.8;
const FRONT = 0.55;
// B-13 is cut back to the middle of the duct, so the overlap can be seen in the round.
const CUT = 0;
const CROSSED = BEAMS[1];
const CLASH_X = toCorridor((CLASH.x0 + CLASH.x1) / 2);
const ROD_REACH = DUCT.width / 2 + 0.085;
const DUCT_AXIS = level(DUCT.top + DUCT.height / 2);
const DUCT_DROP = DUCT.loweredTop - DUCT.top;
const OFFSETS: Range[] = [[0.2, 0.8], [2.0, 2.6]];
const LOW_RUN: Range = [0.8, 2.0];
const JOINTS = [-4.6, -3.4, -2.2, -1.0, 0.2, 2.6, 3.8, 5.0, 6.2];
const HANGERS = { fixed: [-2.75, -0.45, 3.2, 4.4], low: [0.95, 1.88] };
// Far enough that the structure takes its shadow out of the picture with it.
const AWAY = { up: 3.4, down: 1.9 };

const CLASH_VIEWS: Record<"through" | "under", View> = {
  through: { position: [CLASH_X + 2.1, 3.5, 4.2], target: [CLASH_X - 0.1, 2.46, 0], aspect: 1.2 },
  under: { position: [CLASH_X + 1.8, 3.36, 4.9], target: [CLASH_X - 0.05, 2.36, 0], aspect: 1.35 },
};

function clashLabels({ structure, ventilation, reroute }: Extract<SceneProps, { kind: "clash" }>): SceneLabel[] {
  if (structure && ventilation && !reroute) return [{ id: "clash", at: [CLASH_X, level(CLASH.top), 0.2], title: `${DUCT.id} runs through B-13`, detail: "Same space in both models", state: "blocked", lift: 104 }];
  if (ventilation && reroute) return [{ id: "reroute", at: [CLASH_X, level(DUCT.loweredTop), 0.2], title: "Possible revision", detail: "Needs both teams to review", lift: 148 }];
  return [];
}

function ductOutline(drop: number) {
  const profile: Range[] = [[SPAN[0], 0], [OFFSETS[0][0], 0], [LOW_RUN[0], -drop], [LOW_RUN[1], -drop], [OFFSETS[1][1], 0], [SPAN[1], 0]];
  const corners = [-1, 1].flatMap((y) => [-1, 1].map((z): Range => [(y * DUCT.height) / 2, (z * DUCT.width) / 2]));
  const points = corners.flatMap(([y, z]) => profile.slice(1).flatMap((point, index) => [
    new THREE.Vector3(profile[index][0], DUCT_AXIS + profile[index][1] + y, z), new THREE.Vector3(point[0], DUCT_AXIS + point[1] + y, z),
  ]));
  return new THREE.BufferGeometry().setFromPoints(points);
}

function buildCorridor() {
  const ductBottom = DUCT_AXIS - DUCT.height / 2;
  const slabTop = CORRIDOR.soffit + CORRIDOR.slab;
  const rodLength = CORRIDOR.soffit - ductBottom + ROD_BELOW_DUCT;
  const flange = ductFlange(DUCT.height, DUCT.width);
  const hanger = trapeze(ROD_REACH);
  const repeat = (part: THREE.BufferGeometry, at: number[], y: number) => at.map((x) => part.clone().translate(x, y, 0));
  const rods = (at: number[], length: number, top: number) => at.flatMap((x) => [-ROD_REACH, ROD_REACH].map((z) => cylinder(0.009, length, "y", [x, top - length / 2, z], 14)));
  const section = ([from, to]: Range) => ductSection(to - from, DUCT.height, DUCT.width).translate(from, DUCT_AXIS, 0);
  const ends = [SPAN[0], ...JOINTS, SPAN[1]];
  const straight = ends.slice(1).map((to, index): Range => [ends[index], to]).filter(([from]) => from !== OFFSETS[0][0]);
  const beams = BEAMS.map((beam) => {
    const x: Range = [toCorridor(beam.x0), toCorridor(beam.x1)];
    const y: Range = [level(beam.depth), CORRIDOR.soffit];
    const face = beam === CROSSED ? CUT : FRONT;
    return { x, y, face, body: castBeam(x, [y[0], y[1] + 0.02], [BACK, face]), cut: castBeam(x, y, [face, face + 0.003]) };
  });
  return {
    wall: block(SPAN, [0, CORRIDOR.soffit - 0.004], [BACK - 0.2, BACK]),
    skirting: box(SPAN, [0, 0.1], [BACK, BACK + 0.015], 0.004),
    floor: block(SPAN, [-0.1, 0], [BACK - 0.2, 1.6]),
    concrete: merge([block(SPAN, [CORRIDOR.soffit, slabTop - 0.05], [BACK - 0.2, FRONT]), ...beams.map((beam) => beam.body)]),
    cut: merge([block(SPAN, [CORRIDOR.soffit, slabTop - 0.05], [FRONT, FRONT + 0.003]), ...beams.map((beam) => beam.cut)]),
    screed: box(SPAN, [slabTop - 0.05, slabTop], [BACK - 0.2, FRONT + 0.004], 0.006),
    rebar: merge([
      ...beams.map((beam) => beamSteel(beam.x, [beam.y[0], beam.y[1] + 0.02], beam.face + 0.004)),
      barEnds(SPAN, CORRIDOR.soffit + 0.035, FRONT + 0.004), barEnds(SPAN, slabTop - 0.085, FRONT + 0.004),
    ]),
    outline: merge([block(SPAN, [CORRIDOR.soffit, slabTop], [BACK, FRONT]), ...beams.map((beam) => block(beam.x, beam.y, [BACK, beam.face]))]),
    fixed: {
      duct: merge(straight.map(section)),
      flanges: merge([...repeat(flange.steel, JOINTS, DUCT_AXIS), ...repeat(hanger.channel, HANGERS.fixed, ductBottom)]),
      steel: merge([
        ...repeat(hanger.nuts, HANGERS.fixed, ductBottom), ...rods(HANGERS.fixed, rodLength, CORRIDOR.soffit),
        ...repeat(rodAnchors(ROD_REACH), [...HANGERS.fixed, ...HANGERS.low], CORRIDOR.soffit),
      ]),
      rubber: merge([...repeat(flange.gasket, JOINTS, DUCT_AXIS), ...repeat(hanger.pad, HANGERS.fixed, ductBottom)]),
    },
    low: {
      duct: section(LOW_RUN),
      flanges: merge([...repeat(flange.steel, LOW_RUN, DUCT_AXIS), ...repeat(hanger.channel, HANGERS.low, ductBottom)]),
      steel: merge(repeat(hanger.nuts, HANGERS.low, ductBottom)),
      rubber: merge([...repeat(flange.gasket, LOW_RUN, DUCT_AXIS), ...repeat(hanger.pad, HANGERS.low, ductBottom)]),
    },
    offset: ductSection(OFFSETS[0][1] - OFFSETS[0][0], DUCT.height, DUCT.width),
    // One metre long, so lengthening a hanger is a scale about the soffit.
    lowRods: merge(rods(HANGERS.low, 1, 0)),
    rodLength,
  };
}
let corridor: ReturnType<typeof buildCorridor> | null = null;
const getCorridor = () => (corridor ??= buildCorridor());

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
// How far the red stands proud of the duct: just past the creases in the sheet.
const SHARED_SKIN = 0.021;

// Flat sheet mirrors one spot of the room per panel and goes dull. These sit where
// the camera sees them reflected: two in front for the side, two behind for the top.
const DUCT_LIGHTS: { at: Point; level: number }[] = [
  { at: [-1.7, 1.5, 3], level: 1.5 }, { at: [2.3, 1.25, 3], level: 1.1 },
  { at: [-0.9, 2.7, -1.1], level: 0.6 }, { at: [2.9, 2.7, -1.1], level: 0.6 },
];

type DuctPart = ReturnType<typeof buildCorridor>["fixed"];
const Ductwork = ({ parts }: { parts: DuctPart }) => (
  <>
    <Solid geometry={parts.duct} material={CLASHING.duct} />
    <Solid geometry={parts.flanges} material={CLASHING.flange} />
    <Solid geometry={parts.steel} material={CLASHING.steel} />
    <Solid geometry={parts.rubber} material={CLASHING.rubber} cast={false} />
  </>
);

// What a hidden discipline leaves behind: its outline, faint, where it belongs.
function Outline({ geometry, away }: { geometry: THREE.BufferGeometry; away: RefObject<Spring> }) {
  const lines = useRef<LineMesh>(null);
  useFrame(() => {
    if (!lines.current) return;
    lines.current.visible = away.current.value > 0.02;
    lines.current.material.opacity = clamp01(away.current.value) * 0.32;
  }, -1);
  return <lineSegments ref={lines} geometry={geometry}><lineBasicMaterial color={INK} transparent opacity={0} /></lineSegments>;
}

function ClashScene({ structure, ventilation, reroute, instant, layer, labels }: Extract<SceneProps, { kind: "clash" }> & Layered) {
  const k = getCorridor();
  const entrance = useEntrance(instant, 2.5);
  const anchors = useRef<Anchors>({});
  const structureGroup = useRef<THREE.Group>(null);
  const ductGroup = useRef<THREE.Group>(null);
  const lowRun = useRef<THREE.Group>(null);
  const lowRods = useRef<THREE.Mesh>(null);
  const offsets = useRef<(THREE.Mesh | null)[]>([]);
  const shared = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.PointLight>(null);
  const structureAway = useSpring(structure ? 0 : 1, instant, { time: 1.35 });
  const ductAway = useSpring(ventilation ? 0 : 1, instant, { time: 1.15 });
  const lowered = useSpring(reroute ? 1 : 0, instant, { time: 1.35, bounce: 0.04 });
  const outline = useMemo(() => ductOutline(reroute ? DUCT_DROP : 0), [reroute]);
  useEffect(() => () => outline.dispose(), [outline]);
  useFrame(() => {
    const up = Math.max(structureAway.current.value, 1 - easeOut(beat(entrance.current, 0, 0.5))) * AWAY.up;
    const down = Math.max(ductAway.current.value, 1 - easeInOut(beat(entrance.current, 0.3, 0.88))) * AWAY.down;
    const drop = lowered.current.value * DUCT_DROP;
    if (structureGroup.current) {
      structureGroup.current.position.y = up;
      structureGroup.current.visible = up < AWAY.up * 0.995;
    }
    if (ductGroup.current) {
      ductGroup.current.position.y = -down;
      ductGroup.current.visible = down < AWAY.down * 0.995;
    }
    if (lowRun.current) lowRun.current.position.y = -drop;
    if (lowRods.current) lowRods.current.scale.y = k.rodLength + drop;
    // Real offsets are sheared, not rotated: their flanges stay plumb.
    OFFSETS.forEach(([from, to], index) => {
      const piece = offsets.current[index];
      if (!piece) return;
      const slope = (index ? drop : -drop) / (to - from);
      piece.matrix.set(1, 0, 0, from, slope, 1, 0, DUCT_AXIS - (index ? drop : 0), 0, 0, 1, 0, 0, 0, 0, 1);
      piece.matrixWorldNeedsUpdate = true;
    });

    const ductTop = level(DUCT.top) - drop - down;
    const bottom = Math.max(level(CROSSED.depth) + up, ductTop - DUCT.height);
    const overlap = Math.max(0, ductTop - bottom);
    if (shared.current) {
      shared.current.visible = overlap > 0.001;
      shared.current.scale.set(CLASH.x1 - CLASH.x0 + 0.006, overlap + SHARED_SKIN, DUCT.width + SHARED_SKIN * 2);
      shared.current.position.set(CLASH_X, bottom + (overlap + SHARED_SKIN) / 2, 0);
    }
    if (glow.current) {
      glow.current.intensity = Math.min(1, overlap / 0.3) * 0.12;
      glow.current.position.set(CLASH_X, ductTop + 0.14, 0.42);
    }
    anchors.current.clash = overlap > 0.12 ? [CLASH_X, ductTop + SHARED_SKIN, 0.2] : null;
    anchors.current.reroute = lowered.current.value > 0.8 && down < 0.1 ? [CLASH_X, ductTop + 0.013, 0.2] : null;
  }, -1);
  return (
    <>
      <Studio extent={5.2} center={[0.9, 2.2, -0.4]} from={[-0.62, 0.78, 1]} intensity={2.9} ambient={0.6} />
      <StageFloor radius={16} center={[0, -0.1, 0]} grid={0} />
      <Rig view={CLASH_VIEWS[reroute ? "under" : "through"]} labels={labels} layer={layer} instant={instant} entrance={entrance} anchors={anchors} time={1.5} />
      <Finish reach={0.32} />
      <Solid geometry={k.wall} material={CLASHING.plaster} />
      <Solid geometry={k.skirting} material={CLASHING.skirting} />
      <Solid geometry={k.floor} material={CLASHING.floor} />
      <group ref={structureGroup}>
        <Solid geometry={k.concrete} material={CLASHING.concrete} />
        <Solid geometry={k.cut} material={CLASHING.cut} cast={false} />
        <Solid geometry={k.screed} material={CLASHING.screed} />
        <Solid geometry={k.rebar} material={CLASHING.rebar} cast={false} />
      </group>
      <group ref={ductGroup}>
        <Ductwork parts={k.fixed} />
        <mesh ref={lowRods} geometry={k.lowRods} material={CLASHING.steel} position-y={CORRIDOR.soffit} castShadow receiveShadow />
        {OFFSETS.map((_, index) => <mesh key={index} ref={(piece) => { offsets.current[index] = piece; }} matrixAutoUpdate={false} geometry={k.offset} material={CLASHING.duct} castShadow receiveShadow />)}
        <group ref={lowRun}><Ductwork parts={k.low} /></group>
      </group>
      <mesh ref={shared} geometry={UNIT_BOX} material={CLASHING.shared} receiveShadow>
        <lineSegments geometry={edgesOf(UNIT_BOX)} material={EDGE_INK} />
      </mesh>
      <pointLight ref={glow} color="#ff2a30" distance={1.1} decay={1.6} intensity={0} />
      {DUCT_LIGHTS.map(({ at, level: intensity }) => <pointLight key={at.join()} position={at} intensity={intensity} decay={1.5} distance={7} />)}
      <Outline geometry={edgesOf(k.outline)} away={structureAway} />
      <Outline geometry={outline} away={ductAway} />
    </>
  );
}

/* 3. Plant room -----------------------------------------------------------
   The old unit is slung and lifted out, the new one set down in its place.
   Only a unit that still meets its pipes runs. */

const PLANT = {
  floor: grain(matte("#8b9294", 0.55), [1.1, 1.1, 1.1], 0.07),
  wall: coursed(matte("#d6d8d6", 0.82), { length: 0.45, height: 0.225, joint: 0.009, jointColor: "#b3b5b3", vary: 0.018 }),
  cap: matte("#2f3335", 0.75),
  skirting: paint("#565d61", 0.5),
  plinth: grain(matte("#a9adae", 0.92), [3.2, 3.2, 3.2], 0.12),
  casing: paint("#c9cecd", 0.4),
  trim: paint("#798286", 0.42),
  dark: matte("#26292b", 0.7),
  steel: metal("#b4babd", 0.3),
  blade: paint("#3c4246", 0.4),
  rubber: matte("#1b1d1e", 0.85),
  copper: grain(metal("#bd8c6c", 0.3), [2, 18, 18], 0.06),
  cladding: metal("#c3c9cc", 0.38),
  band: metal("#858d92", 0.32),
  bracket: metal("#7c8488", 0.45),
  tank: paint("#68777d", 0.48),
  isolator: paint("#43494c", 0.45),
  sling: metal("#4e5457", 0.45),
};

const toRoom = (x: number, y: number): Range => [x - ROOM.width / 2, y - ROOM.depth / 2];
const PLANT_VIEWS: Record<PlantFocus, View> = {
  space: { position: [6.5, 9.9, 6.5], target: [-0.3, 0.25, 0.12], aspect: 1.33 },
  connections: { position: [4.6, 3.5, 3.6], target: [-0.12, 0.62, -0.72], aspect: 1.33 },
  support: { position: [4.3, 2.7, 5], target: [-0.4, 0.98, -0.7], aspect: 1.33 },
};
const CUT_HEIGHT = 0.3;
const CLADDING_END = 0.95;
const LIFT = 3.6;

function unitBox(unit: UnitKey) {
  const footprint = UNITS[unit];
  const [x0, z0] = toRoom(footprint.x0, footprint.y0);
  const [x1, z1] = toRoom(footprint.x1, footprint.y1);
  return { x: [x0, x1] as Range, z: [z0, z1] as Range, top: PLINTH.height + footprint.height, middle: [(x0 + x1) / 2, (z0 + z1) / 2] as Range };
}
const PIPE_END: Record<UnitKey, number> = { approved: unitBox("approved").x[1] + STUB, proposed: unitBox("proposed").x[1] + 0.24 };
const pipeZ = (y: number) => y - ROOM.depth / 2;

function unitSize(unit: UnitKey): UnitSize {
  const { x, z, middle } = unitBox(unit);
  const stubs = UNITS[unit].connections.map((y) => ({ y: PIPE_HEIGHT - PLINTH.height, z: pipeZ(y) - middle[1] }));
  const fans = (unit === "approved" ? [0] : [-0.385, 0.385]).map((at) => ({ x: at, z: 0, radius: 0.31 }));
  return { width: x[1] - x[0], depth: z[1] - z[0], height: UNITS[unit].height, fans, stubs };
}

function plantLabels({ focus, unit }: Extract<SceneProps, { kind: "plant" }>): SceneLabel[] {
  const bounds = unitBox(unit);
  const proposed = unit === "proposed";
  const gap = Math.round(accessGap(unit) * 100) / 100;
  switch (focus) {
    case "space": return [{ id: "space", at: [bounds.x[1] - 0.16, 0.02, bounds.z[1] + ACCESS_DEPTH / 2], title: "Access space", detail: `${gap.toFixed(2)} m left before the tank`, state: proposed ? undefined : "ok", lift: 52 }];
    case "connections": return [{ id: "connections", at: [bounds.x[1] + STUB, PIPE_HEIGHT + 0.07, pipeZ(UNITS[unit].connections[1])], title: proposed ? "Connections moved" : "Pipes meet the unit", detail: proposed ? "Pipes stop at the old positions" : "As designed", state: proposed ? undefined : "ok", lift: 46 }];
    case "support": {
      const [px, pz] = toRoom(PLINTH.x1, PLINTH.y1);
      return [{ id: "support", at: [px, PLINTH.height, pz], title: proposed ? "Base sized for the old unit" : "Base fits the unit", detail: proposed ? "The new unit overhangs it" : "As designed", state: proposed ? undefined : "ok", lift: 40 }];
    }
  }
}

function buildUnit(unit: UnitKey) {
  const size = unitSize(unit);
  return { ...plantUnit(size), fans: size.fans, blades: fanBlades(size.fans[0].radius * 0.96), slings: slings(size.width, size.depth) };
}

// A floor-standing frame under both pipes.
function pipeStand(at: number) {
  const span: Range = [pipeZ(PIPE_RUNS[0]) - 0.16, pipeZ(PIPE_RUNS[1]) + 0.16];
  const shelf = PIPE_HEIGHT - 0.082;
  return [
    ...span.map((side) => box([at - 0.02, at + 0.02], [0, shelf], [side - 0.02, side + 0.02], 0.004)),
    ...span.map((side) => box([at - 0.06, at + 0.06], [0, 0.008], [side - 0.05, side + 0.05], 0.003)),
    box([at - 0.02, at + 0.02], [shelf - 0.04, shelf], [span[0] - 0.02, span[1] + 0.02], 0.004),
  ];
}

function buildPlantRoom() {
  const x = ROOM.width / 2;
  const z = ROOM.depth / 2;
  const t = 0.15;
  const [door0] = toRoom(ROOM.door.x0, 0);
  const [door1] = toRoom(ROOM.door.x1, 0);
  const [px0, pz0] = toRoom(PLINTH.x0, PLINTH.y0);
  const [px1, pz1] = toRoom(PLINTH.x1, PLINTH.y1);
  const [isolatorX] = toRoom(ISOLATOR_X, 0);
  const walls = (height: number, list: [Range, Range][]) => ({
    solid: merge(list.map(([a, b]) => block(a, [0, height], b))),
    caps: merge(list.map(([a, b]) => block(a, [height, height + 0.008], b))),
  });
  const clips = [1.28, 2.32];
  return {
    floor: box([-x - t, x + t], [-0.14, 0], [-z - t, z + t], 0.012),
    tall: walls(ROOM.height, [[[-x - t, x + t], [-z - t, -z]], [[-x - t, -x], [-z, z + t]]]),
    low: walls(CUT_HEIGHT, [[[-x, door0], [z, z + t]], [[door1, x + t], [z, z + t]], [[x, x + t], [-z, z]]]),
    skirting: merge([box([-x, x], [0, 0.11], [-z, -z + 0.014], 0.004), box([-x, -x + 0.014], [0, 0.11], [-z, z], 0.004)]),
    plinth: box([px0, px1], [0, PLINTH.height], [pz0, pz1], 0.016),
    cladding: merge(PIPE_RUNS.map((y) => cylinder(0.078, x + t - CLADDING_END, "x", [(x + t + CLADDING_END) / 2, PIPE_HEIGHT, pipeZ(y)], 36))),
    bands: merge(PIPE_RUNS.flatMap((y) => [
      ...[CLADDING_END + 0.012, 1.55, 2.0].map((at) => cylinder(0.0805, 0.022, "x", [at, PIPE_HEIGHT, pipeZ(y)], 36)),
      ...clips.map((at) => cylinder(0.084, 0.03, "x", [at, PIPE_HEIGHT, pipeZ(y)], 36)),
    ])),
    pipeEnds: merge(PIPE_RUNS.map((y) => cylinder(0.042, 0.02, "x", [x + t + 0.006, PIPE_HEIGHT, pipeZ(y)], 28))),
    stands: merge(clips.flatMap(pipeStand)),
    // One metre long towards -x, so cutting a pipe back is a scale about the insulation.
    spools: merge(PIPE_RUNS.map((y) => cylinder(0.042, 1, "x", [-0.5, 0, pipeZ(y)], 32))),
    flanges: merge(PIPE_RUNS.map((y) => pipeFlange().translate(0, 0, pipeZ(y)))),
    isolator: merge([
      box([isolatorX - 0.11, isolatorX + 0.11], [1.86, 2.16], [-z, -z + 0.11], 0.014),
      cylinder(0.045, 0.03, "z", [isolatorX, 2.03, -z + 0.12], 28),
      box([isolatorX - 0.012, isolatorX + 0.012], [1.985, 2.075], [-z + 0.13, -z + 0.152], 0.005),
    ]),
    conduit: merge([cylinder(0.013, 1.86, "y", [isolatorX + 0.05, 0.93, -z + 0.03], 14), cylinder(0.013, 0.24, "y", [isolatorX, 2.28, -z + 0.03], 14)]),
    tank: sectionalTank(TANK.x1 - TANK.x0, TANK.y1 - TANK.y0, TANK.height),
    units: { approved: buildUnit("approved"), proposed: buildUnit("proposed") },
  };
}
let plantRoom: ReturnType<typeof buildPlantRoom> | null = null;
const getPlantRoom = () => (plantRoom ??= buildPlantRoom());

// lift: 0 on its plinth, 1 out of frame. rigged: 1 while the slings are on.
type Hoist = { lift: number; rigged: number };

const HOISTS: Record<UnitKey, (swap: number) => Hoist> = {
  approved: (swap) => ({ lift: easeInOut(beat(swap, 0.16, 0.6)), rigged: easeOut(beat(swap, 0, 0.14)) }),
  proposed: (swap) => ({ lift: 1 - easeOut(beat(swap, 0.4, 0.86)), rigged: 1 - easeInOut(beat(swap, 0.88, 1)) }),
};

function Unit({ unit, swap, entrance, focus, running, instant }: { unit: UnitKey; swap: Progress; entrance: Progress; focus: PlantFocus; running: boolean; instant: boolean }) {
  const parts = getPlantRoom().units[unit];
  const { middle } = unitBox(unit);
  const group = useRef<THREE.Group>(null);
  const rig = useRef<THREE.Mesh>(null);
  const blades = useRef<(THREE.Mesh | null)[]>([]);
  const clock = useRunning(running, instant);
  useFrame(() => {
    const hoist = HOISTS[unit](swap.current);
    const lift = Math.max(hoist.lift, 1 - easeOut(beat(entrance.current, 0.3, 0.78)));
    const rigged = Math.max(hoist.rigged, 1 - easeInOut(beat(entrance.current, 0.8, 0.98)));
    if (group.current) {
      group.current.visible = lift < 0.995;
      group.current.position.set(middle[0] + lift * lift * 0.5, PLINTH.height + lift * LIFT, middle[1] + lift * lift * 0.35);
      group.current.rotation.y = -lift * 0.16;
    }
    if (rig.current) {
      rig.current.visible = rigged > 0.005;
      rig.current.position.y = UNITS[unit].height + (1 - rigged) * 3;
    }
    blades.current.forEach((blade, index) => { if (blade) blade.rotation.y = index * 0.5 - clock.current.time * 7; });
  }, -1);
  return (
    <group ref={group}>
      <Solid geometry={parts.casing} material={PLANT.casing} />
      <Solid geometry={parts.trim} material={PLANT.trim} />
      <Solid geometry={parts.dark} material={PLANT.dark} />
      <Solid geometry={parts.steel} material={PLANT.steel} />
      <Solid geometry={parts.rubber} material={PLANT.rubber} />
      <Marked geometry={parts.stubs} material={PLANT.copper} on={focus === "connections"} instant={instant} />
      {parts.fans.map((fan, index) => (
        <mesh key={index} ref={(mesh) => { blades.current[index] = mesh; }} geometry={parts.blades} material={PLANT.blade} position={[fan.x, UNITS[unit].height + 0.045, fan.z]} castShadow receiveShadow />
      ))}
      <mesh ref={rig} geometry={parts.slings} material={PLANT.sling} castShadow />
    </group>
  );
}

const PAINTED_LINE = 0.045;
const TANK_FACE = toRoom(0, TANK.y0)[1];
const TANK_END = toRoom(TANK.x1, 0)[0];
// Clear of the tank's end, where the gap can be seen.
const GAP_LINE = TANK_END + 0.2;

// Paint on the floor: a solid border round a thinner coat, both catching the light.
function AccessZone({ swap, entrance, selected, instant }: { swap: Progress; entrance: Progress; selected: boolean; instant: boolean }) {
  const pieces = useRef<(SurfaceMesh | null)[]>([]);
  const surfaces = useMemo(() => [matte("#ffffff", 0.62), matte("#ffffff", 0.55)], []);
  useEffect(() => () => surfaces.forEach((surface) => surface.dispose()), [surfaces]);
  const gap = useRef<THREE.Group>(null);
  const measure = useRef<THREE.Mesh>(null);
  const edge = useRef<THREE.Mesh>(null);
  const picked = useSpring(selected ? 1 : 0, instant, { time: 0.6 });
  useFrame(() => {
    const move = easeInOut(beat(swap.current, 0.38, 0.72));
    const from = unitBox("approved");
    const to = unitBox("proposed");
    const reach = easeInOut(beat(entrance.current, 0.72, 0.95));
    const left = lerp(from.x[0], to.x[0], move);
    const right = lerp(left, lerp(from.x[1], to.x[1], move), reach);
    const near = lerp(from.z[1], to.z[1], move);
    const depth: Range = [near + 0.02, near + ACCESS_DEPTH];
    const rectangles: [Range, Range][] = [
      [[left, right], depth],
      [[left, right], [depth[0], depth[0] + PAINTED_LINE]], [[left, right], [depth[1] - PAINTED_LINE, depth[1]]],
      [[left, left + PAINTED_LINE], depth], [[Math.max(left, right - PAINTED_LINE), right], depth],
    ];
    const pick = clamp01(picked.current.value);
    // What is left between the zone and the tank, drawn on the floor like a dimension.
    if (gap.current) {
      const drawn = pick * beat(reach, 0.8, 1);
      gap.current.visible = drawn > 0.02;
      gap.current.scale.x = Math.max(0.001, drawn);
    }
    measure.current?.scale.setZ(TANK_FACE - depth[1]);
    measure.current?.position.setZ((TANK_FACE + depth[1]) / 2);
    edge.current?.position.setZ(depth[1] - 0.007);
    rectangles.forEach(([x, z], index) => {
      const piece = pieces.current[index];
      if (!piece) return;
      piece.visible = reach > 0.01;
      piece.scale.set(Math.max(0.001, x[1] - x[0]), 0.004, z[1] - z[0]);
      piece.position.set((x[0] + x[1]) / 2, index ? 0.004 : 0.002, (z[0] + z[1]) / 2);
      const { color } = piece.material;
      color.copy(BLUE).lerp(YELLOW, pick);
      if (!index) color.lerp(PLANT.floor.color, lerp(0.74, 0.45, pick));
    });
  }, -1);
  return (
    <>
      {[0, 1, 2, 3, 4].map((index) => (
        <mesh key={index} ref={(mesh: SurfaceMesh | null) => { pieces.current[index] = mesh; }} geometry={UNIT_BOX} material={surfaces[index ? 1 : 0]} receiveShadow />
      ))}
      <group ref={gap} position={[GAP_LINE, 0.004, 0]}>
        <mesh ref={measure} geometry={UNIT_BOX} material={MODEL.ink} scale={[0.014, 0.004, 1]} />
        <mesh ref={edge} geometry={UNIT_BOX} material={MODEL.ink} position-x={-0.04} scale={[0.28, 0.005, 0.014]} />
        <mesh geometry={UNIT_BOX} material={MODEL.ink} position={[-0.04, 0, TANK_FACE]} scale={[0.28, 0.005, 0.014]} />
      </group>
    </>
  );
}

// The old footprint, dashed on the lid of the bigger unit.
function OldFootprint({ swap, entrance }: { swap: Progress; entrance: Progress }) {
  const mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => {
    const { x, z } = unitBox("approved");
    const dashes = ([from, to]: Range) => Array.from({ length: Math.floor((to - from) / 0.1) }, (_, index): Range => [from + index * 0.1 + 0.02, from + index * 0.1 + 0.08]);
    return merge([
      ...[x[0] + 0.012, x[1]].flatMap((at) => dashes(z).map((dash) => block([at - 0.008, at + 0.008], [0, 0.004], dash))),
      ...[z[0] + 0.012, z[1]].flatMap((at) => dashes(x).map((dash) => block(dash, [0, 0.004], [at - 0.008, at + 0.008]))),
    ]);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => { if (mesh.current) mesh.current.visible = swap.current > 0.97 && entrance.current > 0.9; }, -1);
  return <mesh ref={mesh} geometry={geometry} material={MODEL.ink} position-y={unitBox("proposed").top} />;
}

function PlantScene({ focus, unit, instant, layer, labels }: Extract<SceneProps, { kind: "plant" }> & Layered) {
  const k = getPlantRoom();
  const entrance = useEntrance(instant, 2.6);
  const swap = useTimeline(unit === "proposed", instant, 2.5);
  const anchors = useRef<Anchors>({});
  const tall = useRef<THREE.Group>(null);
  const low = useRef<THREE.Group>(null);
  const tank = useRef<THREE.Group>(null);
  const pipes = useRef<THREE.Group>(null);
  const spools = useRef<THREE.Group>(null);
  const flanges = useRef<THREE.Group>(null);
  const [connected, setConnected] = useState(false);
  useFrame(() => {
    const rise = (group: THREE.Group | null, height: number, start: number, end: number) => {
      if (group) group.position.y = -(1 - easeOut(beat(entrance.current, start, end))) * (height + 0.2);
    };
    rise(tall.current, ROOM.height, 0.02, 0.36);
    rise(low.current, CUT_HEIGHT, 0.12, 0.36);
    rise(tank.current, TANK.height, 0.12, 0.48);
    // Pipes are cut back before the old unit moves, and run in last on arrival.
    const end = lerp(PIPE_END.approved, PIPE_END.proposed, easeInOut(beat(swap.current, 0.02, 0.16)));
    if (pipes.current) {
      pipes.current.position.x = (1 - easeOut(beat(entrance.current, 0.4, 0.82))) * 4;
      pipes.current.visible = entrance.current > 0.4;
    }
    if (spools.current) spools.current.scale.x = CLADDING_END - end - 0.02;
    if (flanges.current) flanges.current.position.x = end;
    anchors.current[focus] = swap.current < 0.03 || swap.current > 0.97 ? labels[0].at : null;
    const meets = swap.current === 0 && entrance.current === 1;
    if (meets !== connected) setConnected(meets);
  }, -1);
  const [tankX, tankZ] = toRoom((TANK.x0 + TANK.x1) / 2, (TANK.y0 + TANK.y1) / 2);
  return (
    <>
      <Studio extent={4.6} center={[-0.2, 0.7, 0]} from={[0.75, 1.2, 0.85]} intensity={2.6} />
      <StageFloor radius={13} center={[0, -0.14, 0]} cell={1} grid={0.35} />
      <Rig view={PLANT_VIEWS[focus]} labels={labels} layer={layer} instant={instant} entrance={entrance} anchors={anchors} time={1.35} />
      <Finish reach={0.3} strength={0.85} />
      <Solid geometry={k.floor} material={PLANT.floor} />
      <group ref={tall}>
        <Solid geometry={k.tall.solid} material={PLANT.wall} />
        <Solid geometry={k.tall.caps} material={PLANT.cap} cast={false} />
        <Solid geometry={k.skirting} material={PLANT.skirting} />
        <Marked geometry={k.isolator} material={PLANT.isolator} on={focus === "support"} instant={instant} />
        <Solid geometry={k.conduit} material={PLANT.steel} />
      </group>
      <group ref={low}>
        <Solid geometry={k.low.solid} material={PLANT.wall} />
        <Solid geometry={k.low.caps} material={PLANT.cap} cast={false} />
      </group>
      <Marked geometry={k.plinth} material={PLANT.plinth} on={focus === "support"} strength={0.78} instant={instant} />
      <group ref={tank} position={[tankX, 0, tankZ]}>
        <Solid geometry={k.tank.body} material={PLANT.tank} />
        <Solid geometry={k.tank.hatch} material={PLANT.trim} />
        <Solid geometry={k.tank.steel} material={PLANT.steel} />
        <Solid geometry={k.tank.skid} material={PLANT.dark} />
      </group>
      <AccessZone swap={swap} entrance={entrance} selected={focus === "space"} instant={instant} />
      <group ref={pipes}>
        <Solid geometry={k.cladding} material={PLANT.cladding} />
        <Solid geometry={k.bands} material={PLANT.band} />
        <Solid geometry={k.pipeEnds} material={PLANT.copper} />
        <Solid geometry={k.stands} material={PLANT.bracket} />
        <group ref={spools} position={[CLADDING_END + 0.02, PIPE_HEIGHT, 0]}><Marked geometry={k.spools} material={PLANT.copper} on={focus === "connections"} instant={instant} /></group>
        <group ref={flanges} position-y={PIPE_HEIGHT}><Marked geometry={k.flanges} material={PLANT.copper} on={focus === "connections"} instant={instant} /></group>
      </group>
      <Unit unit="approved" swap={swap} entrance={entrance} focus={focus} running={connected && unit === "approved"} instant={instant} />
      <Unit unit="proposed" swap={swap} entrance={entrance} focus={focus} running={false} instant={instant} />
      <OldFootprint swap={swap} entrance={entrance} />
    </>
  );
}

/* 4. Four-window building -------------------------------------------------
   The selection is a frame that travels over the brickwork, round the corner
   if it has to, and seats itself on the chosen window. */

const BUILT = {
  brick: coursed(matte("#9b7566", 0.9), { length: 0.225, height: 0.075, joint: 0.011, jointColor: "#b9ab9b", vary: 0.17 }),
  // One course as tall as the window head is high, so the only bed joint is under it.
  soldier: coursed(matte("#8f6859", 0.9), { length: 0.075, height: HOUSE.head, joint: 0.011, jointColor: "#b9ab9b", vary: 0.15, bond: 0 }),
  plinth: coursed(matte("#4a4745", 0.75), { length: 0.225, height: 0.075, joint: 0.01, jointColor: "#6c6863", vary: 0.16 }),
  stone: grain(matte("#d3cdc0", 0.82), [3, 3, 3], 0.07),
  roof: grain(matte("#5d6061", 0.95), [9, 9, 9], 0.16),
  frame: paint("#2b3033", 0.4),
  glass: glass("#1d2a31", 0.62),
  room: matte("#6d6a64", 0.95),
  blind: matte("#e9e5db", 0.9),
  paving: coursed(matte("#b9b8b2", 0.9), { length: 0.6, height: 0.6, joint: 0.012, jointColor: "#8d8c87", vary: 0.04 }),
  gravel: grain(matte("#8b857b", 0.98), [26, 26, 26], 0.4),
  pipe: paint("#363b3e", 0.42),
  selection: paint("#f8cf00", 0.36),
};

const toHouse = (x: number, y: number): Range => [x - HOUSE.length / 2, y - HOUSE.depth / 2];
const FACE = { x: HOUSE.length / 2, z: HOUSE.depth / 2 };
const PARAPET = HOUSE.height + 0.22;
const WALL_DEPTH = 0.32;
const DAMP_COURSE = 0.3;
const GROUND = -0.14;

const orbit = (degrees: number, height: number, distance: number, target: Point): View => {
  const angle = (degrees * Math.PI) / 180;
  return { position: [target[0] + Math.sin(angle) * distance, target[1] + height, target[2] + Math.cos(angle) * distance], target, aspect: 1.33 };
};
const WINDOW_VIEWS: Record<string, View> = {
  W01: orbit(29, 5.6, 20.5, [-0.1, 1.2, 0.3]),
  W02: orbit(35, 5.6, 20.5, [0.2, 1.2, 0.3]),
  W03: orbit(50, 5.6, 20.5, [0.5, 1.2, 0]),
  W04: orbit(43, 5.6, 20.5, [0.4, 1.2, 0.2]),
};
const ADDED_VIEW = orbit(56, 4.4, 17, [1.1, 1.35, 0]);

const windowMiddle = (item: WindowMark) => (item.from + item.to) / 2;
const windowWidth = (item: WindowMark) => item.to - item.from;
const windowPose = (item: WindowMark): { position: Point; turn: number } => item.side === "South"
  ? { position: [toHouse(windowMiddle(item), 0)[0], 0, FACE.z], turn: 0 }
  : { position: [FACE.x, 0, toHouse(0, windowMiddle(item))[1]], turn: Math.PI / 2 };

function windowAnchor(item: WindowMark): Point {
  const { position, turn } = windowPose(item);
  return [position[0] + Math.sin(turn) * 0.06, HOUSE.head + 0.05, position[2] + Math.cos(turn) * 0.06];
}

function windowLabels({ selected, corrected }: Extract<SceneProps, { kind: "windows" }>): SceneLabel[] {
  const missing = WINDOWS.find((item) => item.mark === MISSING_WINDOW) ?? WINDOWS[2];
  const labels: SceneLabel[] = [{ id: MISSING_WINDOW, at: windowAnchor(missing), title: MISSING_WINDOW, detail: corrected ? "Now in the schedule" : "Not in the schedule", state: corrected ? "ok" : "blocked", lift: 40 }];
  const other = WINDOWS.find((item) => item.mark === selected && item.mark !== MISSING_WINDOW);
  if (other) labels.push({ id: other.mark, at: windowAnchor(other), title: other.mark, detail: "In the schedule", state: "ok", lift: 32 });
  return labels;
}

// Coping stones about a metre long, with open joints between them.
function copingRun(from: number, to: number, place: (stone: Range) => THREE.BufferGeometry) {
  const count = Math.round((to - from) / 1.05);
  const length = (to - from) / count;
  return Array.from({ length: count }, (_, index) => place([from + index * length + 0.003, from + (index + 1) * length - 0.003]));
}

// A soldier course over the opening.
function lintel(item: WindowMark) {
  const { position, turn } = windowPose(item);
  const middle = turn ? position[2] : position[0];
  const half = windowWidth(item) / 2 + 0.1125;
  const run: Range = [middle - half, middle + half];
  const height: Range = [HOUSE.head, HOUSE.head + 0.235];
  return turn ? block([FACE.x - 0.05, FACE.x + 0.006], height, run) : block(run, height, [FACE.z - 0.05, FACE.z + 0.006]);
}

function buildHouse() {
  const { sill, head } = HOUSE;
  const { x, z } = FACE;
  const height: Range = [DAMP_COURSE, PARAPET];
  const inner = z - WALL_DEPTH;
  const openings = (side: WindowMark["side"]) => WINDOWS.filter((item) => item.side === side).map((item) => {
    const { position } = windowPose(item);
    const middle = side === "South" ? position[0] : -position[2];
    const half = windowWidth(item) / 2;
    return { u: [middle - half, middle + half] as Range, v: [sill - 0.07, head] as Range };
  });
  const lip = 0.05;
  const top: Range = [PARAPET, PARAPET + 0.075];
  return {
    walls: merge([
      wallPanel([-x, x], height, WALL_DEPTH, openings("South")).translate(0, 0, inner),
      wallPanel([-x, x], height, WALL_DEPTH).translate(0, 0, -z),
      wallPanel([-inner, inner], height, WALL_DEPTH, openings("East")).rotateY(Math.PI / 2).translate(x - WALL_DEPTH, 0, 0),
      wallPanel([-inner, inner], height, WALL_DEPTH).rotateY(Math.PI / 2).translate(-x, 0, 0),
    ]),
    lintels: merge(WINDOWS.map(lintel)),
    plinth: block([-x - 0.03, x + 0.03], [-0.6, DAMP_COURSE], [-z - 0.03, z + 0.03]),
    damp: box([-x - 0.045, x + 0.045], [DAMP_COURSE - 0.035, DAMP_COURSE + 0.012], [-z - 0.045, z + 0.045], 0.012),
    roof: block([-x + 0.2, x - 0.2], [HOUSE.height - 0.1, HOUSE.height], [-z + 0.2, z - 0.2]),
    coping: merge([
      ...copingRun(-x - lip, x + lip, (stone) => box(stone, top, [inner - lip, z + lip], 0.012)),
      ...copingRun(-x - lip, x + lip, (stone) => box(stone, top, [-z - lip, -inner + lip], 0.012)),
      ...copingRun(-inner + lip, inner - lip, (stone) => box([x - WALL_DEPTH - lip, x + lip], top, stone, 0.012)),
      ...copingRun(-inner + lip, inner - lip, (stone) => box([-x - lip, -x + WALL_DEPTH + lip], top, stone, 0.012)),
    ]),
    downpipe: merge([
      cylinder(0.042, 2.62, "y", [-x + 0.28, 1.45, z + 0.085], 24),
      box([-x + 0.16, -x + 0.4], [2.74, 2.98], [z + 0.004, z + 0.17], 0.014),
      ...[0.6, 1.6, 2.5].map((y) => box([-x + 0.21, -x + 0.35], [y, y + 0.035], [z + 0.004, z + 0.09], 0.005)),
    ]),
    paving: box([-x - 1.35, x + 1.35], [GROUND, 0], [-z - 1.35, z + 1.35], 0.014),
    gravel: block([-x - 0.36, x + 0.36], [0, 0.012], [-z - 0.36, z + 0.36]),
    edging: merge([
      ...[z + 0.36, -z - 0.4].map((at) => box([-x - 0.4, x + 0.4], [0, 0.026], [at, at + 0.04], 0.006)),
      ...[x + 0.36, -x - 0.4].map((at) => box([at, at + 0.04], [0, 0.026], [-z - 0.36, z + 0.36], 0.006)),
    ]),
    windows: Object.fromEntries(WINDOWS.map((item) => [item.mark, windowParts(windowWidth(item), sill, head)])),
  };
}
let house: ReturnType<typeof buildHouse> | null = null;
const getHouse = () => (house ??= buildHouse());

// The point on the entrance where the first window is about to go in.
const EXPLODED = 0.46;
const countStart = (index: number) => index * 0.16;

function HouseWindow({ item, index, entrance, counting, counted, exploded = false, onSelect }: { item: WindowMark; index: number; entrance: Progress; counting: boolean; counted: Progress; exploded?: boolean; onSelect?: () => void }) {
  const parts = getHouse().windows[item.mark];
  const { position, turn } = windowPose(item);
  const unit = useRef<THREE.Group>(null);
  const frame = useRef<SurfaceMesh>(null);
  const surface = useMemo(() => cloneSurface(BUILT.frame), []);
  useEffect(() => () => surface.dispose(), [surface]);
  useFrame(() => {
    const start = EXPLODED + index * 0.06;
    if (unit.current) {
      unit.current.position.z = (1 - easeInOut(beat(entrance.current, start, start + 0.24))) * 0.85;
      unit.current.visible = exploded || entrance.current > start;
    }
    // Adding W03 counts the whole schedule off against the building, once.
    const pulse = counting ? Math.sin(Math.PI * easeInOut(beat(counted.current, countStart(index), countStart(index) + 0.5))) : 0;
    frame.current?.material.color.copy(BUILT.frame.color).lerp(BLUE, pulse * 0.95);
  }, -1);
  return (
    <group position={position} rotation-y={turn} {...(onSelect && pickHandlers(onSelect))}>
      <Solid geometry={parts.room} material={BUILT.room} cast={false} />
      <Solid geometry={parts.sill} material={BUILT.stone} />
      <group ref={unit}>
        <Solid geometry={parts.blind} material={BUILT.blind} />
        <mesh ref={frame} geometry={parts.frame} material={surface} castShadow receiveShadow />
        <mesh geometry={parts.glass} material={BUILT.glass} />
      </group>
    </group>
  );
}

const CORNER = 1.15;
const BAR = 0.075;
const BAR_DEPTH = 0.07;

// Distance along the wall from the south-east corner: negative on the south face.
const alongWall = (item: WindowMark) => (item.side === "South" ? windowMiddle(item) - HOUSE.length : HOUSE.depth - windowMiddle(item));

// Follows the wall, swinging wide of the corner so a flat frame never cuts through it.
function selectionPose(distance: number) {
  if (distance <= -CORNER) return { x: FACE.x + distance, z: FACE.z, turn: 0 };
  if (distance >= CORNER) return { x: FACE.x, z: FACE.z - distance, turn: Math.PI / 2 };
  const t = (distance + CORNER) / (CORNER * 2);
  const wide = 0.3 + CORNER / 2;
  const curve = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
  return { x: curve(FACE.x - CORNER, FACE.x + wide, FACE.x), z: curve(FACE.z, FACE.z + wide, FACE.z - CORNER), turn: (t * t * (3 - 2 * t) * Math.PI) / 2 };
}

function selectionBars() {
  const bottom = HOUSE.sill - 0.075 - BAR;
  const side = box([0, BAR], [bottom, HOUSE.head + BAR], [0, BAR_DEPTH], 0.014);
  const rail = (y: number) => box([-0.5, 0.5], [y, y + BAR], [0.002, BAR_DEPTH - 0.002], 0.012);
  return [side, side, rail(bottom), rail(HOUSE.head)];
}

function Selection({ selected, entrance, counting, counted, instant }: { selected: string | null; entrance: Progress; counting: boolean; counted: Progress; instant: boolean }) {
  const item = WINDOWS.find((entry) => entry.mark === selected);
  const seat = item ?? WINDOWS[2];
  const group = useRef<THREE.Group>(null);
  const bars = useRef<(THREE.Mesh | null)[]>([]);
  const travel = useSpring(alongWall(seat), instant, { time: 1.15 });
  const width = useSpring(windowWidth(seat), instant, { time: 1 });
  const shown = useSpring(item ? 1 : 0, instant, { time: 0.6 });
  const geometry = useMemo(() => selectionBars(), []);
  useEffect(() => () => geometry.forEach((bar) => bar.dispose()), [geometry]);
  useFrame(() => {
    if (!group.current) return;
    const pose = selectionPose(travel.current.value);
    const arriving = 1 - easeInOut(beat(entrance.current, 0.72, 0.96));
    const press = counting ? Math.sin(Math.PI * beat(counted.current, countStart(2), countStart(2) + 0.4)) : 0;
    const off = 0.004 + Math.min(0.3, Math.abs(travel.current.velocity) * 0.035) + arriving * 0.9 + (1 - shown.current.value) * 1.2 + press * 0.14;
    group.current.visible = entrance.current > 0.72 && shown.current.value > 0.02;
    group.current.position.set(pose.x + Math.sin(pose.turn) * off, 0, pose.z + Math.cos(pose.turn) * off);
    group.current.rotation.y = pose.turn;
    const half = width.current.value / 2 + 0.004;
    const [left, right, bottom, top] = bars.current;
    left?.position.setX(-half - BAR);
    right?.position.setX(half);
    bottom?.scale.setX(half * 2);
    top?.scale.setX(half * 2);
  }, -1);
  return (
    <group ref={group}>
      {geometry.map((bar, index) => <mesh key={index} ref={(mesh) => { bars.current[index] = mesh; }} geometry={bar} material={BUILT.selection} castShadow receiveShadow />)}
    </group>
  );
}

function WindowsScene({ selected, corrected, onSelect, instant, layer, labels }: Extract<SceneProps, { kind: "windows" }> & Layered) {
  const k = getHouse();
  const entrance = useEntrance(instant, 2.6);
  const counted = useTimeline(corrected, instant, 1.7, 0.2);
  const shell = useRef<THREE.Group>(null);
  const coping = useRef<THREE.Group>(null);
  useFrame(() => {
    if (shell.current) shell.current.position.y = -(1 - easeOut(beat(entrance.current, 0.02, 0.5))) * (PARAPET + 0.1);
    if (coping.current) {
      coping.current.position.y = (1 - easeSettle(beat(entrance.current, 0.42, 0.68))) * 1.1;
      coping.current.visible = entrance.current > 0.42;
    }
  }, -1);
  const view = corrected && selected === MISSING_WINDOW ? ADDED_VIEW : WINDOW_VIEWS[selected ?? MISSING_WINDOW];
  return (
    <>
      <Studio extent={8} center={[0, 1.2, 0]} from={[0.85, 1.05, 0.95]} intensity={2.7} />
      <StageFloor radius={22} center={[0, GROUND, 0]} cell={1} grid={0.35} />
      <Rig view={view} labels={labels} layer={layer} instant={instant} entrance={entrance} time={1.35} />
      <Finish reach={0.5} />
      <Solid geometry={k.paving} material={BUILT.paving} />
      <Solid geometry={k.gravel} material={BUILT.gravel} cast={false} />
      <Solid geometry={k.edging} material={BUILT.stone} />
      <group ref={shell}>
        <Solid geometry={k.plinth} material={BUILT.plinth} />
        <Solid geometry={k.damp} material={BUILT.stone} />
        <Solid geometry={k.walls} material={BUILT.brick} />
        <Solid geometry={k.lintels} material={BUILT.soldier} />
        <Solid geometry={k.roof} material={BUILT.roof} />
        <Solid geometry={k.downpipe} material={BUILT.pipe} />
        {WINDOWS.map((item, index) => <HouseWindow key={item.mark} item={item} index={index} entrance={entrance} counting={corrected} counted={counted} onSelect={() => onSelect(item.mark)} />)}
      </group>
      <group ref={coping}><Solid geometry={k.coping} material={BUILT.stone} /></group>
      <Selection selected={selected} entrance={entrance} counting={corrected} counted={counted} instant={instant} />
    </>
  );
}

// Homepage tile: the building as an exploded model. Windows go in, coping comes
// down, then the frame picks out W03.
export function DesignTile({ playing }: TileProps) {
  const k = getHouse();
  const story = useStory(playing, 5);
  const fitted = useRef(EXPLODED);
  const picked = useRef(0);
  const coping = useRef<THREE.Group>(null);
  useFrame(() => {
    fitted.current = EXPLODED + (1 - EXPLODED) * beat(story.current, 0.4, 3.6);
    picked.current = beat(story.current, 0.6, 4.4);
    if (coping.current) coping.current.position.y = 1.15 * (1 - easeInOut(beat(story.current, 1.5, 3.3)));
  }, -2);
  return (
    <>
      <Studio extent={8} center={[0, 1.2, 0]} from={[0.85, 1.05, 0.95]} intensity={2.7} />
      <StageFloor radius={22} center={[0, GROUND, 0]} cell={1} grid={0.35} />
      <TileCamera
        wide={[{ position: [8.8, 9.4, 20], target: [-1.8, 2.5, 0] }, { position: [14.2, 7.2, 13.6], target: [-0.9, 2.2, 1.4] }]}
        tall={[{ position: [15, 13, 31], target: [-0.1, 3.5, 0] }, { position: [24, 10.5, 19], target: [0.2, 3.1, -0.3] }]}
        story={story} seconds={5}
      />
      <Finish reach={0.5} />
      <Solid geometry={k.paving} material={BUILT.paving} />
      <Solid geometry={k.gravel} material={BUILT.gravel} cast={false} />
      <Solid geometry={k.edging} material={BUILT.stone} />
      <Solid geometry={k.plinth} material={BUILT.plinth} />
      <Solid geometry={k.damp} material={BUILT.stone} />
      <Solid geometry={k.walls} material={BUILT.brick} />
      <Solid geometry={k.lintels} material={BUILT.soldier} />
      <Solid geometry={k.roof} material={BUILT.roof} />
      <Solid geometry={k.downpipe} material={BUILT.pipe} />
      {WINDOWS.map((item, index) => <HouseWindow key={item.mark} item={item} index={index} entrance={fitted} counting={false} counted={fitted} exploded />)}
      <group ref={coping}><Solid geometry={k.coping} material={BUILT.stone} /></group>
      <Selection selected={MISSING_WINDOW} entrance={picked} counting={false} counted={picked} instant={false} />
    </>
  );
}

/* Entry ------------------------------------------------------------------- */

function labelsFor(props: SceneProps): SceneLabel[] {
  switch (props.kind) {
    case "model": return modelLabels(props);
    case "clash": return clashLabels(props);
    case "plant": return plantLabels(props);
    case "windows": return windowLabels(props);
  }
}

function SceneContent(props: SceneProps & Layered): ReactNode {
  switch (props.kind) {
    case "model": return <ModelScene {...props} />;
    case "clash": return <ClashScene {...props} />;
    case "plant": return <PlantScene {...props} />;
    case "windows": return <WindowsScene {...props} />;
  }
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

export default function DesignScene(props: SceneProps): ReactNode {
  const layer = useRef<HTMLDivElement>(null);
  const labels = labelsFor(props);
  return (
    <>
      <Canvas
        frameloop={props.active ? "demand" : "never"}
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 24, near: 0.1, far: 300, position: [14, 9, 16] }}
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
