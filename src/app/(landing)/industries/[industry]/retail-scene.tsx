"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import styles from "./retail.module.css";
import { PRODUCTS, TASTING_SLOT, location, type LocationId, type ProductId } from "./retail-data";
import {
  BAG, BAG_HEIGHT, BAY, BREWER_AT, BREWER_BOX, BREWER_BOXES, BRIEFING_BAGS, CARTON, COLORS, FOCUS_PRODUCT, HARBOR_GAPS, INCOMING_CARTON, LabelLayer,
  PRICE_TAGS, REORDER_CARTON, STEP_FORWARD, STOCK_BAGS, STOCK_BAY_X, TASTING_AT, TASTING_CUPS, TRANSFER_MOVES, placeLabels, stockSlot,
  type BriefingFocus, type ShelfLabel, type Vec3,
} from "./retail-shelf";
import {
  Finish, IN_PLACE, STAGE, StageFloor, Studio, TileCamera, advance, beat, clamp01, easeInOut, easeOut, glass, grain, matte, moveCamera, paint,
  useEntrance, useSpring, useStory, type CameraMove, type CameraPose, type Spring, type TileProps,
} from "./stage";

export type ShelfSceneProps = {
  active: boolean;
  reducedMotion: boolean;
  labels: ShelfLabel[];
  label: string;
  onReady: () => void;
} & (
  | { kind: "briefing"; focus: BriefingFocus; onPick: (focus: BriefingFocus) => void }
  | { kind: "stock"; moved: boolean; replay: number; reorder: boolean; onProgress: (lifted: number, landed: number) => void }
);

type BagProduct = "house" | "reserve";
type Progress = RefObject<number>;

const SELECT = new THREE.Color("#fbd01a");
const PROPOSED = new THREE.Color("#1f83f2");
const LEVEL_GAP = BAY.levels[1] - BAY.levels[0];

/* Each store has its own wall, boarding and floor, all muted so the state colours stay the brightest thing. */

type StoreTone = { boards: string; wall: string; floor: string };
const STORES: Record<LocationId, StoreTone> = {
  harbor: { boards: "#93a5ad", wall: "#6f858f", floor: "#b9a488" },
  market: { boards: "#c9a48a", wall: "#a9745a", floor: "#cfc6b8" },
  riverside: { boards: "#a3ae93", wall: "#748269", floor: "#a9aaa5" },
};

/* Shelf lighting: a warm strip under every shelf. Twelve real lights would be slow
   and spotty, so each surface works out its own share from the strip above it. */

const STRIP_LIGHT = /* glsl */ `
{
  // A shelf belongs to the strip above it, not the one fixed to its underside.
  float shelfIndex = clamp(floor((vShelf.y - ${(BAY.levels[0] - BAY.shelf - 0.004).toFixed(3)}) / ${LEVEL_GAP.toFixed(3)}), 0.0, 3.0);
  float stripY = ${BAY.levels[0].toFixed(3)} + ${LEVEL_GAP.toFixed(3)} * (shelfIndex + 1.0) - 0.038;
  vec3 toStrip = vec3(0.0, stripY - vShelf.y, 0.235 - vShelf.z);
  float stripReach = length(toStrip);
  float facing = max(0.0, dot(inverseTransformDirection(normal, viewMatrix), toStrip / stripReach) * 0.8 + 0.2);
  float inside = 1.0 - smoothstep(0.22, 0.32, vShelf.z);
  reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * vec3(1.0, 0.86, 0.69) * facing * inside * uGlow[int(shelfIndex)] / (stripReach + 0.05);
}`;

type Glow = { value: THREE.Vector4 };

function shelfLit<T extends THREE.MeshStandardMaterial>(material: T, glow: Glow): T {
  const inner = material.onBeforeCompile;
  const key = `shelf-${Boolean(material.userData.grain)}`;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    shader.uniforms.uGlow = glow;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vShelf;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 shelfAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          shelfAt = instanceMatrix * shelfAt;
        #endif
        vShelf = (modelMatrix * shelfAt).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vShelf; uniform vec4 uGlow;")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>${STRIP_LIGHT}`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/* Materials for one canvas. They live outside React so frames can change them. */

const WARM = new THREE.Color("#ffdcab");
type StoreSurfaces = Record<keyof StoreTone, THREE.MeshStandardMaterial>;

class Look {
  private glow: Glow = { value: new THREE.Vector4() };
  private prints = new Map<THREE.Texture, THREE.MeshStandardMaterial>();
  private stores = new Map<LocationId, StoreSurfaces>();

  steel = paint(COLORS.steel, 0.55);
  oak = this.lit(grain(new THREE.MeshPhysicalMaterial({ color: COLORS.oak, roughness: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.5 }), [1.5, 60, 20], 0.15));
  // White, because each bag carries its own colour.
  bags: Record<BagProduct, THREE.MeshStandardMaterial> = {
    house: this.lit(grain(new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.5 }), [40, 40, 40], 0.025)),
    reserve: this.lit(new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.44, metalness: 0.2, clearcoat: 0.25, clearcoatRoughness: 0.45 })),
  };
  ceramic = this.lit(new THREE.MeshPhysicalMaterial({ color: COLORS.ceramic, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.15, side: THREE.DoubleSide }));
  cups = this.lit(this.ceramic.clone());
  walnut = this.lit(grain(new THREE.MeshPhysicalMaterial({ color: "#8a5a35", roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 }), [4, 90, 60], 0.16));
  coffee = new THREE.MeshPhysicalMaterial({ color: "#2a1810", roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 });
  filter = this.lit(matte("#efe6d6", 0.9));
  grounds = matte("#3b2519", 0.95);
  glass = glass("#7d9098", 0.46);
  box = this.lit(grain(matte(COLORS.card, 0.82), [30, 30, 30], 0.05));
  paper = this.lit(matte("#fbfaf6", 0.75));
  cap = matte("#2f3335", 0.75);
  slab = grain(matte("#c2c3bf", 0.92), [5, 5, 5], 0.05);
  orderedCard = grain(matte("#4b92dd", 0.85), [60, 4, 60], 0.07);
  orderedTape = matte("#a8cdf2", 0.35);
  ghost = new THREE.MeshPhysicalMaterial({ color: "#f5f6f5", roughness: 0.5, transparent: true, opacity: 0.62 });
  strips = BAY.levels.map(() => new THREE.MeshBasicMaterial({ color: "#000000", toneMapped: false }));

  private lit<T extends THREE.MeshStandardMaterial>(material: T) { return shelfLit(material, this.glow); }

  store(id: LocationId) {
    let surfaces = this.stores.get(id);
    if (!surfaces) {
      const tone = STORES[id];
      surfaces = {
        boards: this.lit(grain(matte(tone.boards, 0.72), [26, 1.6, 26], 0.05)),
        wall: grain(matte(tone.wall, 0.92), [2.4, 2.4, 2.4], 0.05),
        floor: id === "harbor" ? grain(matte(tone.floor, 0.6), [2, 8, 50], 0.12) : grain(matte(tone.floor, 0.55), [16, 16, 16], 0.06),
      };
      this.stores.set(id, surfaces);
    }
    return surfaces;
  }

  print(texture: THREE.Texture) {
    let material = this.prints.get(texture);
    if (!material) {
      material = this.lit(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.68, polygonOffset: true, polygonOffsetFactor: -2 }));
      this.prints.set(texture, material);
    }
    return material;
  }

  light(level: number, amount: number) {
    this.glow.value.setComponent(level, amount * 0.62);
    // The strip changes with its light, which is also how Finish knows to redraw.
    this.strips[level].color.copy(WARM).multiplyScalar(0.25 + amount * 0.9);
  }

  tint(surface: "ceramic" | "cups", amount: number) {
    this[surface].color.set(COLORS.ceramic).lerp(SELECT, amount);
  }

  dispose() {
    const surfaces = [
      this.steel, this.oak, this.bags.house, this.bags.reserve, this.ceramic, this.cups, this.walnut, this.coffee, this.filter, this.grounds, this.glass, this.box,
      this.paper, this.cap, this.slab, this.orderedCard, this.orderedTape, this.ghost, ...this.strips, ...this.prints.values(),
      ...[...this.stores.values()].flatMap((store) => Object.values(store)),
    ];
    surfaces.forEach((surface) => surface.dispose());
  }
}

function useLook() {
  const [look] = useState(() => new Look());
  useEffect(() => () => look.dispose(), [look]);
  return look;
}

/* Geometry */

type Range = [number, number];

function rbox(x: Range, y: Range, z: Range, radius = 0.004) {
  const size = [x, y, z].map(([from, to]) => to - from);
  return new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(radius, ...size.map((side) => side / 2.2)))
    .translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
}

function merge(parts: THREE.BufferGeometry[]) {
  const prepared = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  prepared.forEach((part) => { if (!part.attributes.uv) part.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(part.attributes.position.count * 2), 2)); });
  return mergeGeometries(prepared) ?? new THREE.BufferGeometry();
}

