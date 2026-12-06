"use client";

/* The studio every industry model is shot in: softbox reflections, one key
   light, a seamless floor, contact shading, and the springs that move things.
   Scenes own their geometry and story; light, finish and motion live here. */

import { useFrame, useThree } from "@react-three/fiber";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

export type Point = [number, number, number];

export const STAGE = { wall: "#d9dbda", pool: "#f0f0ed", line: "#b9bcbb" };

/* Easing and springs */

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOut = (t: number) => 1 - (1 - t) ** 4;
// A slight overshoot that settles, for parts that land or click into place.
export const easeSettle = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;
// Progress of one beat inside a longer 0–1 timeline.
export const beat = (progress: number, from: number, to: number) => clamp01((progress - from) / (to - from));

// On demand rendering, the first delta after a pause is the length of the pause.
const frameStep = (delta: number) => Math.min(delta, 1 / 30);

export type Spring = { value: number; velocity: number };

// Advances a spring and reports whether it is still moving. `time` is roughly how
// long it takes to arrive; `bounce` 0 never overshoots.
export function advance(spring: Spring, target: number, delta: number, time = 0.7, bounce = 0) {
  const omega = 6.2 / time;
  const damping = 2 * omega * (1 - bounce);
  const steps = 4;
  const dt = frameStep(delta) / steps;
  for (let index = 0; index < steps; index++) {
    spring.velocity += (omega * omega * (target - spring.value) - damping * spring.velocity) * dt;
    spring.value += spring.velocity * dt;
  }
  if (Math.abs(target - spring.value) < 0.0004 && Math.abs(spring.velocity) < 0.004) {
    spring.value = target;
    spring.velocity = 0;
    return false;
  }
  return true;
}

type MotionOptions = { time?: number; bounce?: number; delay?: number; from?: number };

// A number that springs to its target. Read `.current.value` inside useFrame.
export function useSpring(target: number, instant: boolean, { time = 0.7, bounce = 0, delay = 0, from }: MotionOptions = {}) {
  const spring = useRef<Spring>({ value: from ?? target, velocity: 0 });
  const wait = useRef(0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { wait.current = delay; invalidate(); }, [target, delay, invalidate]);
  useFrame((state, delta) => {
    if (instant) { spring.current.value = target; spring.current.velocity = 0; return; }
    if (spring.current.value === target && spring.current.velocity === 0) return;
    if (wait.current > 0) { wait.current -= frameStep(delta); state.invalidate(); return; }
    if (advance(spring.current, target, delta, time, bounce)) state.invalidate();
  }, -2);
  return spring;
}

// A 0–1 timeline that plays once, the first time the model is properly in view.
export function useEntrance(instant: boolean, seconds = 1.8) {
  const progress = useRef(instant ? 1 : 0);
  const playing = useRef(false);
  const { gl, invalidate } = useThree();
  useEffect(() => {
    if (instant) { progress.current = 1; invalidate(); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      playing.current = true;
      observer.disconnect();
      invalidate();
    }, { threshold: 0.35 });
    observer.observe(gl.domElement);
    return () => observer.disconnect();
  }, [gl, instant, invalidate]);
  useFrame((state, delta) => {
    if (!playing.current || progress.current >= 1) return;
    progress.current = Math.min(1, progress.current + frameStep(delta) / seconds);
    state.invalidate();
  }, -2);
  return progress;
}

// Seconds of running time for machinery. It only advances, and only asks for
// frames, while `running`; speed ramps so nothing starts or stops dead.
export function useRunning(running: boolean, instant: boolean) {
  const clock = useRef({ time: 0, speed: 0 });
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [running, invalidate]);
  useFrame((state, delta) => {
    if (instant) return;
    const dt = frameStep(delta);
    const goal = running ? 1 : 0;
    clock.current.speed += (goal - clock.current.speed) * (1 - Math.exp(-dt * 4));
    if (!running && clock.current.speed < 0.004) { clock.current.speed = 0; return; }
    clock.current.time += dt * clock.current.speed;
    state.invalidate();
  }, -2);
  return clock;
}

/* Camera: moves swing around the subject instead of cutting through it, and
   pick up from wherever an interrupted move had got to. */

