"use client";

import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  bottleneckAt, busySharesAt, cellStatus, layout, partPoses, runs, simulation,
  type CellStatus, type Configuration, type Point as Spot, type SimRun, type Stage, type StationId,
} from "./manufacturing-model";
import styles from "./manufacturing.module.css";
import {
  Finish, IN_PLACE, StageFloor, Studio, TileCamera, advance, beat, easeInOut, easeOut, glass, grain, matte, metal, moveCamera, paint, useEntrance, useRunning, useSpring, useStory,
  type CameraMove, type CameraPose, type Point, type Spring, type TileProps,
} from "./stage";

const SELECT = "#fed603";
const ALERT = "#f51625";

type Progress = RefObject<number>;

function once<T>(make: () => T) {
  let value: T | undefined;
  return () => (value ??= make());
}

/* Solids: prisms and turned parts with exact normals, so every edge has a real
   bevel and flat faces stay flat. Three's own extrusions facet or smear here. */

type Flat = [number, number];
type Edge = { at: Flat; out: Flat };
type Axis = "x" | "y" | "z";
type Vertex = { at: Point; out: Point };

const along = (axis: Axis, u: number, h: number, v: number): Point => (axis === "y" ? [u, h, v] : axis === "z" ? [u, v, h] : [h, v, u]);

function surface(triangles: Vertex[][]) {
  const positions: number[] = [];
  const normals: number[] = [];
  const [a, b, c, out] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const [p, q, r] of triangles) {
    a.set(...p.at);
    b.set(...q.at).sub(a);
    c.set(...r.at).sub(a);
    out.set(p.out[0] + q.out[0] + r.out[0], p.out[1] + q.out[1] + r.out[1], p.out[2] + q.out[2] + r.out[2]);
    const order = b.cross(c).dot(out) < 0 ? [p, r, q] : [p, q, r];
    for (const vertex of order) { positions.push(...vertex.at); normals.push(...vertex.out); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

// A closed outline with rounded corners. `corners` run anticlockwise; a hole's
// edges face inwards, away from the material around it.
function outline(corners: Flat[], radius: number, { hole = false, steps = 8 } = {}): Edge[] {
  const edges: Edge[] = [];
  const facing = hole ? -1 : 1;
  corners.forEach((corner, index) => {
    const before = corners[(index + corners.length - 1) % corners.length];
    const after = corners[(index + 1) % corners.length];
    const inward = Math.atan2(corner[1] - before[1], corner[0] - before[0]);
    const onward = Math.atan2(after[1] - corner[1], after[0] - corner[0]);
    const bend = Math.atan2(Math.sin(onward - inward), Math.cos(onward - inward));
    const room = 0.49 * Math.min(Math.hypot(corner[0] - before[0], corner[1] - before[1]), Math.hypot(after[0] - corner[0], after[1] - corner[1]));
    const tangent = Math.min(radius * Math.tan(Math.abs(bend) / 2), room);
    const round = tangent / Math.max(Math.tan(Math.abs(bend) / 2), 1e-6);
    const side = Math.sign(bend) || 1;
    const center: Flat = [
      corner[0] - Math.cos(inward) * tangent - side * Math.sin(inward) * round,
      corner[1] - Math.sin(inward) * tangent + side * Math.cos(inward) * round,
    ];
    for (let step = 0; step <= steps; step++) {
      const heading = inward + (bend * step) / steps;
      const normal: Flat = [Math.sin(heading), -Math.cos(heading)];
      edges.push({ at: [center[0] + side * normal[0] * round, center[1] + side * normal[1] * round], out: [normal[0] * facing, normal[1] * facing] });
    }
  });
  return edges;
}

const corners = (width: number, depth: number, [x, y]: Flat = [0, 0]): Flat[] => [[x - width / 2, y - depth / 2], [x + width / 2, y - depth / 2], [x + width / 2, y + depth / 2], [x - width / 2, y + depth / 2]];
const plate = (width: number, depth: number, radius: number, at?: Flat, hole = false) => outline(corners(width, depth, at), radius, { hole, steps: 10 });
const polygon = (sides: number, radius: number): Flat[] => Array.from({ length: sides }, (_, index) => [Math.cos((index / sides) * Math.PI * 2) * radius, Math.sin((index / sides) * Math.PI * 2) * radius]);

function circle(radius: number, [x, y]: Flat = [0, 0], hole = false, steps = 40): Edge[] {
  return polygon(steps, 1).map(([dx, dy]): Edge => ({ at: [x + dx * radius, y + dy * radius], out: hole ? [-dx, -dy] : [dx, dy] }));
}

// The outline (then its holes) raised from one height to another, with a rounded edge top and bottom.
function solid([outer, ...holes]: Edge[][], from: number, to: number, bevel = 0.02, axis: Axis = "y") {
  const lower: { inset: number; height: number; side: number; up: number }[] = [];
  const steps = bevel > 0 ? 4 : 0;
  for (let step = 0; step <= steps; step++) {
    const turn = steps ? -Math.PI / 2 + (Math.PI / 2) * (step / steps) : 0;
    lower.push({ inset: bevel * (1 - Math.cos(turn)), height: from + bevel * (1 + Math.sin(turn)), side: Math.cos(turn), up: Math.sin(turn) });
  }
  const rings = [...lower, ...lower.toReversed().map((ring) => ({ ...ring, height: from + to - ring.height, up: -ring.up }))];
  const triangles: Vertex[][] = [];
  const vertex = (edge: Edge, ring: (typeof rings)[number]): Vertex => ({
    at: along(axis, edge.at[0] - edge.out[0] * ring.inset, ring.height, edge.at[1] - edge.out[1] * ring.inset),
    out: along(axis, edge.out[0] * ring.side, ring.up, edge.out[1] * ring.side),
  });
  for (const loop of [outer, ...holes]) loop.forEach((edge, index) => {
    const next = loop[(index + 1) % loop.length];
    for (let row = 1; row < rings.length; row++) {
      const [a, b, c, d] = [vertex(edge, rings[row - 1]), vertex(next, rings[row - 1]), vertex(next, rings[row]), vertex(edge, rings[row])];
      triangles.push([a, b, c], [a, c, d]);
    }
  });
  const shrink = (loop: Edge[]) => loop.map((edge) => new THREE.Vector2(edge.at[0] - edge.out[0] * bevel, edge.at[1] - edge.out[1] * bevel));
  const contour = shrink(outer);
  const gaps = holes.map(shrink);
  const points = [contour, ...gaps].flat();
  for (const face of THREE.ShapeUtils.triangulateShape(contour, gaps)) for (const [height, up] of [[to, 1], [from, -1]]) {
    triangles.push(face.map((index) => ({ at: along(axis, points[index].x, height, points[index].y), out: along(axis, 0, up, 0) })));
  }
  return surface(triangles);
}

// A part off the lathe: [radius, height] pairs, running up the outside and in
// over the top. Shallow changes of angle blend, sharp ones stay crisp.
function turned(profile: Flat[], axis: Axis = "y", segments = 48) {
  const facings = profile.slice(1).map(([radius, height], index): Flat => {
    const [dr, dh] = [radius - profile[index][0], height - profile[index][1]];
    const length = Math.hypot(dr, dh) || 1;
    return [dh / length, -dr / length];
  });
  const blend = (one: Flat, other: Flat | undefined): Flat => {
    if (!other || one[0] * other[0] + one[1] * other[1] < 0.8) return one;
    const length = Math.hypot(one[0] + other[0], one[1] + other[1]);
    return [(one[0] + other[0]) / length, (one[1] + other[1]) / length];
  };
  const vertex = ([radius, height]: Flat, [side, up]: Flat, step: number): Vertex => {
    const [u, v] = [Math.cos((step / segments) * Math.PI * 2), Math.sin((step / segments) * Math.PI * 2)];
    return { at: along(axis, u * radius, height, v * radius), out: along(axis, u * side, up, v * side) };
  };
  const triangles: Vertex[][] = [];
  facings.forEach((normal, index) => {
    const [low, high] = [blend(normal, facings[index - 1]), blend(normal, facings[index + 1])];
    for (let step = 0; step < segments; step++) {
      const [a, b, c, d] = [vertex(profile[index], low, step), vertex(profile[index], low, step + 1), vertex(profile[index + 1], high, step + 1), vertex(profile[index + 1], high, step)];
      if (profile[index][0] > 0) triangles.push([a, b, c]);
      if (profile[index + 1][0] > 0) triangles.push([a, c, d]);
    }
  });
  return surface(triangles);
}
const disc = (radius: number, from: number, to: number, edge: number, axis: Axis = "y", segments = 40) =>
  turned([[0, from], [radius - edge, from], [radius, from + edge], [radius, to - edge], [radius - edge, to], [0, to]], axis, segments);

function place<T extends THREE.BufferGeometry>(geometry: T, at: Point, [rx, ry, rz]: Point = [0, 0, 0]) {
  return geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(...at));
}
const block = (width: number, height: number, depth: number, at: Point, round = 0.01, turn?: Point) =>
  place(new RoundedBoxGeometry(width, height, depth, 2, Math.min(round, Math.min(width, height, depth) / 2.2)), at, turn);
const rod = (radius: number, length: number, at: Point, axis: Axis, segments = 14) => place(disc(radius, -length / 2, length / 2, radius * 0.12, axis, segments), at);
const cable = (points: Point[], radius: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point))), points.length * 16, radius, 10);

// A raised line around an outline, built in path order so it can be drawn on.
const TRACE_STEP = 18;
function trace(loop: Edge[], width: number, height: number) {
  const triangles: Vertex[][] = [];
  const point = ({ at, out }: Edge, side: number, y: number): Point => [at[0] + (out[0] * side * width) / 2, y, at[1] + (out[1] * side * width) / 2];
  const quad = (edge: Edge, next: Edge, [from, low]: Flat, [to, high]: Flat, facing: (edge: Edge) => Point) => {
    const [a, b, c, d] = [
      { at: point(edge, from, low), out: facing(edge) }, { at: point(next, from, low), out: facing(next) },
      { at: point(next, to, high), out: facing(next) }, { at: point(edge, to, high), out: facing(edge) },
    ];
    triangles.push([a, b, c], [a, c, d]);
  };
  loop.forEach((edge, index) => {
    const next = loop[(index + 1) % loop.length];
    quad(edge, next, [-1, height], [1, height], () => [0, 1, 0]);
    for (const side of [1, -1]) quad(edge, next, [side, 0], [side, height], ({ out }) => [out[0] * side, 0, out[1] * side]);
  });
  return surface(triangles);
}

/* Pieces: everything fixed together becomes one mesh per material. */

type Piece = { material: THREE.Material; geometry: THREE.BufferGeometry };
type Add = (material: THREE.Material, ...parts: THREE.BufferGeometry[]) => void;

function gather(build: (add: Add) => void): Piece[] {
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  build((material, ...parts) => {
    const plain = parts.map((part) => {
      const flat = part.index ? part.toNonIndexed() : part;
      for (const name of Object.keys(flat.attributes)) if (name !== "position" && name !== "normal") flat.deleteAttribute(name);
      return flat;
    });
    groups.set(material, [...(groups.get(material) ?? []), ...plain]);
  });
  return [...groups].map(([material, parts]) => ({ material, geometry: mergeGeometries(parts) ?? new THREE.BufferGeometry() }));
}

function Pieces({ of }: { of: Piece[] }) {
  return of.map(({ material, geometry }, index) => <mesh key={index} geometry={geometry} material={material} castShadow={!material.transparent} receiveShadow />);
}

/* Materials ------------------------------------------------------------- */

type Shader = THREE.WebGLProgramParametersWithUniforms;
function extend<T extends THREE.Material>(material: T, key: string, edit: (shader: Shader) => void): T {
  const compile = material.onBeforeCompile.bind(material);
  const cacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, gl) => { compile(shader, gl); edit(shader); };
  material.customProgramCacheKey = () => `${cacheKey}-${key}`;
  return material;
}