const lathe = (points: [number, number][], segments = 48) => new THREE.LatheGeometry(points.map(([radius, y]) => new THREE.Vector2(radius, y)), segments);
const steps = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, index) => from + ((to - from) * index) / count);

/* The bag is lofted from cross-sections: a square base, fuller in the middle, side
   gussets that pinch in as it narrows, and a crimped top folded over the front. */

type Section = { halfWidth: number; halfDepth: number; gusset: number; bulge: number };
const CORNER_STEPS = 3;
const FRONT_STEPS = 8;
const SIDE_STEPS = 4;

function bagSection(y: number, offset = 0): Section {
  const up = clamp01(y / BAG.body);
  const taper = clamp01((y - BAG.body) / (BAG.fold - 0.016));
  const foot = y < 0.004 ? 0.003 : 0;
  return {
    halfWidth: BAG.width / 2 - foot - 0.0016 * (1 - up) + offset,
    halfDepth: THREE.MathUtils.lerp(BAG.depth / 2 - foot, 0.005, taper ** 1.25) + offset,
    gusset: 0.011 * up ** 5 * (1 - taper) + 0.013 * Math.sin(Math.PI * taper),
    bulge: 0.0052 * Math.sin(Math.PI * Math.min(1, up * 0.92 + 0.04)) * (1 - taper),
  };
}

// Points run from the middle of the left side, across the front, round the back.
function outline({ halfWidth, halfDepth, gusset, bulge }: Section) {
  const radius = Math.min(0.009, halfDepth * 0.95);
  const w = halfWidth - radius;
  const d = halfDepth - radius;
  const points: [number, number][] = [];
  const side = (sign: number, v: number) => points.push([sign * (halfWidth - gusset * (1 - Math.abs(v))), v * d]);
  const corner = (x: number, z: number, from: number) => {
    for (let step = 0; step <= CORNER_STEPS; step++) {
      const angle = from - (step / CORNER_STEPS) * (Math.PI / 2);
      points.push([x + Math.cos(angle) * radius, z + Math.sin(angle) * radius]);
    }
  };
  const face = (sign: number) => {
    for (let step = 1; step < FRONT_STEPS; step++) {
      const u = (step / FRONT_STEPS) * 2 - 1;
      points.push([sign * u * w, sign * (halfDepth + bulge * (1 - u * u))]);
    }
  };
  for (let step = 0; step < SIDE_STEPS; step++) side(-1, step / SIDE_STEPS);
  corner(-w, d, Math.PI);
  face(1);
  corner(w, d, Math.PI / 2);
  for (let step = SIDE_STEPS - 1; step > -SIDE_STEPS; step--) side(1, step / SIDE_STEPS);
  corner(w, -d, 0);
  face(-1);
  corner(-w, -d, -Math.PI / 2);
  for (let step = SIDE_STEPS - 1; step > 0; step--) side(-1, -step / SIDE_STEPS);
  return points;
}