export type CameraPose = { position: THREE.Vector3; target: THREE.Vector3 };
export type CameraMove = { springs: Spring[]; current: CameraPose };

const orbitScratch = new THREE.Spherical();
const offsetScratch = new THREE.Vector3();

export function moveCamera(move: { current: CameraMove | null }, goal: CameraPose, instant: boolean, delta: number, time = 1.15) {
  orbitScratch.setFromVector3(offsetScratch.copy(goal.position).sub(goal.target));
  const goals = [goal.target.x, goal.target.y, goal.target.z, Math.log(orbitScratch.radius), orbitScratch.phi, orbitScratch.theta];
  if (!move.current) move.current = { springs: goals.map((value) => ({ value, velocity: 0 })), current: { position: goal.position.clone(), target: goal.target.clone() } };
  const { springs, current } = move.current;
  const turn = goals[5] - springs[5].value;
  goals[5] = springs[5].value + Math.atan2(Math.sin(turn), Math.cos(turn));
  let moving = false;
  springs.forEach((spring, index) => {
    if (instant) { spring.value = goals[index]; spring.velocity = 0; }
    else if (advance(spring, goals[index], delta, time)) moving = true;
  });
  current.target.set(springs[0].value, springs[1].value, springs[2].value);
  orbitScratch.set(Math.exp(springs[3].value), springs[4].value, springs[5].value);
  current.position.setFromSpherical(orbitScratch).add(current.target);
  return { current, moving };
}

/* Materials */

const GRAIN = /* glsl */ `
float grainHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float grainNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grainHash(i), grainHash(i + vec3(1, 0, 0)), f.x), mix(grainHash(i + vec3(0, 1, 0)), grainHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(grainHash(i + vec3(0, 0, 1)), grainHash(i + vec3(1, 0, 1)), f.x), mix(grainHash(i + vec3(0, 1, 1)), grainHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

// Breaks up a flat colour in the object's own space, so it needs no UVs. Stretch
// one axis (a low scale) for wood grain or brushed metal.
export function grain<T extends THREE.MeshStandardMaterial>(material: T, scale: Point, amount: number): T {
  material.userData.grain = { scale, amount };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrainScale = { value: new THREE.Vector3(...scale) };
    shader.uniforms.uGrainAmount = { value: amount };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGrain;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrain = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vGrain; uniform vec3 uGrainScale; uniform float uGrainAmount;${GRAIN}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 grainAt = vGrain * uGrainScale;
        float grainValue = grainNoise(grainAt) * 0.6 + grainNoise(grainAt * 2.7 + 4.1) * 0.4;
        // Detail finer than a pixel fades out instead of shimmering.
        float grainFade = 1.0 - smoothstep(0.4, 1.4, length(fwidth(grainAt)));
        diffuseColor.rgb *= 1.0 + (grainValue - 0.5) * 2.0 * uGrainAmount * grainFade;`);
  };
  material.customProgramCacheKey = () => "grain";
  return material;
}

// Material.clone() drops shader edits, so tinted copies of grained surfaces come through here.
export function cloneSurface<T extends THREE.MeshStandardMaterial>(material: T): T {
  const copy = material.clone() as T;
  const settings = material.userData.grain as { scale: Point; amount: number } | undefined;
  return settings ? grain(copy, settings.scale, settings.amount) : copy;
}

export const matte = (color: string, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });
export const metal = (color: string, roughness = 0.35) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.9 });
export const paint = (color: string, roughness = 0.42) => new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.6, clearcoatRoughness: 0.22 });
export const glass = (color = "#24323b", opacity = 0.5) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, transparent: true, opacity, envMapIntensity: 1.6, depthWrite: false });

/* Light */