// Die-cast skin: the mould's fine tooth shows as sparkle in the highlights.
const castSkin = (color: string, scale: number, metalness = 0.55, roughness = 0.5) => extend(
  grain(new THREE.MeshStandardMaterial({ color, metalness, roughness }), [scale, scale, scale], 0.035), "cast", (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
      vec3 toothAt = vGrain * uGrainScale * 2.0;
      float toothFade = 1.0 - smoothstep(0.5, 1.6, length(fwidth(toothAt)));
      normal = normalize(normal + (vec3(grainNoise(toothAt), grainNoise(toothAt + 19.7), grainNoise(toothAt + 41.3)) - 0.5) * 0.13 * toothFade);`);
  });

const bright = <T extends THREE.MeshStandardMaterial>(material: T) => Object.assign(material, { envMapIntensity: 1.5 });

// Self-lit brand colour, exempt from tone mapping so it stays the brand colour.
const beacon = (color: string) => new THREE.MeshStandardMaterial({ color: "#000000", emissive: color, roughness: 0.4, toneMapped: false });
const lamp = (color: string, level: number) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: level, roughness: 0.5 });

// A plain cylinder looks the same however far it has turned. Moving the weld
// seam and scuffs around it shows the motion, for one uniform a frame.
type Uniform = { value: number };
const rolling = (material: THREE.MeshStandardMaterial, turn: Uniform, scuff: number) => extend(grain(material, [1, 1, 1], 0), "rolling", (shader) => {
  shader.uniforms.uTurn = turn;
  shader.uniforms.uScuff = { value: scuff };
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform float uTurn; uniform float uScuff;")
    .replace("#include <color_fragment>", `#include <color_fragment>
      float rollAngle = atan(vGrain.y, vGrain.x) + uTurn;
      float seam = smoothstep(0.955, 0.99, cos(rollAngle));
      float worn = grainNoise(vec3(cos(rollAngle) * 3.0, sin(rollAngle) * 3.0, vGrain.z * uScuff));
      diffuseColor.rgb *= (1.0 - 0.5 * seam) * (0.82 + 0.3 * worn);`);
});

/* HTML labels with leader lines ----------------------------------------- */

type Tone = "default" | "accent" | "proposed" | "alert" | "quiet";
// A label shows once its gate opens; scenes open gates as their moments arrive.
// In tall frames a label with `under` hangs below that point instead.
type SceneLabel = { id: string; at: Point; text: ReactNode; detail?: ReactNode; tone?: Tone; place?: "above" | "below"; leader?: number; minor?: boolean; brief?: boolean; side?: "left" | "right"; under?: Point; gate?: string };
type Gates = RefObject<Record<string, boolean>>;
type Labelled = { labels: SceneLabel[]; layer: string };

const scratch = new THREE.Vector3();
const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right + 4 && a.right > b.left - 4 && a.top < b.bottom + 4 && a.bottom > b.top - 4;

// Each frame moves the label's anchor dot to its projected point; the chip
// slides sideways to stay inside the canvas while the leader keeps its anchor.
function LabelProjector({ labels, layer, gates, instant }: { labels: SceneLabel[]; layer: string; gates: Gates; instant: boolean }) {
  const anchors = useRef(new Map<string, THREE.Vector3>());
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [labels, invalidate]);
  useFrame((state, delta) => {
    const { camera, size } = state;
    const follow = instant ? 1 : 1 - Math.exp(-Math.min(delta, 1 / 30) * 9);
    for (const id of anchors.current.keys()) if (!labels.some((label) => label.id === id)) anchors.current.delete(id);
    const tall = size.width < size.height * 0.95;
    const placed: DOMRect[] = [];
    for (const label of labels) {
      const at = (tall && label.under) || label.at;
      const element = document.getElementById(`${layer}-${label.id}`);
      if (!element) continue;
      const anchor = anchors.current.get(label.id) ?? new THREE.Vector3(...at);
      anchors.current.set(label.id, anchor);
      scratch.set(...at);
      if (anchor.distanceTo(scratch) > 0.003) { anchor.lerp(scratch, follow); state.invalidate(); }
      scratch.copy(anchor).project(camera);
      const x = ((scratch.x + 1) / 2) * size.width;
      const y = ((1 - scratch.y) / 2) * size.height;
      const chip = element.firstElementChild as HTMLElement | null;
      const width = chip?.offsetWidth ?? 0;
      const height = chip?.offsetHeight ?? 0;
      const half = width / 2;
      let shift = Math.min(Math.max(x, half + 6), size.width - half - 6) - x;
      // In tall frames the cell runs top to bottom, so chips sit beside it.
      const portrait = tall && label.side !== undefined && !label.under;
      let leader = portrait ? 18 : label.leader ?? 22;
      const asked = tall && label.under ? "below" : label.place ?? "above";
      const flip = asked === "above" ? y - leader - height < 4 : y + leader + height > size.height - 4;
      const above = (asked === "above") !== flip;
      const side = label.side === "left" ? (x - leader - width < 4 ? "right" : "left") : x + leader + width > size.width - 4 ? "left" : "right";
      const shown = (gates.current[label.gate ?? "arrived"] ?? false) && width > 0;
      if (shown && !portrait) {
        // On narrow screens neighbouring chips would cover each other; the later one
        // slides along if there's room, and steps past if there isn't.
        const rect = () => new DOMRect(x + shift - half, above ? y - leader - height : y + leader, width, height);
        const hit = placed.find((other) => overlaps(rect(), other));
        if (hit && hit.right + 5 + width <= size.width - 6) shift = hit.right + 5 + half - x;
        else if (hit) leader = above ? y - hit.top + 6 : hit.bottom + 6 - y;
        placed.push(rect());
      }
      element.dataset.place = portrait ? side : above ? "above" : "below";
      element.dataset.shown = String(shown);
      element.style.setProperty("--shift", `${portrait ? 0 : shift.toFixed(1)}px`);
      element.style.setProperty("--leader", `${leader}px`);
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      element.style.visibility = scratch.z < 1 && x > 0 && x < size.width && y > 0 && y < size.height ? "visible" : "hidden";
    }
  });
  return null;
}

function LabelLayer({ labels, layer }: { labels: SceneLabel[]; layer: string }) {
  return (
    <div className={styles.sceneLabels} aria-hidden="true">
      {labels.map((label) => (
        <span key={label.id} id={`${layer}-${label.id}`} className={`${styles.sceneLabel} ${label.minor ? styles.sceneLabelMinor : ""} ${label.brief ? styles.sceneLabelBrief : ""}`} data-tone={label.tone ?? "default"}>
          <span className={styles.chip}>
            <strong>{label.text}</strong>
            {label.detail && <span>{label.detail}</span>}
          </span>
          <i className={styles.leader} />
        </span>
      ))}
    </div>
  );
}

/* Camera ----------------------------------------------------------------- */

type Framing = { target: Point; direction: Point; bounds: [Point, Point] };
type View = { wide: Framing; tall?: Framing };

// The closest pose along `direction` that keeps the whole box in frame.
function fitCamera({ target: [x, y, z], direction, bounds: [min, max] }: Framing, fov: number, aspect: number): CameraPose {
  const target = new THREE.Vector3(x, y, z);
  const toward = new THREE.Vector3(...direction).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(toward).normalize();
  const up = toward.clone().cross(right);
  const vertical = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  let distance = 0;
  for (const bx of [min[0], max[0]]) for (const by of [min[1], max[1]]) for (const bz of [min[2], max[2]]) {
    const corner = new THREE.Vector3(bx, by, bz).sub(target);
    distance = Math.max(distance, corner.dot(toward) + Math.max(Math.abs(corner.dot(right)) / (vertical * aspect), Math.abs(corner.dot(up)) / vertical));
  }
  return { position: target.clone().addScaledVector(toward, distance), target };
}

const orbit = new THREE.Spherical();
const offset = new THREE.Vector3();

// Settles in from a little further round and back as the model arrives.
function Rig({ view, instant, entrance, swing = 0.12, back = 0.08, time }: { view: View; instant: boolean; entrance: Progress; swing?: number; back?: number; time?: number }) {
  const { size, camera, invalidate } = useThree();
  const move = useRef<CameraMove | null>(null);
  const fov = (camera as THREE.PerspectiveCamera).fov;
  const aspect = size.width / size.height;
  const goal = useMemo(() => fitCamera(aspect < 0.95 ? view.tall ?? view.wide : view.wide, fov, aspect), [view, fov, aspect]);
  useEffect(() => { invalidate(); }, [goal, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, goal, instant, delta, time);
    const arriving = 1 - easeInOut(entrance.current);
    orbit.setFromVector3(offset.copy(current.position).sub(current.target));
    orbit.theta -= arriving * swing;
    orbit.radius *= 1 + arriving * back;
    state.camera.position.copy(current.target).add(offset.setFromSpherical(orbit));
    state.camera.lookAt(current.target);
    state.camera.updateMatrixWorld();
    if (moving) state.invalidate();
  }, -1);
  return null;
}

function Ready({ onReady }: { onReady?: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(() => onReady?.());
  });
  return null;
}

function Shot({ children, fov, frameloop, onReady }: { children: ReactNode; fov: number; frameloop: "always" | "demand" | "never"; onReady?: () => void }) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      frameloop={frameloop}
      camera={{ fov, near: 1, far: 400, position: [0, 12, 12] }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
    >
      {children}
      <Ready onReady={onReady} />
    </Canvas>
  );
}

// A marker line that draws itself round its outline, and back off again.
function Trace({ loop, width, height, at, material, drawn }: { loop: Edge[]; width: number; height: number; at: Point; material: THREE.Material; drawn: RefObject<Spring> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => trace(loop, width, height), [loop, width, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    if (!mesh.current) return;
    const steps = Math.round(THREE.MathUtils.clamp(drawn.current.value, 0, 1) * loop.length);
    mesh.current.visible = steps > 0;
    mesh.current.geometry.setDrawRange(0, steps * TRACE_STEP);
  });
  return <mesh ref={mesh} geometry={geometry} material={material} position={at} />;
}

/* 1. Inspection: the approved part on a fixed nest, the sample on a carrier
   that rides in off the line. One unit is 100 mm. --------------------------- */

export type SampleId = "reference" | "missing" | "variation";
type LaneId = Exclude<SampleId, "reference">;
const MISSING_INDEX = 2;

const REFERENCE_X = -2.2;
const SAMPLE_X = 2.2;
const NEST_TOP = 0.46;
const LID_TOP = 0.88;
const SEAT = 0.66;
const SCREW_SPOTS: Flat[] = [[-1.34, 0.96], [1.34, 0.96], [1.34, -0.96], [-1.34, -0.96]];

// The light bar's band falls on the parts at an angle, so it steps over the
// relief the way structured light does. The finding ring's glow is here too:
// real lights would come and go with the carriers and recompile every shader.
const bar = { at: { value: -9 }, level: { value: 0 }, glow: { value: 0 }, sampleAt: { value: 0 } };
const underBar = <T extends THREE.Material>(material: T) => extend(material, "bar", (shader) => {
  shader.uniforms.uBarAt = bar.at;
  shader.uniforms.uBarLevel = bar.level;
  shader.uniforms.uGlow = bar.glow;
  shader.uniforms.uSampleAt = bar.sampleAt;
  const [x, z] = SCREW_SPOTS[MISSING_INDEX];
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vUnderBar;")
    .replace("#include <project_vertex>", "#include <project_vertex>\nvUnderBar = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vUnderBar; uniform float uBarAt; uniform float uBarLevel; uniform float uGlow; uniform float uSampleAt;")
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      float barFrom = vUnderBar.z - uBarAt + (vUnderBar.y - 2.0) * 0.42;
      float barBand = exp(-barFrom * barFrom * 7.0) * 0.5 + (1.0 - smoothstep(0.09, 0.13, abs(barFrom))) * 0.85;
      float barFacing = 0.25 + 0.75 * max(0.0, dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
      totalEmissiveRadiance += (diffuseColor.rgb + 0.06) * barBand * barFacing * uBarLevel;
      float ringFrom = min(distance(vUnderBar.xz, vec2(${(REFERENCE_X + x).toFixed(3)}, ${z.toFixed(3)})), distance(vUnderBar.xz, vec2(${(SAMPLE_X + x).toFixed(3)}, ${z.toFixed(3)} + uSampleAt))) - 0.36;
      totalEmissiveRadiance += (diffuseColor.rgb + 0.04) * vec3(1.0, 0.66, 0.0) * exp(-ringFrom * ringFrom * 30.0) * smoothstep(0.82, 0.9, vUnderBar.y - 0.46) * uGlow * 0.5;`);
});

