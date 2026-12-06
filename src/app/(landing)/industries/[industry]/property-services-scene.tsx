"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import styles from "./property-services.module.css";
import {
  BIRCH, BOARD_DEPTH, CEDAR, DRIVEWAY, FENCE_Z, GATE, HIP, PATH_OUTLINE, PATIO, ROADS, STREET_Z, WHEELBASE, WHEEL_RADIUS,
  getBlock, getCrew, getFence, getGate, getHouse, getLandscaping, getPlot, getShrubs, getTicks, getTrees, getTripod, getVan, rectOutline, strokeOutline,
  type Circuit, type FencePart, type Outline, type Parts, type Rect, type StrokeStyle,
} from "./property-services-geometry";
import type { AreaState, Pin, Point, SceneInput, SceneLabel, StopId, ViewId } from "./property-services-model";
import {
  Finish, StageFloor, Studio, TileCamera, advance, beat, clamp01, easeInOut, easeOut, easeSettle, glass, grain, matte, metal, moveCamera, paint,
  useEntrance, useRunning, useSpring, useStory, type CameraMove, type CameraPose, type Spring, type TileProps,
} from "./stage";

export type SceneProps = SceneInput & { active: boolean; instant: boolean; onReady: () => void };
type Progress = RefObject<number>;

/* Same conventions as the other industry scenes: yellow for what's selected,
   blue for work in scope, red for excluded or blocked, white HTML chips. */
const INK = new THREE.Color("#17191a");
const SELECT = new THREE.Color("#fed603");
const OK = new THREE.Color("#0f7df2");
// The blue on paving is greener than the line blue, or pale concrete turns it lilac.
const OK_FILL = new THREE.Color("#0096ff");
const BLOCKED = new THREE.Color("#f51625");
const WHITE = new THREE.Color("#ffffff");

/* Materials, named after the parts they cover */

const toned = <T extends THREE.MeshStandardMaterial>(material: T) => { material.vertexColors = true; return material; };

const M: Record<string, THREE.Material> = {
  wall: grain(matte("#ddd6c8", 0.92), [1.6, 1.6, 1.6], 0.05),
  plinth: grain(matte("#8d8a83", 0.92), [5, 14, 5], 0.16),
  frame: paint("#33383b", 0.45),
  trim: paint("#efede7", 0.5),
  gutter: paint("#3b4043", 0.42),
  trough: matte("#17191a", 0.9),
  timber: toned(grain(matte("#a0846a", 0.66), [22, 1.1, 22], 0.2)),
  glass: glass("#5b7482", 0.4),
  room: matte("#292b2c", 0.95),
  curtain: toned(matte("#e6e0d3", 0.95)),
  stone: grain(matte("#b9b4aa", 0.85), [4, 4, 4], 0.08),
  door: toned(paint("#c9cbc8", 0.5)),
  steel: metal("#c2c6c8", 0.3),
  tile: toned(grain(matte("#565d63", 0.68), [3, 3, 3], 0.1)),
  underlay: matte("#26292b", 0.95),
  pot: matte("#a5694a", 0.8),
  base: matte("#e3e1db", 0.8),
  road: grain(matte("#5f6366", 0.94), [9, 9, 9], 0.16),
  marking: matte("#e9e8e2", 0.8),
  kerb: toned(grain(matte("#bab7af", 0.9), [5, 5, 5], 0.07)),
  drive: toned(grain(matte("#bcb9b1", 0.92), [1.4, 1.4, 1.4], 0.09)),
  gravel: grain(matte("#9a9184", 1), [16, 16, 16], 0.4),
  joints: matte("#5f5b53", 1),
  stones: toned(grain(matte("#a9a69d", 0.9), [3, 3, 3], 0.1)),
  fence: paint("#f1eee6", 0.5),
  wood: grain(matte("#7d766b", 0.95), [18, 3, 18], 0.25),
  leaves: toned(matte("#849470", 0.85)),
  leavesDark: toned(matte("#6a7f68", 0.85)),
  card: toned(matte("#d3d2cc", 0.92)),
  van: paint("#eef0f0", 0.3),
  screen: new THREE.MeshPhysicalMaterial({ color: "#1b2226", roughness: 0.06, envMapIntensity: 1.5, side: THREE.DoubleSide }),
  seam: matte("#8f9496", 0.7),
  rubber: matte("#26292b", 0.75),
  tyre: toned(matte("#2b2d2f", 0.85)),
  rim: metal("#b5babd", 0.35),
  lamp: paint("#f7f4ea", 0.15),
  tail: paint("#7c2226", 0.3),
  rack: metal("#4b5053", 0.45),
  hood: paint("#8b9296", 0.35),
  jacket: matte("#4f626c", 0.85),
  trousers: matte("#2e3234", 0.9),
  skin: matte("#b98a69", 0.7),
  cap: matte("#24282a", 0.8),
  camera: paint("#1f2224", 0.5),
};
const BIRCH_WALL = { wall: grain(matte("#a98a76", 0.92), [9, 26, 9], 0.2), tile: toned(grain(matte("#6a5f58", 0.7), [3, 3, 3], 0.1)) };
const CEDAR_WALL = { wall: grain(matte("#bcc2bd", 0.92), [1.6, 1.6, 1.6], 0.05) };

const NOISE = /* glsl */ `
varying vec3 vSite;
float siteHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float siteNoise(vec2 x) { vec2 i = floor(x); vec2 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(siteHash(i), siteHash(i + vec2(1, 0)), f.x), mix(siteHash(i + vec2(0, 1)), siteHash(i + vec2(1, 1)), f.x), f.y); }`;