// Softboxes over a mid-grey room, with dark gaps between them. Without the gaps
// painted and metal surfaces have nothing to reflect and go flat.
function softboxRoom() {
  const room = new THREE.Scene();
  const shell = new THREE.SphereGeometry(20, 32, 16);
  const heights = shell.getAttribute("position");
  const colors = new Float32Array(heights.count * 3);
  for (let index = 0; index < heights.count; index++) {
    const up = heights.getY(index) / 20;
    const level = up > 0 ? 0.42 + up * 0.5 : 0.42 + -up * 0.28;
    colors.set([level, level * (up > 0 ? 1.01 : 0.985), level * (up > 0 ? 1.04 : 0.95)], index * 3);
  }
  shell.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  room.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const card = (width: number, height: number, at: Point, level: number, tint = "#ffffff") => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(level), side: THREE.DoubleSide }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  card(11, 7, [3, 13, 3], 6.5, "#fff9f0");
  card(3.2, 11, [-13, 5, 4], 5.5, "#eef4ff");
  card(2.2, 10, [12, 5, -7], 7, "#ffffff");
  card(9, 3, [2, 4, 14], 2.2, "#fffaf2");
  card(4, 12, [-9, 4, -10], 0.06);
  card(5, 10, [13, 3, 5], 0.1);
  return room;
}

type StudioProps = {
  // Half-width of the area the key light shadows, in scene units.
  extent: number;
  center?: Point;
  // Direction the key light comes from; it is normalised.
  from?: Point;
  intensity?: number;
  ambient?: number;
  shadows?: boolean;
};

export function Studio({ extent, center = [0, 0, 0], from = [0.62, 1.25, 0.78], intensity = 2.5, ambient = 0.62, shadows = true }: StudioProps) {
  const gl = useThree((state) => state.gl);
  const environment = useMemo(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const room = softboxRoom();
    const texture = generator.fromScene(room, 0.025).texture;
    generator.dispose();
    room.traverse((item) => {
      if (item instanceof THREE.Mesh) { item.geometry.dispose(); (item.material as THREE.Material).dispose(); }
    });
    return texture;
  }, [gl]);
  useEffect(() => () => environment.dispose(), [environment]);
  const [cx, cy, cz] = center;
  const [fx, fy, fz] = from;
  const light = useMemo(() => {
    const key = new THREE.DirectionalLight("#fffaf3", intensity);
    key.target.position.set(cx, cy, cz);
    key.position.set(fx, fy, fz).normalize().multiplyScalar(extent * 2.4).add(key.target.position);
    key.castShadow = shadows;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 3.5;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = (extent / 1024) * 1.6;
    Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: extent * 0.2, far: extent * 5 });
    key.shadow.camera.updateProjectionMatrix();
    key.userData.key = { home: key.position.clone(), spread: extent * 0.17 };
    return key;
  }, [extent, cx, cy, cz, fx, fy, fz, intensity, shadows]);
  useEffect(() => () => light.dispose(), [light]);
  return (
    <>
      <primitive object={environment} attach="environment" />
      <EnvironmentLevel level={ambient} />
      <primitive object={light} />
      <primitive object={light.target} />
    </>
  );
}

function EnvironmentLevel({ level }: { level: number }) {
  useFrame(({ scene }) => { scene.environmentIntensity = level; }, -3);
  return null;
}

/* Floor: a pool of light fading into the wall colour, so there is no horizon,
   with an optional measured grid that fades before it can shimmer. */