const inspection = once(() => ({
  reference: underBar(castSkin("#8f989e", 38, 0.6, 0.44)),
  variation: underBar(castSkin("#c6cbcc", 38, 0.6, 0.44)),
  machined: underBar(bright(grain(metal("#dfe4e8", 0.22), [3, 3, 46], 0.08))),
  fin: underBar(bright(metal("#c3cace", 0.34))),
  steel: underBar(bright(metal("#eef1f3", 0.17))),
  thread: metal("#4b5156", 0.36),
  dark: matte("#0a0b0c", 0.95),
  rubber: underBar(matte("#17191b", 0.78)),
  polymer: underBar(new THREE.MeshPhysicalMaterial({ color: "#1c1f22", roughness: 0.42, clearcoat: 0.2 })),
  board: matte("#1e4a3a", 0.55),
  nest: underBar(grain(new THREE.MeshStandardMaterial({ color: "#34393d", metalness: 0.35, roughness: 0.5 }), [0.8, 0.8, 34], 0.1)),
  bed: underBar(grain(new THREE.MeshStandardMaterial({ color: "#24282b", metalness: 0.3, roughness: 0.52 }), [30, 1, 0.8], 0.12)),
  gantry: paint("#1b1e20", 0.4),
  diffuser: lamp("#ffffff", 0.12),
  marker: beacon(SELECT),
}));

const housingOutline = (inset = 0) => plate(3.52 - inset * 2, 2.72 - inset * 2, 0.44 - inset);

const housingParts = once(() => {
  const m = inspection();
  const build = (skin: THREE.Material) => {
    const body = gather((add) => {
      add(skin, solid([housingOutline(), plate(2.2, 2.1, 0.2, [0, 0], true), ...SCREW_SPOTS.map((spot) => circle(0.125, spot, true, 28))], 0, 0.52, 0.045));
      // Cast ribs between the two connectors on the front wall.
      add(skin, ...[-0.3, -0.1, 0.1, 0.3].map((x) => block(0.07, 0.3, 0.08, [x, 0.27, 1.37], 0.03)));
      add(m.board, block(2.3, 0.04, 2.2, [0, 0.16, 0], 0.01));
      add(m.dark, block(3, 0.02, 2.3, [0, 0.03, 0], 0.005));
      add(m.rubber, solid([housingOutline(0.035), plate(2.3, 2.15, 0.2, [0, 0], true), ...SCREW_SPOTS.map((spot) => circle(0.15, spot, true, 28))], 0.515, 0.575, 0.012));
      for (const [x, z] of SCREW_SPOTS) {
        const threads: Flat[] = [];
        for (let turn = 0; turn <= 12; turn++) threads.push([turn % 2 ? 0.125 : 0.104, 0.655 - turn * 0.042]);
        add(m.thread, place(turned(threads, "y", 28), [x, 0, z]));
      }
      const gland: Point = [-0.92, 0.27, 1.36];
      add(m.polymer,
        place(solid([outline(polygon(6, 0.235), 0.03, { steps: 3 })], 0, 0.11, 0.018, "z"), gland),
        place(disc(0.17, 0.1, 0.2, 0.015, "z"), gland),
        place(solid([outline(polygon(18, 0.215), 0.02, { steps: 2 })], 0.19, 0.36, 0.02, "z"), gland),
        place(turned([[0.2, 0.35], [0.195, 0.39], [0.17, 0.43], [0.12, 0.455], [0.1, 0.455]], "z"), gland));
      add(m.dark, place(disc(0.105, 0.36, 0.44, 0.004, "z"), gland));
      const socket: Point = [0.92, 0.27, 1.36];
      add(m.machined,
        place(solid([outline(polygon(6, 0.2), 0.02, { steps: 3 })], 0, 0.07, 0.012, "z"), socket),
        place(solid([circle(0.145), circle(0.105, [0, 0], true)], 0.06, 0.25, 0.012, "z"), socket));
      add(m.dark, place(disc(0.11, 0.08, 0.15, 0.002, "z"), socket));
      add(m.steel, ...polygon(5, 0.055).map(([x, y]) => rod(0.012, 0.07, [socket[0] + x, socket[1] + y, socket[2] + 0.17], "z", 8)));
    });
    const lid = gather((add) => {
      add(skin, solid([housingOutline(), ...SCREW_SPOTS.map((spot) => circle(0.215, spot, true))], 0.575, LID_TOP, 0.05));
      add(skin, solid([plate(1.62, 2.02, 0.12, [-0.3, 0])], LID_TOP - 0.02, LID_TOP + 0.04, 0.02));
      for (let fin = 0; fin < 11; fin++) add(m.fin, block(0.06, 0.26, 1.86, [-1 + fin * 0.14, LID_TOP + 0.14, 0], 0.026));
      add(m.polymer, solid([plate(0.46, 1.16, 0.05, [0.84, 0])], LID_TOP - 0.005, LID_TOP + 0.022, 0.006));
      for (const [x, z] of SCREW_SPOTS) {
        add(m.machined, place(solid([circle(0.285), circle(0.215, [0, 0], true)], LID_TOP - 0.01, LID_TOP + 0.016, 0.008), [x, 0, z]));
        add(m.machined, place(solid([circle(0.225), circle(0.125, [0, 0], true, 28)], 0.6, SEAT - 0.004, 0.006), [x, 0, z]));
      }
    });
    return { body, lid };
  };
  const screw = gather((add) => {
    const threads: Flat[] = [];
    for (let turn = 0; turn <= 22; turn++) threads.push([turn % 2 ? 0.105 : 0.085, -0.56 + turn * 0.0255]);
    add(m.steel, solid([circle(0.165), outline(polygon(6, 0.094), 0.006, { hole: true, steps: 1 })], 0, 0.175, 0.016));
    add(m.dark, disc(0.1, 0.05, 0.07, 0.002));
    add(m.steel, turned([[0, -0.58], [0.06, -0.58], ...threads], "y", 24));
  });
  return { reference: build(m.reference), variation: build(m.variation), screw };
});

const nestParts = once(() => {
  const m = inspection();
  const nest = (add: Add) => {
    add(m.nest, solid([plate(4.04, 3.24, 0.26)], 0.26, NEST_TOP, 0.03));
    for (const [x, z] of corners(3.76, 2.96)) add(m.steel, place(disc(0.055, 0, 0.1, 0.015, "y", 20), [x, NEST_TOP, z]));
  };
  return {
    fixed: gather((add) => { nest(add); add(m.gantry, solid([plate(2.9, 2.3, 0.12)], 0, 0.27, 0.02)); }),
    carrier: gather((add) => { nest(add); add(m.steel, ...[-1.2, 1.2].flatMap((x) => [-0.95, 0.95].map((z) => block(0.5, 0.24, 0.8, [x, 0.16, z], 0.03)))); }),
  };
});

const RAIL_X = 4.72;
const benchParts = once(() => {
  const m = inspection();
  return gather((add) => {
    add(m.bed, solid([plate(5.3, 5, 0.1, [-2.55, -0.05])], -0.4, 0, 0.035), solid([plate(1.14, 5, 0.1, [4.63, -0.05])], -0.4, 0, 0.035));
    add(m.gantry, block(4.4, 0.34, 40, [2.08, -0.23, 0], 0.02));
    for (const x of [-1.2, 1.2]) add(m.machined, block(0.2, 0.13, 40, [SAMPLE_X + x, 0.02, 0], 0.03));
    for (const x of [-RAIL_X, RAIL_X]) add(m.machined, block(0.14, 0.1, 4.5, [x, 0.05, 0], 0.025));
  });
});

const gantryParts = once(() => {
  const m = inspection();
  const frame = gather((add) => {
    for (const x of [-RAIL_X, RAIL_X]) add(m.gantry, block(0.4, 0.2, 0.66, [x, 0.18, 0], 0.03), block(0.2, 1.78, 0.3, [x, 1.06, 0], 0.03));
    add(m.gantry, block(9.64, 0.24, 0.28, [0, 1.88, 0], 0.04));
  });
  return { frame, diffuser: block(8.9, 0.07, 0.08, [0, 1.76, 0.12], 0.02) };
});

// Laser-etched rating plate, read from the right-hand side like the real thing.
const etching = once(() => {
  const canvas = document.createElement("canvas");
  canvas.width = 220;
  canvas.height = 560;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#1c1f22";
    context.fillRect(0, 0, 220, 560);
    context.translate(110, 280);
    context.rotate(-Math.PI / 2);
    context.fillStyle = "#c9cdd0";
    context.font = "600 92px Arial, sans-serif";
    context.textBaseline = "middle";
    context.fillText("H-20", -238, -26);
    for (const [y, width] of [[38, 210], [60, 160]]) context.fillRect(-236, y, width, 7);
    // A data matrix: solid on two sides, alternating on the others.
    for (let row = 0; row < 14; row++) for (let column = 0; column < 14; column++) {
      const border = column === 0 || row === 13 || (row === 0 && column % 2 === 0) || (column === 13 && row % 2 === 1);
      const filled = row > 0 && column < 13 && (row * 7 + column * 11 + row * column * 3) % 5 < 2;
      if (border || filled) context.fillRect(104 + column * 10, -70 + row * 10, 10, 10);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return underBar(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.45, metalness: 0.2 }));
});

const THREAD_DEPTH = 0.56;

// How far a screw stands off its seat: it drops to the hole, then drives in.
function screwHeight(arrival: number) {
  if (arrival < 0.36) return THREE.MathUtils.lerp(2.15, THREAD_DEPTH, easeInOut(arrival / 0.36));
  return THREAD_DEPTH * (1 - easeInOut((arrival - 0.36) / 0.64));
}

type HousingProps = { tone: "reference" | "variation"; missing?: number; entrance: Progress; delay: number; recount?: Progress };

function InspectedHousing({ tone, missing, entrance, delay, recount }: HousingProps) {
  const parts = housingParts();
  const lid = useRef<THREE.Group>(null);
  const screws = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    if (lid.current) lid.current.position.y = 1.1 * (1 - easeInOut(beat(entrance.current, 0.02 + delay, 0.42 + delay)));
    screws.current.forEach((screw, index) => {
      if (!screw) return;
      const start = 0.32 + index * 0.085 + delay;
      const recheck = recount ? Math.sin(beat(recount.current, index * 0.2, index * 0.2 + 0.4) * Math.PI) ** 2 * 0.34 : 0;
      const height = screwHeight(beat(entrance.current, start, start + 0.36)) + recheck;
      screw.position.y = SEAT + height;
      screw.rotation.y = (Math.min(height, THREAD_DEPTH) / THREAD_DEPTH) * Math.PI * 6 + index * 0.4;
    });
  });
  return (
    <group position={[0, NEST_TOP, 0]}>
      <Pieces of={parts[tone].body} />
      <group ref={lid}>
        <Pieces of={parts[tone].lid} />
        <mesh material={etching()} position={[0.84, LID_TOP + 0.024, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[0.42, 1.08]} /></mesh>
      </group>
      {SCREW_SPOTS.map(([x, z], index) => index !== missing && (
        <group key={index} ref={(group) => { screws.current[index] = group; }} position={[x, SEAT, z]}><Pieces of={parts.screw} /></group>
      ))}
    </group>
  );
}

const SCREW_RING = circle(0.36, [0, 0], false, 72);
const PART_EDGE = plate(3.78, 2.98, 0.57);

function FastenerMark({ drawn }: { drawn: RefObject<Spring> }) {
  const [x, z] = SCREW_SPOTS[MISSING_INDEX];
  return <Trace loop={SCREW_RING} width={0.075} height={0.045} at={[x, NEST_TOP + LID_TOP, z]} material={inspection().marker} drawn={drawn} />;
}
const PartMark = ({ drawn }: { drawn: RefObject<Spring> }) => <Trace loop={PART_EDGE} width={0.07} height={0.035} at={[0, NEST_TOP, 0]} material={inspection().marker} drawn={drawn} />;

// Far enough along the rails to be out of every frame.
const LANE_STEP = 9.5;
const LANE_IDS: LaneId[] = ["missing", "variation"];
type Lane = Record<LaneId, Spring & { goal: number }>;

