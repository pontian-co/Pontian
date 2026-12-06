"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { namedCaseModules, type StageLabels } from "./stage-labels";

/* One field of points that rearranges itself as the page scrolls: an audience,
   the little of it a single product catches, then the system built around it.
   Chapter n of the page is layout n here. */

type Point = [number, number, number];
type Box = { at: Point; size: Point; color: string };
type Label = { at: Point; text: string };
type Layout = { positions: Float32Array; glow: Float32Array; flow: Float32Array; boxes: Box[]; labels: Label[]; core: number; links: number; side: -1 | 0 | 1 };

const BLUE = "#007dfe";
const YELLOW = "#fed603";
const RED = "#f51625";
const PAPER = "#eeeeec";
const SLAB_COLORS = [BLUE, YELLOW, RED, PAPER, BLUE, YELLOW];
const SIDE_SHIFT = 2.7;
const FOV = 34;
const BACKDROP = "#080808";
// How far a drifting point travels before it wraps, in world units.
const STREAM = 24;

function random(seed: number) {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `place` returns x, y, z, brightness and, optionally, how much the point drifts sideways.
function fill(count: number, place: (index: number, next: () => number) => number[], seed: number) {
  const next = random(seed);
  const positions = new Float32Array(count * 3);
  const glow = new Float32Array(count);
  const flow = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const [x, y, z, g, f = 0] = place(index, next);
    positions.set([x, y, z], index * 3);
    glow[index] = g;
    flow[index] = f;
  }
  return { positions, glow, flow };
}

const bell = (next: () => number) => (next() + next() + next()) / 1.5 - 1;

// A point on a box's surface, with a share pulled onto the edges so the shape reads.
function onBox(box: Box, next: () => number): Point {
  const local = [next() - 0.5, next() - 0.5, next() - 0.5];
  const axis = Math.floor(next() * 3);
  local[axis] = next() < 0.5 ? -0.5 : 0.5;
  if (next() < 0.45) {
    const second = (axis + 1 + Math.floor(next() * 2)) % 3;
    local[second] = next() < 0.5 ? -0.5 : 0.5;
  }
  return [box.at[0] + local[0] * box.size[0], box.at[1] + local[1] * box.size[1], box.at[2] + local[2] * box.size[2]];
}

function onBoxes(count: number, boxes: Box[], seed: number) {
  return fill(count, (index, next) => [...onBox(boxes[index % boxes.length], next), 0.26 + next() * 0.3], seed);
}

function platform(center: Point, scale: number, columns = 3, rows = 2): Box[] {
  const heights = [0.9, 0.5, 1.2, 0.6, 1.0, 0.45, 0.8];
  return Array.from({ length: columns * rows }, (_, index) => {
    const height = heights[index % heights.length];
    const column = (index % columns) - (columns - 1) / 2;
    const row = Math.floor(index / columns) - (rows - 1) / 2;
    return {
      at: [center[0] + column * 2.05 * scale, center[1] + (height * scale) / 2 - 0.7 * scale, center[2] + row * 1.9 * scale],
      size: [1.7 * scale, height * scale, 1.45 * scale],
      color: SLAB_COLORS[index % SLAB_COLORS.length],
    };
  });
}