const floorVertex = /* glsl */ `
varying vec2 vFloor;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFloor = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const floorFragment = /* glsl */ `
varying vec2 vFloor;
uniform vec2 uCenter; uniform float uRadius; uniform float uCell; uniform float uGrid;
uniform vec3 uWall; uniform vec3 uPool; uniform vec3 uLine;
void main() {
  float reach = length(vFloor - uCenter) / uRadius;
  vec3 color = mix(uPool, uWall, smoothstep(0.1, 1.0, reach));
  vec2 cell = vFloor / uCell;
  vec2 width = fwidth(cell);
  vec2 distance = abs(fract(cell - 0.5) - 0.5) / width;
  float line = 1.0 - min(min(distance.x, distance.y), 1.0);
  float fade = (1.0 - smoothstep(0.25, 0.85, reach)) * (1.0 - smoothstep(0.08, 0.3, max(width.x, width.y)));
  color = mix(color, uLine, line * fade * uGrid);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

type FloorProps = { radius: number; center?: Point; cell?: number; grid?: number; shadow?: number; wall?: string; pool?: string };

export function StageFloor({ radius, center = [0, 0, 0], cell = 1, grid = 0.5, shadow = 0.34, wall = STAGE.wall, pool = STAGE.pool }: FloorProps) {
  const [cx, cy, cz] = center;
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: floorVertex,
    fragmentShader: floorFragment,
    uniforms: {
      uCenter: { value: new THREE.Vector2(cx, cz) }, uRadius: { value: radius }, uCell: { value: cell }, uGrid: { value: grid },
      uWall: { value: new THREE.Color(wall) }, uPool: { value: new THREE.Color(pool) }, uLine: { value: new THREE.Color(STAGE.line) },
    },
    polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
  }), [cx, cz, radius, cell, grid, wall, pool]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <>
      <color attach="background" args={[wall]} />
      {/* It ends where it has faded out. Seen edge-on any further away, contact shading draws a band on it. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, cy, cz]} material={material}>
        <circleGeometry args={[radius * 1.02, 96]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, cy + radius * 0.0002, cz]} receiveShadow>
        <planeGeometry args={[radius * 4, radius * 4]} />
        <shadowMaterial transparent color="#1b222b" opacity={shadow} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  );
}

/* Finish: contact shading on every frame, and once nothing is moving, a short
   run of jittered frames averaged together. That turns the single shadow map
   into a soft area light and smooths every edge, then rendering stops. */

const quadVertex = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const quad = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });

const halton = (index: number, base: number) => {
  let result = 0;
  let fraction = 1 / base;
  for (let i = index; i > 0; i = Math.floor(i / base)) { result += (i % base) * fraction; fraction /= base; }
  return result;
};

export type FinishOptions = {
  // How far contact shading reaches, in scene units.
  reach: number;
  strength?: number;
};
export type FinishView = { camera: THREE.PerspectiveCamera; x: number; y: number; width: number; height: number };

// Everything that can change what a frame looks like, flattened for comparison.
function snapshot(scene: THREE.Scene, views: FinishView[], out: number[]) {
  out.length = 0;
  for (const view of views) out.push(...view.camera.matrixWorld.elements, ...view.camera.projectionMatrix.elements, view.x, view.y, view.width, view.height);
  scene.traverseVisible((object) => {
    const item = object as THREE.Mesh & { isLine?: boolean; isPoints?: boolean; isSprite?: boolean; instanceMatrix?: THREE.BufferAttribute; instanceColor?: THREE.BufferAttribute | null; count?: number };
    if (!item.isMesh && !item.isLine && !item.isPoints && !item.isSprite) return;
    const { elements } = item.matrixWorld;
    for (let index = 0; index < 16; index++) out.push(elements[index]);
    out.push(item.geometry.id, item.geometry.drawRange.count, (item.geometry.getAttribute("position") as THREE.BufferAttribute | undefined)?.version ?? 0);
    if (item.instanceMatrix) out.push(item.instanceMatrix.version, item.instanceColor?.version ?? 0, item.count ?? 0);
    for (const material of Array.isArray(item.material) ? item.material : [item.material]) {
      const surface = material as THREE.MeshStandardMaterial & { id: number };
      // Not material.version: three bumps it on every draw of a two-sided see-through surface.
      out.push(surface.id, surface.opacity, surface.map?.id ?? 0, surface.map?.version ?? 0, surface.emissiveIntensity ?? 0);
      if (surface.color) out.push(surface.color.r, surface.color.g, surface.color.b);
    }
  });
}
// Drawing-buffer flips and spring tails leave differences nobody can see.
const same = (a: number[], b: number[]) => a.length === b.length && a.every((value, index) => value === b[index] || Math.abs(value - b[index]) < 0.00002);