// The carriers index one way, like a line: the old sample leaves at the back
// as the next one comes in from the front. Interrupting reverses the pair together.
function useLane(sample: SampleId, instant: boolean) {
  const lane = useRef<Lane>({
    missing: { value: sample === "missing" ? 0 : LANE_STEP, velocity: 0, goal: sample === "missing" ? 0 : LANE_STEP },
    variation: { value: sample === "variation" ? 0 : LANE_STEP, velocity: 0, goal: sample === "variation" ? 0 : LANE_STEP },
  });
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    for (const id of LANE_IDS) {
      const carrier = lane.current[id];
      const parked = Math.abs(carrier.value) > LANE_STEP - 0.6;
      if (id !== sample) { carrier.goal = carrier.value > 0.4 ? LANE_STEP : -LANE_STEP; continue; }
      if (parked) { carrier.value = LANE_STEP; carrier.velocity = 0; }
      carrier.goal = 0;
    }
    invalidate();
  }, [sample, invalidate]);
  useFrame((state, delta) => {
    for (const id of LANE_IDS) {
      const carrier = lane.current[id];
      if (instant) { carrier.value = carrier.goal; carrier.velocity = 0; }
      else if (carrier.value !== carrier.goal && advance(carrier, carrier.goal, delta, 1.25)) state.invalidate();
    }
  }, -2);
  return lane;
}

const BAR_PARK = -1.95;
const BAR_REACH = 1.9;
type Sweep = { subject: SampleId; out: boolean; scanned: boolean; position: Spring; light: Spring };

// Every new sample is scanned once. The finding is only drawn after the bar has passed.
function useSweep(sample: SampleId, instant: boolean, entrance: Progress, lane: RefObject<Lane>) {
  const sweep = useRef<Sweep>({ subject: sample, out: false, scanned: false, position: { value: BAR_PARK, velocity: 0 }, light: { value: 0, velocity: 0 } });
  useFrame((state, delta) => {
    const now = sweep.current;
    if (now.subject !== sample) { now.subject = sample; now.out = false; now.scanned = false; }
    if (instant) { now.scanned = true; now.position.value = BAR_PARK; now.light.value = 0; return; }
    const settled = sample !== "reference" && entrance.current >= 1 && Math.abs(lane.current[sample].value) < 0.3;
    if (settled && !now.out && !now.scanned) now.out = true;
    if (now.out && now.position.value > 1.1) now.scanned = true;
    if (now.out && now.position.value > BAR_REACH - 0.12) now.out = false;
    const moving = advance(now.position, now.out ? BAR_REACH : BAR_PARK, delta, now.out ? 1.15 : 1.3);
    const fading = advance(now.light, now.out ? 1 : 0, delta, 0.35);
    if (moving || fading) state.invalidate();
  }, -1);
  return sweep;
}

function LightBar({ sweep }: { sweep: RefObject<Sweep> }) {
  const parts = gantryParts();
  const group = useRef<THREE.Group>(null);
  const strip = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  useFrame(() => {
    const { position, light } = sweep.current;
    if (group.current) group.current.position.z = position.value;
    if (strip.current) strip.current.material.emissiveIntensity = 0.12 + light.value * 1.3;
    bar.at.value = position.value;
    bar.level.value = Math.max(0, light.value);
  });
  return (
    <group ref={group}>
      <Pieces of={parts.frame} />
      <mesh ref={strip} geometry={parts.diffuser} material={inspection().diffuser} />
    </group>
  );
}

const INSPECTION_VIEWS: Record<"pair" | "single", View> = {
  pair: { wide: { target: [0, 0.66, 0.05], direction: [0.04, 1.2, 1], bounds: [[-4.95, 0, -2], [4.95, 1.98, 1.95]] } },
  single: { wide: { target: [REFERENCE_X, 0.5, 0.05], direction: [0.02, 1.2, 1], bounds: [[REFERENCE_X - 3.3, 0.2, -1.9], [REFERENCE_X + 3.3, 1.5, 2]] } },
};

function productLabels(sample: SampleId, showFinding: boolean): SceneLabel[] {
  const labels: SceneLabel[] = [{ id: "reference", at: [REFERENCE_X, NEST_TOP, 1.75], text: "Approved reference", detail: "Required: four fasteners", place: "below", leader: 12, tone: "quiet" }];
  const top = NEST_TOP + LID_TOP;
  if (sample === "reference") {
    SCREW_SPOTS.forEach(([x, z], index) => labels.push({ id: `n${index}`, at: [REFERENCE_X + x, top, z + Math.sign(z) * 0.29], text: String(index + 1), tone: "quiet", leader: 16, place: z > 0 ? "below" : "above", gate: `count-${index}` }));
    return labels;
  }
  labels.push({ id: "sample", at: [SAMPLE_X, NEST_TOP, 1.75], text: "Inspection sample", detail: sample === "variation" ? "Allowed variation" : undefined, place: "below", leader: 12, tone: "quiet", gate: "sample" });
  const [x, z] = SCREW_SPOTS[MISSING_INDEX];
  if (sample === "missing" && showFinding) labels.push({ id: "expected", at: [SAMPLE_X + x, top, z - 0.36], text: "Fastener 3 expected here", tone: "accent", leader: 24, gate: "found" });
  if (sample === "variation" && showFinding) labels.push({ id: "shade", at: [SAMPLE_X, top, -1.25], text: "Shade within the approved range", tone: "accent", leader: 30, gate: "found" });
  return labels;
}

function InspectionScene({ sample, showFinding, instant, labels, layer }: { sample: SampleId; showFinding: boolean; instant: boolean } & Labelled) {
  const gates = useRef<Record<string, boolean>>({});
  const entrance = useEntrance(instant, 2.3);
  const lane = useLane(sample, instant);
  const sweep = useSweep(sample, instant, entrance, lane);
  const carriers = useRef<Partial<Record<LaneId, THREE.Group | null>>>({});
  const ring = useRef<Spring>({ value: 0, velocity: 0 });
  const edge = useRef<Spring>({ value: 0, velocity: 0 });
  const recount = useRef(1);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (sample === "reference" && !instant && recount.current >= 1) recount.current = 0;
  }, [sample, instant]);
  useEffect(() => { invalidate(); }, [showFinding, invalidate]);
  useFrame((state, delta) => {
    for (const id of LANE_IDS) {
      const carrier = carriers.current[id];
      if (!carrier) continue;
      carrier.position.z = lane.current[id].value;
      carrier.visible = Math.abs(lane.current[id].value) < LANE_STEP - 0.4;
    }
    if (recount.current < 1) { recount.current = Math.min(1, recount.current + Math.min(delta, 1 / 30) / 1.7); state.invalidate(); }
    const found = showFinding && sweep.current.scanned && sweep.current.subject === sample;
    for (const [mark, subject, time] of [[ring, "missing", 0.6], [edge, "variation", 1]] as const) {
      const goal = found && sample === subject ? 1 : 0;
      if (instant) mark.current.value = goal;
      else if (advance(mark.current, goal, delta, goal ? time : 0.4)) state.invalidate();
    }
    bar.glow.value = Math.max(0, ring.current.value);
    bar.sampleAt.value = lane.current.missing.value;
    const open = gates.current;
    open.arrived = entrance.current > 0.95;
    open.sample = open.arrived && sample !== "reference" && Math.abs(lane.current[sample].value) < 0.25;
    open.found = found && (sample === "missing" ? ring : edge).current.value > 0.8;
    SCREW_SPOTS.forEach((_, index) => { open[`count-${index}`] = open.arrived && sample === "reference" && recount.current >= index * 0.2 + 0.3; });
  });
  return (
    <>
      <Studio extent={7.5} from={[-0.55, 1.2, 0.5]} ambient={0.7} intensity={2.7} />
      <StageFloor radius={20} center={[0, -0.4, 0]} grid={0} />
      <Rig view={INSPECTION_VIEWS[sample === "reference" ? "single" : "pair"]} instant={instant} entrance={entrance} swing={0.1} back={0.1} time={1.3} />
      <Finish reach={0.24} strength={0.85} />
      <LabelProjector labels={labels} layer={layer} gates={gates} instant={instant} />
      <Pieces of={benchParts()} />
      <LightBar sweep={sweep} />
      <group position={[REFERENCE_X, 0, 0]}>
        <Pieces of={nestParts().fixed} />
        <InspectedHousing tone="reference" entrance={entrance} delay={0} recount={recount} />
        <FastenerMark drawn={ring} />
        <PartMark drawn={edge} />
      </group>
      {LANE_IDS.map((id) => (
        <group key={id} ref={(group) => { carriers.current[id] = group; }} position={[SAMPLE_X, 0, 0]}>
          <Pieces of={nestParts().carrier} />
          <InspectedHousing tone={id === "variation" ? "variation" : "reference"} missing={id === "missing" ? MISSING_INDEX : undefined} entrance={entrance} delay={0.05} />
          {id === "missing" ? <FastenerMark drawn={ring} /> : <PartMark drawn={edge} />}
        </group>
      ))}
    </>
  );
}

export function ProductCanvas({ sample, showFinding, active, instant, onReady }: { sample: SampleId; showFinding: boolean; active: boolean; instant: boolean; onReady?: () => void }) {
  const layer = useId();
  const labels = productLabels(sample, showFinding);
  return (
    <div className={styles.sceneCanvas}>
      <Shot fov={13} frameloop={active ? "demand" : "never"} onReady={onReady}>
        <InspectionScene sample={sample} showFinding={showFinding} instant={instant} labels={labels} layer={layer} />
      </Shot>
      <LabelLayer labels={labels} layer={layer} />
    </div>
  );
}

/* 2. Conveyor drive CD-1: a worm gearmotor on the driven roller's shaft. One
   unit is 100 mm; the roller bed is 800 mm off the floor. ------------------- */

export type DriveFocus = "load" | "condition";

const AXLE = 7.7;
const ROLLER = 0.3;
const PITCH = 0.82;
const SHAFT_Y = 6.55;
const DRIVE_Z = 3.5;
const CARTON = { width: 3.4, height: 2.3, depth: 3.1, gap: 6.1 };
const BELT_SPEED = 1.25;
const WHEEL = { radius: 0.8, teeth: 28 };

const driveTurn: Uniform = { value: 0 };
const NEUTRAL = new THREE.Color("#7d868c");
const MARKED = new THREE.Color("#f6c800");

const driveMaterials = once(() => ({
  channel: paint("#2f3538", 0.42),
  roller: rolling(metal("#aeb4b8", 0.26), driveTurn, 2.4),
  zinc: metal("#c3c8cb", 0.3),
  steel: metal("#d0d4d7", 0.18),
  rubber: matte("#151719", 0.82),
  sheet: paint("#23272a", 0.36),
  motor: paint("#7d868c", 0.38),
  gearbox: castSkin("#7d868c", 22, 0.1, 0.46),
  cover: castSkin("#7d868c", 22, 0.1, 0.46),
  cavity: matte("#3b4043", 0.7),
  bronze: new THREE.MeshStandardMaterial({ color: "#d29b4f", metalness: 0.4, roughness: 0.36 }),
  oil: glass("#a8650c", 0.62),
  slot: matte("#050606", 0.95),
  tag: metal("#d9dcde", 0.34),
  ink: matte("#3a3e41", 0.8),
  kraft: grain(matte("#b59b74", 0.9), [0.7, 14, 14], 0.06),
  tape: new THREE.MeshPhysicalMaterial({ color: "#d9bf8f", roughness: 0.32, clearcoat: 0.4 }),
  paper: matte("#f1f0ec", 0.7),
}));

// Axial cooling fins all the way round, as on a real totally enclosed motor.
function finned(count: number, root: number, tip: number): Edge[] {
  const step = (Math.PI * 2) / count;
  const at = (radius: number, angle: number): Flat => [Math.cos(angle) * radius, Math.sin(angle) * radius];
  return outline(Array.from({ length: count }, (_, index) => {
    const angle = index * step;
    return [at(root, angle - step * 0.27), at(tip, angle - step * 0.13), at(tip, angle + step * 0.13), at(root, angle + step * 0.27)];
  }).flat(), 0.03, { steps: 2 });
}
function toothed(teeth: number, root: number, tip: number): Edge[] {
  const step = (Math.PI * 2) / teeth;
  const at = (radius: number, angle: number): Flat => [Math.cos(angle) * radius, Math.sin(angle) * radius];
  return outline(Array.from({ length: teeth }, (_, index) => {
    const angle = index * step;
    return [at(root, angle - step * 0.34), at(tip, angle - step * 0.15), at(tip, angle + step * 0.15), at(root, angle + step * 0.34)];
  }).flat(), 0.012, { steps: 1 });
}