function buildLayouts(count: number, labels: StageLabels): Layout[] {
  const audience = fill(count, (_, next) => {
    // A ring tipped toward the viewer, so the opening headline sits in its clear centre.
    const radius = 3.0 + 2.3 * Math.pow(next(), 0.8);
    const angle = next() * Math.PI * 2;
    const depth = Math.sin(angle) * radius;
    const lift = bell(next) * 0.3;
    return [Math.cos(angle) * radius, lift * 0.7 - depth * 0.7, lift * 0.7 + depth * 0.7, 0.42 + next() * 0.5];
  }, 11);

  const productBox: Box = { at: [0, 0, 0], size: [1.7, 1.7, 1.7], color: YELLOW };
  const leak = fill(count, (index, next) => {
    if (index % 16 === 0) return [...onBox(productBox, next), 0.7];
    return [0, bell(next) * 2.3, bell(next) * 1.8 - 0.4, 0.3 + next() * 0.25, 1];
  }, 23);

  const person = fill(count, (index, next) => {
    if (index % 10 < 7) {
      const radius = 1.05 * Math.cbrt(next());
      const theta = next() * Math.PI * 2;
      const phi = Math.acos(2 * next() - 1);
      return [radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta), 0.4];
    }
    const radius = 2.5 + next() * 0.5;
    const angle = next() * Math.PI * 2;
    return [Math.cos(angle) * radius, bell(next) * 0.08, Math.sin(angle) * radius, 0.3];
  }, 37);

  // Scott's platform: one slab for each of its areas, far more than the single product before it.
  const systemBoxes = platform([0, 0.2, 0], 0.55, 5, Math.ceil(labels.caseModules.length / 5));
  const named = namedCaseModules(labels.caseModules);
  const grownBoxes: Box[] = [
    ...platform([-1.75, 0, 0.3], 0.5),
    ...platform([1.85, 0.1, -0.4], 0.38),
    ...Array.from({ length: 10 }, (_, index): Box => {
      const angle = (index / 10) * Math.PI * 2 + 0.3;
      return { at: [Math.cos(angle) * 3.5, 0.8 + Math.sin(angle * 2) * 0.2, Math.sin(angle) * 2.1], size: [0.22, 0.22, 0.22], color: index % 2 ? YELLOW : PAPER };
    }),
  ];
  const ringAt = (index: number): Point => {
    const angle = (index / 6) * Math.PI * 2;
    return [Math.cos(angle) * 2.75, (index % 2 ? 0.3 : -0.25), Math.sin(angle) * 2.3];
  };
  const yoursBoxes: Box[] = labels.modules.slice(0, 6).map((_, index) => ({ at: ringAt(index), size: [1.3, 0.55, 1.0], color: SLAB_COLORS[index] }));
  const top = (box: Box): Point => [box.at[0], box.at[1] + box.size[1] / 2 + 0.12, box.at[2]];

  return [
    { ...audience, boxes: [], labels: [], core: 0, links: 0, side: 0 },
    { ...leak, boxes: [productBox], labels: [{ at: top(productBox), text: labels.product }], core: 0, links: 0, side: 1 },
    { ...person, boxes: [], labels: [], core: 1, links: 0, side: -1 },
    { ...onBoxes(count, systemBoxes, 41), boxes: systemBoxes, labels: named.map((text, index) => ({ at: top(systemBoxes[index * 2]), text })), core: 0, links: 0, side: 1 },
    {
      ...onBoxes(count, grownBoxes, 53),
      boxes: grownBoxes,
      labels: [{ at: [-1.75, 0.6, 0.3], text: "SAT" }, { at: [1.85, 0.55, -0.4], text: "More exams" }, { at: [0, 1.25, -2.1], text: "Tutors and creators" }],
      core: 0,
      links: 0,
      side: -1,
    },
    { ...onBoxes(count, yoursBoxes, 67), boxes: yoursBoxes, labels: yoursBoxes.map((box, index) => ({ at: top(box), text: labels.modules[index] })), core: 1, links: 1, side: 1 },
  ];
}