function shaded<T extends THREE.MeshStandardMaterial>(material: T, key: string, uniforms: Record<string, THREE.IUniform>, declare: string, color: string, roughness = "") {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSite;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSite = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\n${declare}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${color}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${roughness}`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// Grass with the faint light and dark bands a mower leaves.
const LAWN = "#8a9678";
const MOWN = /* glsl */ `
  vec2 lawnAt = vSite.xz;
  float lawnWidth = max(fwidth(lawnAt.x), fwidth(lawnAt.y));
  float band = smoothstep(-0.12, 0.12, sin(lawnAt.x * 2.6));
  float tuft = siteNoise(lawnAt * vec2(9.0, 5.0)) * 0.6 + siteNoise(lawnAt * vec2(26.0, 17.0)) * 0.4;
  float patchy = siteNoise(lawnAt * 0.35) - 0.5;
  diffuseColor.rgb *= 1.0 + (band - 0.5) * 0.085 + patchy * 0.07 + (tuft - 0.5) * 0.3 * (1.0 - smoothstep(0.02, 0.12, lawnWidth));`;
M.lawn = shaded(matte(LAWN, 0.96), "lawn", {}, "", MOWN);

/* Work areas are real paving whose shader holds everything that happens to it:
   grime, the cleaned lanes, water still drying, and the scope tint. The tint is
   part of the lit surface, so joints, stains and shadows read through it. */

type Cleaning = { lanes: number; lane: Point; along: Point; run: number };
// Lanes run from the street to the garage, starting on the far side.
const LANES = 8;
const LANE_WIDTH = (DRIVEWAY.x[1] - DRIVEWAY.x[0]) / LANES;
const DRIVE_RUN = DRIVEWAY.z[1] - DRIVEWAY.z[0];
const CLEANING: Record<"driveway" | "patio", Cleaning> = {
  driveway: { lanes: LANES, lane: [-1 / LANE_WIDTH, 0, DRIVEWAY.x[1] / LANE_WIDTH], along: [0, -1 / DRIVE_RUN, DRIVEWAY.z[1] / DRIVE_RUN], run: DRIVE_RUN },
  patio: { lanes: 1, lane: [0, 0, 0.5], along: [-1 / 11, 0, PATIO.x[1] / 11], run: 11 },
};

function siteSurface(color: string, outline: Outline, cleaning?: Cleaning, grass = false) {
  const xs = outline.map(([x]) => x);
  const zs = outline.map(([, z]) => z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const uniforms = {
    uCentre: { value: new THREE.Vector2((x0 + x1) / 2, (z0 + z1) / 2) }, uHalf: { value: new THREE.Vector2((x1 - x0) / 2, (z1 - z0) / 2) },
    uLane: { value: new THREE.Vector3(...(cleaning?.lane ?? [0, 0, 0])) }, uAlong: { value: new THREE.Vector3(...(cleaning?.along ?? [0, 0, 0])) }, uRun: { value: cleaning?.run ?? 1 },
    uDirt: { value: 0 }, uClean: { value: 0 }, uWet: { value: 0 }, uFlash: { value: 0 },
    uTint: { value: new THREE.Color() }, uOn: { value: 0 }, uFull: { value: 0 }, uLevels: { value: new THREE.Vector2(0.6, 0.8) },
  };
  const material = shaded(toned(matte(color, grass ? 0.96 : 0.9)), grass ? "lot" : "site", uniforms, /* glsl */ `
    uniform vec2 uCentre; uniform vec2 uHalf; uniform vec3 uLane; uniform vec3 uAlong; uniform float uRun;
    uniform float uDirt; uniform float uClean; uniform float uWet; uniform float uFlash;
    uniform vec3 uTint; uniform float uOn; uniform float uFull; uniform vec2 uLevels;
    float siteWet;`, /* glsl */ `
    vec2 at = vSite.xz;
    float fade = 1.0 - smoothstep(0.03, 0.14, max(fwidth(at.x), fwidth(at.y)));
    float fine = siteNoise(at * 3.1 + 8.0);
    ${grass ? MOWN : "diffuseColor.rgb *= 1.0 + (siteNoise(at * 14.0) - 0.5) * 0.14 * fade + (fine - 0.5) * 0.07;"}

    float blotch = siteNoise(at * 0.62 + 3.7) * 0.65 + siteNoise(at * 1.5 + 17.0) * 0.35;
    float grime = 0.56 + 0.44 * smoothstep(0.42, 0.68, blotch) + (fine - 0.5) * 0.3;
    float lane = floor(dot(vec3(at, 1.0), uLane));
    float along = dot(vec3(at, 1.0), uAlong);
    along = mod(lane, 2.0) > 0.5 ? 1.0 - along : along;
    float passed = (uClean - lane - along) * uRun + (fine - 0.5) * 0.22;
    float cleaned = smoothstep(-0.07, 0.07, passed);
    float grimeLeft = clamp(grime, 0.0, 1.0) * uDirt * (1.0 - cleaned);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.47, 0.46, 0.385), grimeLeft);
    siteWet = cleaned * (1.0 - smoothstep(0.0, 4.5, passed)) * uWet;
    diffuseColor.rgb *= 1.0 - 0.3 * siteWet;

    vec2 reach = abs(at - uCentre) / uHalf;
    float on = 1.0 - smoothstep(uOn * 1.25 - 0.25, uOn * 1.25 + 0.0001, max(reach.x, reach.y));
    float sweep = dot(at - uCentre, vec2(0.5) / uHalf) * 0.5 + 0.5;
    float full = 1.0 - smoothstep(uFull * 1.2 - 0.2, uFull * 1.2 + 0.0001, sweep);
    float light = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, uTint * (0.5 + light * 0.95), on * mix(uLevels.x, uLevels.y, full));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), uFlash * 0.55);`, "roughnessFactor = mix(roughnessFactor, 0.2, siteWet);");
  material.emissive.set("#000000");
  return { material, uniforms };
}
type SiteSurface = ReturnType<typeof siteSurface>;
// The finishing pass compares materials, not uniforms, to tell whether anything is
// still moving. Black emissive adds no light, so its intensity carries the news.
const stamp = ({ material, uniforms: u }: SiteSurface) => {
  material.emissiveIntensity = 1 + u.uDirt.value + u.uClean.value * 2 + u.uWet.value * 3 + u.uFlash.value * 5 + u.uOn.value * 7 + u.uFull.value * 11 + u.uTint.value.r + u.uTint.value.b * 1.7 + u.uLevels.value.x * 17;
};

const ease = (seconds: number, delta: number) => 1 - Math.exp(-Math.min(delta, 1 / 30) / seconds);

function setCursor(event: ThreeEvent<PointerEvent>, cursor: string) {
  const element = event.nativeEvent.target as HTMLElement | null;
  if (element) element.style.cursor = cursor;
}

function pickHandlers(onPick?: () => void) {
  if (!onPick) return {};
  return {
    onClick: (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onPick(); },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => { event.stopPropagation(); setCursor(event, "pointer"); },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => setCursor(event, ""),
  };
}

// Glass, and relief too shallow for the shadow map, which would break it into dashes.
const SHADOWLESS = new Set(["glass", "door", "seam", "marking", "road"]);

function PartSet({ parts, override }: { parts: Parts; override?: Record<string, THREE.Material> }) {
  return Object.entries(parts).map(([name, geometry]) => (
    <mesh key={name} geometry={geometry} material={override?.[name] ?? M[name]} castShadow={!SHADOWLESS.has(name)} receiveShadow={name !== "glass"} />
  ));
}

/* A line that draws itself round an outline, and runs back off the same way. */

type StrokeProps = { outline: Outline; style: StrokeStyle; shown: boolean; color: THREE.Color; instant: boolean; delay?: number; linger?: number; time?: number; y?: number; after?: Progress };

function Stroke({ outline, style, shown, color, instant, delay = 0, linger = 0, time = 0.9, y = 0.094, after }: StrokeProps) {
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const geometry = useMemo(() => strokeOutline(outline, style, y), [outline, style, y]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const drawn = useSpring(shown ? 1 : 0, instant, { time, delay: shown ? delay : linger, from: 0 });
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [color, invalidate]);
  useFrame((state, delta) => {
    if (!mesh.current) return;
    const { geometry: line, material } = mesh.current;
    const length = clamp01(drawn.current.value) * (after ? easeInOut(beat(after.current, 0.8, 1)) : 1);
    line.setDrawRange(0, Math.round((line.getAttribute("position").count / 6) * length) * 6);
    mesh.current.visible = length > 0.002;
    if (!material.color.equals(color)) {
      material.color.lerp(color, instant || length < 0.01 ? 1 : ease(0.09, delta));
      if (Math.abs(material.color.r - color.r) + Math.abs(material.color.g - color.g) + Math.abs(material.color.b - color.b) < 0.004) material.color.copy(color);
      state.invalidate();
    }
  });
  return (
    <mesh ref={mesh} geometry={geometry} receiveShadow>
      <meshStandardMaterial roughness={0.7} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

/* One work area: its paving, its tint and its border */

const OUTLINES = { driveway: rectOutline(DRIVEWAY), patio: rectOutline(PATIO), path: PATH_OUTLINE };
type PavedArea = keyof typeof OUTLINES;
const PAVING: Record<PavedArea, { geometry: "drive" | "patio" | "path"; color: string }> = {
  driveway: { geometry: "drive", color: "#bfbbb1" }, patio: { geometry: "patio", color: "#cfc3ae" }, path: { geometry: "path", color: "#b7b4ac" },
};
// How strongly a draft, approved work and the current selection colour the paving.
// Light where the state of the paving is the story.
type Tints = { draft: number; approved: number; selected?: number };
const SCOPE_TINTS: Tints = { draft: 0.64, approved: 0.88 };
const CREW_TINTS: Tints = { draft: 0.03, approved: 0.06, selected: 0.6 };
const REVIEW_TINTS: Tints = { draft: 0.05, approved: 0.06, selected: 0.38 };
const ROUTE_TINTS: Tints = { draft: 0.4, approved: 0.45 };

// Adding the after photo, in seconds: the patio is cleaned, the camera frames it, then the record closes.
const PHOTO = { length: 3, recorded: 2.65 };

type Upkeep = { dirt: number; clean: number; wet: number; flash: number };
type AreaProps = {
  area: PavedArea;
  state: AreaState;
  selected: boolean;
  approved: boolean;
  order: number;
  tints: Tints;
  instant: boolean;
  after?: Progress;
  upkeep: RefObject<Upkeep>;
  // In the review the border says whether the photo record is complete.
  record?: "missing" | "complete";
  onPick?: () => void;
};

function WorkArea({ area, state, selected, approved, order, tints, instant, after, upkeep, record, onPick }: AreaProps) {
  const { geometry, color } = PAVING[area];
  const outline = OUTLINES[area];
  const site = useMemo(() => siteSurface(color, outline, area === "path" ? undefined : CLEANING[area]), [area, color, outline]);
  const surface = useRef(site);
  useEffect(() => { surface.current = site; return () => site.material.dispose(); }, [site]);
  const scoped = state === "scope";
  const on = useSpring(selected || scoped ? 1 : 0, instant, { time: 0.8, delay: order * 0.14, from: 0 });
  const full = useSpring(approved && scoped ? 1 : 0, instant, { time: 0.9, delay: approved ? order * 0.32 + 0.1 : 0 });
  const draft = useSpring((selected && tints.selected) || tints.draft, instant, { time: 0.5 });
  const agreed = useSpring((selected && tints.selected) || tints.approved, instant, { time: 0.5 });
  const goal = selected ? SELECT : OK_FILL;
  const invalidate = useThree((current) => current.invalidate);
  useEffect(() => { invalidate(); }, [goal, invalidate]);
  useFrame((current, delta) => {
    const { uniforms: u } = surface.current;
    const arrived = after ? beat(after.current, 0.78, 1) : 1;
    u.uLevels.value.set(draft.current.value, agreed.current.value);
    u.uOn.value = on.current.value * easeInOut(arrived);
    u.uFull.value = full.current.value * arrived;
    u.uDirt.value = upkeep.current.dirt;
    u.uClean.value = upkeep.current.clean;
    u.uWet.value = upkeep.current.wet;
    u.uFlash.value = upkeep.current.flash;
    const tint = u.uTint.value;
    if (!tint.equals(goal) && (selected || scoped)) {
      tint.lerp(goal, instant || u.uOn.value < 0.02 ? 1 : ease(0.1, delta));
      if (Math.abs(tint.r - goal.r) + Math.abs(tint.g - goal.g) + Math.abs(tint.b - goal.b) < 0.004) tint.copy(goal);
      current.invalidate();
    }
    stamp(surface.current);
  });
  const stroke = { outline, instant, after };
  return (
    <group {...pickHandlers(onPick)}>
      <mesh geometry={getLandscaping()[geometry]} material={site.material} receiveShadow />
      <Stroke {...stroke} style="thin" shown={(selected || scoped) && state !== "open"} color={selected ? INK : OK} delay={order * 0.14 + 0.1} />
      <Stroke {...stroke} style="dashed" shown={state === "open"} color={INK} delay={0.2} y={0.1} />
      <Stroke {...stroke} style="full" shown={record ? record === "complete" : scoped && approved} color={OK} delay={record ? PHOTO.recorded : order * 0.32} time={1.1} y={0.104} />
      {record && <Stroke {...stroke} style="corners" shown={record === "missing"} color={BLOCKED} linger={PHOTO.recorded - 0.1} time={0.5} y={0.108} />}
    </group>
  );
}

/* The house goes up the way one is built: walls, then the roof set down on top. */

function House({ rising }: { rising?: Progress }) {
  const parts = getHouse();
  const body = useRef<THREE.Group>(null);
  const roof = useRef<THREE.Group>(null);
  const garage = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!rising) return;
    const walls = easeInOut(beat(rising.current, 0.04, 0.36));
    if (body.current) { body.current.scale.y = Math.max(0.001, walls); body.current.visible = walls > 0.004; }
    const lower = (group: THREE.Group | null, from: number, to: number, height: number) => {
      if (!group) return;
      const landing = beat(rising.current, from, to);
      group.position.y = (1 - easeOut(landing)) * height;
      group.visible = landing > 0;
    };
    lower(garage.current, 0.28, 0.56, 8);
    lower(roof.current, 0.34, 0.68, 10);
  });
  return (
    <group>
      <group ref={body}><PartSet parts={parts.body} /></group>
      <group ref={roof}><PartSet parts={parts.roof} /></group>
      <group ref={garage}><PartSet parts={parts.garage} /></group>
    </group>
  );
}

/* Fence: pickets go up, and take their colour, one after another round the boundary. */

const dummy = new THREE.Object3D();
const blend = new THREE.Color();
// How far the wave has got at a part standing `order` of the way round.
const wave = (progress: number, order: number, spread = 0.22) => clamp01((progress * (1 + spread) - order) / spread);

function Fence({ state, selected, approved, instant, rising, after, onPick }: { state: AreaState; selected: boolean; approved: boolean; instant: boolean; rising?: Progress; after?: Progress; onPick?: () => void }) {
  const kit = getFence();
  const pickets = useRef<THREE.InstancedMesh>(null);
  const posts = useRef<THREE.InstancedMesh>(null);
  const rails = useRef<THREE.InstancedMesh>(null);
  const colour = useSpring(selected ? 1 : 0, instant, { time: 1.8 });
  const last = useRef({ height: -1, colour: -1 });
  useFrame(() => {
    const height = rising ? easeInOut(beat(rising.current, 0.36, 0.84)) : 1;
    const shade = colour.current.value;
    const sets = [{ mesh: pickets.current, parts: kit.pickets }, { mesh: posts.current, parts: kit.posts }];
    if (height !== last.current.height) {
      last.current.height = height;
      const stand = (mesh: THREE.InstancedMesh, part: FencePart, index: number, delay: number) => {
        dummy.position.set(part.x, 0, part.z);
        dummy.rotation.set(0, part.turn, 0);
        dummy.scale.set(1, Math.max(0.001, easeOut(wave(height, part.order + delay))), 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      };
      sets.forEach(({ mesh, parts }, set) => {
        if (!mesh) return;
        parts.forEach((part, index) => stand(mesh, part, index, set === 0 ? 0 : -0.06));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      });
      kit.rails.forEach(({ box, order }, index) => {
        const grown = Math.max(0.001, easeOut(wave(height, order)));
        dummy.position.set((box.x[0] + box.x[1]) / 2, ((box.y[0] + box.y[1]) / 2) * grown, (box.z[0] + box.z[1]) / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(box.x[1] - box.x[0], (box.y[1] - box.y[0]) * grown, box.z[1] - box.z[0]);
        dummy.updateMatrix();
        rails.current?.setMatrixAt(index, dummy.matrix);
      });
      if (rails.current) { rails.current.instanceMatrix.needsUpdate = true; rails.current.computeBoundingSphere(); }
    }
    if (shade !== last.current.colour) {
      last.current.colour = shade;
      const apply = (mesh: THREE.InstancedMesh | null, orders: number[]) => {
        if (!mesh) return;
        orders.forEach((order, index) => mesh.setColorAt(index, blend.copy(WHITE).lerp(SELECT, easeInOut(wave(shade, order, 0.3)))));
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      sets.forEach(({ mesh, parts }) => apply(mesh, parts.map((part) => part.order)));
      apply(rails.current, kit.rails.map((rail) => rail.order));
    }
  }, -1);
  return (
    <group {...pickHandlers(onPick)}>
      {/* Never drawn: it catches clicks that would fall between the pickets. */}
      <mesh geometry={kit.reach} visible={false} />
      <instancedMesh ref={pickets} args={[kit.picket, M.fence, kit.pickets.length]} castShadow receiveShadow />
      <instancedMesh ref={posts} args={[kit.post, M.fence, kit.posts.length]} castShadow receiveShadow />
      <instancedMesh ref={rails} args={[UNIT_BOX, M.fence, kit.rails.length]} castShadow receiveShadow />
      <Ticks geometry={getTicks().sparse} shown={state === "excluded"} instant={instant} after={after} />
      <Ticks geometry={getTicks().dense} shown={state === "excluded" && approved} instant={instant} delay={0.55} after={after} />
    </group>
  );
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const TICK = new THREE.MeshStandardMaterial({ color: BLOCKED, roughness: 0.75 });

function Ticks({ geometry, shown, instant, delay = 0, after }: { geometry: THREE.BufferGeometry; shown: boolean; instant: boolean; delay?: number; after?: Progress }) {
  const mesh = useRef<THREE.Mesh>(null);
  const own = useMemo(() => geometry.clone(), [geometry]);
  useEffect(() => () => own.dispose(), [own]);
  const drawn = useSpring(shown ? 1 : 0, instant, { time: 1.2, delay: shown ? delay : 0, from: 0 });
  useFrame(() => {
    if (!mesh.current) return;
    const length = clamp01(drawn.current.value) * (after ? easeInOut(beat(after.current, 0.8, 1)) : 1);
    const line = mesh.current.geometry;
    line.setDrawRange(0, Math.round((line.getAttribute("position").count / 6) * length) * 6);
    mesh.current.visible = length > 0.002;
  });
  return <mesh ref={mesh} geometry={own} material={TICK} receiveShadow />;
}

function Gate({ open, instant, rising, swing }: { open: boolean; instant: boolean; rising?: Progress; swing?: Progress }) {
  const kit = getGate();
  const all = useRef<THREE.Group>(null);
  const leaf = useRef<THREE.Group>(null);
  const invalidate = useThree((state) => state.invalidate);
  const angle = useRef<Spring>({ value: instant && open ? 1 : 0, velocity: 0 });
  useEffect(() => { invalidate(); }, [open, invalidate]);
  useFrame((state, delta) => {
    const goal = open && (!swing || swing.current > 0.3) ? 1 : 0;
    if (instant) angle.current.value = open ? 1 : 0;
    // A gate this wide is heavy: slow away, then it rocks once against its stop.
    else if (advance(angle.current, goal, delta, 1.7, 0.36)) state.invalidate();
    if (leaf.current) leaf.current.rotation.y = angle.current.value * 1.42;
    if (all.current && rising) {
      const height = easeOut(beat(rising.current, 0.34, 0.48));
      all.current.scale.y = Math.max(0.001, height);
      all.current.visible = height > 0.004;
    }
  });
  return (
    <group ref={all}>
      <mesh geometry={kit.posts} material={M.fence} castShadow receiveShadow />
      <group ref={leaf} position={[GATE[0] + 0.08, 0, FENCE_Z]}>
        <mesh geometry={kit.leaf} material={M.fence} castShadow receiveShadow />
        <mesh geometry={kit.iron} material={M.rubber} castShadow />
      </group>
    </group>
  );
}

/* Planting */

type Plant = { at: [number, number]; size: number; turn?: number; kind?: 0 | 1 };
const PLOT_TREES: Plant[] = [{ at: [15.2, -6.9], size: 0.98 }, { at: [13.6, 9.9], size: 0.94, turn: 2, kind: 1 }, { at: [-14.6, 8.4], size: 0.86, turn: 4, kind: 1 }];
const PLOT_SHRUBS: Plant[] = [
  ...[4.85, 5.75, 6.8, 7.75, 8.85, 9.9, 10.95, 12.1].map((x, index): Plant => ({ at: [x, 5.12 + (index % 2) * 0.12], size: [1.02, 0.74, 0.9][index % 3], turn: index * 1.7, kind: (index % 2) as 0 | 1 })),
  { at: [13.9, 1.2], size: 1.15, turn: 1 }, { at: [13.8, 2.5], size: 0.9, turn: 3, kind: 1 }, { at: [-16.7, -9.8], size: 1.25 }, { at: [-15.6, -9.9], size: 0.95, turn: 2, kind: 1 },
];
const BLOCK_TREES: Plant[] = [
  { at: [-38.5, -7.5], size: 1.05, turn: 1 }, { at: [-29, 12.4], size: 0.95, turn: 3, kind: 1 }, { at: [-27.4, -24.3], size: 0.9, turn: 5 },
  { at: [38, -12.5], size: 1, turn: 2 }, { at: [28.6, 10.5], size: 1.05, turn: 4 }, { at: [27.6, -10.6], size: 0.85, turn: 6, kind: 1 },
  { at: [-1.6, -15.4], size: 1.1, turn: 5 }, { at: [-17, -13.8], size: 0.85, turn: 0.4, kind: 1 }, { at: [17, -19], size: 1, turn: 1.4, kind: 1 },
];
const BLOCK_SHRUBS: Plant[] = [
  ...[-17.8, -16.9, -14.1, -13].map((z, index): Plant => ({ at: [-27.3, z], size: 0.85 + (index % 2) * 0.2, turn: index, kind: (index % 2) as 0 | 1 })),
  ...[-20.1, -19.1, -18.2].map((z, index): Plant => ({ at: [27.8, z], size: 0.85 + (index % 2) * 0.2, turn: index * 2, kind: (index % 2) as 0 | 1 })),
];

function Planting({ trees, shrubs, growing }: { trees: Plant[]; shrubs: Plant[]; growing?: Progress }) {
  const group = useRef<THREE.Group>(null);
  const [treeKit, shrubKit] = [getTrees(), getShrubs()];
  useFrame(() => {
    if (!growing) return;
    group.current?.children.forEach((plant, index) => {
      const from = 0.5 + (index % 7) * 0.025;
      const size = easeSettle(beat(growing.current, from, from + 0.24)) * (plant.userData.size as number);
      plant.scale.setScalar(Math.max(0.001, size));
      plant.visible = size > 0.01;
    });
  });
  return (
    <group ref={group}>
      {trees.map(({ at, size, turn = 0, kind = 0 }) => (
        <group key={at.join()} position={[at[0], 0, at[1]]} rotation={[0, turn, 0]} scale={size} userData={{ size }}>
          <mesh geometry={treeKit[kind].wood} material={M.wood} castShadow receiveShadow />
          <mesh geometry={treeKit[kind].leaves} material={kind ? M.leavesDark : M.leaves} castShadow receiveShadow />
        </group>
      ))}
      {shrubs.map(({ at, size, turn = 0, kind = 0 }) => (
        <mesh key={at.join()} position={[at[0], 0.02, at[1]]} rotation={[0, turn, 0]} scale={size} userData={{ size }} geometry={shrubKit[kind]} material={kind ? M.leavesDark : M.leaves} castShadow receiveShadow />
      ))}
    </group>
  );
}

/* The whole property */

const SPOTLESS: Upkeep = { dirt: 0.22, clean: 0, wet: 0, flash: 0 };
const STAINED: Upkeep = { dirt: 1, clean: 0, wet: 0, flash: 0 };

type PropertyProps = Pick<SceneInput, "states" | "selected" | "approved" | "onPick"> & {
  instant: boolean;
  tints: Tints;
  // The build-up of the house itself, and when marks may start to appear.
  rising?: Progress;
  after?: Progress;
  gateOpen?: boolean;
  driveway: RefObject<Upkeep>;
  patio: RefObject<Upkeep>;
  records?: Partial<Record<PavedArea, "missing" | "complete">>;
};

function Property({ states, selected, approved = false, onPick, instant, tints, rising, after, gateOpen = false, driveway, patio, records }: PropertyProps) {
  const path = useRef<Upkeep>({ ...STAINED, dirt: 0.55 });
  const landscaping = getLandscaping();
  const upkeep = { driveway, patio, path };
  return (
    <group>
      <mesh geometry={landscaping.gravel} material={M.gravel} receiveShadow />
      <mesh geometry={landscaping.joints} material={M.joints} />
      <mesh geometry={landscaping.stones} material={M.stones} castShadow receiveShadow />
      {(["driveway", "patio", "path"] as const).map((area, order) => (
        <WorkArea
          key={area} area={area} state={states[area] ?? "plain"} selected={selected.includes(area)} approved={approved} order={order}
          tints={tints} instant={instant} after={after} upkeep={upkeep[area]} record={records?.[area]} onPick={onPick ? () => onPick(area) : undefined}
        />
      ))}
      <House rising={rising} />
      <Fence state={states.fence ?? "plain"} selected={selected.includes("fence")} approved={approved} instant={instant} rising={rising} after={after} onPick={onPick ? () => onPick("fence") : undefined} />
      <Gate open={gateOpen} instant={instant} rising={rising} swing={after} />
      <Planting trees={PLOT_TREES} shrubs={PLOT_SHRUBS} growing={rising} />
    </group>
  );
}

/* Van */

type VanPose = { x: number; z: number; heading: number; rolled: number; steer: number; pitch: number; lean: number };
const wheelPlaces = WHEELBASE.flatMap((x) => [-0.84, 0.84].map((z) => ({ x, z, front: x > 0 })));

function Van({ poseRef }: { poseRef: RefObject<VanPose> }) {
  const { body, wheel } = getVan();
  const root = useRef<THREE.Group>(null);
  const shell = useRef<THREE.Group>(null);
  const wheels = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const pose = poseRef.current;
    root.current?.position.set(pose.x, 0.024, pose.z);
    if (root.current) root.current.rotation.y = pose.heading;
    shell.current?.rotation.set(pose.lean, 0, pose.pitch);
    wheels.current.forEach((item, index) => item?.rotation.set(0, wheelPlaces[index].front ? pose.steer : 0, -pose.rolled, "YXZ"));
  });
  return (
    <group ref={root}>
      <group ref={shell}><PartSet parts={body} /></group>
      {wheelPlaces.map(({ x, z }, index) => (
        <group key={`${x}${z}`} ref={(item) => { wheels.current[index] = item; }} position={[x, WHEEL_RADIUS, z]}>
          <mesh geometry={wheel.tyre} material={M.tyre} castShadow />
          <mesh geometry={wheel.rim} material={M.rim} />
        </group>
      ))}
    </group>
  );
}

// Speeds suit a model on a table: brisk on the straights, slow into each corner.
const DRIVE = { cruise: 19, accelerate: 15, brake: 12, grip: 13, pause: 0.9 };
// How far off the van is when the camera starts in towards its stop.
const APPROACH = 30;
type Trip = { at: number; speed: number; rolled: number; queue: StopId[]; wait: number; haste: number; pitch: Spring; lean: Spring };

function poseAt(circuit: Circuit, distance: number): VanPose {
  const count = circuit.x.length;
  const exact = distance / circuit.step;
  const index = Math.floor(exact) % count;
  const next = (index + 1) % count;
  const k = exact - Math.floor(exact);
  const turn = circuit.heading[next] - circuit.heading[index];
  return {
    x: circuit.x[index] + (circuit.x[next] - circuit.x[index]) * k, z: circuit.z[index] + (circuit.z[next] - circuit.z[index]) * k,
    heading: circuit.heading[index] + Math.atan2(Math.sin(turn), Math.cos(turn)) * k,
    steer: Math.atan(circuit.bend[index] * (WHEELBASE[1] - WHEELBASE[0])), rolled: 0, pitch: 0, lean: 0,
  };
}

function RoundTrip({ stop, instant, entrance, onClose }: { stop: StopId | null; instant: boolean; entrance: Progress; onClose: (close: boolean) => void }) {
  const { circuit } = getBlock();
  const trip = useRef<Trip>({ at: circuit.stops.birch, speed: 0, rolled: 0, queue: ["alder", "cedar"], wait: 0.5, haste: 1, pitch: { value: 0, velocity: 0 }, lean: { value: 0, velocity: 0 } });
  const reported = useRef(false);
  const pose = useRef<VanPose>(poseAt(circuit, circuit.stops[instant && stop ? stop : "birch"]));
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (stop) {
      const ahead = (circuit.stops[stop] - trip.current.at + circuit.length) % circuit.length;
      trip.current = { ...trip.current, queue: [stop], wait: 0, haste: THREE.MathUtils.clamp(ahead / 75, 1, 2) };
    }
    invalidate();
  }, [stop, circuit, invalidate]);
  useFrame((state, delta) => {
    const van = trip.current;
    const dt = Math.min(delta, 1 / 30);
    if (instant) {
      van.at = circuit.stops[stop ?? "birch"];
      pose.current = poseAt(circuit, van.at);
      return;
    }
    if (entrance.current < 0.9) return;
    const toStop = stop ? (circuit.stops[stop] - van.at + circuit.length) % circuit.length : Infinity;
    const close = toStop < APPROACH;
    if (close !== reported.current) { reported.current = close; onClose(close); }
    const before = van.speed;
    const goal = van.queue[0];
    if (goal && van.wait > 0) van.wait -= dt;
    else if (goal) {
      // The long way round is driven harder, so nobody waits on it.
      const brake = DRIVE.brake * van.haste;
      const ahead = (circuit.stops[goal] - van.at + circuit.length) % circuit.length;
      let limit = Math.min(DRIVE.cruise * van.haste, Math.sqrt(2 * brake * ahead) + 0.05);
      for (let look = 0; look < 45; look += 0.5) {
        const bend = Math.abs(circuit.bend[Math.floor((van.at + look) / circuit.step) % circuit.bend.length]);
        if (bend > 0.01) limit = Math.min(limit, Math.sqrt((DRIVE.grip * van.haste) / bend + 2 * brake * look));
      }
      van.speed = Math.max(0, van.speed + THREE.MathUtils.clamp(limit - van.speed, -brake * 1.6 * dt, DRIVE.accelerate * van.haste * dt));
      const step = van.speed * dt;
      const there = ahead < 0.02 || ahead > circuit.length - 0.05 || step >= ahead;
      van.rolled += (there ? Math.min(ahead, step) : step) / WHEEL_RADIUS;
      van.at = there ? circuit.stops[goal] : (van.at + step) % circuit.length;
      if (there) { van.speed = 0; van.queue = van.queue.slice(1); van.wait = DRIVE.pause; }
    }
    const bend = circuit.bend[Math.floor(van.at / circuit.step) % circuit.bend.length];
    // The body dips under braking and leans out of corners, then settles.
    const dipping = advance(van.pitch, dt > 0 ? THREE.MathUtils.clamp((van.speed - before) / dt, -14, 10) * 0.0026 : 0, delta, 0.45, 0.35);
    const leaning = advance(van.lean, van.speed * van.speed * bend * 0.0045, delta, 0.5, 0.3);
    pose.current = { ...poseAt(circuit, van.at), rolled: van.rolled, pitch: van.pitch.value, lean: van.lean.value };
    if (van.queue.length || dipping || leaning) state.invalidate();
  }, -1);
  return <Van poseRef={pose} />;
}

/* Crew: half the driveway is done and someone is working down the next lane. */

const JOB = { from: 2, to: 4.46, lane: 3.5 };
const CREW_VAN: VanPose = { x: -12.6, z: 14.4, heading: 0, rolled: 0.4, steer: 0, pitch: 0, lean: 0 };

// Pushed up one lane and drawn back down the next, stepping across at each end.
function workAt(progress: number) {
  const lane = Math.floor(progress);
  const t = progress - lane;
  const push = clamp01(t / 0.86);
  const along = push * push * (3 - 2 * push) * 0.5 + push * 0.5;
  const across = easeInOut(beat(t, 0.86, 1));
  const travelled = lane % 2 ? 1 - along : along;
  return {
    clean: lane + along,
    x: DRIVEWAY.x[1] - (lane + 0.5 + across) * LANE_WIDTH,
    z: DRIVEWAY.z[1] - 0.42 - travelled * (DRIVE_RUN - 0.9),
    steps: lane + along,
  };
}

function hoseGeometry(x: number, z: number) {
  const curve = new THREE.CatmullRomCurve3([
    [-10.1, 0.62, 13.42], [-9.75, 0.1, 13], [-8.8, 0.05, 11.9], [-7, 0.05, 11.3], [-5.6, 0.07, 11.9], [(x - 5) / 2 - 0.2, 0.09, 12.4 - (x + 5) * 0.12],
    [x - 0.9, 0.09, z + 1.9], [x - 0.42, 0.12, z + 1.5], [x - 0.26, 0.6, z + 1.12], [x - 0.22, 0.96, z + 1.1],
  ].map(([px, py, pz]) => new THREE.Vector3(px, py, pz)), false, "centripetal");
  return new THREE.TubeGeometry(curve, 110, 0.026, 7);
}

function Crew({ instant, drivewayRef, playing = true }: { instant: boolean; drivewayRef: RefObject<Upkeep>; playing?: boolean }) {
  const kit = getCrew();
  const [working, setWorking] = useState(true);
  const clock = useRunning(working && playing, instant);
  const root = useRef<THREE.Group>(null);
  const operator = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Group | null)[]>([]);
  const knees = useRef<(THREE.Group | null)[]>([]);
  const hose = useRef<THREE.Mesh>(null);
  const placed = useRef(-1);
  const van = useRef(CREW_VAN);
  const first = useMemo(() => { const { x, z } = workAt(JOB.from); return hoseGeometry(x, z); }, []);
  useEffect(() => { const line = hose.current; return () => line?.geometry.dispose(); }, []);
  useFrame(() => {
    const progress = instant ? JOB.to : Math.min(JOB.to, JOB.from + clock.current.time / JOB.lane);
    if (working && progress >= JOB.to) setWorking(false);
    if (progress === placed.current) return;
    placed.current = progress;
    const { clean, x, z, steps } = workAt(progress);
    drivewayRef.current = { dirt: 1, clean, wet: 1, flash: 0 };
    root.current?.position.set(x, 0.06, z);
    const stride = steps * 25;
    // Feet come together as the last step finishes.
    const effort = instant ? 0.35 : Math.max(0.35, 1 - beat(progress, JOB.to - 0.06, JOB.to));
    legs.current.forEach((leg, index) => {
      const phase = stride + index * Math.PI;
      if (leg) leg.rotation.x = Math.sin(phase) * 0.4 * effort;
      const knee = knees.current[index];
      if (knee) knee.rotation.x = -(0.14 + Math.max(0, Math.cos(phase)) * 0.62) * effort;
    });
    if (operator.current) operator.current.position.y = -0.02 - Math.abs(Math.sin(stride)) * 0.022 * effort;
    if (hose.current) { hose.current.geometry.dispose(); hose.current.geometry = hoseGeometry(x, z); }
  }, -1);
  const { jacket, skin, cap, ...machine } = kit.body;
  return (
    <group>
      <Van poseRef={van} />
      <mesh ref={hose} geometry={first} material={HOSE} castShadow receiveShadow />
      <group ref={root}>
        <PartSet parts={machine} />
        <group ref={operator}>
          <PartSet parts={{ jacket, skin, cap }} />
          {[-0.092, 0.092].map((side, index) => (
            <group key={side} ref={(item) => { legs.current[index] = item; }} position={[side, HIP, kit.back]}>
              <mesh geometry={kit.thigh} material={M.trousers} castShadow receiveShadow />
              <group ref={(item) => { knees.current[index] = item; }} position={[0, -kit.knee, 0]}>
                <mesh geometry={kit.shin} material={M.trousers} castShadow receiveShadow />
                <mesh geometry={kit.boot} material={M.rubber} castShadow receiveShadow />
              </group>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
}
const HOSE = matte("#34393c", 0.6);

/* Review: a camera on a tripod, and what it sees laid out on the ground. */

const LENS_HEIGHT = 1.55;
const CAMERAS: Record<Pin["id"], Point> = { driveway: [-1.75, LENS_HEIGHT + 0.02, 16.4], patio: [2.85, LENS_HEIGHT + 0.08, -4.75] };

// The patio camera stands on the near edge of what it photographs, so it only looks at the far side.
const SEEN: Record<Pin["id"], Outline> = { driveway: OUTLINES.driveway, patio: OUTLINES.patio.slice(0, 2) };

// Lines from the lens to each corner of the area, fading towards the ground,
// with a trace of the volume between them.
function sightGeometry(id: Pin["id"]) {
  const lens = CAMERAS[id];
  const corners = SEEN[id].map(([x, z]) => new THREE.Vector3(x - lens[0], 0.1 - lens[1], z - lens[2]));
  const positions: number[] = [];
  const colors: number[] = [];
  const push = (point: THREE.Vector3, alpha: number) => { positions.push(point.x, point.y, point.z); colors.push(1, 1, 1, alpha); };
  const origin = new THREE.Vector3();
  corners.forEach((corner, index) => {
    const next = corners[(index + 1) % corners.length];
    if (index === 0 || corners.length > 2) { push(origin, 0.2); push(corner, 0.05); push(next, 0.05); }
    const side = corner.clone().cross(new THREE.Vector3(0, 1, 0)).setLength(0.02);
    const rise = corner.clone().cross(side).setLength(0.02);
    for (const offset of [side, rise]) {
      const [a, b, c, d] = [origin.clone().sub(offset), origin.clone().add(offset), corner.clone().add(offset), corner.clone().sub(offset)];
      push(a, 1); push(b, 1); push(c, 0.5); push(a, 1); push(c, 0.5); push(d, 0.5);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  return geometry;
}

function PhotoPoint({ id, reach }: { id: Pin["id"]; reach: RefObject<number> }) {
  const sight = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => sightGeometry(id), [id]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    if (!sight.current) return;
    sight.current.scale.setScalar(Math.max(0.001, reach.current));
    sight.current.visible = reach.current > 0.01;
  });
  return (
    <group position={CAMERAS[id]}>
      <PartSet parts={getTripod()} />
      <mesh ref={sight} geometry={geometry} material={SIGHT} renderOrder={4} />
    </group>
  );
}
const SIGHT = new THREE.MeshBasicMaterial({ color: "#17191a", vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

// A 0–1 timeline that plays forwards when something is done and rewinds when it's undone.
function useTimeline(done: boolean, instant: boolean, seconds: number, after: Progress) {
  const progress = useRef(instant && done ? 1 : 0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [done, invalidate]);
  useFrame((state, delta) => {
    const goal = done && after.current > 0.7 ? 1 : 0;
    const step = Math.min(delta, 1 / 30) / (goal ? seconds : 0.7);
    if (instant) progress.current = done ? 1 : 0;
    else if (progress.current !== goal) {
      progress.current = goal ? Math.min(1, progress.current + step) : Math.max(0, progress.current - step);
      state.invalidate();
    }
  }, -1);
  return progress;
}

/* Labels: HTML chips positioned every rendered frame from 3D anchors. */

function LabelLayer({ labels, layer }: { labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={layer} className={styles.sceneLabels} aria-hidden="true">
      {labels.map((label) => (
        <div key={label.id} className={styles.sceneLabel} data-label={label.id} data-state={label.state} data-minor={label.minor || undefined} data-drop={label.drop || undefined} style={{ "--lift": `${label.lift ?? 30}px` } as CSSProperties}>
          <span className={styles.labelChip}><strong>{label.title}</strong>{label.detail && <span>{label.detail}</span>}</span>
          <i className={styles.labelLeader} />
        </div>
      ))}
    </div>
  );
}

const scratch = new THREE.Vector3();
const EDGE = 8;
const GAP = 8;

// Chips hang above their anchor, or below it with `drop`. Later ones step past
// earlier ones; near the edge of the frame the leader shortens instead.
function placeLabels(layer: HTMLDivElement | null, labels: SceneLabel[], camera: THREE.Camera, size: { width: number; height: number }) {
  if (!layer) return;
  const placed: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const label of labels) {
    const element = layer.querySelector<HTMLElement>(`[data-label="${label.id}"]`);
    const chip = element?.firstElementChild as HTMLElement | null;
    if (!element || !chip || !chip.offsetWidth) continue;
    scratch.set(...label.at).project(camera);
    const x = (scratch.x * 0.5 + 0.5) * size.width;
    const y = (-scratch.y * 0.5 + 0.5) * size.height;
    const visible = scratch.z < 1 && Math.abs(scratch.x) < 1.02 && Math.abs(scratch.y) < 1.02;
    const half = chip.offsetWidth / 2;
    const height = chip.offsetHeight;
    const inside = (shift: number) => Math.max(EDGE - (x - half), Math.min(shift, size.width - EDGE - (x + half)));
    let shift = inside(0);
    let lift = label.lift ?? 30;
    const rect = () => {
      const top = label.drop ? y + lift : y - lift - height;
      return { left: x + shift - half, right: x + shift + half, top, bottom: top + height };
    };
    for (const other of visible ? placed : []) {
      const own = rect();
      if (own.left >= other.right + GAP || own.right <= other.left - GAP || own.top >= other.bottom + GAP || own.bottom <= other.top - GAP) continue;
      const aside = own.left + own.right < other.left + other.right ? other.left - GAP - own.right : other.right + GAP - own.left;
      const closer = label.drop ? other.top - GAP - height - y : y - height - other.bottom - GAP;
      // Step sideways while the chip still covers its leader, else stop short of the other chip, else go past it.
      if (Math.abs(shift + aside) <= half - 8 && inside(shift + aside) === shift + aside) shift += aside;
      else if (closer >= 10) lift = closer;
      else lift = label.drop ? other.bottom - y + GAP : y - other.top + GAP;
    }
    lift = Math.max(10, Math.min(lift, (label.drop ? size.height - y : y) - height - EDGE));
    if (visible) placed.push(rect());
    element.style.setProperty("--lift", `${lift.toFixed(1)}px`);
    element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${label.drop ? "0" : "-100%"})`;
    chip.style.transform = `translateX(${shift.toFixed(1)}px)`;
    element.style.opacity = visible ? "1" : "0";
  }
}