const COVER_BOLTS: Flat[] = [[-0.93, 6.16], [0.93, 6.16], [-0.93, 7.35], [0.93, 7.35], [-0.78, 8.5], [0.78, 8.5]];
const gearboxOutline: Flat[] = [[-1.12, 5.82], [1.12, 5.82], [1.12, 8.32], [0.74, 8.84], [-0.74, 8.84], [-1.12, 8.32]];

const driveParts = once(() => {
  const m = driveMaterials();
  const gearbox = gather((add) => {
    const cavity: Flat[] = [[-0.82, 6.12], [0.82, 6.12], [0.82, 8.1], [0.5, 8.58], [-0.5, 8.58], [-0.82, 8.1]];
    add(m.gearbox,
      solid([outline(gearboxOutline, 0.3), outline(cavity, 0.22, { hole: true })], 2.85, 4.05, 0.06, "z"),
      solid([outline(gearboxOutline, 0.3)], 2.75, 2.95, 0.05, "z"),
      // Stiffening ribs and the flange the motor bolts to.
      ...[6.85, 7.45].map((y) => block(0.16, 0.12, 0.9, [1.14, y, DRIVE_Z - 0.05], 0.05)),
      place(disc(0.98, -1.34, -1.1, 0.04, "x", 64), [0, SHAFT_Y, DRIVE_Z]),
      place(disc(0.5, 1.08, 1.26, 0.05, "x", 48), [0, SHAFT_Y, DRIVE_Z]));
    add(m.cavity, block(1.7, 2.5, 0.03, [0, 7.35, 2.97], 0.01));
    add(m.zinc, ...polygon(6, 0.36).map(([y, z]) => place(solid([outline(polygon(6, 0.07), 0.01, { steps: 1 })], 1.24, 1.31, 0.01, "x"), [0, SHAFT_Y + y, DRIVE_Z + z])));
    // Breather on top, and the torque arm down to the frame.
    add(m.zinc, place(solid([outline(polygon(6, 0.13), 0.015, { steps: 2 })], 8.82, 8.94, 0.015), [0.3, 0, DRIVE_Z]), rod(0.08, 0.16, [0.3, 9, DRIVE_Z], "y", 20));
    add(m.channel, block(0.34, 1.5, 0.16, [0.75, 6.4, 2.72], 0.03));
  });
  const coverPlate: Flat[] = [[-1.05, 5.9], [1.05, 5.9], [1.05, 8.28], [0.7, 8.76], [-0.7, 8.76], [-1.05, 8.28]];
  const cover = gather((add) => {
    add(m.cover, solid([outline(coverPlate, 0.26)], 4.06, 4.24, 0.045, "z"), place(turned([[0.72, 4.22], [0.68, 4.36], [0.6, 4.42], [0.36, 4.42]], "z", 64), [0, AXLE, 0]), place(disc(0.36, 4.3, 4.42, 0.02, "z", 48), [0, AXLE, 0]));
    add(m.steel, place(disc(0.27, 4.4, 4.5, 0.03, "z", 48), [0, AXLE, 0]));
    // Oil level sight glass.
    add(m.zinc, place(solid([outline(polygon(6, 0.2), 0.02, { steps: 2 }), circle(0.12, [0, 0], true, 28)], 4.22, 4.34, 0.015, "z"), [0.42, 6.42, 0]));
    add(m.bronze, place(disc(0.125, 4.2, 4.28, 0.01, "z", 28), [0.42, 6.42, 0]));
  });
  const bolts = gather((add) => {
    for (const [x, y] of COVER_BOLTS) {
      add(m.steel, place(solid([circle(0.095, [0, 0], false, 24), outline(polygon(6, 0.052), 0.004, { hole: true, steps: 1 })], 4.23, 4.36, 0.012, "z"), [x, y, 0]), rod(0.05, 0.4, [x, y, 4.06], "z", 12));
      add(m.slot, place(disc(0.056, 4.26, 4.29, 0.002, "z", 12), [x, y, 0]));
    }
  });
  const motor = gather((add) => {
    const axis = (part: THREE.BufferGeometry) => place(part, [0, SHAFT_Y, DRIVE_Z]);
    add(m.motor,
      axis(solid([finned(36, 0.8, 0.98)], -4.1, -1.62, 0.015, "x")),
      axis(turned([[0.8, -1.7], [0.96, -1.66], [0.96, -1.56], [0.9, -1.4], [0.86, -1.36], [0, -1.36]], "x", 64)),
      axis(disc(0.94, -4.28, -4.04, 0.04, "x", 64)),
      block(1.5, 0.26, 1.02, [-2.75, SHAFT_Y + 0.98, DRIVE_Z], 0.05));
    add(m.zinc, ...polygon(4, 0.86).map(([y, z]) => {
      const [c, s] = [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)];
      return place(solid([outline(polygon(6, 0.085), 0.01, { steps: 1 })], -1.42, -1.33, 0.012, "x"), [0, SHAFT_Y + y * c - z * s, DRIVE_Z + y * s + z * c]);
    }));
    // The cooling fan, seen only until the cowl goes on over it.
    add(m.sheet, axis(disc(0.3, -4.86, -4.4, 0.04, "x", 32)), ...polygon(7, 0.52).map(([y, z], index) => block(0.42, 0.46, 0.035, [-4.62, SHAFT_Y + y, DRIVE_Z + z], 0.012, [(index / 7) * Math.PI * 2, 0, 0])));
    add(m.steel, axis(disc(0.12, -5.02, -4.2, 0.02, "x", 24)));
    add(m.tag, block(0.86, 0.42, 0.02, [-2.9, SHAFT_Y, DRIVE_Z + 0.99], 0.008));
    add(m.ink, ...[[0.12, 0.6], [0.02, 0.7], [-0.07, 0.5], [-0.15, 0.62]].map(([y, width]) => block(width, 0.035, 0.006, [-3.28 + width / 2, SHAFT_Y + y, DRIVE_Z + 1.003], 0.002)));
  });
  const cowl = gather((add) => {
    const axis = (part: THREE.BufferGeometry) => place(part, [0, SHAFT_Y, DRIVE_Z]);
    add(m.sheet, axis(turned([[0, -5.17], [0.62, -5.17], [0.82, -5.12], [0.95, -5.0], [1.01, -4.82], [1.02, -4.02], [0.99, -4.02]], "x", 72)));
    // Grille: concentric rows of slots, each with a web between.
    for (const radius of [0.2, 0.33, 0.46, 0.59]) {
      const count = Math.round(radius * 18);
      for (let index = 0; index < count; index++) {
        const angle = (index / count) * Math.PI * 2;
        add(m.slot, place(block(0.01, 0.062, ((Math.PI * 2 * radius) / count) * 0.74, [0, 0, 0], 0.002), [-5.173, SHAFT_Y + Math.cos(angle) * radius, DRIVE_Z + Math.sin(angle) * radius], [angle, 0, 0]));
      }
    }
    add(m.sheet, axis(disc(0.1, -5.2, -5.15, 0.01, "x", 28)));
    add(m.zinc, ...[0.7, 2.44].map((angle) => rod(0.05, 0.04, [-4.2, SHAFT_Y + Math.cos(angle) * 1.02, DRIVE_Z + Math.sin(angle) * 1.02], "y", 12)));
  });
  const terminal = gather((add) => {
    const y = SHAFT_Y + 1.1;
    add(m.sheet, solid([plate(1.36, 1.1, 0.12, [-2.75, DRIVE_Z])], y, y + 0.44, 0.03), solid([plate(1.44, 1.18, 0.14, [-2.75, DRIVE_Z])], y + 0.45, y + 0.6, 0.04));
    add(m.zinc, ...corners(1.16, 0.9, [-2.75, DRIVE_Z]).map(([x, z]) => place(disc(0.055, y + 0.59, y + 0.625, 0.01, "y", 16), [x, 0, z])));
    add(m.rubber, place(solid([outline(polygon(6, 0.15), 0.015, { steps: 2 })], -3.56, -3.42, 0.015, "x"), [0, y + 0.22, DRIVE_Z - 0.2]), place(disc(0.11, -3.74, -3.54, 0.03, "x", 24), [0, y + 0.22, DRIVE_Z - 0.2]));
  });
  const wheel = gather((add) => {
    add(m.bronze, solid([toothed(WHEEL.teeth, WHEEL.radius - 0.11, WHEEL.radius), ...polygon(5, 0.47).map((spot) => circle(0.13, spot, true, 24))], 3.1, 3.82, 0.02, "z"));
    add(m.steel, solid([circle(0.3), circle(0.16, [0, 0], true)], 3.04, 3.92, 0.03, "z"), disc(0.15, 3.0, 3.98, 0.03, "z", 32));
    add(m.channel, block(0.09, 0.12, 0.9, [0, 0.19, 3.49], 0.012));
  });
  const pitch = (Math.PI * 2 * WHEEL.radius) / WHEEL.teeth;
  const turns = 8;
  const helix = Array.from({ length: turns * 20 + 1 }, (_, index): Point => {
    const angle = (index / 20) * Math.PI * 2;
    return [(index / 20 - turns / 2) * pitch, Math.cos(angle) * 0.285, Math.sin(angle) * 0.285];
  });
  const worm = gather((add) => {
    add(m.steel, disc(0.275, -0.82, 0.82, 0.02, "x", 32), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix.map((point) => new THREE.Vector3(...point))), turns * 26, 0.062, 8));
  });
  const oil = block(1.62, 0.42, 1.02, [0, 6.34, 3.5], 0.02);
  const leads: Point[] = [[-3.7, SHAFT_Y + 1.32, DRIVE_Z - 0.2], [-4.2, SHAFT_Y + 1.28, DRIVE_Z - 0.22], [-4.75, SHAFT_Y + 0.95, 3.05], [-5.3, 7.08, 2.8], [-6.2, 7.0, 2.76], [-9, 7.0, 2.76], [-16, 7.0, 2.76]];
  return { gearbox, cover, bolts, motor, cowl, terminal, wheel, worm, oil, lead: cable(leads, 0.075) };
});

const BED = { from: -26, to: 26 };
const bedParts = once(() => {
  const m = driveMaterials();
  const length = BED.to - BED.from;
  return gather((add) => {
    for (const side of [-1, 1]) {
      add(m.channel, block(length, 1.24, 0.09, [0, 7.58, side * 2.62], 0.03), block(length, 0.09, 0.42, [0, 8.17, side * 2.42], 0.03), block(length, 0.09, 0.42, [0, 6.99, side * 2.42], 0.03));
      add(m.zinc, rod(0.085, length, [0, 9.05, side * 2.5], "x", 16));
      for (let x = BED.from + 2.4; x < BED.to; x += 4.8) add(m.channel, block(0.22, 1.1, 0.07, [x, 8.6, side * 2.62], 0.02), block(0.16, 0.16, 0.2, [x, 9.05, side * 2.56], 0.03));
    }
    add(m.channel, block(length, 0.06, 4.8, [0, 6.98, 0], 0.02));
    for (const x of [-17.2, -7.4, 4.4, 14.2]) {
      for (const side of [-1, 1]) {
        add(m.channel, block(0.5, 6.4, 0.5, [x, 3.7, side * 2.36], 0.05));
        add(m.zinc, rod(0.12, 0.5, [x, 0.36, side * 2.36], "y", 16));
        add(m.rubber, place(disc(0.42, 0, 0.16, 0.04, "y", 32), [x, 0, side * 2.36]));
      }
      add(m.channel, block(0.36, 0.36, 4.3, [x, 2.2, 0], 0.04), block(0.36, 0.36, 4.3, [x, 6.4, 0], 0.04));
    }
    for (const x of [-9.2, -12.7]) add(m.zinc, block(0.12, 0.26, 0.2, [x, 7.0, 2.74], 0.02));
  });
});
const ROLLER_SHAPE = once(() => disc(ROLLER, -2.28, 2.28, 0.03, "z", 36));
// The hex end of each roller's axle, seen along the outside of the frame.
const AXLE_NUT = once(() => solid([outline(polygon(6, 0.1), 0.012, { steps: 1 })], 2.64, 2.73, 0.012, "z"));
const rollerCount = Math.floor((BED.to - BED.from) / PITCH);