class Finisher {
  private occlusion: GTAOPass;
  private quad = new FullScreenQuad();
  private shade = quad(/* glsl */ `varying vec2 vUv; uniform sampler2D tShade; uniform float uStrength;
    void main() { float open = texture2D(tShade, vUv).r; gl_FragColor = vec4(mix(vec3(1.0), mix(vec3(0.2, 0.21, 0.24), vec3(1.0), open), uStrength), 1.0); }`,
  { tShade: { value: null }, uStrength: { value: 1 } },
  { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  private average = quad(/* glsl */ `varying vec2 vUv; uniform sampler2D tPast; uniform sampler2D tFrame; uniform float uWeight;
    void main() { gl_FragColor = mix(texture2D(tPast, vUv), texture2D(tFrame, vUv), uWeight); }`,
  { tPast: { value: null }, tFrame: { value: null }, uWeight: { value: 1 } });
  private show = quad(/* glsl */ `varying vec2 vUv; uniform sampler2D tFirst; uniform sampler2D tAverage; uniform float uMix;
    void main() { gl_FragColor = mix(texture2D(tFirst, vUv), texture2D(tAverage, vUv), uMix); }`,
  { tFirst: { value: null }, tAverage: { value: null }, uMix: { value: 0 } });
  private targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
  private first = new THREE.FramebufferTexture(1, 1);
  private frame = new THREE.FramebufferTexture(1, 1);
  private size = new THREE.Vector2();
  private turn = { value: 0 };
  private last: number[] = [];
  private next: number[] = [];
  private count = 0;
  private readonly samples: number;
  // Contact shading runs at reduced resolution while things move and full once still.
  private readonly moving: number;
  private detail = 1;

  constructor(private gl: THREE.WebGLRenderer, private scene: THREE.Scene) {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    this.samples = touch ? 16 : 32;
    this.moving = touch ? 0.5 : Math.max(0.7, 1 / gl.getPixelRatio());
    this.occlusion = new GTAOPass(scene, new THREE.PerspectiveCamera(), 1, 1);
    this.occlusion.output = GTAOPass.OUTPUT.Off;
    this.occlusion.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1.4, rings: 2, samples: 16 });
    // Turn the sampling pattern on every refining frame, so its noise averages out too.
    const { gtaoMaterial } = this.occlusion;
    gtaoMaterial.uniforms.uTurn = this.turn;
    gtaoMaterial.fragmentShader = gtaoMaterial.fragmentShader
      .replace("uniform sampler2D tNoise;", "uniform sampler2D tNoise; uniform float uTurn;")
      .replace("vec3 randomVec =", "noiseTexel.w = fract(noiseTexel.w + uTurn * 0.618); vec3 randomVec =")
      .replace("float(DIRECTIONS) * PI;", "float(DIRECTIONS) * PI + uTurn * 0.7549;");
  }

  // Returns true while it wants another frame to keep refining.
  draw(views: FinishView[], { reach, strength = 1 }: FinishOptions) {
    const { gl, scene } = this;
    gl.getDrawingBufferSize(this.size);
    this.resize(this.size.x, this.size.y);
    this.occlusion.updateGtaoMaterial({ radius: reach, distanceExponent: 1.2, thickness: reach * 1.6, scale: 1.15, samples: 12, distanceFallOff: 1 });
    this.shade.uniforms.uStrength.value = strength;

    scene.updateMatrixWorld();
    snapshot(scene, views, this.next);
    const still = same(this.next, this.last);
    [this.last, this.next] = [this.next, this.last];
    if (!still) {
      this.count = 0;
      this.detail = this.moving;
      this.render(views);
      return true;
    }
    if (this.count > this.samples) return false;
    if (this.count === 0) {
      this.render(views);
      gl.copyFramebufferToTexture(this.first);
      this.count = 1;
      return true;
    }

    this.detail = 1;
    const restore = this.jitter(views, this.count);
    this.render(views);
    restore();
    gl.copyFramebufferToTexture(this.frame);
    const [past, target] = this.targets;
    this.average.uniforms.tPast.value = past.texture;
    this.average.uniforms.tFrame.value = this.frame;
    this.average.uniforms.uWeight.value = 1 / this.count;
    this.pass(this.average, target);
    this.targets.reverse();
    this.show.uniforms.tFirst.value = this.first;
    this.show.uniforms.tAverage.value = target.texture;
    // The first few samples are lopsided; ease the average in once it has evened out.
    const settled = clamp01((this.count - 4) / (this.samples * 0.6));
    this.show.uniforms.uMix.value = settled * settled * (3 - 2 * settled);
    this.pass(this.show, null);
    this.count++;
    return this.count <= this.samples;
  }