/* Camera: framed viewpoints, composed for the landscape frame and again for the
   square one on phones. */

type Frame = { position: Point; target: Point };
type View = Frame & { narrow?: Frame };
const VIEWS: Record<ViewId, View> = {
  wide: { position: [-31.5, 55.9, 32.1], target: [-0.6, 0, 1.2], narrow: { position: [-41.4, 72.5, 42], target: [-0.8, 0, 1.4] } },
  side: { position: [-34, 31.4, 32.6], target: [-5.6, 0, 4.2], narrow: { position: [-41.1, 38.2, 39.7], target: [-6.6, 0, 5.2] } },
  front: { position: [-11.2, 21.2, 45.6], target: [-4.2, 0.6, 6.6] },
  back: { position: [16.7, 19.2, -31.4], target: [4.6, 0.4, -5.4], narrow: { position: [20.1, 23.9, -38.4], target: [5, 0.4, -5.8] } },
  street: { position: [-35.6, 101, 77.7], target: [-0.4, 0, -9.6] },
  birch: { position: [-2, 24, 14], target: [-29, 0, -13] },
  alder: { position: [14, 36, 58], target: [-0.5, 0, 4] },
  cedar: { position: [4, 24, 6], target: [30, 0, -20.5] },
};
const COMPOSED_FOR = 1.45;