function boxGeometry(boxes: Box[], edges: boolean) {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  for (const box of boxes) {
    const solid = new THREE.BoxGeometry(...box.size).translate(...box.at);
    const source = edges ? new THREE.EdgesGeometry(solid) : solid.toNonIndexed();
    const attribute = source.getAttribute("position");
    color.set(box.color);
    for (let index = 0; index < attribute.count; index++) {
      positions.push(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
      colors.push(color.r, color.g, color.b);
    }
    solid.dispose();
    if (source !== solid) source.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

const VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aGlow;
  attribute float aSeed;
  attribute float aFlow;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uScale;
  uniform float uStream;
  uniform float uSide;
  uniform float uLow;
  uniform float uCentre;
  uniform float uGain;
  varying vec3 vColor;
  varying float vGlow;
  void main() {
    vec3 p = position;
    p.x += cos(uTime * 0.5 + aSeed * 31.0) * 0.045;
    p.y += sin(uTime * 0.6 + aSeed * 40.0) * 0.045;
    // Drifting points cross the frame left to right and fade out before they wrap.
    float drift = (fract(uTime * (0.018 + aSeed * 0.03) + aSeed * 7.0) - 0.5) * uStream;
    p.x += drift * aFlow;
    float edge = mix(1.0, smoothstep(uStream * 0.5, uStream * 0.34, abs(drift)), aFlow);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = max(1.0, aSize * uScale / -view.z);
    vColor = aColor;
    // Points fade where the words sit: beside the model on a wide screen, below it
    // on a phone, and across the middle behind the opening headline.
    vec2 ndc = gl_Position.xy / gl_Position.w;
    float beside = mix(1.0, 0.08 + 0.92 * smoothstep(-0.3, 0.2, ndc.x * sign(uSide)), abs(uSide) * (1.0 - uLow));
    float below = mix(1.0, 0.08 + 0.92 * smoothstep(-0.4, 0.05, ndc.y), uLow * (1.0 - uCentre));
    float middle = mix(1.0, 0.1 + 0.9 * smoothstep(0.8, 1.2, max(abs(ndc.x) / 0.6, abs(ndc.y) / 0.44)), uCentre);
    vGlow = aGlow * edge * smoothstep(34.0, 12.0, -view.z) * beside * below * middle * uGain;
  }
`;
const FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    gl_FragColor = vec4(vColor, smoothstep(0.5, 0.1, d) * vGlow);
  }
`;

// Links from the centre out to each module, lit by a pulse that travels along them.
const LINK_VERTEX = /* glsl */ `
  attribute float aAlong;
  varying float vAlong;
  void main() {
    vAlong = aAlong;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const LINK_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying float vAlong;
  void main() {
    float pulse = smoothstep(0.82, 1.0, fract(vAlong * 1.0 - uTime * 0.35));
    gl_FragColor = vec4(1.0, 0.86, 0.2, uOpacity * (0.3 + 0.7 * pulse));
  }
`;

function linkGeometry(boxes: Box[]) {
  const positions: number[] = [];
  const along: number[] = [];
  const steps = 28;
  for (const box of boxes) {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(box.at[0] * 0.5, box.at[1] + 0.9, box.at[2] * 0.5), new THREE.Vector3(...box.at));
    const path = curve.getPoints(steps);
    for (let index = 0; index < steps; index++) {
      positions.push(...path[index].toArray(), ...path[index + 1].toArray());
      along.push(index / steps, (index + 1) / steps);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aAlong", new THREE.Float32BufferAttribute(along, 1));
  return geometry;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const projected = new THREE.Vector3();

type FieldProps = { labels: StageLabels; story: RefObject<HTMLElement | null>; layer: RefObject<HTMLDivElement | null>; still: boolean };

function Field({ labels, story, layer, still }: FieldProps) {
  const { camera, size, invalidate, viewport, gl, scene } = useThree();
  const count = size.width < 700 ? 1500 : 2800;
  const layouts = useMemo(() => buildLayouts(count, labels), [count, labels]);
  const group = useRef<THREE.Group>(null);
  const core = useRef<THREE.Group>(null);
  const field = useRef<THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const slabs = useRef<(THREE.Group | null)[]>([]);
  const links = useRef<THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const dust = useRef<THREE.Points>(null);
  const composer = useRef<EffectComposer | null>(null);
  const goal = useRef(0);
  const shown = useRef(-1);
  const pointer = useRef({ x: 0, y: 0 });

  const points = useMemo(() => {
    const next = random(5);
    const palette = [PAPER, PAPER, PAPER, PAPER, PAPER, PAPER, PAPER, BLUE, YELLOW, RED].map((hex) => new THREE.Color(hex));
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      palette[Math.floor(next() * palette.length)].toArray(colors, index * 3);
      sizes[index] = 0.035 + next() * 0.05;
      seeds[index] = next();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(layouts[0].positions.slice(), 3));
    geometry.setAttribute("aGlow", new THREE.BufferAttribute(layouts[0].glow.slice(), 1));
    geometry.setAttribute("aFlow", new THREE.BufferAttribute(layouts[0].flow.slice(), 1));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uStream: { value: STREAM }, uSide: { value: 0 }, uLow: { value: 0 }, uCentre: { value: 1 }, uGain: { value: 0.78 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const object = new THREE.Points(geometry, material);
    object.frustumCulled = false;
    return { object, geometry, material };
  }, [count, layouts]);

  const frames = useMemo(() => layouts.map((layout) => {
    if (!layout.boxes.length) return null;
    const lines = new THREE.LineSegments(boxGeometry(layout.boxes, true), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
    const faces = new THREE.Mesh(boxGeometry(layout.boxes, false), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    return { lines, faces };
  }), [layouts]);

  const extras = useMemo(() => {
    const next = random(91);
    const far = new Float32Array(420 * 3);
    for (let index = 0; index < 420; index++) {
      const radius = 15 + next() * 12;
      const theta = next() * Math.PI * 2;
      const phi = Math.acos(2 * next() - 1);
      far.set([radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi) * 0.7, radius * Math.sin(phi) * Math.sin(theta) - 6], index * 3);
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute("position", new THREE.BufferAttribute(far, 3));
    const dustMaterial = new THREE.PointsMaterial({ color: "#8f8f8c", size: 0.07, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false });
    const linkMaterial = new THREE.ShaderMaterial({ vertexShader: LINK_VERTEX, fragmentShader: LINK_FRAGMENT, uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    return { dustGeometry, dustMaterial, linkGeometry: linkGeometry(layouts[layouts.length - 1].boxes), linkMaterial };
  }, [layouts]);

  useEffect(() => () => {
    extras.dustGeometry.dispose();
    extras.dustMaterial.dispose();
    extras.linkGeometry.dispose();
    extras.linkMaterial.dispose();
  }, [extras]);

  // Bloom gives the points and the lit edges their glow.
  useEffect(() => {
    const chain = new EffectComposer(gl);
    chain.addPass(new RenderPass(scene, camera));
    chain.addPass(new UnrealBloomPass(new THREE.Vector2(size.width, size.height), 0.22, 0.55, 0.42));
    chain.addPass(new OutputPass());
    chain.setPixelRatio(viewport.dpr);
    chain.setSize(size.width, size.height);
    composer.current = chain;
    invalidate();
    return () => { composer.current = null; chain.dispose(); };
  }, [gl, scene, camera, size.width, size.height, viewport.dpr, invalidate]);

  useEffect(() => () => {
    points.geometry.dispose();
    points.material.dispose();
    for (const frame of frames) {
      if (!frame) continue;
      frame.lines.geometry.dispose();
      frame.faces.geometry.dispose();
      (frame.lines.material as THREE.Material).dispose();
      (frame.faces.material as THREE.Material).dispose();
    }
  }, [points, frames]);

  useEffect(() => {
    const read = () => {
      // Progress is the chapter whose middle is at the middle of the screen, so a
      // chapter that runs taller than the screen still lines up with its layout.
      const chapters = story.current?.querySelectorAll<HTMLElement>("[data-chapter]");
      if (!chapters?.length) return;
      const middle = window.innerHeight / 2;
      const centers = Array.from(chapters, (chapter) => { const rect = chapter.getBoundingClientRect(); return rect.top + rect.height / 2; });
      let index = 0;
      while (index < centers.length - 2 && centers[index + 1] <= middle) index++;
      const span = centers[index + 1] - centers[index] || 1;
      goal.current = Math.min(layouts.length - 1, Math.max(0, index + (middle - centers[index]) / span));
      invalidate();
    };
    const move = (event: PointerEvent) => { pointer.current = { x: event.clientX / window.innerWidth - 0.5, y: event.clientY / window.innerHeight - 0.5 }; };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      window.removeEventListener("pointermove", move);
    };
  }, [story, layouts.length, invalidate]);

  useFrame((state, delta) => {
    const cloud = field.current;
    if (!cloud) return;
    const first = shown.current < 0;
    const previous = first ? goal.current : shown.current;
    const progress = still || first ? goal.current : previous + (goal.current - previous) * (1 - Math.exp(-Math.min(delta, 0.1) * 7));
    const settled = Math.abs(goal.current - progress) < 0.0005;
    shown.current = settled ? goal.current : progress;
    const p = shown.current;

    const from = Math.min(layouts.length - 2, Math.floor(p));
    const blend = p - from;
    const a = layouts[from];
    const b = layouts[from + 1];
    const position = cloud.geometry.getAttribute("position") as THREE.BufferAttribute;
    const glow = cloud.geometry.getAttribute("aGlow") as THREE.BufferAttribute;
    const flow = cloud.geometry.getAttribute("aFlow") as THREE.BufferAttribute;
    const flowTarget = flow.array as Float32Array;
    const seeds = cloud.geometry.getAttribute("aSeed").array;
    const target = position.array as Float32Array;
    const glowTarget = glow.array as Float32Array;
    for (let index = 0; index < count; index++) {
      // Each point leaves a little after the last, so a change sweeps through the field.
      const t = smooth(clamp01((blend - seeds[index] * 0.3) / 0.7));
      const offset = index * 3;
      target[offset] = a.positions[offset] + (b.positions[offset] - a.positions[offset]) * t;
      target[offset + 1] = a.positions[offset + 1] + (b.positions[offset + 1] - a.positions[offset + 1]) * t;
      target[offset + 2] = a.positions[offset + 2] + (b.positions[offset + 2] - a.positions[offset + 2]) * t;
      glowTarget[index] = a.glow[index] + (b.glow[index] - a.glow[index]) * t;
      flowTarget[index] = a.flow[index] + (b.flow[index] - a.flow[index]) * t;
    }
    position.needsUpdate = true;
    glow.needsUpdate = true;
    flow.needsUpdate = true;

    const aspect = size.width / size.height;
    const wide = aspect > 1.15;
    // The camera eases back while one layout becomes the next, then settles in again.
    const distance = 12.5 * Math.min(2.3, Math.max(1, 1.5 / aspect)) * (1 + 0.13 * Math.sin(Math.PI * blend));
    camera.position.set(pointer.current.x * 0.9, distance * (0.3 - pointer.current.y * 0.05), distance);
    // On a phone the copy sits at the bottom, so the model is framed above centre.
    camera.lookAt(0, wide ? 0 : -distance * 0.16, 0);
    cloud.material.uniforms.uTime.value = still ? 0 : state.clock.elapsedTime;
    cloud.material.uniforms.uScale.value = (size.height * viewport.dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));

    const time = still ? 0 : state.clock.elapsedTime;
    let coreScale = 0;
    let linked = 0;
    let side = 0;
    const weights = layouts.map((layout, index) => {
      const weight = smooth(clamp01(1 - Math.abs(p - index) * 1.7));
      coreScale += layout.core * weight;
      linked += layout.links * weight;
      side += layout.side * clamp01(1 - Math.abs(p - index));
      return weight;
    });
    cloud.material.uniforms.uSide.value = side;
    cloud.material.uniforms.uLow.value = wide ? 0 : 1;
    cloud.material.uniforms.uCentre.value = weights[0];
    if (group.current) {
      group.current.position.x = wide ? side * SIDE_SHIFT : 0;
      group.current.rotation.y = Math.sin(p * 1.1) * 0.28 + pointer.current.x * 0.12 + Math.sin(time * 0.12) * 0.09;
      group.current.updateMatrixWorld();
    }
    core.current?.scale.setScalar(Math.max(0.0001, coreScale * (1 + Math.sin(time * 1.6) * 0.06)));
    if (links.current) {
      links.current.material.uniforms.uTime.value = time;
      links.current.material.uniforms.uOpacity.value = linked * linked;
      links.current.visible = linked > 0.001;
    }
    if (dust.current) dust.current.rotation.y = p * 0.12 + time * 0.006;
    slabs.current.forEach((slab, index) => {
      if (!slab) return;
      const [lines, faces] = slab.children as [THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>, THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>];
      lines.material.opacity = weights[index] * 0.9;
      faces.material.opacity = weights[index] * 0.07;
      slab.visible = weights[index] > 0.001;
      // Slabs rise out of the floor as their layout arrives.
      slab.scale.y = Math.max(0.001, 0.25 + 0.75 * weights[index]);
    });

    camera.updateMatrixWorld();
    const chips = layer.current?.children;
    if (chips && group.current) {
      let chip = 0;
      layouts.forEach((layout, index) => {
        for (const label of layout.labels) {
          const element = chips[chip++] as HTMLElement | undefined;
          if (!element) continue;
          projected.set(...label.at).applyMatrix4(group.current!.matrixWorld).project(camera);
          const x = (projected.x * 0.5 + 0.5) * size.width;
          const y = (-projected.y * 0.5 + 0.5) * size.height;
          element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          element.style.opacity = (weights[index] * weights[index]).toFixed(3);
        }
      });
    }
    if (!settled) state.invalidate();
  });

  // Taking over the render step hands drawing to the bloom chain.
  useFrame(() => {
    if (composer.current) composer.current.render();
    else gl.render(scene, camera);
  }, 1);

  return (
    <>
    <color attach="background" args={[BACKDROP]} />
    <points ref={dust} geometry={extras.dustGeometry} material={extras.dustMaterial} frustumCulled={false} />
    <group ref={group}>
      <primitive ref={field} object={points.object} />
      <lineSegments ref={links} geometry={extras.linkGeometry} material={extras.linkMaterial} frustumCulled={false} />
      {frames.map((frame, index) => frame && (
        <group key={index} ref={(node) => { slabs.current[index] = node; }}>
          <primitive object={frame.lines} />
          <primitive object={frame.faces} />
        </group>
      ))}
      <group ref={core}>
        <mesh>
          <sphereGeometry args={[0.22, 32, 16]} />
          <meshBasicMaterial color={YELLOW} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.6, 32, 16]} />
          <meshBasicMaterial color={YELLOW} transparent opacity={0.1} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      </group>
    </group>
    </>
  );
}

type StageSceneProps = { labels: StageLabels; story: RefObject<HTMLElement | null>; layer: RefObject<HTMLDivElement | null>; active: boolean; still: boolean; onReady: () => void };

export default function StageScene({ labels, story, layer, active, still, onReady }: StageSceneProps) {
  return (
    <Canvas
      frameloop={!active ? "never" : still ? "demand" : "always"}
      dpr={[1, 1.75]}
      camera={{ fov: FOV, near: 0.1, far: 200, position: [0, 3.7, 12.5] }}
      gl={{ antialias: false, alpha: false, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }}
      onCreated={() => requestAnimationFrame(onReady)}
      aria-hidden="true"
    >
      <Field labels={labels} story={story} layer={layer} still={still} />
    </Canvas>
  );
}