function loft(rings: { y: number; points: [number, number][] }[], closed: boolean) {
  const count = rings[0].points.length;
  const positions = rings.flatMap((ring) => ring.points.flatMap(([x, z]) => [x, ring.y, z]));
  const lengths = [0];
  for (let index = 1; index < count; index++) {
    const [a, b] = [rings[0].points[index - 1], rings[0].points[index]];
    lengths.push(lengths[index - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const low = rings[0].y;
  const height = rings[rings.length - 1].y - low;
  const uvs = rings.flatMap((ring) => lengths.flatMap((length) => [length / lengths[count - 1], (ring.y - low) / height]));
  const indices: number[] = [];
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let index = 0; index < (closed ? count : count - 1); index++) {
      const a = ring * count + index;
      const b = ring * count + ((index + 1) % count);
      indices.push(a, b, b + count, a, b + count, a + count);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function bagBody() {
  const top = BAG.body + BAG.fold - 0.016;
  const heights = [0, 0.004, ...steps(0.02, BAG.body, 9), ...steps(BAG.body, top, 6).slice(1)];
  const shell = toCreasedNormals(loft(heights.map((y) => ({ y, points: outline(bagSection(y)) })), true), 0.55);
  const fold = new THREE.BoxGeometry(BAG.width - 0.001, 0.028, 0.015, 56, 2, 1);
  const at = fold.getAttribute("position");
  // Crimps run up and down the sealed strip.
  for (let index = 0; index < at.count; index++) if (at.getZ(index) > 0) at.setZ(index, at.getZ(index) + Math.abs(Math.sin(at.getX(index) * 420)) * 0.0012);
  const seal = toCreasedNormals(fold, 0.9).rotateX(-0.26).translate(0, BAG_HEIGHT - 0.014, 0.0085);
  const front = BAG.depth / 2 + 0.0012;
  const valve = [
    new THREE.CylinderGeometry(0.0078, 0.0082, 0.0024, 24).rotateX(Math.PI / 2).translate(0, 0.17, front),
    new THREE.TorusGeometry(0.0046, 0.0009, 8, 20).translate(0, 0.17, front + 0.0013),
  ];
  return merge([shell, seal, ...valve]);
}

const LABEL_Y: Range = [0.042, 0.148];
// The paper stops partway round each side, as a hand-applied label does.
function bagLabelWrap() {
  const from = 2;
  const middle = SIDE_STEPS * 2 + (CORNER_STEPS + 1) * 2 + FRONT_STEPS - 2;
  return loft(steps(...LABEL_Y, 8).map((y) => ({ y, points: outline(bagSection(y, 0.0007)).slice(from, middle - from + 1) })), false);
}

function backBoards(half: number, back: number) {
  const count = 13;
  const width = (half * 2) / count;
  return merge(Array.from({ length: count }, (_, index) => rbox([-half + index * width, -half + (index + 1) * width], [BAY.plinth, BAY.header[0] + 0.01], [back, back + 0.014], 0.004)));
}

function fixtureParts() {
  const half = BAY.width / 2;
  const d = BAY.depth / 2;
  const post = 0.026;
  const inner: Range = [-half + post, half - post];
  const ends: Range[] = [[-half, -half + post], [half - post, half]];
  return {
    frame: merge([
      ...ends.flatMap((x) => [rbox(x, [0, BAY.header[0]], [d - post, d]), rbox(x, [0, BAY.header[0]], [-d, -d + post])]),
      ...ends.flatMap((x) => BAY.levels.map((level) => rbox([x[0] + 0.006, x[1] - 0.006], [level - BAY.shelf + 0.002, level - 0.006], [-d + post - 0.002, d - post + 0.002], 0.002))),
      rbox([-half + 0.004, half - 0.004], [0.004, BAY.plinth], [-d + 0.01, d - 0.034]),
      rbox([-half, half], [BAY.header[0], BAY.header[1]], [-d, d + 0.006], 0.006),
    ]),
    boards: backBoards(half - post, -d + 0.002),
    shelves: merge([
      ...BAY.levels.map((level) => rbox(inner, [level - BAY.shelf, level], [-d + 0.016, d + 0.004], 0.0045)),
      rbox([-half - 0.012, half + 0.012], [BAY.header[1], BAY.header[1] + 0.026], [-d - 0.004, d + 0.02], 0.005),
    ]),
    rails: merge(BAY.levels.flatMap((level) => [
      rbox(inner, [level - BAY.shelf - 0.034, level - BAY.shelf + 0.001], [d - 0.012, d - 0.006], 0.002),
      rbox(inner, [level - BAY.shelf - 0.037, level - BAY.shelf - 0.033], [d - 0.012, d + 0.003], 0.0015),
    ])),
    strips: [...BAY.levels.slice(1).map((level) => level - BAY.shelf), BAY.header[0]].map((y) => rbox([inner[0] + 0.02, inner[1] - 0.02], [y - 0.008, y], [d - 0.036, d - 0.016], 0.002)),
    ticket: rbox([-0.038, 0.038], [-0.017, 0.017], [-0.0015, 0.0015], 0.001),
  };
}

// A cone dripper with a paper filter, standing on a glass server with a wooden collar.
function brewerParts() {
  const rest = 0.112;
  const base = lathe([[0.02, 0.012], [0.022, 0.006], [0.046, 0.006], [0.05, 0.003], [0.049, 0], [0.018, 0], [0.018, 0.012]]);
  const cone = lathe([[0.021, 0.008], [0.026, 0.018], [0.062, 0.078], [0.0655, 0.081], [0.067, 0.079], [0.0665, 0.076], [0.031, 0.015], [0.024, 0.006]]);
  const handle = new THREE.TorusGeometry(0.021, 0.0052, 12, 28, Math.PI * 1.1).scale(1, 1.1, 1.3).rotateZ(-Math.PI * 0.62).translate(0.056, 0.044, 0);
  const filter = lathe([[0.03, 0.03], [0.063, 0.084], [0.0655, 0.093], [0.0645, 0.093], [0.06, 0.082], [0.028, 0.03]], 40);
  return {
    ceramic: merge([base, cone, handle]).translate(0, rest, 0),
    filter: filter.translate(0, rest, 0),
    grounds: new THREE.CircleGeometry(0.052, 40).rotateX(-Math.PI / 2).translate(0, rest + 0.066, 0),
    glass: merge([
      lathe([[0, 0.002], [0.048, 0.002], [0.055, 0.01], [0.056, 0.022], [0.05, 0.052], [0.036, 0.084], [0.034, 0.096], [0.04, 0.111]]),
      new THREE.TorusGeometry(0.025, 0.004, 12, 28, Math.PI * 1.15).scale(1, 1.25, 1).rotateZ(-Math.PI * 0.56).translate(0.048, 0.052, 0),
    ]),
    coffee: lathe([[0, 0.004], [0.046, 0.004], [0.053, 0.012], [0.0535, 0.022], [0.0475, 0.054], [0, 0.054]]),
    collar: lathe([[0.0365, 0.08], [0.041, 0.081], [0.0395, 0.099], [0.036, 0.1]]),
  };
}

const BOARD_TOP = 0.02;

function tastingParts() {
  const cup = lathe([[0, 0.002], [0.0135, 0.002], [0.0145, 0], [0.0165, 0.001], [0.0215, 0.02], [0.0235, 0.04], [0.0228, 0.042], [0.0215, 0.041], [0.0195, 0.02], [0.015, 0.006], [0, 0.005]], 36);
  const [w, d, r] = [0.176, 0.046, 0.016];
  const shape = new THREE.Shape()
    .moveTo(-w + r, -d).lineTo(w - r, -d).absarc(w - r, -d + r, r, -Math.PI / 2, 0, false)
    .lineTo(w, d - r).absarc(w - r, d - r, r, 0, Math.PI / 2, false)
    .lineTo(-w + r, d).absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false)
    .lineTo(-w, -d + r).absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false);
  const board = new THREE.ExtrudeGeometry(shape, { depth: BOARD_TOP - 0.005, bevelEnabled: true, bevelSize: 0.0025, bevelThickness: 0.0025, bevelSegments: 3, curveSegments: 10 });
  return {
    board: board.rotateX(-Math.PI / 2).translate(0, 0.0025, 0),
    cups: merge(TASTING_CUPS.map((x) => cup.clone().translate(x, BOARD_TOP, 0))),
    coffee: merge(TASTING_CUPS.map((x) => new THREE.CircleGeometry(0.0212, 28).rotateX(-Math.PI / 2).translate(x, BOARD_TOP + 0.033, 0))),
    holder: rbox([-0.05, 0.05], [0, 0.014], [-0.011, 0.011], 0.003),
    sign: rbox([-0.072, 0.072], [0.006, 0.104], [-0.0012, 0.0012], 0.001),
  };
}

const SLAB = { half: 0.9, z: [-0.34, 0.92] as Range, depth: 0.05, wall: 1.8 };

// Planks at the harbor, square tiles at the market, a poured floor at Riverside.
function storeFloor(id: LocationId) {
  const x: Range = [-SLAB.half + 0.012, SLAB.half - 0.012];
  const z: Range = [SLAB.z[0] + 0.06, SLAB.z[1] - 0.012];
  const y: Range = [-0.012, 0];
  if (id === "riverside") return rbox(x, y, z, 0.002);
  const [columns, rows] = id === "harbor" ? [1, 12] : [9, 6];
  const width = (x[1] - x[0]) / columns;
  const depth = (z[1] - z[0]) / rows;
  return merge(Array.from({ length: columns * rows }, (_, index) => {
    const left = x[0] + (index % columns) * width;
    const back = z[0] + Math.floor(index / columns) * depth;
    return rbox([left, left + width], y, [back, back + depth], 0.003);
  }));
}

function cartonParts() {
  const [w, h, d] = CARTON.size;
  const bar = 0.0035;
  const around = (value: number): Range => [value - bar / 2, value + bar / 2];
  const sides = [-1, 1];
  return {
    body: merge([
      rbox([-w / 2, w / 2], [0, h - 0.004], [-d / 2, d / 2], 0.005),
      rbox([-w / 2 + 0.001, w / 2 - 0.001], [h - 0.005, h - 0.001], [-d / 2 + 0.001, -0.0012], 0.0015),
      rbox([-w / 2 + 0.001, w / 2 - 0.001], [h - 0.005, h - 0.001], [0.0012, d / 2 - 0.001], 0.0015),
    ]),
    tape: merge([
      rbox([-w / 2 - 0.0006, w / 2 + 0.0006], [h - 0.002, h - 0.0002], [-0.026, 0.026], 0.0006),
      ...sides.map((side) => rbox([side * (w / 2) - 0.0008, side * (w / 2) + 0.0008], [h - 0.075, h - 0.0005], [-0.026, 0.026], 0.0006)),
    ]),
    edges: merge([
      ...sides.flatMap((a) => sides.map((b) => rbox(around((a * w) / 2), [0, h], around((b * d) / 2), 0.0005))),
      ...[0, h].flatMap((y) => sides.flatMap((side) => [
        rbox([-w / 2, w / 2], around(y), around((side * d) / 2), 0.0005),
        rbox(around((side * w) / 2), around(y), [-d / 2, d / 2], 0.0005),
      ])),
    ]),
  };
}

// Flat dashes along a path, so a line keeps its weight at any pixel ratio.
const DASH_PARTS = 3;
function dashes(points: THREE.Vector3[], normal: THREE.Vector3, width: number, dash: number, gap: number) {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let index = 1; index < points.length; index++) path.add(new THREE.LineCurve3(points[index - 1], points[index]));
  const total = path.getLength();
  const count = Math.max(1, Math.round((total + gap) / (dash + gap)));
  const unit = (total + gap) / count;
  const share = dash / (dash + gap);
  const positions: number[] = [];
  const pair = (at: number) => {
    const t = clamp01(at / total);
    const point = path.getPointAt(t);
    const across = path.getTangentAt(Math.min(t, 0.9999)).cross(normal).setLength(width / 2);
    return [point.clone().add(across), point.clone().sub(across)];
  };
  for (let index = 0; index < count; index++) {
    for (let part = 0; part < DASH_PARTS; part++) {
      const [a, b] = pair((index + (share * part) / DASH_PARTS) * unit);
      const [c, d] = pair((index + (share * (part + 1)) / DASH_PARTS) * unit);
      for (const corner of [a, b, d, a, d, c]) positions.push(...corner.toArray());
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

// Four sides in order. Each side is dashed on its own so every corner is a solid one.
function dashedBox(corners: THREE.Vector3[], normal: THREE.Vector3, width: number, dash: number, gap: number) {
  return merge(corners.map((corner, index) => {
    const next = corners[(index + 1) % corners.length];
    const overrun = next.clone().sub(corner).setLength(width / 2);
    return dashes([corner.clone().sub(overrun), next.clone().add(overrun)], normal, width, dash, gap);
  }));
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

function buildKit() {
  const w = CARTON.size[0] / 2 + 0.05;
  const d = CARTON.size[2] / 2 + 0.05;
  const half = BAG.width / 2 - 0.004;
  const tall = BAG_HEIGHT - 0.004;
  return {
    bag: bagBody(),
    bagLabel: bagLabelWrap(),
    fixture: fixtureParts(),
    brewer: brewerParts(),
    tasting: tastingParts(),
    box: rbox([-BREWER_BOX.width / 2, BREWER_BOX.width / 2], [0, BREWER_BOX.height], [-0.075, 0.075], 0.003),
    slab: rbox([-SLAB.half, SLAB.half], [-SLAB.depth, -0.004], SLAB.z, 0.006),
    wall: rbox([-SLAB.half, SLAB.half], [-0.006, SLAB.wall], [SLAB.z[0], SLAB.z[0] + 0.06], 0.002),
    wallCap: rbox([-SLAB.half, SLAB.half], [SLAB.wall, SLAB.wall + 0.012], [SLAB.z[0], SLAB.z[0] + 0.06], 0.001),
    floors: { harbor: storeFloor("harbor"), market: storeFloor("market"), riverside: storeFloor("riverside") },
    carton: cartonParts(),
    spot: dashedBox([[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => new THREE.Vector3(x, 0, z)), UP, 0.009, 0.045, 0.03),
    gap: dashedBox([[-half, 0.004], [half, 0.004], [half, tall], [-half, tall]].map(([x, y]) => new THREE.Vector3(x, y, 0)), FORWARD, 0.005, 0.018, 0.0125),
    gapFill: new THREE.PlaneGeometry(half * 2, tall - 0.004).translate(0, BAG_HEIGHT / 2, -0.001),
  };
}
type Kit = ReturnType<typeof buildKit>;
let kit: Kit | null = null;
const getKit = () => (kit ??= buildKit());

// In the default two passes, three.js marks the material as changed on every frame and the model never rests.
const flat = (color: string, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, depthWrite: false });
const INK_LINE = flat(COLORS.ink);
const INK_EDGE = new THREE.MeshBasicMaterial({ color: COLORS.ink, toneMapped: false });
const OK_LINE = flat(COLORS.ok);
const GAP_LINE = flat(COLORS.blocked);
const GAP_FILL = flat(COLORS.blocked, 0.1);

/* Printed surfaces, set in the site's type. */

let family = "";
function fontFamily() {
  if (!family) {
    const root = document.querySelector(".pontian-root");
    family = root ? getComputedStyle(root).fontFamily : "system-ui, sans-serif";
  }
  return family;
}

const textures = new Map<string, THREE.CanvasTexture>();
function printed(key: string, width: number, height: number, draw: (context: CanvasRenderingContext2D, font: string) => void) {
  let texture = textures.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context) draw(context, fontFamily());
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    textures.set(key, texture);
  }
  return texture;
}

// The outline adds weight that small type loses when it is scaled down.
function heavyText(context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, font: string) {
  context.font = `800 ${size}px ${font}`;
  context.strokeStyle = context.fillStyle;
  context.lineWidth = size * 0.045;
  context.lineJoin = "round";
  context.strokeText(text, x, y);
  context.fillText(text, x, y);
}

// Sets a word exactly as wide as its column, the way packaging does.
function fillLine(context: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, font: string) {
  context.font = `800 100px ${font}`;
  heavyText(context, text, x, y, (100 * width) / context.measureText(text).width, font);
}

// Few words, set large: a bag is about fifty pixels wide.
const LABEL_PRINT = {
  house: { paper: COLORS.houseLabel, ink: "#fbf3e4", accent: "#f0c98d", name: "HOUSE", roast: "Medium" },
  reserve: { paper: COLORS.reserveLabel, ink: "#211d1a", accent: "#b4693a", name: "RESERVE", roast: "Medium-dark" },
};

function bagLabel(product: BagProduct) {
  return printed(`bag-${product}`, 1024, 700, (context, font) => {
    const print = LABEL_PRINT[product];
    const [left, right] = product === "house" ? [232, 792] : [200, 824];
    context.fillStyle = print.paper;
    context.fillRect(0, 0, 1024, 700);
    context.fillStyle = print.accent;
    context.fillRect(0, 0, 1024, 50);
    context.fillStyle = print.ink;
    fillLine(context, print.name, left, 256, right - left, font);
    fillLine(context, "BLEND", left, 256 + (product === "house" ? 190 : 170), (right - left) * (product === "house" ? 1 : 0.74), font);
    context.fillRect(left, 500, right - left, 10);
    heavyText(context, print.roast, left, 606, 84, font);
  });
}

function priceTicket(product: ProductId) {
  return printed(`price-${product}`, 320, 144, (context, font) => {
    context.fillStyle = "#fffdf8";
    context.fillRect(0, 0, 320, 144);
    context.fillStyle = COLORS.ink;
    context.textAlign = "center";
    context.textBaseline = "middle";
    heavyText(context, `$${PRODUCTS[product].price}`, 160, 80, 122, font);
  });
}

function boxPrint() {
  return printed("box", 512, 600, (context, font) => {
    context.fillStyle = "#f1eadc";
    context.fillRect(0, 0, 512, 600);
    context.strokeStyle = context.fillStyle = "#2a2622";
    context.lineWidth = 13;
    context.lineJoin = context.lineCap = "round";
    context.beginPath();
    context.moveTo(130, 110); context.lineTo(366, 110); context.lineTo(290, 246); context.lineTo(206, 246); context.closePath();
    context.moveTo(176, 272); context.lineTo(320, 272);
    context.moveTo(360, 134); context.bezierCurveTo(440, 120, 432, 214, 322, 204);
    context.moveTo(206, 296); context.bezierCurveTo(150, 330, 140, 420, 172, 428); context.lineTo(324, 428); context.bezierCurveTo(356, 420, 346, 330, 290, 296);
    context.stroke();
    context.textAlign = "center";
    context.font = `800 62px ${font}`;
    context.fillText("Pour-over", 256, 528);
  });
}

function tastingCard() {
  return printed("tasting", 640, 392, (context, font) => {
    context.fillStyle = "#fffdf8";
    context.fillRect(0, 0, 640, 392);
    context.fillStyle = COLORS.ink;
    context.font = `800 128px ${font}`;
    context.fillText("Tasting", 44, 148);
    context.font = `600 76px ${font}`;
    context.fillText(TASTING_SLOT.when.replace("Saturday", "Sat"), 44, 254);
    context.font = `500 68px ${font}`;
    context.fillText("Five coffees", 44, 340);
  });
}

function storeSign(id: LocationId) {
  return printed(`sign-${id}`, 2048, 214, (context, font) => {
    context.fillStyle = "#f6eddc";
    context.font = `700 112px ${font}`;
    context.textBaseline = "middle";
    context.fillText(location(id).name, 66, 112);
  });
}

function cartonPrint() {
  return printed("carton", 720, 400, (context, font) => {
    context.fillStyle = "#fffdf8";
    context.fillRect(0, 0, 720, 400);
    context.fillStyle = COLORS.ink;
    context.font = `800 92px ${font}`;
    context.fillText(PRODUCTS.reserve.short, 40, 130);
    context.font = `600 76px ${font}`;
    context.fillText(`${CARTON.bags} × 250 g`, 40, 240);
    for (let index = 0, x = 40; x < 640; index++) {
      const bar = 5 + ((index * 7) % 4) * 4;
      context.fillRect(x, 286, bar, 76);
      x += bar + 6 + ((index * 5) % 3) * 4;
    }
  });
}

// These cameras sit low enough to see the far edge of the floor, so it curves up into the wall.
// Drawn from the top down so it faces inwards: contact shading only sees front faces.
const COVE = lathe([[12, 12], ...steps(Math.PI / 2, 0, 48).map((angle): [number, number] => [9 + Math.sin(angle) * 3, (1 - Math.cos(angle)) * 3])], 128);
const COVE_WALL = new THREE.MeshBasicMaterial({ color: STAGE.wall, toneMapped: false });

/* Fixtures */

function Printed({ look, texture, size, position }: { look: Look; texture: THREE.Texture; size: [number, number]; position: Vec3 }) {
  return (
    <mesh position={position} material={look.print(texture)} receiveShadow>
      <planeGeometry args={size} />
    </mesh>
  );
}

type Ticket = { product: ProductId; x: number; level: number };

const ticketAt = ({ x, level }: Ticket, lift = 0): Vec3 => [x, level - BAY.shelf - 0.0165, BAY.depth / 2 - 0.0015 + lift];

// One mesh for the holders and one per price, rather than two for every ticket.
function ticketParts(tickets: Ticket[]) {
  const products = [...new Set(tickets.map((ticket) => ticket.product))];
  return {
    holders: merge(tickets.map((ticket) => getKit().fixture.ticket.clone().translate(...ticketAt(ticket)))),
    prices: products.map((product) => ({
      product,
      geometry: merge(tickets.filter((ticket) => ticket.product === product).map((ticket) => new THREE.PlaneGeometry(0.0733, 0.033).translate(...ticketAt(ticket, 0.0017)))),
    })),
  };
}

function Fixture({ look, store, tickets }: { look: Look; store: LocationId; tickets: Ticket[] }) {
  const { fixture } = getKit();
  const { holders, prices } = useMemo(() => ticketParts(tickets), [tickets]);
  return (
    <group>
      <mesh geometry={fixture.frame} material={look.steel} castShadow receiveShadow />
      <mesh geometry={fixture.boards} material={look.store(store).boards} castShadow receiveShadow />
      <mesh geometry={fixture.shelves} material={look.oak} castShadow receiveShadow />
      <mesh geometry={fixture.rails} material={look.steel} castShadow receiveShadow />
      {fixture.strips.map((geometry, level) => <mesh key={level} geometry={geometry} material={look.strips[level]} />)}
      <mesh position={[0, (BAY.header[0] + BAY.header[1]) / 2, BAY.depth / 2 + 0.0075]}>
        <planeGeometry args={[BAY.width, 0.14]} />
        <meshStandardMaterial map={storeSign(store)} transparent roughness={0.6} />
      </mesh>
      <mesh geometry={holders} material={look.paper} castShadow />
      {prices.map(({ product, geometry }) => <mesh key={product} geometry={geometry} material={look.print(priceTicket(product))} receiveShadow />)}
    </group>
  );
}

/* Bags: every bag of a product is one instanced mesh, posed each frame. */

type Pose = { position: THREE.Vector3; pitch: number; bank: number; tint: number; shown: boolean };
const newPose = (): Pose => ({ position: new THREE.Vector3(), pitch: 0, bank: 0, tint: 0, shown: true });

// The same small differences every time, so a shelf looks stocked by hand.
const wobble = (index: number, salt: number) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
};

const poseScratch = newPose();
const matrixScratch = new THREE.Matrix4();
const turnScratch = new THREE.Quaternion();
const eulerScratch = new THREE.Euler();
const scaleScratch = new THREE.Vector3();
const colorScratch = new THREE.Color();
const BAG_COLOR: Record<BagProduct, THREE.Color> = { house: new THREE.Color(COLORS.house), reserve: new THREE.Color(COLORS.reserve) };

// Only writes what changed: Finish stops drawing when nothing has.
function writeBag(mesh: THREE.InstancedMesh, index: number, pose: Pose, base: THREE.Color, marked: THREE.Color) {
  const size = pose.shown ? 1 : 0;
  eulerScratch.set(pose.pitch, wobble(index, 1) * 0.055, pose.bank);
  scaleScratch.set(size, size * (1 + wobble(index, 2) * 0.012), size * (1 + wobble(index, 3) * 0.05));
  matrixScratch.compose(pose.position, turnScratch.setFromEuler(eulerScratch), scaleScratch);
  colorScratch.copy(base).lerp(marked, pose.tint);
  const { array } = mesh.instanceMatrix;
  if (matrixScratch.elements.some((value, offset) => Math.abs(value - array[index * 16 + offset]) > 1e-6)) {
    mesh.setMatrixAt(index, matrixScratch);
    mesh.instanceMatrix.needsUpdate = true;
  }
  if (!mesh.instanceColor) return;
  const colors = mesh.instanceColor.array;
  if (Math.abs(colors[index * 3] - colorScratch.r) + Math.abs(colors[index * 3 + 2] - colorScratch.b) > 1e-5) {
    mesh.setColorAt(index, colorScratch);
    mesh.instanceColor.needsUpdate = true;
  }
}

type Picker = (event: ThreeEvent<MouseEvent>) => void;

function Bags({ look, product, count, marked, pose, onPick }: { look: Look; product: BagProduct; count: number; marked: THREE.Color; pose: (index: number, out: Pose) => void; onPick?: Picker }) {
  const k = getKit();
  const bodies = useRef<THREE.InstancedMesh>(null);
  const labels = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!bodies.current || !labels.current) return;
    labels.current.instanceMatrix = bodies.current.instanceMatrix;
    for (let index = 0; index < count; index++) bodies.current.setColorAt(index, BAG_COLOR[product]);
    // Bags travel, so clicks and culling can't rely on where they started.
    const everywhere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 8);
    bodies.current.boundingSphere = everywhere;
    labels.current.boundingSphere = everywhere;
  }, [count, product]);
  useFrame(() => {
    if (!bodies.current) return;
    for (let index = 0; index < count; index++) {
      Object.assign(poseScratch, { pitch: 0, bank: 0, tint: 0, shown: true });
      pose(index, poseScratch);
      writeBag(bodies.current, index, poseScratch, BAG_COLOR[product], marked);
    }
  });
  return (
    <group onClick={onPick} onPointerOver={onPick && hover} onPointerOut={onPick && unhover}>
      <instancedMesh ref={bodies} args={[k.bag, look.bags[product], count]} castShadow receiveShadow />
      <instancedMesh ref={labels} args={[k.bagLabel, look.print(bagLabel(product)), count]} receiveShadow />
    </group>
  );
}