function fit(view: View, aspect: number): CameraPose {
  const frame = aspect < 1.15 && view.narrow ? view.narrow : view;
  const target = new THREE.Vector3(...frame.target);
  const offset = new THREE.Vector3(...frame.position).sub(target);
  if (frame !== view.narrow && aspect < COMPOSED_FOR) offset.multiplyScalar(COMPOSED_FOR / aspect);
  return { position: target.clone().add(offset), target };
}

// Chips wait until the model has finished arriving.
function showLabels(layer: HTMLDivElement | null, entrance: number) {
  if (layer) layer.dataset.shown = String(entrance > 0.95);
}

const spherical = new THREE.Spherical();
const offsetVector = new THREE.Vector3();

type RigProps = { view: ViewId; labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null>; instant: boolean; entrance: Progress; swing?: number };

function Rig({ view, labels, layer, instant, entrance, swing = 0.16 }: RigProps) {
  const { camera, size, invalidate } = useThree();
  const move = useRef<CameraMove | null>(null);
  const goal = useMemo(() => fit(VIEWS[view], size.width / size.height), [view, size.width, size.height]);
  useEffect(() => { invalidate(); }, [goal, labels, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, goal, instant, delta, 1.5);
    spherical.setFromVector3(offsetVector.copy(current.position).sub(current.target));
    // Settles in from a little further round as the model arrives.
    const arriving = 1 - easeInOut(entrance.current);
    spherical.theta -= arriving * swing;
    spherical.radius *= 1 + arriving * 0.08;
    camera.position.copy(current.target).add(offsetVector.setFromSpherical(spherical));
    camera.lookAt(current.target);
    camera.updateMatrixWorld();
    showLabels(layer.current, entrance.current);
    placeLabels(layer.current, labels, camera, size);
    if (moving) state.invalidate();
  });
  return null;
}