  dispose() {
    this.occlusion.dispose();
    this.quad.dispose();
    for (const item of [this.shade, this.average, this.show, this.first, this.frame, ...this.targets]) item.dispose();
  }

  private resize(width: number, height: number) {
    if (this.frame.image.width === width && this.frame.image.height === height) return;
    this.first.dispose();
    this.frame.dispose();
    this.first = new THREE.FramebufferTexture(width, height);
    this.frame = new THREE.FramebufferTexture(width, height);
    this.targets.forEach((target) => target.setSize(width, height));
    this.last = [];
  }

  private render(views: FinishView[]) {
    const { gl, scene, occlusion } = this;
    const ratio = gl.getPixelRatio();
    const split = views.length > 1;
    gl.setScissorTest(split);
    for (const view of views) {
      gl.setViewport(view.x, view.y, view.width, view.height);
      gl.setScissor(view.x, view.y, view.width, view.height);
      gl.render(scene, view.camera);

      // See-through parts and overlays would cast contact shading onto what's behind them.
      const hidden: THREE.Object3D[] = [];
      scene.traverseVisible((object) => {
        const material = (object as THREE.Mesh).material as THREE.Material | undefined;
        if (material && !Array.isArray(material) && material.transparent) hidden.push(object);
      });
      const masks = hidden.map((object) => object.layers.mask);
      hidden.forEach((object) => object.layers.disableAll());
      const updating = gl.shadowMap.autoUpdate;
      gl.shadowMap.autoUpdate = false;
      occlusion.camera = view.camera;
      occlusion.setSize(Math.max(1, Math.round(view.width * ratio * this.detail)), Math.max(1, Math.round(view.height * ratio * this.detail)));
      gl.setScissorTest(false);
      occlusion.render(gl, this.targets[0], this.targets[0], 0, false);
      gl.setRenderTarget(null);
      gl.setScissorTest(split);
      gl.shadowMap.autoUpdate = updating;
      hidden.forEach((object, index) => { object.layers.mask = masks[index]; });
      this.shade.uniforms.tShade.value = occlusion.gtaoMap;
      this.pass(this.shade, null);
    }
    gl.setScissorTest(false);
    const size = gl.getSize(new THREE.Vector2());
    gl.setViewport(0, 0, size.x, size.y);
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    const clear = this.gl.autoClear;
    this.gl.autoClear = false;
    this.gl.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.gl);
    this.gl.setRenderTarget(null);
    this.gl.autoClear = clear;
  }

  private jitter(views: FinishView[], index: number) {
    const ratio = this.gl.getPixelRatio();
    this.turn.value = index;
    const lights: THREE.DirectionalLight[] = [];
    this.scene.traverse((object) => { if (object.userData.key) lights.push(object as THREE.DirectionalLight); });
    const radius = Math.sqrt((index - 0.5) / this.samples);
    const angle = index * 2.399963;
    for (const light of lights) {
      const { home, spread } = light.userData.key as { home: THREE.Vector3; spread: number };
      const aim = light.target.position.clone().sub(home).normalize();
      const side = new THREE.Vector3(0, 1, 0).cross(aim).normalize();
      const up = aim.clone().cross(side);
      light.position.copy(home).addScaledVector(side, Math.cos(angle) * radius * spread).addScaledVector(up, Math.sin(angle) * radius * spread);
      light.updateMatrixWorld();
    }
    for (const { camera, width, height } of views) {
      camera.setViewOffset(width, height, (halton(index, 2) - 0.5) / ratio * 1.1, (halton(index, 3) - 0.5) / ratio * 1.1, width, height);
    }
    return () => {
      this.turn.value = 0;
      for (const light of lights) light.position.copy((light.userData.key as { home: THREE.Vector3 }).home);
      for (const { camera } of views) camera.clearViewOffset();
    };
  }
}

// Set on the homepage, where several tiles share a canvas. Only the current one draws,
// and not before its shaders are built: until then its still covers the wait.
export const TileTurn = createContext<{ current: boolean; onDrawn: () => void } | null>(null);