function hover(event: ThreeEvent<PointerEvent>) {
  event.stopPropagation();
  const target = event.nativeEvent.target;
  if (target instanceof HTMLElement) target.style.cursor = "pointer";
}
function unhover(event: ThreeEvent<PointerEvent>) {
  const target = event.nativeEvent.target;
  if (target instanceof HTMLElement) target.style.cursor = "";
}

/* Arrival: stock comes down in front of the fixture and slides home on its shelf. */

const DROP_FROM = 2.7;
const DROP = 0.32;

function dropIn([x, y, z]: Vec3, t: number, out: Pose) {
  out.shown = t > 0;
  const fall = 1 - easeOut(clamp01(t / 0.72));
  const slide = 1 - easeInOut(beat(t, 0.3, 0.9));
  out.position.set(x, y + (DROP_FROM - y) * fall + 0.02 * slide, z + 0.36 * slide);
  // It rocks back once as it stops.
  const stop = beat(t, 0.8, 1);
  out.pitch = -0.1 * Math.sin(Math.PI * beat(t, 0.35, 0.85)) + 0.05 * Math.sin(Math.PI * stop) * (1 - stop);
}

// A chosen product is picked up a touch while it moves, and set down where it stops.
function stepForward(spring: Spring, position: THREE.Vector3) {
  position.z += spring.value * STEP_FORWARD;
  position.y += Math.min(0.014, Math.abs(spring.velocity) * 0.004);
}