/* Scenes */

const PLOT_CENTER: Point = [0, 0, 1];
// The review looks at the back of the house first, so its light comes from that side.
const REVIEW_LIGHT: Point = [-0.8, 1.1, -0.5];

type SceneBody = Omit<SceneProps, "active" | "onReady" | "kind"> & { layer: RefObject<HTMLDivElement | null> };

function PlotStage({ from = [-0.42, 1.15, 0.85] }: { from?: Point }) {
  return (
    <>
      <Studio extent={27} center={PLOT_CENTER} from={from} />
      <StageFloor radius={62} center={[0, -BOARD_DEPTH, 2]} cell={4} grid={0.3} />
      <Finish reach={1.1} />
      <PartSet parts={getPlot()} />
    </>
  );
}

function ScopeScene({ view, states, selected, labels, approved, onPick, instant, layer }: SceneBody) {
  const entrance = useEntrance(instant, 2.6);
  const stained = useRef<Upkeep>(STAINED);
  return (
    <>
      <PlotStage />
      <Rig view={view} labels={labels} layer={layer} instant={instant} entrance={entrance} swing={0.3} />
      <Property states={states} selected={selected} approved={approved} onPick={onPick} instant={instant} tints={SCOPE_TINTS} rising={entrance} after={entrance} driveway={stained} patio={stained} />
    </>
  );
}

