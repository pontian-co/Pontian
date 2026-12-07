"use client";

/* The night the education stories are set in: how light, wet ground, signs and
   the final picture are made. Scenes own what stands in the street. */

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Point } from "@/app/(landing)/industries/[industry]/stage";

// Yellow marks what the creator owns. Nothing else in a scene may use it.
export const OWNED = "#fed603";
const PAGE = new THREE.Color("#080808").convertLinearToSRGB();

export const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Surroundings: a dark sky with a few long, cool panels, so glass and metal have
   something to reflect. */

function nightRoom() {
  const room = new THREE.Scene();
  const shell = new THREE.SphereGeometry(30, 32, 16);
  const heights = shell.getAttribute("position");
  const colors = new Float32Array(heights.count * 3);
  for (let index = 0; index < heights.count; index++) {
    const up = heights.getY(index) / 30;
    const level = up > 0 ? 0.1 + 0.16 * (1 - up) ** 2 : 0.05;
    colors.set([level * 0.93, level * 0.98, level * 1.08], index * 3);
  }
  shell.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  room.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (width: number, height: number, at: Point, level: number, tint: string) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(level), side: THREE.DoubleSide }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(16, 5, [-6, 20, 8], 2.4, "#e4eaf8");
  panel(3, 16, [-22, 8, 6], 2.2, "#eaf0ff");
  panel(2, 14, [20, 7, 12], 1.6, "#fff1dc");
  panel(20, 1.2, [0, 4, 24], 1.1, "#e8eeff");
  return room;
}

export function Night({ level = 1 }: { level?: number }) {
  const gl = useThree((state) => state.gl);
  const environment = useMemo(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const room = nightRoom();
    const { texture } = generator.fromScene(room, 0.02);
    generator.dispose();
    room.traverse((item) => {
      if (item instanceof THREE.Mesh) { item.geometry.dispose(); (item.material as THREE.Material).dispose(); }
    });
    return texture;
  }, [gl]);
  useEffect(() => () => environment.dispose(), [environment]);
  useFrame(({ scene }) => { scene.environmentIntensity = level; }, -3);
  return (
    <>
      <color attach="background" args={["#000000"]} />
      <primitive object={environment} attach="environment" />
    </>
  );
}

/* Ground: stone pavers after rain. Damp patches mirror the scene, which is drawn a
   second time from below the surface, and everything fades out before its edge. */

const GROUND_PARS = /* glsl */ `
varying vec3 vGround;
uniform sampler2D tMirror; uniform mat4 uMirror; uniform float uWet, uWater, uTime; uniform vec4 uReach; uniform vec2 uStone;
float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }
float gFbm(vec2 p) { return gNoise(p) * 0.5 + gNoise(p * 2.03 + 7.1) * 0.25 + gNoise(p * 4.1 + 3.7) * 0.15 + gNoise(p * 8.3) * 0.1; }
float gFade, gDamp, gJoint;
`;

const UP = new THREE.Vector3(0, 1, 0);
const FLIP = new THREE.Matrix4().makeScale(1, -1, 1);
const raise = new THREE.Matrix4();
const HALF = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

class Mirror {
  target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  // Takes a point in the street to its place in the mirrored picture.
  toPicture = new THREE.Matrix4();
  private view = new THREE.PerspectiveCamera();
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private corner = new THREE.Vector4();

  constructor() {
    this.view.matrixAutoUpdate = false;
    this.view.matrixWorldAutoUpdate = false;
  }

  draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, ground: THREE.Object3D, level: number, width: number, height: number) {
    const { target, view, plane, clip, corner } = this;
    target.setSize(Math.max(16, Math.round(width)), Math.max(16, Math.round(height)));
    camera.updateMatrixWorld();
    // The same camera, flipped through the ground.
    view.matrixWorld.copy(raise.makeTranslation(0, level * 2, 0)).multiply(FLIP).multiply(camera.matrixWorld).multiply(FLIP);
    view.matrixWorldInverse.copy(view.matrixWorld).invert();
    view.projectionMatrix.copy(camera.projectionMatrix);
    this.toPicture.copy(HALF).multiply(view.projectionMatrix).multiply(view.matrixWorldInverse);
    // Lean the near plane onto the ground so nothing below it is drawn.
    plane.set(UP, -level - 0.005).applyMatrix4(view.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = view.projectionMatrix.elements;
    corner.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    view.projectionMatrixInverse.copy(view.projectionMatrix).invert();

    const shadows = gl.shadowMap.autoUpdate;
    ground.visible = false;
    gl.shadowMap.autoUpdate = false;
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, view);
    gl.setRenderTarget(null);
    gl.shadowMap.autoUpdate = shadows;
    ground.visible = true;
  }
}

const setTime = (time: { value: number }, to: number) => { time.value = to; };
type Surface = "pavers" | "slabs" | "water";