function Arriving({ at, start, entrance, forward, children, onPick }: { at: Vec3; start: number; entrance: Progress; forward?: RefObject<Spring>; children: ReactNode; onPick?: Picker }) {
  const group = useRef<THREE.Group>(null);
  const pose = useRef(newPose());
  useFrame(() => {
    if (!group.current) return;
    dropIn(at, beat(entrance.current, start, start + DROP), pose.current);
    group.current.visible = pose.current.shown;
    group.current.position.copy(pose.current.position);
    group.current.rotation.x = pose.current.pitch;
    if (forward) stepForward(forward.current, group.current.position);
  });
  return <group ref={group} onClick={onPick} onPointerOver={onPick && hover} onPointerOut={onPick && unhover}>{children}</group>;
}

/* Camera: a framed viewpoint fitted to the subject, with a clamped drag. */

type Framing = { target: Vec3; halfWidth: number; halfHeight: number; azimuth: number; elevation: number; fillX: number; fillY: number; narrowFillX?: number };
type Orbit = { azimuth: number; elevation: number };

class SceneStore {
  offset: Orbit = { azimuth: 0, elevation: 0 };
  dragged = false;
  // How far each labelled product has stepped out, so its chip goes with it.
  forward: Record<string, number> = {};
  // Chips whose subject hasn't arrived yet.
  absent: Record<string, boolean> = {};
  invalidate: () => void = () => undefined;
  setOffset(offset: Orbit) { this.offset = offset; this.invalidate(); }
  setForward(id: string, steps: number) { this.forward[id] = steps * STEP_FORWARD; }
  setAbsent(id: string, absent: boolean) { this.absent[id] = absent; }
  setDragged(value: boolean) { this.dragged = value; }
  setInvalidate(invalidate: () => void) { this.invalidate = invalidate; }
}

const FOV = 24;

// Chips wait until the stock has arrived.
function showLabels(layer: HTMLDivElement | null, entrance: number) {
  if (layer) layer.dataset.shown = String(entrance > 0.94);
}

function fit({ target: at, halfWidth, halfHeight, azimuth, elevation, fillX, fillY, narrowFillX = fillX }: Framing, aspect: number): CameraPose {
  const vertical = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
  const distance = Math.max(halfWidth / ((aspect < 1 ? narrowFillX : fillX) * vertical * aspect), halfHeight / (fillY * vertical)) + BAY.depth;
  const target = new THREE.Vector3(...at);
  const offset = new THREE.Vector3().setFromSphericalCoords(distance, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth));
  return { position: target.clone().add(offset), target };
}

const orbitScratch = new THREE.Spherical();
const pointScratch = new THREE.Vector3();

type SceneCommon = { store: SceneStore; instant: boolean; labels: ShelfLabel[]; layer: RefObject<HTMLDivElement | null> };
// The camera holds `opening` while stock arrives, then goes to `framing`.
type RigProps = SceneCommon & { opening: Framing; framing: Framing; entrance: Progress };

function Rig({ opening, framing, store, instant, entrance, labels, layer }: RigProps) {
  const { camera, size, invalidate } = useThree();
  const move = useRef<CameraMove | null>(null);
  const turn = useRef<Orbit>({ azimuth: 0, elevation: 0 });
  const aspect = size.width / size.height;
  const first = useMemo(() => fit(opening, aspect), [opening, aspect]);
  const goal = useMemo(() => fit(framing, aspect), [framing, aspect]);
  useEffect(() => { invalidate(); }, [labels, goal, invalidate]);
  useFrame((state, delta) => {
    const { current, moving } = moveCamera(move, entrance.current > 0.8 ? goal : first, instant, delta, 1.35);
    const k = instant ? 1 : 1 - Math.exp(-Math.min(delta, 1 / 30) * 9);
    turn.current.azimuth += (store.offset.azimuth - turn.current.azimuth) * k;
    turn.current.elevation += (store.offset.elevation - turn.current.elevation) * k;
    const arriving = 1 - easeInOut(entrance.current);
    orbitScratch.setFromVector3(pointScratch.copy(current.position).sub(current.target));
    orbitScratch.theta += THREE.MathUtils.degToRad(turn.current.azimuth - arriving * 9);
    orbitScratch.phi = THREE.MathUtils.clamp(orbitScratch.phi - THREE.MathUtils.degToRad(turn.current.elevation), 0.6, 1.54);
    orbitScratch.radius *= 1 + arriving * 0.06;
    camera.position.copy(current.target).add(pointScratch.setFromSpherical(orbitScratch));
    camera.lookAt(current.target);
    camera.updateMatrixWorld();
    showLabels(layer.current, entrance.current);
    placeLabels(layer.current, labels, ([x, y, z], id) => {
      pointScratch.set(x, y, z + (store.forward[id] ?? 0)).project(camera);
      return { x: (pointScratch.x * 0.5 + 0.5) * size.width, y: (-pointScratch.y * 0.5 + 0.5) * size.height, visible: pointScratch.z < 1 && !store.absent[id] };
    });
    const turning = Math.abs(store.offset.azimuth - turn.current.azimuth) > 0.02 || Math.abs(store.offset.elevation - turn.current.elevation) > 0.02;
    if (moving || turning) state.invalidate();
  });
  return null;
}