function CrewScene({ view, states, selected, labels, approved, instant, layer }: SceneBody) {
  const entrance = useEntrance(instant, 2);
  const driveway = useRef<Upkeep>({ ...STAINED, clean: JOB.from, wet: 1 });
  const patio = useRef<Upkeep>(STAINED);
  return (
    <>
      <PlotStage />
      <Rig view={view} labels={labels} layer={layer} instant={instant} entrance={entrance} />
      <Property states={states} selected={selected} approved={approved} instant={instant} tints={CREW_TINTS} after={entrance} gateOpen driveway={driveway} patio={patio} />
      <Crew instant={instant} drivewayRef={driveway} />
    </>
  );
}

function ReviewScene({ view, states, selected, labels, approved, pins = [], onPick, instant, layer }: SceneBody) {
  const entrance = useEntrance(instant, 1.6);
  const pin = pins.find((item) => item.id === "patio");
  const recorded = pin?.state === "ok";
  const photo = useTimeline(recorded, instant, PHOTO.length, entrance);
  const reviewed = useSpring(pin?.reviewed ? 1 : 0, instant, { time: 0.8 });
  const atDriveway = useSpring(selected.includes("driveway") ? 1 : 0, instant, { time: 0.9, delay: selected.includes("driveway") ? 0.9 : 0 });
  const driveway = useRef<Upkeep>(SPOTLESS);
  const patio = useRef<Upkeep>(STAINED);
  const patioSight = useRef(0);
  const drivewaySight = useRef(0);
  useFrame(() => {
    const progress = photo.current;
    const flash = beat(progress, 0.83, 0.86) * (1 - beat(progress, 0.86, 1));
    patio.current = { dirt: 1, clean: easeInOut(beat(progress, 0, 0.64)) * 1.04, wet: 1 - beat(progress, 0.5, 1), flash: recorded ? flash : 0 };
    patioSight.current = easeInOut(beat(progress, 0.58, 0.82)) * (1 - easeInOut(clamp01(reviewed.current.value)));
    drivewaySight.current = clamp01(atDriveway.current.value);
  }, -1);
  return (
    <>
      <PlotStage from={REVIEW_LIGHT} />
      <Rig view={view} labels={labels} layer={layer} instant={instant} entrance={entrance} />
      <Property
        states={states} selected={selected} approved={approved} onPick={onPick} instant={instant} tints={REVIEW_TINTS} after={entrance} driveway={driveway} patio={patio}
        records={{ patio: recorded ? "complete" : "missing", driveway: "complete" }}
      />
      <PhotoPoint id="patio" reach={patioSight} />
      <PhotoPoint id="driveway" reach={drivewaySight} />
    </>
  );
}