function stoneMaterial(mirror: Mirror, wet: boolean, reach: THREE.Vector4, surface: Surface, time: { value: number }) {
  const uniforms = { tMirror: { value: mirror.target.texture }, uMirror: { value: mirror.toPicture }, uWet: { value: wet ? 1 : 0 }, uReach: { value: reach }, uWater: { value: surface === "water" ? 1 : 0 }, uTime: time, uStone: { value: surface === "slabs" ? new THREE.Vector2(3, 3) : new THREE.Vector2(1.2, 0.6) } };
  const material = new THREE.MeshStandardMaterial({ color: "#5c5f63", roughness: 0.9, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${GROUND_PARS}`)
      .replace("#include <map_fragment>", /* glsl */ `
        vec2 stone = uStone;
        vec2 grid = vGround.xz / stone;
        grid.x += 0.5 * mod(floor(grid.y), 2.0);
        vec2 id = floor(grid), cell = fract(grid);
        vec2 edge = min(cell, 1.0 - cell) * stone;
        vec2 soft = fwidth(vGround.xz) * 1.2;
        float near = min(edge.x / max(0.011, soft.x), edge.y / max(0.011, soft.y));
        gJoint = (1.0 - smoothstep(0.35, 1.0, near)) * min(1.0, 0.016 / max(soft.x, soft.y));
        float tone = 0.8 + 0.34 * gHash(id) + 0.14 * (gFbm(vGround.xz * 3.1) - 0.5);
        gDamp = smoothstep(0.3, 0.78, gFbm(vGround.xz * 0.3 + 4.0) + 0.1 * (gNoise(vGround.xz * 1.1) - 0.5));
        diffuseColor.rgb *= tone * mix(1.0, 0.52, gDamp) * (1.0 - 0.72 * gJoint);
        float speck = gHash(floor(vGround.xz * 90.0));
        diffuseColor.rgb *= 0.94 + 0.12 * speck;
        vec2 away = (vGround.xz - uReach.xy) / uReach.zw;
        gFade = 1.0 - smoothstep(0.45, 1.0, length(away));
        if (uWater > 0.5) { gDamp = 1.0; gJoint = 0.0; diffuseColor.rgb = vec3(0.006, 0.011, 0.014); }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.94, 0.62, gDamp);")
      .replace("#include <opaque_fragment>", /* glsl */ `
        if (uWet > 0.0) {
          vec4 at = uMirror * vec4(vGround, 1.0);
          vec2 ripple = vec2(gNoise(vGround.xz * 26.0), gNoise(vGround.xz * 26.0 + 31.0)) - 0.5;
          vec2 uv = at.xy / at.w + ripple * mix(0.012, 0.003, gDamp);
          if (uWater > 0.5) {
            vec2 flow = vGround.xz * vec2(0.9, 2.2) + vec2(0.0, uTime * 0.35);
            uv += (vec2(gFbm(flow), gFbm(flow + 19.0)) - 0.5) * vec2(0.03, 0.05);
          }
          float blur = mix(mix(5.0, 2.1, gDamp), 1.2, uWater);
          // Reflections on stone smear towards the viewer.
          vec3 seen = vec3(0.0);
          for (int tap = -2; tap <= 2; tap++) seen += min(textureLod(tMirror, uv + vec2(0.0, float(tap) * mix(0.024, 0.011, gDamp)), blur).rgb, vec3(1.6));
          seen /= 5.0;
          float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          float fresnel = 0.05 + 0.95 * pow(1.0 - facing, 4.0);
          outgoingLight += seen * mix(fresnel, 0.42 + 0.58 * fresnel, uWater) * mix(0.3, 1.25, gDamp) * (1.0 - 0.6 * gJoint);
        }
        outgoingLight *= gFade;
        #include <opaque_fragment>`);
  };
  return material;
}

// `reach` is the lit area: centre x and z, then its half-width and half-depth.
// `mirror` is the size of the reflection against the picture; 0 turns it off. `plate` is
// the ground's own extent where that is not simply what is lit.
type Area = [number, number, number, number];
type GroundProps = { reach: Area; plate?: Area; mirror: number; live?: { current: boolean }; level?: number; surface?: Surface; life?: { current: number } };

export function WetGround({ reach, plate = reach, mirror: scale, live, level = 0, surface = "pavers", life }: GroundProps) {
  const mesh = useRef<THREE.Mesh>(null);
  const [cx, cz, width, depth] = reach;
  const wet = scale > 0;
  const mirror = useMemo(() => new Mirror(), []);
  const time = useMemo(() => ({ value: 0 }), []);
  const framesOn = useRef(0);
  const stone = useMemo(() => stoneMaterial(mirror, wet, new THREE.Vector4(cx, cz, width, depth), surface, time), [mirror, wet, cx, cz, width, depth, surface, time]);
  useEffect(() => () => mirror.target.dispose(), [mirror]);
  useEffect(() => () => stone.dispose(), [stone]);
  useFrame(({ gl, scene, camera, size }) => {
    // Until a set's first frame there are no shadows for the mirrored one to use.
    framesOn.current = live?.current === false ? 0 : framesOn.current + 1;
    if (framesOn.current < 2) return;
    if (life) setTime(time, life.current);
    const share = scale * gl.getPixelRatio();
    if (mesh.current && wet) mirror.draw(gl, scene, camera, mesh.current, level, size.width * share, size.height * share);
  }, 0.5);
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} position={[plate[0], level, plate[1]]} material={stone} receiveShadow>
      <planeGeometry args={[plate[2] * 2, plate[3] * 2]} />
    </mesh>
  );
}