// Strips come on from the top shelf down. With a focus, that shelf is brighter than the rest.
function ShelfLights({ look, focus, instant, entrance }: { look: Look; focus?: number; instant: boolean; entrance: Progress }) {
  const level = (index: number) => (focus === undefined ? 1.1 : focus === index ? 2 : 0.8);
  const first = useSpring(level(0), instant, { time: 0.8 });
  const second = useSpring(level(1), instant, { time: 0.8 });
  const third = useSpring(level(2), instant, { time: 0.8 });
  const fourth = useSpring(level(3), instant, { time: 0.8 });
  useFrame(() => {
    [first, second, third, fourth].forEach((spring, index) => {
      const start = (3 - index) * 0.07;
      look.light(index, spring.current.value * easeInOut(beat(entrance.current, start, start + 0.16)));
    });
  });
  return null;
}

/* Maya's briefing: the Harbor Street coffee bay. The suggested product steps
   forward, its shelf brightens, and the camera leans in. */

const BRIEFING: Framing = { target: [0, 0.82, 0], halfWidth: 0.86, halfHeight: 0.95, azimuth: -27, elevation: 15, fillX: 0.74, fillY: 0.9, narrowFillX: 0.98 };
const CLOSER: Framing = { ...BRIEFING, halfWidth: 0.78, halfHeight: 0.86 };
const BRIEFING_FOCUS: Record<ProductId, Framing> = {
  house: { ...CLOSER, target: [0.04, 0.82, 0], azimuth: -24 },
  reserve: { ...CLOSER, target: [0.02, 0.72, 0], azimuth: -31, elevation: 12 },
  tasting: { ...CLOSER, target: [0.06, 0.85, 0], azimuth: -20, elevation: 19 },
  brewer: { ...CLOSER, target: [-0.04, 0.83, 0], azimuth: -32, elevation: 16 },
};
const BRIEFING_TICKETS = PRICE_TAGS.map((tag) => ({ product: tag.product, x: tag.at[0], level: tag.at[1] }));
const PRODUCT_LEVEL: Record<ProductId, number> = { reserve: 1, house: 2, brewer: 3, tasting: 3 };
const BAGS_OF = {
  house: BRIEFING_BAGS.filter((bag) => bag.product === "house"),
  reserve: BRIEFING_BAGS.filter((bag) => bag.product === "reserve"),
};
const ARRIVED = 0.86;

type Waiting = Spring & { wait: number };

function advanceRow(row: Waiting[], goal: number, delta: number) {
  let moving = false;
  for (const spring of row) {
    if (spring.value === goal && spring.velocity === 0) continue;
    if (spring.wait > 0) spring.wait -= Math.min(delta, 1 / 30);
    else if (!advance(spring, goal, delta, 0.6, 0.16)) continue;
    moving = true;
  }
  return moving;
}

// Bags move one after another, out from the middle of the shelf.
function useRow(product: BagProduct, lit: boolean, instant: boolean, entrance: Progress) {
  const bags = BAGS_OF[product];
  const row = useRef<Waiting[]>(bags.map(() => ({ value: 0, velocity: 0, wait: 0 })));
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    row.current.forEach((spring, index) => { spring.wait = Math.abs(bags[index].at[0]) * (lit ? 0.42 : 0.2); });
    invalidate();
  }, [lit, bags, invalidate]);
  useFrame((state, delta) => {
    const goal = lit && entrance.current > ARRIVED ? 1 : 0;
    if (instant) row.current.forEach((spring) => Object.assign(spring, { value: goal, velocity: 0 }));
    else if (advanceRow(row.current, goal, delta)) state.invalidate();
  }, -1);
  return row;
}

type BagRowProps = { look: Look; product: BagProduct; lit: boolean; instant: boolean; entrance: Progress; start: number; onPick: Picker; store: SceneStore };

function BagRow({ look, product, lit, instant, entrance, start, onPick, store }: BagRowProps) {
  const bags = BAGS_OF[product];
  const row = useRow(product, lit, instant, entrance);
  useFrame(() => store.setForward(product, row.current[0].value), -1);
  const pose = (index: number, out: Pose) => {
    const from = start + (bags.length - 1 - index) * 0.011;
    const spring = row.current[index];
    dropIn(bags[index].at, beat(entrance.current, from, from + DROP), out);
    stepForward(spring, out.position);
    out.pitch += THREE.MathUtils.clamp(spring.velocity * -0.012, -0.05, 0.05);
    out.tint = clamp01(spring.value);
  };
  return <Bags look={look} product={product} count={bags.length} marked={SELECT} onPick={onPick} pose={pose} />;
}

function Brewer({ look, lit }: { look: Look; lit: RefObject<Spring> }) {
  const { brewer } = getKit();
  useFrame(() => look.tint("ceramic", clamp01(lit.current.value)));
  return (
    <group rotation={[0, 0.5, 0]} scale={1.16}>
      <mesh geometry={brewer.ceramic} material={look.ceramic} castShadow receiveShadow />
      <mesh geometry={brewer.filter} material={look.filter} castShadow receiveShadow />
      <mesh geometry={brewer.grounds} material={look.grounds} />
      <mesh geometry={brewer.coffee} material={look.coffee} castShadow />
      <mesh geometry={brewer.collar} material={look.walnut} castShadow />
      <mesh geometry={brewer.glass} material={look.glass} />
    </group>
  );
}

function TastingSet({ look, lit }: { look: Look; lit: RefObject<Spring> }) {
  const { tasting } = getKit();
  useFrame(() => look.tint("cups", clamp01(lit.current.value)));
  return (
    <group scale={1.22}>
      <mesh geometry={tasting.board} material={look.walnut} castShadow receiveShadow />
      <mesh geometry={tasting.cups} material={look.cups} castShadow receiveShadow />
      <mesh geometry={tasting.coffee} material={look.coffee} />
      <group position={[-0.262, 0, -0.03]} rotation={[0, -0.16, 0]}>
        <mesh geometry={tasting.holder} material={look.walnut} castShadow receiveShadow />
        <mesh geometry={tasting.sign} material={look.paper} castShadow />
        <Printed look={look} texture={tastingCard()} size={[0.142, 0.087]} position={[0, 0.0595, 0.0014]} />
      </group>
    </group>
  );
}

function BrewerBox({ look, turn }: { look: Look; turn: number }) {
  return (
    <group rotation={[0, turn, 0]}>
      <mesh geometry={getKit().box} material={look.box} castShadow receiveShadow />
      <Printed look={look} texture={boxPrint()} size={[0.128, 0.15]} position={[0, BREWER_BOX.height / 2, 0.0755]} />
    </group>
  );
}

function BriefingScene({ focus, onPick, ...common }: { focus: BriefingFocus; onPick: (focus: BriefingFocus) => void } & SceneCommon) {
  const { store, instant } = common;
  const look = useLook();
  const lit = FOCUS_PRODUCT[focus];
  const entrance = useEntrance(instant, 2.4);
  const brewer = useSpring(lit === "brewer" ? 1 : 0, instant, { time: 0.65, bounce: 0.12 });
  const tasting = useSpring(lit === "tasting" ? 1 : 0, instant, { time: 0.65, bounce: 0.12 });
  const picks = useMemo(() => {
    const pick = (next: BriefingFocus) => (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); if (!store.dragged) onPick(next); };
    return { house: pick("house"), reserve: pick("reserve"), tasting: pick("tasting"), owned: pick("owned") };
  }, [onPick, store]);
  useFrame(() => {
    store.setForward("owned", brewer.current.value);
    store.setForward("tasting", tasting.current.value);
  }, -1);
  const row = { look, instant, entrance, store };
  return (
    <>
      <Studio extent={1.9} center={[0, 0.7, 0]} from={[0.5, 1.05, 1.05]} intensity={2.1} ambient={0.55} />
      <StageFloor radius={4.6} cell={0.4} grid={0.4} />
      <mesh geometry={COVE} material={COVE_WALL} />
      <ShelfLights look={look} focus={PRODUCT_LEVEL[lit]} instant={instant} entrance={entrance} />
      <Fixture look={look} store="harbor" tickets={BRIEFING_TICKETS} />
      {BREWER_BOXES.map((at, index) => (
        <Arriving key={at[0]} at={at} start={0.04 + index * 0.03} entrance={entrance}><BrewerBox look={look} turn={wobble(index, 5) * 0.07} /></Arriving>
      ))}
      <BagRow {...row} product="reserve" lit={lit === "reserve"} start={0.2} onPick={picks.reserve} />
      <BagRow {...row} product="house" lit={lit === "house"} start={0.28} onPick={picks.house} />
      <Arriving at={BREWER_AT} start={0.54} entrance={entrance} forward={brewer} onPick={picks.owned}><Brewer look={look} lit={brewer} /></Arriving>
      <Arriving at={TASTING_AT} start={0.6} entrance={entrance} forward={tasting} onPick={picks.tasting}><TastingSet look={look} lit={tasting} /></Arriving>
      <Rig {...common} opening={BRIEFING} framing={BRIEFING_FOCUS[lit]} entrance={entrance} />
      <Finish reach={0.1} />
    </>
  );
}