const LOTS: Record<StopId, Rect> = {
  birch: { x: [BIRCH.x[0] - 2, ROADS.west - 2.8], z: [BIRCH.z[0] - 2, BIRCH.z[1] + 3] },
  alder: { x: [-18.4, 18.4], z: [-11.6, STREET_Z[0] - 0.3] },
  cedar: { x: [ROADS.east + 2.8, CEDAR.x[1] + 2], z: [CEDAR.z[0] - 1.1, CEDAR.z[1] + 3] },
};
const LOT_OUTLINES = { birch: rectOutline(LOTS.birch), alder: rectOutline(LOTS.alder), cedar: rectOutline(LOTS.cedar) };

function Lot({ id, selected, instant, entrance, onPick, children }: { id: StopId; selected: boolean; instant: boolean; entrance: Progress; onPick?: () => void; children?: ReactNode }) {
  const flat = useFlat(LOTS[id]);
  const site = useMemo(() => siteSurface(LAWN, LOT_OUTLINES[id], undefined, true), [id]);
  const surface = useRef(site);
  useEffect(() => { surface.current = site; return () => site.material.dispose(); }, [site]);
  const on = useSpring(selected ? 1 : 0, instant, { time: 0.9, delay: selected ? 0.25 : 0 });
  const grass = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (grass.current) grass.current.visible = on.current.value > 0.002;
    const { uniforms: u } = surface.current;
    u.uTint.value.copy(SELECT);
    u.uLevels.value.set(0.34, 0.34);
    u.uOn.value = on.current.value;
    stamp(surface.current);
  });
  return (
    <group {...pickHandlers(onPick)}>
      <mesh ref={grass} geometry={flat} material={site.material} receiveShadow />
      <Stroke outline={LOT_OUTLINES[id]} style="full" shown={selected} color={INK} instant={instant} time={1.2} y={0.058} after={entrance} />
      {children}
    </group>
  );
}