const cartonParts = once(() => {
  const m = driveMaterials();
  const { width, height, depth } = CARTON;
  return gather((add) => {
    add(m.kraft, block(width, height, depth, [0, height / 2, 0], 0.06));
    add(m.tape, block(width + 0.012, 0.012, 0.5, [0, height, 0], 0.005), ...[-1, 1].map((side) => block(0.012, 0.62, 0.5, [side * (width / 2 + 0.002), height - 0.3, 0], 0.005)));
    add(m.paper, block(1.15, 0.78, 0.012, [0.8, 1.35, depth / 2 + 0.002], 0.004));
    add(m.ink, ...[0, 0.09, 0.15, 0.26, 0.33, 0.45, 0.5, 0.6, 0.71, 0.77].map((x, index) => block(index % 3 ? 0.03 : 0.06, 0.28, 0.006, [0.42 + x, 1.2, depth / 2 + 0.011], 0.001)), block(0.6, 0.06, 0.006, [0.68, 1.58, depth / 2 + 0.011], 0.001));
  });
});
// Places a row of instances along x.
function useRow(count: number, first: number, pitch: number, height: number) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4();
    for (let index = 0; index < count; index++) mesh.current?.setMatrixAt(index, matrix.makeTranslation(first + index * pitch, height, 0));
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
  }, [count, first, pitch, height]);
  return mesh;
}

function RollerBed() {
  const { roller, zinc } = driveMaterials();
  // Counted out from the driven roller, so it lands exactly on the gearbox shaft.
  const first = -Math.floor(rollerCount / 2) * PITCH;
  const rollers = useRow(rollerCount, first, PITCH, AXLE);
  const nuts = useRow(rollerCount, first, PITCH, AXLE);
  return (
    <>
      <Pieces of={bedParts()} />
      <instancedMesh ref={rollers} args={[ROLLER_SHAPE(), roller, rollerCount]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={nuts} args={[AXLE_NUT(), zinc, rollerCount]} receiveShadow frustumCulled={false} />
    </>
  );
}

type Running = ReturnType<typeof useRunning>;
const CARTONS = [0, 1, 2, 3, 4, 5, 6, 7];

// Cartons go round a loop that is much longer than the frame.
function MovingCartons({ running }: { running: Running }) {
  const cartons = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const loop = CARTONS.length * CARTON.gap;
    cartons.current.forEach((carton, index) => {
      if (carton) carton.position.x = ((running.current.time * BELT_SPEED + index * CARTON.gap + 2.2) % loop) - loop / 2;
    });
  });
  return CARTONS.map((index) => (
    <group key={index} ref={(group) => { cartons.current[index] = group; }} position={[0, AXLE + ROLLER, 0]} rotation={[0, ((index * 37) % 5 - 2) * 0.012, 0]}><Pieces of={cartonParts()} /></group>
  ));
}

// Arrives as an exploded view and closes up along its own axes. Looking inside
// takes the bolts out first, then lifts the cover clear.
function GearMotor({ focus, instant, entrance, running }: { focus: DriveFocus; instant: boolean; entrance: Progress; running: Running }) {
  const parts = driveParts();
  const m = driveMaterials();
  const open = useRef(focus === "condition" ? 1 : 0);
  const emphasis = useSpring(focus === "condition" ? 1 : 0, instant, { time: 0.9 });
  const [gearbox, cover, bolts, motor, cowl, terminal, wheel, worm] = [
    useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null),
    useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null),
  ];
  const lead = useRef<THREE.Mesh>(null);
  const motorPaint = useRef(m.motor);
  const gearboxPaint = useRef(m.gearbox);
  useFrame((state, delta) => {
    const goal = focus === "condition" ? 1 : 0;
    if (instant) open.current = goal;
    else if (open.current !== goal) {
      const step = Math.min(delta, 1 / 30) / 1.5;
      open.current = goal ? Math.min(1, open.current + step) : Math.max(0, open.current - step);
      state.invalidate();
    }
    const apart = (from: number, to: number) => 1 - easeInOut(beat(entrance.current, from, to));
    const [unbolt, lift, aside] = [easeInOut(beat(open.current, 0, 0.35)), easeInOut(beat(open.current, 0.25, 0.75)), easeInOut(beat(open.current, 0.42, 1))];
    gearbox.current?.position.set(0, 0, apart(0.02, 0.42) * 2.6);
    cover.current?.position.set(aside * 2.5, -aside * 0.25, apart(0.4, 0.72) * 1.5 + lift * 0.9 - aside * 0.35);
    bolts.current?.position.set(0, 0, apart(0.56, 0.88) * 1.1 + unbolt * 0.55);
    motor.current?.position.set(-apart(0.2, 0.62) * 2.1, 0, apart(0.02, 0.42) * 2.6);
    cowl.current?.position.set(-apart(0.46, 0.8) * 1.5, 0, 0);
    terminal.current?.position.set(0, apart(0.44, 0.8) * 1.3, 0);
    const wired = Math.round(easeInOut(beat(entrance.current, 0.66, 1)) * 112) * 60;
    if (lead.current) { lead.current.visible = wired > 0; lead.current.geometry.setDrawRange(0, wired); }
    const turn = (running.current.time * BELT_SPEED) / ROLLER;
    driveTurn.value = turn;
    if (wheel.current) wheel.current.rotation.z = -turn;
    // Teeth and thread have to pass each other at the same speed.
    if (worm.current) worm.current.rotation.x = turn * WHEEL.teeth;
    motorPaint.current.color.lerpColors(MARKED, NEUTRAL, emphasis.current.value);
    gearboxPaint.current.color.lerpColors(NEUTRAL, MARKED, emphasis.current.value);
  });
  return (
    <>
      <group ref={gearbox}>
        <Pieces of={parts.gearbox} />
        <group ref={cover}>
          <Pieces of={parts.cover} />
          <group ref={bolts}><Pieces of={parts.bolts} /></group>
        </group>
        <group ref={wheel} position={[0, AXLE, 0]}><Pieces of={parts.wheel} /></group>
        <group ref={worm} position={[0, SHAFT_Y, DRIVE_Z]}><Pieces of={parts.worm} /></group>
        <mesh geometry={parts.oil} material={m.oil} />
      </group>
      <group ref={motor}>
        <Pieces of={parts.motor} />
        <group ref={cowl}><Pieces of={parts.cowl} /></group>
        <group ref={terminal}><Pieces of={parts.terminal} /></group>
      </group>
      <mesh ref={lead} geometry={parts.lead} material={m.rubber} castShadow receiveShadow />
    </>
  );
}

const DRIVE_VIEWS: Record<DriveFocus, View> = {
  load: { wide: { target: [-1.9, 7.35, 2.9], direction: [-0.44, 0.36, 1], bounds: [[-5.4, 5.3, 2.4], [1.6, 10.2, 4.4]] } },
  condition: { wide: { target: [1, 7.75, 3.4], direction: [-0.2, 0.22, 1], bounds: [[-1.9, 5.5, 3.2], [3.9, 10, 4.2]] } },
};

function driveLabels(focus: DriveFocus, temperature: string): SceneLabel[] {
  return [{ id: "CD1", at: focus === "load" ? [-2.1, SHAFT_Y + 0.72, DRIVE_Z + 0.66] : [-0.3, 8.8, 3.75], text: "CD-1 drive", detail: temperature, tone: "alert", leader: focus === "load" ? 118 : 44 }];
}

function DriveScene({ focus, instant, labels, layer }: { focus: DriveFocus; instant: boolean } & Labelled) {
  const gates = useRef<Record<string, boolean>>({});
  const entrance = useEntrance(instant, 2.5);
  const [assembled, setAssembled] = useState(false);
  const running = useRunning(assembled, instant);
  useFrame(() => {
    if (!assembled && entrance.current >= 1) setAssembled(true);
    gates.current.arrived = entrance.current > 0.95;
  });
  return (
    <>
      <Studio extent={17} center={[-1, 6, 0]} from={[-0.5, 1.15, 1]} intensity={2.6} ambient={0.66} />
      <StageFloor radius={60} center={[-1, 0, 0]} grid={0} shadow={0.24} />
      <Rig view={DRIVE_VIEWS[focus]} instant={instant} entrance={entrance} swing={0.22} back={0.34} time={1.5} />
      <Finish reach={0.7} strength={0.85} />
      <LabelProjector labels={labels} layer={layer} gates={gates} instant={instant} />
      <RollerBed />
      <GearMotor focus={focus} instant={instant} entrance={entrance} running={running} />
      <MovingCartons running={running} />
    </>
  );
}

// Homepage tile: the line runs, then the gearbox opens with its gears still turning.
export function ManufacturingTile({ playing }: TileProps) {
  const story = useStory(playing, 5);
  const running = useRunning(playing, false);
  const [open, setOpen] = useState(false);
  useFrame(() => { if (!open && story.current > 1.1) setOpen(true); });
  return (
    <>
      <Studio extent={17} center={[-1, 6, 0]} from={[-0.5, 1.15, 1]} intensity={2.6} ambient={0.66} />
      <StageFloor radius={60} center={[-1, 0, 0]} grid={0} shadow={0.24} />
      <TileCamera
        wide={[{ position: [-11, 15.5, 25], target: [-2.4, 8, 2.6] }, { position: [-5.5, 12.4, 20.5], target: [-0.9, 8.1, 3] }]}
        tall={[{ position: [-11, 16, 27], target: [-1.8, 8.9, 2.6] }, { position: [-5, 13, 23], target: [0, 8.7, 3] }]}
        story={story} seconds={5}
      />
      <Finish reach={0.7} strength={0.85} />
      <RollerBed />
      <GearMotor focus={open ? "condition" : "load"} instant={false} entrance={IN_PLACE} running={running} />
      <MovingCartons running={running} />
    </>
  );
}

export function DriveCanvas({ focus, instant, active, temperature, onReady }: { focus: DriveFocus; instant: boolean; active: boolean; temperature: string; onReady?: () => void }) {
  const layer = useId();
  const labels = driveLabels(focus, temperature);
  return (
    <div className={styles.sceneCanvas}>
      <Shot fov={22} frameloop={active ? "demand" : "never"} onReady={onReady}>
        <DriveScene focus={focus} instant={instant} labels={labels} layer={layer} />
      </Shot>
      <LabelLayer labels={labels} layer={layer} />
    </div>
  );
}

/* 3. Both lines over the same ten minutes, in metres. Parts, press, scan heads
   and lamps are all read from the simulated time, never from the frame. ------ */

// Today's line sits just behind the proposed loop, close enough that both
// bottlenecks and the queue fill one frame.
const TODAY_Z = -3.85;
const QUEUE_FRONT = -0.74;
const H = layout.conveyorHeight;
const LINE = { from: -6.2, to: 2.35 };
// Parts come out of one hood and go into another, so none appears from nowhere.
const INFEED_X = -6.12;
const LAST_SEEN_X = 2.14;

const lineTurn: Uniform = { value: 0 };

const lineMaterials = once(() => ({
  frame: paint("#3a4145", 0.45),
  added: paint("#0069dc", 0.4),
  body: paint("#cdd2d3", 0.4),
  trim: paint("#262b2e", 0.42),
  roller: rolling(metal("#9aa1a6", 0.34), lineTurn, 6),
  pan: matte("#1a1d1f", 0.9),
  steel: metal("#c8cdd0", 0.24),
  rubber: matte("#17191b", 0.85),
  part: castSkin("#c2c8cc", 90, 0.35, 0.46),
  gasket: matte("#202326", 0.8),
  screw: metal("#e2e6e8", 0.2),
  hood: paint("#858d91", 0.42),
  queue: beacon(ALERT),
}));

const partShape = once(() => {
  const m = lineMaterials();
  const spots: Flat[] = [[-0.134, 0.096], [0.134, 0.096], [0.134, -0.096], [-0.134, -0.096]];
  const body = gather((add) => {
    add(m.part, solid([plate(0.352, 0.272, 0.044)], 0, 0.05, 0.005), solid([plate(0.352, 0.272, 0.044)], 0.056, 0.086, 0.007));
    for (let fin = 0; fin < 6; fin++) add(m.part, block(0.011, 0.026, 0.186, [-0.09 + fin * 0.026, 0.098, 0], 0.004));
    add(m.gasket, solid([plate(0.344, 0.264, 0.04)], 0.048, 0.058, 0.001), solid([plate(0.046, 0.116, 0.005, [0.084, 0])], 0.084, 0.089, 0.001), ...spots.map(([x, z]) => place(disc(0.0225, 0.084, 0.0875, 0.001, "y", 20), [x, 0, z])));
  });
  return { body, screws: spots.map(([x, z]) => place(disc(0.0165, 0.085, 0.094, 0.003, "y", 20), [x, 0, z])) };
});