/* Stock: Reserve Blend at three stores. The transfer moves the same twelve bags; none appear or vanish. */

const STOCK: Framing = { target: [0, 0.96, 0.1], halfWidth: 2.88, halfHeight: 1, azimuth: -6, elevation: 10, fillX: 0.96, fillY: 0.7 };
const STOCK_TICKETS = BAY.levels.flatMap((level) => [-0.38, 0.38].map((x) => ({ product: "reserve" as ProductId, x, level })));
const STORE_IDS = Object.keys(STOCK_BAY_X) as LocationId[];
const STAGGER = 0.15;
const FLIGHT = 1.5;
const TIMELINE = (TRANSFER_MOVES.length - 1) * STAGGER + FLIGHT;
const MOVES = new Map(TRANSFER_MOVES.map((move) => [move.key, move]));
const STOCK_SLOTS = STOCK_BAGS.map((bag) => stockSlot(bag.store, bag.index));
const ROUTE_Z = 0.5;

// The dashed route over the gap between the stores. Every bag joins it, then leaves it for its own slot.
const ROUTE = new THREE.QuadraticBezierCurve3(
  new THREE.Vector3(STOCK_BAY_X.market - 0.5, BAY.height + 0.14, ROUTE_Z),
  new THREE.Vector3((STOCK_BAY_X.market + STOCK_BAY_X.harbor) / 2, BAY.height + 0.86, ROUTE_Z),
  new THREE.Vector3(STOCK_BAY_X.harbor + 0.58, BAY.height + 0.14, ROUTE_Z),
);
const ROUTE_DASHES = dashes(ROUTE.getPoints(64), FORWARD, 0.013, 0.06, 0.042);
const ARROW = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0.06, 0), new THREE.Vector2(-0.045, 0.045), new THREE.Vector2(-0.045, -0.045)]));

const onRoute = (t: number) => ROUTE.getPoint(t).sub(new THREE.Vector3(0, BAG_HEIGHT / 2, 0));
const clearOfShelf = ([x, y, z]: Vec3) => [new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + 0.012, z + 0.2), new THREE.Vector3(x, y + 0.07, ROUTE_Z - 0.04)];
const FLIGHTS = TRANSFER_MOVES.map(({ from, to }) =>
  new THREE.CatmullRomCurve3([...clearOfShelf(from), onRoute(0.16), onRoute(0.5), onRoute(0.84), ...clearOfShelf(to).reverse()], false, "centripetal"));
const flown = (elapsed: number, step: number) => clamp01((elapsed - step * STAGGER) / FLIGHT);
const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);

// Seconds into the transfer. Replay runs it back to the start before going again, so bags never jump.
function useTransfer(moved: boolean, replay: number, instant: boolean, entrance: Progress, onProgress: (lifted: number, landed: number) => void) {
  const elapsed = useRef(0);
  const rewinding = useRef(false);
  const lastReplay = useRef(replay);
  const reported = useRef("");
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (replay !== lastReplay.current) { lastReplay.current = replay; rewinding.current = true; }
    invalidate();
  }, [moved, replay, invalidate]);
  useFrame((state, delta) => {
    if (elapsed.current === 0) rewinding.current = false;
    const goal = moved && !rewinding.current && entrance.current > 0.96 ? TIMELINE : 0;
    const step = Math.min(delta, 1 / 30);
    if (instant) elapsed.current = moved ? TIMELINE : 0;
    else if (elapsed.current !== goal) {
      elapsed.current = goal ? Math.min(goal, elapsed.current + step) : Math.max(0, elapsed.current - step * 2);
      state.invalidate();
    }
    const flights = TRANSFER_MOVES.map((move) => flown(elapsed.current, move.step));
    const lifted = flights.filter((u) => u > 0.12).length;
    const landed = flights.filter((u) => u > 0.9).length;
    const key = `${lifted}:${landed}`;
    if (key !== reported.current) { reported.current = key; onProgress(lifted, landed); }
  }, -1);
  return elapsed;
}

function poseInTransit(step: number, u: number, out: Pose) {
  FLIGHTS[step].getPointAt(smoother(u), out.position);
  // Leans back as it speeds up and forward as it slows.
  out.bank = Math.sin(u * Math.PI * 2) * Math.sin(u * Math.PI) * -0.13;
  out.pitch = 0.05 * Math.sin(Math.PI * beat(u, 0.9, 1)) * (1 - beat(u, 0.9, 1));
  out.tint = easeInOut(beat(u, 0.5, 0.85)) * 0.92;
}

function StoreStock({ look, elapsed, entrance }: { look: Look; elapsed: Progress; entrance: Progress }) {
  const pose = (index: number, out: Pose) => {
    const bag = STOCK_BAGS[index];
    const move = MOVES.get(bag.key);
    const u = move ? flown(elapsed.current, move.step) : 0;
    if (move && u > 0) { poseInTransit(move.step, u, out); return; }
    // Lowest shelves first, so the fixture fills from the bottom up.
    const start = 0.06 + (3 - Math.floor(bag.index / BAY.slots)) * 0.11 + (bag.index % BAY.slots) * 0.012 + STORE_IDS.indexOf(bag.store) * 0.035;
    dropIn(STOCK_SLOTS[index], beat(entrance.current, start, start + DROP), out);
  };
  return <Bags look={look} product="reserve" count={STOCK_BAGS.length} marked={PROPOSED} pose={pose} />;
}

// The bags Harbor Street is short of, outlined on the shelf until each one is filled.
const Gaps = memo(function Gaps({ elapsed, entrance }: { elapsed: Progress; entrance: Progress }) {
  const k = getKit();
  const items = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    items.current.forEach((item, step) => {
      if (!item) return;
      const arrived = easeOut(beat(entrance.current, 0.7 + step * 0.012, 0.86 + step * 0.012));
      const open = arrived * (1 - easeInOut(beat(flown(elapsed.current, step), 0.62, 0.8)));
      item.visible = open > 0.01;
      item.scale.y = Math.max(0.001, open);
    });
  });
  return HARBOR_GAPS.map(([x, y, z], step) => (
    <group key={step} ref={(item) => { items.current[step] = item; }} position={[x, y + 0.001, z + BAG.depth / 2]}>
      <mesh geometry={k.gapFill} material={GAP_FILL} />
      <mesh geometry={k.gap} material={GAP_LINE} />
    </group>
  ));
});

function Route({ shown, instant, entrance }: { shown: boolean; instant: boolean; entrance: Progress }) {
  const line = useRef<THREE.Mesh>(null);
  const arrow = useRef<THREE.Mesh>(null);
  const drawn = useSpring(shown ? 1 : 0, instant, { time: 0.8 });
  useFrame(() => {
    if (!line.current || !arrow.current) return;
    const reach = clamp01(drawn.current.value * easeInOut(beat(entrance.current, 0.74, 1)));
    const perDash = DASH_PARTS * 6;
    const total = line.current.geometry.getAttribute("position").count / perDash;
    line.current.geometry.setDrawRange(0, Math.round(total * reach) * perDash);
    line.current.visible = arrow.current.visible = reach > 0.03;
    const tangent = ROUTE.getTangent(reach);
    ROUTE.getPoint(reach, arrow.current.position);
    arrow.current.rotation.z = Math.atan2(tangent.y, tangent.x);
  });
  return (
    <>
      <mesh ref={line} geometry={ROUTE_DASHES} material={OK_LINE} />
      <mesh ref={arrow} geometry={ARROW} material={OK_LINE} />
    </>
  );
}

// Height above its place for something set down from out of frame.
const lowered = (t: number) => (1 - easeOut(t)) * 2.9;