// For scenes that place their own cameras (split views). Call the result from a
// useFrame with priority 1; it replaces gl.render.
export function useFinish({ reach, strength }: FinishOptions) {
  const { gl, scene, invalidate, advance: renderNow } = useThree();
  const finisher = useRef<Finisher | null>(null);
  const turn = useContext(TileTurn);
  const shared = turn !== null;
  const built = useRef(false);
  useEffect(() => { invalidate(); }, [turn, invalidate]);
  useEffect(() => {
    // Models mount a screen before they're seen. Building shaders and drawing one
    // frame then means the entrance doesn't open with a stall.
    let mounted = true;
    const warmUp = () => {
      if (!mounted) return;
      built.current = true;
      if (!shared) renderNow(performance.now());
      // Drawing out of turn uses up any frame something already moving had asked for.
      invalidate();
    };
    gl.compileAsync(scene, new THREE.PerspectiveCamera()).then(warmUp, warmUp);
    return () => { mounted = false; finisher.current?.dispose(); finisher.current = null; };
  }, [gl, scene, renderNow, invalidate, shared]);
  return useCallback((views: FinishView[]) => {
    if (turn && !(turn.current && built.current)) return;
    finisher.current ??= new Finisher(gl, scene);
    if (finisher.current.draw(views, { reach, strength })) invalidate();
    turn?.onDrawn();
  }, [gl, scene, invalidate, turn, reach, strength]);
}

export function Finish(options: FinishOptions) {
  const draw = useFinish(options);
  useFrame(({ camera, size }) => {
    draw([{ camera: camera as THREE.PerspectiveCamera, x: 0, y: 0, width: size.width, height: size.height }]);
  }, 1);
  return null;
}

/* Homepage tiles: one short story per industry, cut from the models on its page.
   Each opens on the frame saved as its still, so the still can stand in for it. */

export type TileProps = { playing: boolean };

// For parts that play an entrance elsewhere and are simply there in a tile.
export const IN_PLACE: RefObject<number> = { current: 1 };

// Seconds into the story. It holds while paused and stops at the end.
export function useStory(playing: boolean, seconds: number) {
  const time = useRef(0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { if (playing) invalidate(); }, [playing, invalidate]);
  useFrame((state, delta) => {
    if (!playing || time.current >= seconds) return;
    time.current = Math.min(seconds, time.current + frameStep(delta));
    state.invalidate();
  }, -3);
  return time;
}

type Shot = { position: Point; target: Point };
type TileCameraProps = { wide: [Shot, Shot]; tall: [Shot, Shot]; story: RefObject<number>; seconds: number };

const shotOffset = ({ position, target }: Shot, out: THREE.Spherical) => out.setFromVector3(offsetScratch.set(position[0] - target[0], position[1] - target[1], position[2] - target[2]));
const openingOrbit = new THREE.Spherical();
const closingOrbit = new THREE.Spherical();

// One slow move from the opening shot to the closing one. The height of the frame
// sets the scale, so a narrower tile crops the sides exactly as its still does.
export function TileCamera({ wide, tall, story, seconds }: TileCameraProps) {
  useFrame(({ camera, size }) => {
    const lens = camera as THREE.PerspectiveCamera;
    const aspect = size.width / size.height;
    const [opening, closing] = aspect < 1 ? tall : wide;
    const t = easeInOut(clamp01(story.current / seconds));
    const mix = THREE.MathUtils.lerp;
    const from = shotOffset(opening, openingOrbit);
    const to = shotOffset(closing, closingOrbit);
    orbitScratch.set(mix(from.radius, to.radius, t), mix(from.phi, to.phi, t), mix(from.theta, to.theta, t));
    const aim = opening.target.map((value, axis) => mix(value, closing.target[axis], t));
    lens.position.setFromSpherical(orbitScratch);
    lens.position.set(lens.position.x + aim[0], lens.position.y + aim[1], lens.position.z + aim[2]);
    lens.lookAt(aim[0], aim[1], aim[2]);
    Object.assign(lens, { aspect, near: orbitScratch.radius * 0.08, far: orbitScratch.radius * 14 });
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
  }, -1);
  return null;
}