const LINE_PITCH = 0.078;
const LINE_ROLLER = once(() => disc(0.027, -0.215, 0.215, 0.004, "z", 18));

function conveyorParts(length: number, added: boolean) {
  const m = lineMaterials();
  const skin = added ? m.added : m.frame;
  const stands = Math.max(1, Math.round(length / 1.45));
  return gather((add) => {
    for (const side of [-1, 1]) add(skin, block(length, 0.115, 0.022, [0, H - 0.035, side * 0.24], 0.006), block(length, 0.014, 0.05, [0, H + 0.02, side * 0.228], 0.004));
    add(m.pan, block(length - 0.01, 0.012, 0.45, [0, H - 0.07, 0], 0.003));
    for (let index = 0; index < stands; index++) {
      const x = stands === 1 ? 0 : -length / 2 + 0.3 + ((length - 0.6) * index) / (stands - 1);
      for (const side of [-1, 1]) {
        add(skin, block(0.055, H - 0.13, 0.055, [x, (H - 0.09) / 2 + 0.02, side * 0.2], 0.008));
        add(m.rubber, place(disc(0.045, 0, 0.022, 0.006, "y", 18), [x, 0, side * 0.2]));
      }
      add(skin, block(0.04, 0.04, 0.4, [x, 0.22, 0], 0.006));
    }
  });
}

// A floor-standing pass-through with a strip curtain. `open` is the side parts use.
const hoodParts = once(() => {
  const m = lineMaterials();
  return ([1, -1] as const).map((open) => gather((add) => {
    const doorway: Flat = [0, H + 0.1];
    add(m.hood, solid([plate(0.7, 1.18, 0.05, [0, 0.62]), plate(0.5, 0.32, 0.03, doorway, true)], -0.25, 0.25, 0.018, "x"));
    add(m.trim, solid([plate(0.6, 0.42, 0.05, doorway), plate(0.48, 0.3, 0.03, doorway, true)], open * 0.262 - 0.012, open * 0.262 + 0.012, 0.005, "x"), block(0.52, 0.05, 0.72, [0, 0.045, 0], 0.01));
    add(m.pan, block(0.02, 0.4, 0.56, [-open * 0.2, H + 0.1, 0], 0.005));
    for (let strip = 0; strip < 7; strip++) add(m.rubber, block(0.006, 0.17, 0.062, [open * 0.235, H + 0.165, -0.201 + strip * 0.067], 0.002));
  }));
});

// Screwdriving press: a column behind the conveyor and a head that comes down over the part.
const pressParts = once(() => {
  const m = lineMaterials();
  const fixed = gather((add) => {
    add(m.body, solid([plate(0.84, 0.94, 0.05, [0, -0.1])], 0.05, 0.64, 0.018), solid([plate(0.62, 0.24, 0.04, [0, -0.45])], 0.64, 1.62, 0.018), solid([plate(0.62, 0.62, 0.04, [0, -0.26])], 1.4, 1.64, 0.02));
    add(m.trim, solid([plate(0.8, 0.9, 0.04, [0, -0.1])], 0, 0.055, 0.01), solid([plate(0.64, 0.64, 0.045, [0, -0.26])], 1.46, 1.5, 0.006), block(0.36, 0.22, 0.012, [0, 0.38, 0.372], 0.006));
    add(m.steel, ...[-0.2, 0.2].map((x) => block(0.035, 0.5, 0.03, [x, 1.14, -0.318], 0.006)));
  });
  const head = gather((add) => {
    add(m.trim, solid([plate(0.46, 0.4, 0.03, [0, -0.02])], 0.14, 0.21, 0.01), block(0.5, 0.16, 0.06, [0, 0.2, -0.28], 0.01));
    add(m.steel, ...[-0.1, 0.1].map((x) => rod(0.02, 0.29, [x, 0.33, -0.06], "y", 16)));
    for (const x of [-0.134, 0.134]) for (const z of [-0.096, 0.096]) add(m.steel, place(turned([[0, 0], [0.008, 0], [0.01, 0.03], [0.022, 0.05], [0.022, 0.14], [0, 0.14]], "y", 16), [x, 0, z]));
  });
  return { fixed, head, light: block(0.4, 0.012, 0.016, [0, 0.145, 0.185], 0.004) };
});

// Inspection: an arm over the conveyor, with a camera and ring light that comes down to the part.
const portalParts = once(() => {
  const m = lineMaterials();
  const build = (skin: THREE.Material) => gather((add) => {
    add(skin, solid([plate(0.34, 0.2, 0.04, [0, -0.43])], 0.04, 1.5, 0.018), solid([plate(0.34, 0.62, 0.05, [0, -0.22])], 1.34, 1.52, 0.02));
    add(m.trim, solid([plate(0.5, 0.36, 0.04, [0, -0.43])], 0, 0.05, 0.01), solid([plate(0.352, 0.632, 0.055, [0, -0.22])], 1.375, 1.4, 0.005));
  });
  const head = gather((add) => {
    add(m.trim, solid([plate(0.2, 0.2, 0.03)], 0.11, 0.3, 0.012), place(solid([circle(0.16), circle(0.1, [0, 0], true)], 0, 0.045, 0.01), [0, 0.03, 0]), place(disc(0.05, 0.05, 0.12, 0.008, "y", 28), [0, 0, 0]));
    add(m.steel, ...[0.5, 2.6, 4.7].map((angle) => rod(0.006, 0.1, [Math.cos(angle) * 0.085, 0.09, Math.sin(angle) * 0.085], "y", 8)), rod(0.028, 0.11, [0, 0.335, 0], "y", 20));
  });
  return { today: build(m.body), added: build(m.added), head, light: solid([circle(0.166), circle(0.1, [0, 0], true)], 0.012, 0.042, 0.006) };
});

const transferParts = once(() => {
  const m = lineMaterials();
  return gather((add) => {
    add(m.trim, solid([plate(0.5, 0.5, 0.03)], H - 0.1, H - 0.012, 0.01), block(0.16, H - 0.12, 0.16, [0, (H - 0.1) / 2, 0], 0.02), solid([plate(0.4, 0.4, 0.04)], 0, 0.03, 0.01));
    add(m.added, ...[-0.15, 0, 0.15].map((z) => block(0.42, 0.02, 0.05, [0, H - 0.008, z], 0.008)));
  });
});

const beaconParts = once(() => {
  const m = lineMaterials();
  return { post: gather((add) => add(m.trim, rod(0.014, 0.14, [0, 0.07, 0], "y", 12), place(disc(0.034, 0.12, 0.14, 0.004, "y", 24), [0, 0, 0]), place(disc(0.034, 0.215, 0.23, 0.005, "y", 24), [0, 0, 0]))), glass: disc(0.031, 0.138, 0.218, 0.004, "y", 24) };
});

/* Machine state, read from the run at a moment ---------------------------- */

const BOOTH_TRAVEL = (layout.booth.I1.center[0] - layout.booth.I1.stage[0]) / simulation.conveyorSpeed;

function pressAt(run: SimRun, time: number) {
  const part = run.parts.find((item) => item.assemblyStart <= time && time < item.release);
  const done = part ? (time - part.assemblyStart) / simulation.assemblySeconds : 0;
  const down = easeInOut(beat(done, 0.24, 0.38)) - easeInOut(beat(done, 0.76, 0.9));
  return { down, blocked: part !== undefined && time >= part.assemblyEnd + 0.5 };
}

function scannerAt(run: SimRun, station: StationId, time: number) {
  const part = run.parts.find((item) => item.station === station && item.inspectionStart <= time && time < item.inspectionEnd);
  if (!part) return { down: 0, lit: 0 };
  const elapsed = time - part.inspectionStart;
  const leaving = simulation.inspectionSeconds - BOOTH_TRAVEL;
  const down = easeInOut(beat(elapsed, BOOTH_TRAVEL - 0.4, BOOTH_TRAVEL + 3)) - easeInOut(beat(elapsed, leaving - 3, leaving + 0.4));
  return { down, lit: beat(elapsed, BOOTH_TRAVEL + 2, BOOTH_TRAVEL + 4) - beat(elapsed, leaving - 4, leaving - 3) };
}

/* Modules come up through the floor in line order, then stay put ----------- */

const RISE = 0.34;
const sunk = (progress: number, start: number) => -2.1 * (1 - easeOut(beat(progress, start, start + RISE)));

function Module({ at, turn = 0, start, entrance, children }: { at: Spot; turn?: number; start: number; entrance: Progress; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => { if (group.current) group.current.position.y = sunk(entrance.current, start); });
  return <group ref={group} position={[at[0], -2.1, at[1]]} rotation={[0, turn, 0]}>{children}</group>;
}

function Conveyor({ from, to, added = false, start, entrance }: { from: Spot; to: Spot; added?: boolean; start: number; entrance: Progress }) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const parts = useMemo(() => conveyorParts(length, added), [length, added]);
  const count = Math.floor(length / LINE_PITCH);
  const rollers = useRow(count, (0.5 / count - 0.5) * length, length / count, H - 0.027);
  return (
    <Module at={[(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]} turn={Math.atan2(from[1] - to[1], to[0] - from[0])} start={start} entrance={entrance}>
      <Pieces of={parts} />
      <instancedMesh ref={rollers} args={[LINE_ROLLER(), lineMaterials().roller, count]} receiveShadow frustumCulled={false} />
    </Module>
  );
}

type Timed = { run: SimRun; clock: RefObject<number> };

const BEACON_IDLE = new THREE.Color("#aeb6ba");
const BEACON_ALERT = new THREE.Color(ALERT);

function Beacon({ at, alert }: { at: Point; alert: () => boolean }) {
  const { post, glass: lens } = beaconParts();
  const material = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.3 }), []);
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  useFrame(() => {
    if (!mesh.current) return;
    const on = alert();
    mesh.current.material.color.copy(on ? BEACON_ALERT : BEACON_IDLE);
    mesh.current.material.emissive.copy(on ? BEACON_ALERT : BEACON_IDLE);
    mesh.current.material.emissiveIntensity = on ? 0.7 : 0.05;
  });
  return <group position={at}><Pieces of={post} /><mesh ref={mesh} geometry={lens} material={material} /></group>;
}

function Press({ run, clock, start, entrance }: Timed & { start: number; entrance: Progress }) {
  const { fixed, head, light } = pressParts();
  const ram = useRef<THREE.Group>(null);
  const glow = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const work = useMemo(() => lamp("#ffffff", 0.1), []);
  useEffect(() => () => work.dispose(), [work]);
  useFrame(() => {
    const { down } = pressAt(run, clock.current);
    if (ram.current) ram.current.position.y = THREE.MathUtils.lerp(H + 0.33, H + 0.093, down);
    if (glow.current) glow.current.material.emissiveIntensity = 0.1 + down * 1.2;
  });
  return (
    <Module at={layout.fixture} start={start} entrance={entrance}>
      <Pieces of={fixed} />
      <group ref={ram} position={[0, H + 0.33, 0]}><Pieces of={head} /><mesh ref={glow} geometry={light} material={work} /></group>
      <Beacon at={[-0.2, 1.63, -0.42]} alert={() => bottleneckAt(run, clock.current) === "assembly" || pressAt(run, clock.current).blocked} />
    </Module>
  );
}

function Portal({ run, clock, station, start, entrance }: Timed & { station: StationId; start: number; entrance: Progress }) {
  const parts = portalParts();
  const head = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const pool = useRef<THREE.PointLight>(null);
  const light = useMemo(() => lamp("#f4f9ff", 0.1), []);
  useEffect(() => () => light.dispose(), [light]);
  useFrame(() => {
    const { down, lit } = scannerAt(run, station, clock.current);
    if (head.current) head.current.position.y = THREE.MathUtils.lerp(H + 0.32, H + 0.15, down);
    if (ring.current) ring.current.material.emissiveIntensity = 0.1 + lit * 1.6;
    if (pool.current) pool.current.intensity = lit * 0.5;
  });
  return (
    <Module at={layout.booth[station].center} start={start} entrance={entrance}>
      <Pieces of={station === "I2" ? parts.added : parts.today} />
      <group ref={head} position={[0, H + 0.32, 0]}><Pieces of={parts.head} /><mesh ref={ring} geometry={parts.light} material={light} /></group>
      <pointLight ref={pool} position={[0, H + 0.26, 0.1]} color="#eef5ff" intensity={0} distance={0.9} decay={2} />
      {station === "I1" && <Beacon at={[0, 1.515, -0.43]} alert={() => bottleneckAt(run, clock.current) === "inspection"} />}
    </Module>
  );
}