function OrderedCartons({ look, store, shown, instant }: { look: Look; store: SceneStore; shown: boolean; instant: boolean }) {
  const { carton, spot } = getKit();
  const cartons = useRef<(THREE.Group | null)[]>([]);
  const floor = useRef<THREE.Mesh>(null);
  const progress = useRef(0);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [shown, invalidate]);
  useFrame((state, delta) => {
    const goal = shown ? 1 : 0;
    if (instant) progress.current = goal;
    else if (progress.current !== goal) {
      const step = Math.min(delta, 1 / 30) / 1.7;
      progress.current = goal ? Math.min(1, progress.current + step) : Math.max(0, progress.current - step * 1.8);
      state.invalidate();
    }
    store.setAbsent(REORDER_CARTON.id, progress.current < 0.85);
    cartons.current.forEach((item, index) => {
      if (!item) return;
      const t = beat(progress.current, 0.2 + index * 0.22, 0.78 + index * 0.22);
      item.visible = t > 0;
      item.position.y = index * CARTON.size[1] + lowered(t);
    });
    if (floor.current) {
      const open = easeOut(beat(progress.current, 0, 0.25));
      floor.current.visible = open > 0.01;
      floor.current.scale.setScalar(Math.max(0.001, open));
    }
  });
  const [x, , z] = REORDER_CARTON.at;
  return (
    <group position={[x, 0, z]}>
      <mesh ref={floor} geometry={spot} material={OK_LINE} position={[0, 0.002, 0]} />
      {Array.from({ length: REORDER_CARTON.bags / CARTON.bags }, (_, index) => (
        <group key={index} ref={(item) => { cartons.current[index] = item; }} rotation={[0, index ? 0.05 : -0.015, 0]}>
          <mesh geometry={carton.body} material={look.orderedCard} castShadow receiveShadow />
          <mesh geometry={carton.tape} material={look.orderedTape} receiveShadow />
          <Printed look={look} texture={cartonPrint()} size={[0.2, 0.111]} position={[-0.11, 0.14, CARTON.size[2] / 2 + 0.0008]} />
        </group>
      ))}
    </group>
  );
}

// Riverside's delivery isn't here yet: its place is marked out and the carton is see-through.
function IncomingCarton({ look, entrance }: { look: Look; entrance: Progress }) {
  const { carton, spot } = getKit();
  const box = useRef<THREE.Group>(null);
  const floor = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const t = beat(entrance.current, 0.6, 0.94);
    if (box.current) {
      box.current.visible = t > 0;
      box.current.position.y = 0.002 + lowered(t);
    }
    floor.current?.scale.setScalar(Math.max(0.001, easeOut(beat(entrance.current, 0.5, 0.7))));
  });
  const [x, , z] = INCOMING_CARTON.at;
  return (
    <group position={[x, 0, z]}>
      <mesh ref={floor} geometry={spot} material={INK_LINE} position={[0, 0.002, 0]} />
      <group ref={box}>
        <mesh geometry={carton.body} material={look.ghost} />
        <mesh geometry={carton.edges} material={INK_EDGE} />
      </group>
    </group>
  );
}

// The counts re-render this scene for every bag that moves; the stores themselves never change.
const StorePlace = memo(function StorePlace({ look, id }: { look: Look; id: LocationId }) {
  const k = getKit();
  const surfaces = look.store(id);
  return (
    <group position={[STOCK_BAY_X[id], 0, 0]}>
      <mesh geometry={k.slab} material={look.slab} castShadow receiveShadow />
      <mesh geometry={k.floors[id]} material={surfaces.floor} receiveShadow />
      <mesh geometry={k.wall} material={surfaces.wall} castShadow receiveShadow />
      <mesh geometry={k.wallCap} material={look.cap} />
      <Fixture look={look} store={id} tickets={STOCK_TICKETS} />
    </group>
  );
});

type StockProps = { moved: boolean; replay: number; reorder: boolean; onProgress: (lifted: number, landed: number) => void } & SceneCommon;

function StockScene({ moved, replay, reorder, onProgress, ...common }: StockProps) {
  const { store, instant } = common;
  const look = useLook();
  const entrance = useEntrance(instant, 2.5);
  const elapsed = useTransfer(moved, replay, instant, entrance, onProgress);
  return (
    <>
      <Studio extent={3.7} center={[0, 0.7, 0.2]} from={[0.5, 1.15, 1.05]} intensity={2.2} ambient={0.58} />
      <StageFloor radius={8.5} center={[0, -SLAB.depth, 0.2]} cell={0.5} grid={0.35} />
      <mesh geometry={COVE} material={COVE_WALL} position={[0, -SLAB.depth, 0.2]} />
      <ShelfLights look={look} instant={instant} entrance={entrance} />
      {STORE_IDS.map((id) => <StorePlace key={id} look={look} id={id} />)}
      <StoreStock look={look} elapsed={elapsed} entrance={entrance} />
      <Gaps elapsed={elapsed} entrance={entrance} />
      <IncomingCarton look={look} entrance={entrance} />
      <OrderedCartons look={look} store={store} shown={reorder} instant={instant} />
      <Route shown={!reorder} instant={instant} entrance={entrance} />
      <Rig {...common} opening={STOCK} framing={STOCK} entrance={entrance} />
      <Finish reach={0.12} />
    </>
  );
}

// Homepage tile: the twelve bags go from Market Square to Harbor Street.
export function RetailTile({ playing }: TileProps) {
  const look = useLook();
  const story = useStory(playing, 4.8);
  const elapsed = useRef(0);
  useFrame(() => { elapsed.current = beat(story.current, 0.5, 0.5 + TIMELINE * 1.2) * TIMELINE; }, -2);
  return (
    <>
      <Studio extent={3.7} center={[0, 0.7, 0.2]} from={[0.5, 1.15, 1.05]} intensity={2.2} ambient={0.58} />
      <StageFloor radius={8.5} center={[0, -SLAB.depth, 0.2]} cell={0.5} grid={0.35} />
      <mesh geometry={COVE} material={COVE_WALL} position={[0, -SLAB.depth, 0.2]} />
      <ShelfLights look={look} instant={false} entrance={IN_PLACE} />
      {STORE_IDS.map((id) => <StorePlace key={id} look={look} id={id} />)}
      <StoreStock look={look} elapsed={elapsed} entrance={IN_PLACE} />
      <TileCamera
        wide={[{ position: [1.6, 2.5, 9], target: [-0.15, 1.2, 0.1] }, { position: [-2.2, 2.1, 7.4], target: [-0.95, 1.2, 0.1] }]}
        tall={[{ position: [0.9, 3, 11.6], target: [-0.95, 1.5, 0.1] }, { position: [-2.2, 2.6, 10.8], target: [-0.98, 1.45, 0.1] }]}
        story={story} seconds={4.8}
      />
      <Finish reach={0.12} />
    </>
  );
}

/* Shell */

function Ready({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(onReady);
  });
  return null;
}

// Off screen nothing is drawn; coming back picks up any move where it stopped.
function Resume({ active }: { active: boolean }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { if (active) invalidate(); }, [active, invalidate]);
  return null;
}

const clampOffset = (offset: Orbit): Orbit => ({ azimuth: THREE.MathUtils.clamp(offset.azimuth, -32, 40), elevation: THREE.MathUtils.clamp(offset.elevation, -8, 24) });

export default function ShelfScene(props: ShelfSceneProps) {
  const [store] = useState(() => new SceneStore());
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; offset: Orbit; moved: boolean } | null>(null);
  const common: SceneCommon = { store, instant: props.reducedMotion, labels: props.labels, layer };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    store.setDragged(false);
    drag.current = { x: event.clientX, y: event.clientY, offset: { ...store.offset }, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 5) return;
    if (!start.moved) { start.moved = true; store.setDragged(true); event.currentTarget.setPointerCapture(event.pointerId); }
    store.setOffset(clampOffset({ azimuth: start.offset.azimuth - dx * 0.25, elevation: event.pointerType === "touch" ? start.offset.elevation : start.offset.elevation + dy * 0.2 }));
  };
  const onPointerEnd = () => { drag.current = null; };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const turns: Record<string, [number, number]> = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] };
    const turn = turns[event.key];
    if (!turn) return;
    event.preventDefault();
    store.setOffset(clampOffset({ azimuth: store.offset.azimuth + turn[0], elevation: store.offset.elevation + turn[1] }));
  };

  return (
    <div
      className={styles.sceneLive}
      role="group"
      aria-roledescription="3D shelf view"
      aria-label={props.label}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      <Canvas
        frameloop={props.active ? "demand" : "never"}
        dpr={[1, 2]}
        shadows="percentage"
        camera={{ fov: FOV, near: 1, far: 80, position: [2, 2, 8] }}
        gl={{ antialias: true, powerPreference: "low-power", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        onCreated={(state) => store.setInvalidate(() => state.invalidate())}
      >
        {props.kind === "briefing"
          ? <BriefingScene focus={props.focus} onPick={props.onPick} {...common} />
          : <StockScene moved={props.moved} replay={props.replay} reorder={props.reorder} onProgress={props.onProgress} {...common} />}
        <Ready onReady={props.onReady} />
        <Resume active={props.active} />
      </Canvas>
      <LabelLayer labels={props.labels} layer={layer} />
    </div>
  );
}