function useFlat({ x: [x0, x1], z: [z0, z1] }: Rect) {
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.014, (z0 + z1) / 2);
    plane.setAttribute("color", new THREE.Float32BufferAttribute(new Array(12).fill(1), 3));
    return plane;
  }, [x0, x1, z0, z1]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

const ROUTE_LINE = new THREE.MeshStandardMaterial({ color: OK, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1 });

function RouteLine({ entrance }: { entrance: Progress }) {
  const mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => getBlock().route.clone(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    if (!mesh.current) return;
    const line = mesh.current.geometry;
    line.setDrawRange(0, Math.round((line.getAttribute("position").count / 6) * easeInOut(beat(entrance.current, 0.15, 0.95))) * 6);
  });
  return <mesh ref={mesh} geometry={geometry} material={ROUTE_LINE} receiveShadow />;
}

const ROUTE_LOTS: StopId[] = ["birch", "alder", "cedar"];

function RouteScene({ view, states, selected, labels, approved, stop = null, onPickStop, instant, layer }: SceneBody) {
  const entrance = useEntrance(instant, 2.2);
  const driveway = useRef<Upkeep>(SPOTLESS);
  const patio = useRef<Upkeep>(SPOTLESS);
  const block = getBlock();
  // Picking a stop shows the van setting off first; the camera goes in as it arrives.
  const [close, setClose] = useState(false);
  return (
    <>
      <Studio extent={52} center={[0, 0, -6]} from={[-0.42, 1.15, 0.85]} />
      <StageFloor radius={130} center={[0, -BOARD_DEPTH, -4]} cell={8} grid={0.3} />
      <Finish reach={1.7} />
      <PartSet parts={block.ground} />
      <Rig view={close || instant ? view : "street"} labels={labels} layer={layer} instant={instant} entrance={entrance} swing={0.12} />
      {ROUTE_LOTS.map((id) => (
        <Lot key={id} id={id} selected={stop === id} instant={instant} entrance={entrance} onPick={onPickStop ? () => onPickStop(id) : undefined}>
          {id === "birch" && <PartSet parts={block.birch} override={BIRCH_WALL} />}
          {id === "cedar" && <PartSet parts={block.cedar} override={CEDAR_WALL} />}
          {id === "alder" && <Property states={states} selected={selected} approved={approved} instant={instant} tints={ROUTE_TINTS} after={entrance} driveway={driveway} patio={patio} />}
        </Lot>
      ))}
      {block.context.map((geometry, index) => <mesh key={index} geometry={geometry} material={M.card} castShadow receiveShadow />)}
      <Planting trees={BLOCK_TREES} shrubs={BLOCK_SHRUBS} />
      <RouteLine entrance={entrance} />
      <RoundTrip stop={stop} instant={instant} entrance={entrance} onClose={setClose} />
    </>
  );
}

// Homepage tile: someone washing the next lane of the driveway.
export function PropertyTile({ playing }: TileProps) {
  const story = useStory(playing, 6);
  const driveway = useRef<Upkeep>({ ...STAINED, clean: JOB.from, wet: 1 });
  const patio = useRef<Upkeep>(STAINED);
  return (
    <>
      <PlotStage />
      <TileCamera
        wide={[{ position: [-17, 17, 42], target: [-2.6, 2.4, 5.4] }, { position: [-11, 13.5, 37], target: [-2.6, 2, 6.2] }]}
        tall={[{ position: [-16, 22, 47], target: [-2.4, 4, 5] }, { position: [-10, 19, 43], target: [-2.2, 3.6, 5.6] }]}
        story={story} seconds={6}
      />
      <Property states={{}} selected={[]} instant tints={CREW_TINTS} gateOpen driveway={driveway} patio={patio} />
      <Crew instant={false} drivewayRef={driveway} playing={playing} />
    </>
  );
}

const SCENES = { scope: ScopeScene, crew: CrewScene, review: ReviewScene, route: RouteScene };

function Ready({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(onReady);
  });
  return null;
}

export default function PropertyScene({ active, onReady, kind, ...scene }: SceneProps): ReactNode {
  const layer = useRef<HTMLDivElement>(null);
  const Scene = SCENES[kind];
  return (
    <>
      <Canvas
        frameloop={active ? "demand" : "never"}
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 24, near: 1, far: 600, position: VIEWS[scene.view].position }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        style={{ position: "absolute", inset: 0 }}
        aria-hidden="true"
      >
        <Scene {...scene} layer={layer} />
        <Ready onReady={onReady} />
      </Canvas>
      <LabelLayer labels={scene.labels} layer={layer} />
    </>
  );
}