/* Picture: glow around real light sources, tone mapping, then a lift so the
   darkest part of the scene is exactly the page behind it. */

const FINAL = {
  uniforms: { tDiffuse: { value: null }, uPage: { value: PAGE }, uSize: { value: new THREE.Vector2(1, 1) }, uShow: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec3 uPage; uniform vec2 uSize; uniform float uShow;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb * uShow;
      float light = dot(color, vec3(0.299, 0.587, 0.114));
      color += (hash(floor(vUv * uSize)) - 0.5) * 0.018 * smoothstep(0.0, 0.12, light);
      gl_FragColor = vec4(uPage + max(color, 0.0) * (1.0 - uPage), 1.0);
    }`,
};

// `show` fades the whole picture into the page between scenes.
export function Picture({ show, glow = 0.27, samples = 4 }: { show: { current: number }; glow?: number; samples?: number }) {
  const { gl, scene, camera, size, viewport, invalidate } = useThree();
  const chain = useMemo(() => {
    const composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples }));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), glow, 0.42, 1.05);
    const final = new ShaderPass(FINAL);
    const passes = [new RenderPass(scene, camera), bloom, new OutputPass(), final];
    passes.forEach((pass) => composer.addPass(pass));
    const draw = () => { final.uniforms.uShow.value = show.current; composer.render(); };
    return { composer, final, passes, draw };
  }, [gl, scene, camera, glow, samples, show]);
  useEffect(() => {
    chain.composer.setPixelRatio(viewport.dpr);
    chain.composer.setSize(size.width, size.height);
    chain.final.uniforms.uSize.value.set(size.width * viewport.dpr, size.height * viewport.dpr);
    invalidate();
  }, [chain, size.width, size.height, viewport.dpr, invalidate]);
  useEffect(() => () => {
    chain.passes.forEach((pass) => pass.dispose());
    chain.composer.dispose();
  }, [chain]);
  useFrame(() => chain.draw(), 1);
  return null;
}

/* Lettering drawn with the site's own fonts. */

type Draw = (context: CanvasRenderingContext2D, width: number, height: number) => void;

export function drawn(width: number, height: number, draw: Draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function fontFamily(element: HTMLElement) {
  const headline = getComputedStyle(element).getPropertyValue("--font-frontier-headline").trim();
  return headline || getComputedStyle(element).fontFamily;
}

type LettersProps = { text: string; height: number; depth?: number; lit: THREE.Color; side: string; position: Point; rotation?: Point; level?: { current: number } };

// Letters cut from sheet: thin copies stacked into a solid, with a lit front. `level`
// dims them; at 0 they are gone.
export function CutLetters({ text, height, depth = 0.1, lit, side, position, rotation, level }: LettersProps) {
  const gl = useThree((state) => state.gl);
  const parts = useMemo(() => {
    const family = fontFamily(gl.domElement);
    const measure = document.createElement("canvas").getContext("2d");
    const type = `500 200px ${family}`;
    let advance = text.length * 110;
    if (measure) { measure.font = type; advance = measure.measureText(text).width; }
    const width = Math.ceil(advance + 40);
    const texture = drawn(width, 280, (context) => {
      context.font = type;
      context.textBaseline = "alphabetic";
      context.fillStyle = "#fff";
      context.strokeStyle = "#fff";
      context.lineWidth = 7;
      context.lineJoin = "round";
      context.fillText(text, 20, 206);
      context.strokeText(text, 20, 206);
    });
    const front = new THREE.MeshBasicMaterial({ map: texture, color: lit, alphaTest: 0.5, alphaToCoverage: true });
    const edge = new THREE.MeshStandardMaterial({ color: side, alphaMap: texture, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
    // The canvas is 280 px tall for capitals of roughly 140.
    return { front, edge, texture, plane: new THREE.PlaneGeometry((width / 140) * height, (280 / 140) * height), layers: Math.max(3, Math.round(depth / 0.014)) };
  }, [gl, text, height, depth, lit, side]);
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!level || !group.current) return;
    group.current.visible = level.current > 0.01;
    group.current.traverse((node) => { if (node.userData.front) ((node as THREE.Mesh).material as THREE.MeshBasicMaterial).color.copy(lit).multiplyScalar(0.06 + 0.94 * level.current); });
  });
  useEffect(() => () => { parts.front.dispose(); parts.edge.dispose(); parts.texture.dispose(); parts.plane.dispose(); }, [parts]);
  return (
    <group ref={group} position={position} rotation={rotation}>
      {Array.from({ length: parts.layers }, (_, index) => <mesh key={index} geometry={parts.plane} material={parts.edge} position={[0, 0, (index / parts.layers) * depth]} />)}
      <mesh geometry={parts.plane} material={parts.front} position={[0, 0, depth]} userData={{ front: true }} />
    </group>
  );
}