function Hood({ x, side, start, entrance }: { x: number; side: 0 | 1; start: number; entrance: Progress }) {
  return <Module at={[x, 0]} start={start} entrance={entrance}><Pieces of={hoodParts()[side]} /></Module>;
}

const partMatrix = new THREE.Matrix4();

// One instanced mesh per material, refilled from the poses of the moment.
function SimulatedParts({ run, clock, start, entrance }: Timed & { start: number; entrance: Progress }) {
  const { body, screws } = partShape();
  const bodies = useRef<(THREE.InstancedMesh | null)[]>([]);
  const fixings = useRef<(THREE.InstancedMesh | null)[]>([]);
  const drawn = useRef({ time: -1, entrance: -1 });
  useFrame(() => {
    const time = clock.current;
    // Touching the instances counts as movement, and would keep a paused line drawing forever.
    if (drawn.current.time === time && drawn.current.entrance === entrance.current) return;
    drawn.current = { time, entrance: entrance.current };
    const counts = [0, 0, 0, 0];
    let shown = 0;
    partPoses(run, time).forEach((pose, index) => {
      if (!pose.visible || pose.x > LAST_SEEN_X) return;
      const loading = (time - run.parts[index].assemblyStart) / simulation.assemblySeconds;
      const x = loading < 0.24 ? THREE.MathUtils.lerp(INFEED_X, pose.x, easeInOut(beat(loading, 0.1, 0.23))) : pose.x;
      partMatrix.makeTranslation(x, H + (pose.x === layout.fixture[0] ? sunk(entrance.current, start) : 0), pose.z);
      for (const mesh of bodies.current) mesh?.setMatrixAt(shown, partMatrix);
      for (let fastener = 0; fastener < pose.fasteners; fastener++) fixings.current[fastener]?.setMatrixAt(counts[fastener]++, partMatrix);
      shown++;
    });
    const settle = (mesh: THREE.InstancedMesh | null, count: number) => {
      if (!mesh) return;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    };
    bodies.current.forEach((mesh) => settle(mesh, shown));
    fixings.current.forEach((mesh, index) => settle(mesh, counts[index]));
  });
  const limit = run.parts.length;
  return (
    <>
      {body.map(({ material, geometry }, index) => <instancedMesh key={index} ref={(mesh) => { bodies.current[index] = mesh; }} args={[geometry, material, limit]} castShadow receiveShadow frustumCulled={false} />)}
      {screws.map((geometry, index) => <instancedMesh key={index} ref={(mesh) => { fixings.current[index] = mesh; }} args={[geometry, lineMaterials().screw, limit]} frustumCulled={false} />)}
    </>
  );
}

// A red light strip along both rails beside the parts standing still before
// inspection. Its length follows the waiting count, less any part still held in the press.
const queueLength = ({ waitingForInspection, assembly }: CellStatus) => Math.min(waitingForInspection - (assembly === "blocked" ? 1 : 0), 7) * simulation.spacing;
const QUEUE_STRIP = once(() => mergeGeometries([block(1, 0.018, 0.03, [-0.5, H + 0.034, 0.23], 0.004), block(1, 0.018, 0.03, [-0.5, H + 0.034, -0.23], 0.004), block(1, 0.05, 0.008, [-0.5, H - 0.035, 0.254], 0.002)]) ?? new THREE.BufferGeometry());

function QueueStrip({ run, clock, instant, entrance }: Timed & { instant: boolean; entrance: Progress }) {
  const strip = useRef<THREE.Mesh>(null);
  const length = useRef<Spring>({ value: 0, velocity: 0 });
  useFrame((state, delta) => {
    const target = entrance.current < 1 ? 0 : Math.max(0, queueLength(cellStatus(run, clock.current)));
    if (instant) length.current.value = target;
    else if (advance(length.current, target, delta, 0.45)) state.invalidate();
    if (!strip.current) return;
    strip.current.visible = length.current.value > 0.01;
    strip.current.scale.x = Math.max(length.current.value, 0.001);
  });
  return <mesh ref={strip} geometry={QUEUE_STRIP()} material={lineMaterials().queue} position={[QUEUE_FRONT, 0, 0]} visible={false} />;
}

const LIMIT_MARKS: { stage: Stage; loop: Edge[] }[] = [
  { stage: "assembly", loop: plate(1.2, 1.42, 0.16, [layout.fixture[0], -0.1]) },
  { stage: "inspection", loop: plate(0.94, 1.34, 0.16) },
];

// A red floor line round the stage limiting the line at the current time.
function LimitMark({ run, clock, stage, loop, instant, entrance }: Timed & { stage: Stage; loop: Edge[]; instant: boolean; entrance: Progress }) {
  const drawn = useRef<Spring>({ value: 0, velocity: 0 });
  useFrame((state, delta) => {
    const goal = entrance.current >= 1 && bottleneckAt(run, clock.current) === stage ? 1 : 0;
    if (instant) drawn.current.value = goal;
    else if (advance(drawn.current, goal, delta, goal ? 0.9 : 0.4)) state.invalidate();
  }, -1);
  return <Trace loop={loop} width={0.06} height={0.008} at={[0, 0.002, 0]} material={lineMaterials().queue} drawn={drawn} />;
}

// Memoised because the page re-renders this canvas eleven times a second during playback.
const Line = memo(function Line({ configuration, clock, instant, entrance }: { configuration: Configuration; clock: RefObject<number>; instant: boolean; entrance: Progress }) {
  const run = runs[configuration];
  const { head, merge, divert, rejoin } = layout;
  const gap = 0.25;
  const first = configuration === "existing" ? 0 : 0.1;
  const shared = { run, clock, entrance };
  return (
    <>
      <Hood x={LINE.from} side={0} start={first} entrance={entrance} />
      <Press {...shared} start={first + 0.03} />
      <Portal {...shared} station="I1" start={first + 0.22} />
      <Hood x={LINE.to} side={1} start={first + 0.3} entrance={entrance} />
      {configuration === "existing" ? <Conveyor from={[LINE.from, 0]} to={[LINE.to, 0]} start={first + 0.1} entrance={entrance} /> : (
        <>
          <Conveyor from={[LINE.from, 0]} to={[head[0] - gap, 0]} start={first + 0.08} entrance={entrance} />
          <Conveyor from={[head[0] + gap, 0]} to={[merge[0] - gap, 0]} start={first + 0.14} entrance={entrance} />
          <Conveyor from={[merge[0] + gap, 0]} to={[LINE.to, 0]} start={first + 0.2} entrance={entrance} />
          {[head, divert, rejoin, merge].map((at, index) => <Module key={index} at={at} start={0.36 + index * 0.08} entrance={entrance}><Pieces of={transferParts()} /></Module>)}
          <Conveyor from={[head[0], -gap]} to={[divert[0], divert[1] + gap]} added start={0.42} entrance={entrance} />
          <Conveyor from={[divert[0] + gap, divert[1]]} to={[rejoin[0] - gap, rejoin[1]]} added start={0.5} entrance={entrance} />
          <Portal {...shared} station="I2" start={0.54} />
          <Conveyor from={[rejoin[0], rejoin[1] + gap]} to={[merge[0], -gap]} added start={0.6} entrance={entrance} />
        </>
      )}
      <QueueStrip {...shared} instant={instant} />
      {LIMIT_MARKS.map((mark) => <LimitMark key={mark.stage} {...shared} {...mark} instant={instant} />)}
      <SimulatedParts {...shared} start={first + 0.03} />
    </>
  );
});

const COMPARE_VIEW: View = {
  wide: { target: [-1.95, 0.72, -1.8], direction: [0.24, 1, 1], bounds: [[-6.5, 0, TODAY_Z - 0.4], [2.65, 1.5, 0.5]] },
  tall: { target: [-2.0, 0.36, -1.85], direction: [1.02, 2.35, 0], bounds: [[-6.6, 0, TODAY_Z - 0.75], [2.85, 1.2, 0.75]] },
};

const stageLabel: Record<Stage, string> = { assembly: "A1 assembly", inspection: "Inspection", packaging: "P1 packaging" };
const LIMIT_ANCHOR: Record<Stage, Point> = {
  assembly: [layout.fixture[0] - 0.2, 1.86, -0.42],
  inspection: [0, 1.74, -0.43],
  packaging: [LINE.to, 1.2, 0],
};

function lineLabels(configuration: Configuration, time: number, z: number, inward: "left" | "right"): SceneLabel[] {
  const run = runs[configuration];
  const status = cellStatus(run, time);
  const labels: SceneLabel[] = [
    { id: `${configuration}-line`, at: configuration === "existing" ? [LINE.to, 0.1, z + 0.37] : [0.62, H - 0.06, z + 0.26], text: configuration === "existing" ? "Today" : "With a second station", detail: `${status.packaged} packed`, tone: configuration === "existing" ? "quiet" : "proposed", leader: configuration === "existing" ? 10 : 30, place: "below", minor: true },
  ];
  const bottleneck = bottleneckAt(run, time);
  if (bottleneck) {
    const [x, y, depth] = LIMIT_ANCHOR[bottleneck];
    const share = Math.round(busySharesAt(run, time)[bottleneck] * 100);
    labels.push({ id: `${configuration}-limit`, at: [x, y, depth + z], text: "Bottleneck", detail: `${stageLabel[bottleneck]}, busy ${share}%`, tone: "alert", leader: 18, brief: true, side: inward, under: configuration === "existing" && bottleneck === "inspection" ? [0.5, 0, z] : undefined });
  }
  const waiting = status.waitingForInspection;
  if (waiting > 0) {
    labels.push({ id: `${configuration}-queue`, at: [QUEUE_FRONT - queueLength(status) / 2, H - 0.035, z + 0.26], text: `${waiting} waiting`, detail: status.assembly === "blocked" ? "A1 can’t release its part" : undefined, tone: waiting >= 2 ? "alert" : "quiet", place: "below", leader: 26, minor: true });
  }
  return labels;
}

function CompareScene({ clock, time, instant, labels, layer }: { clock: RefObject<number>; time: number; instant: boolean } & Labelled) {
  const gates = useRef<Record<string, boolean>>({});
  const entrance = useEntrance(instant, 2);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [time, invalidate]);
  useFrame(() => {
    // Playback runs at fifteen times real speed; rollers at that rate would strobe.
    lineTurn.value = clock.current * 0.55;
    gates.current.arrived = entrance.current > 0.95;
  });
  return (
    <>
      <Studio extent={6.6} center={[-1.95, 0, -1.6]} from={[-0.5, 1.3, 0.62]} intensity={2.6} />
      <StageFloor radius={13} center={[-1.95, 0, -1.7]} cell={1} grid={0.45} />
      <Rig view={COMPARE_VIEW} instant={instant} entrance={entrance} swing={0.14} back={0.06} />
      <Finish reach={0.13} strength={0.85} />
      <LabelProjector labels={labels} layer={layer} gates={gates} instant={instant} />
      <group position={[0, 0, TODAY_Z]}><Line configuration="existing" clock={clock} instant={instant} entrance={entrance} /></group>
      <Line configuration="proposed" clock={clock} instant={instant} entrance={entrance} />
    </>
  );
}

export function CompareCanvas({ clock, time, animating, active, instant, onReady }: { clock: RefObject<number>; time: number; animating: boolean; active: boolean; instant: boolean; onReady?: () => void }) {
  const layer = useId();
  const labels = [...lineLabels("existing", time, TODAY_Z, "left"), ...lineLabels("proposed", time, 0, "right")];
  return (
    <div className={styles.sceneCanvas}>
      <Shot fov={13} frameloop={!active ? "never" : animating ? "always" : "demand"} onReady={onReady}>
        <CompareScene clock={clock} time={time} instant={instant} labels={labels} layer={layer} />
      </Shot>
      <LabelLayer labels={labels} layer={layer} />
    </div>
  );
}
