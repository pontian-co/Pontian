"use client";

/* Someone else's building: glass at street level so you can watch it fill up, a lit
   name, and a sales ticker. Metres throughout; the street front is z = 0. */

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { box, cylinder, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { glass, grain, matte, metal, type Point } from "@/app/(landing)/industries/[industry]/stage";
import { Leds } from "./led-board";
import { CutLetters, seeded } from "./night-kit";
import { useLiveFrame, type Beam, type Lamp } from "./story-kit";

const BAY = 1.7;
const BAYS = 8;
const X0 = -5.2;
const X1 = X0 + BAY * BAYS;
const DEPTH = 8.6;
const LOBBY = 4.4;
const BAND = LOBBY + 0.85;
const SIGN = BAND + 1.95;
const TOP = SIGN + 3.1;
const CORNER = BAY * 2;
export const DOOR = { x: X0 + BAY * 4, half: 1.15, height: 2.75 };

const series = (count: number, at: (index: number) => number) => Array.from({ length: count }, (_, index) => at(index));

// Every second upright is a full bay line and stands proud of the glass.
const index2 = (x: number) => Math.round(((x - X0) / BAY) * 2) % 2 === 0;

function buildShell() {
  const concrete = merge([
    box([X0 - 0.12, X1 + 0.12], [LOBBY, BAND], [-DEPTH, 0.14], 0.02),
    // Roof edge, with the deck set down behind it.
    box([X0 - 0.12, X1 + 0.12], [TOP, TOP + 0.6], [-0.2, 0.14], 0.02),
    box([X0 - 0.12, X1 + 0.12], [TOP, TOP + 0.6], [-DEPTH, -DEPTH + 0.34], 0.02),
    box([X0 - 0.12, X0 + 0.22], [TOP, TOP + 0.6], [-DEPTH, 0.1], 0.02),
    box([X1 - 0.22, X1 + 0.12], [TOP, TOP + 0.6], [-DEPTH, 0.1], 0.02),
    box([X0, X1], [TOP, TOP + 0.14], [-DEPTH, 0], 0.01),
    box([X0 - 0.06, X1 + 0.06], [SIGN - 0.12, SIGN + 0.1], [-DEPTH, 0.04], 0.02),
    // Street-level side walls start behind a glazed corner on the near side.
    box([X0, X0 + 0.3], [0, LOBBY], [-DEPTH, -CORNER], 0.02),
    box([X1 - 0.3, X1], [0, LOBBY], [-DEPTH, 0], 0.02),
    box([X0, X0 + 0.34], [0, LOBBY], [-0.34, 0], 0.02),
    box([X1 - 0.34, X1], [0, LOBBY], [-0.34, 0.02], 0.02),
    box([X0, X0 + 0.2], [BAND, TOP], [-DEPTH, -0.3], 0.02),
    box([X1 - 0.2, X1], [BAND, TOP], [-DEPTH, -0.3], 0.02),
  ]);
  const ribs = merge([
    box([X0 + 0.04, X1 - 0.04], [BAND, SIGN], [-0.5, -0.14], 0.01),
    ...series(Math.round((X1 - X0) / 0.17), (index) => X0 + 0.1 + index * 0.17).map((x) => box([x, x + 0.07], [BAND + 0.02, SIGN - 0.14], [-0.14, -0.08], 0.006)),
  ]);
  const fins = merge([
    ...series(BAYS * 2 + 1, (index) => X0 + (index * BAY) / 2).map((x) => box([x - 0.022, x + 0.022], [SIGN + 0.1, TOP], [-0.36, index2(x) ? 0.06 : -0.22], 0.006)),
    ...series(24, (index) => -0.3 - index * 0.34).map((z) => box([X0 - 0.1, X0 + 0.2], [SIGN + 0.1, TOP], [z - 0.02, z + 0.02], 0.006)),
    box([X0, X1], [SIGN + 0.1, SIGN + 0.55], [-0.4, -0.3], 0.01),
  ]);
  const frame = merge([
    ...series(BAYS + 1, (index) => X0 + index * BAY).filter((x) => Math.abs(x - DOOR.x) > 0.2).map((x) => box([x - 0.035, x + 0.035], [0, LOBBY], [-0.16, 0.02], 0.006)),
    box([X0, DOOR.x - DOOR.half - 0.05], [3.1, 3.17], [-0.14, 0], 0.006),
    box([DOOR.x + DOOR.half + 0.05, X1], [3.1, 3.17], [-0.14, 0], 0.006),
    box([X0, DOOR.x - DOOR.half], [0, 0.12], [-0.14, 0], 0.006),
    box([DOOR.x + DOOR.half, X1], [0, 0.12], [-0.14, 0], 0.006),
    ...series(3, (index) => -index * BAY).map((z) => box([X0 - 0.02, X0 + 0.12], [0, LOBBY], [z - 0.035, z + 0.035], 0.006)),
    box([X0, X0 + 0.1], [0, 0.12], [-CORNER, 0], 0.006),
    // Door portal.
    box([DOOR.x - DOOR.half - 0.12, DOOR.x - DOOR.half], [0, DOOR.height + 0.2], [-0.3, 0.16], 0.01),
    box([DOOR.x + DOOR.half, DOOR.x + DOOR.half + 0.12], [0, DOOR.height + 0.2], [-0.3, 0.16], 0.01),
    box([DOOR.x - DOOR.half - 0.12, DOOR.x + DOOR.half + 0.12], [DOOR.height, DOOR.height + 0.24], [-0.3, 0.16], 0.01),
  ]);
  const canopy = merge([
    box([DOOR.x - 2.5, DOOR.x + 2.5], [3.24, 3.4], [0, 1.9], 0.02),
    ...[-2.2, 2.2].map((x) => cylinder(0.016, 1.98, "y", [0, 0, 0], 8).rotateX(1.02).translate(DOOR.x + x, 3.9, 0.85)),
  ]);
  const plant = (x: number, z: number, width: number) => [
    box([x, x + width], [TOP + 0.24, TOP + 1.12], [z - 1.3, z], 0.03),
    ...series(7, (index) => TOP + 0.34 + index * 0.1).map((y) => box([x + 0.08, x + width - 0.08], [y, y + 0.035], [z, z + 0.02], 0.004)),
    ...series(Math.round(width / 0.9), (index) => x + 0.45 + index * 0.9).map((fan) => cylinder(0.34, 0.08, "y", [fan, TOP + 1.16, z - 0.65], 28)),
  ];
  const roof = merge([...plant(-3.4, -3.1, 1.9), ...plant(-0.9, -3.1, 1.9), box([1.3, 5.4], [TOP + 0.3, TOP + 0.62], [-4.1, -3.7], 0.02), box([5.2, 7.2], [TOP + 0.14, TOP + 1.5], [-5.2, -3.1], 0.03)]);
  return { concrete, ribs, fins, frame, canopy, roof };
}

function buildLobby() {
  const pale = merge([
    box([X0 + 0.3, X1 - 0.3], [0, LOBBY], [-6.9, -6.7], 0.01),
    box([X0 + 0.2, X1 - 0.2], [LOBBY - 0.06, LOBBY], [-6.8, -0.1], 0.01),
  ]);
  const slats = merge(series(34, (index) => X0 + 0.55 + index * 0.235).filter((x) => x < 2.6).map((x) => box([x, x + 0.09], [0.1, LOBBY - 0.1], [-6.7, -6.58], 0.008)));
  const desk = merge([
    box([4.0, 7.0], [0, 1.02], [-5.3, -4.75], 0.03),
    box([3.9, 7.1], [1.02, 1.08], [-5.4, -4.62], 0.015),
  ]);
  const dark = merge([
    box([4.6, 4.66], [1.08, 1.4], [-5.2, -4.95], 0.01), box([4.35, 4.95], [1.22, 1.58], [-5.1, -5.07], 0.008),
    box([6.0, 6.6], [1.22, 1.58], [-5.1, -5.07], 0.008),
    // Benches along the glass.
    box([-4.3, -2.3], [0.36, 0.44], [-1.3, -0.8], 0.02), box([-4.1, -4.02], [0, 0.36], [-1.25, -0.85], 0.01), box([-2.58, -2.5], [0, 0.36], [-1.25, -0.85], 0.01),
  ]);
  const lamps = merge(series(5, (index) => -1.15 - index * 1.25).flatMap((z) => [box([X0 + 0.9, X0 + 6.3], [LOBBY - 0.1, LOBBY - 0.055], [z - 0.05, z + 0.05], 0.004), box([X0 + 7.2, X1 - 0.9], [LOBBY - 0.1, LOBBY - 0.055], [z - 0.05, z + 0.05], 0.004)]));
  return { pale, slats, desk, dark, lamps };
}

/* Offices upstairs. Each is a small furnished room whose light is worked out once,
   corner by corner, so eight of them cost a single draw. */

const ROOM = { floor: SIGN + 0.5, ceiling: TOP - 0.02, front: -0.46, back: -3.3 };
const LIT_ROOMS = [1, 1, 0, 1, 0, 1, 1, 0.35];

function buildOffices() {
  const next = seeded(8);
  const geometries: THREE.BufferGeometry[] = [];
  const normal = new THREE.Vector3();
  const point = new THREE.Vector3();
  const toLamp = new THREE.Vector3();
  const color = new THREE.Color();
  LIT_ROOMS.forEach((level, room) => {
    const x0 = X0 + room * BAY + 0.03;
    const x1 = x0 + BAY - 0.06;
    const { floor, ceiling, front, back } = ROOM;
    const lamps = [-1.1, -2.3].map((z) => new THREE.Vector3((x0 + x1) / 2, ceiling - 0.08, z));
    const add = (geometry: THREE.BufferGeometry, tint: string, glow = 0) => {
      const flat = geometry.index ? geometry.toNonIndexed() : geometry;
      flat.deleteAttribute("uv");
      const position = flat.getAttribute("position");
      const normals = flat.getAttribute("normal");
      const colors = new Float32Array(position.count * 3);
      for (let index = 0; index < position.count; index++) {
        point.fromBufferAttribute(position, index);
        normal.fromBufferAttribute(normals, index);
        let light = 0.12;
        for (const lamp of lamps) {
          toLamp.subVectors(lamp, point);
          const away = toLamp.lengthSq();
          light += (Math.max(0, normal.dot(toLamp.normalize())) * 0.95) / (away + 0.5);
        }
        color.set(tint).multiplyScalar(glow * level || Math.min(1.1, light) * (0.02 + 0.98 * level));
        colors.set([color.r * 0.97, color.g, color.b * 1.04], index * 3);
      }
      flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geometries.push(flat);
    };
    const wall = (width: number, height: number) => new THREE.PlaneGeometry(width, height, 6, 6);
    const middle = { x: (x0 + x1) / 2, y: (floor + ceiling) / 2, z: (front + back) / 2 };
    add(wall(x1 - x0, ceiling - floor).translate(middle.x, middle.y, back), "#c4cacf");
    add(wall(front - back, ceiling - floor).rotateY(Math.PI / 2).translate(x0, middle.y, middle.z), "#b3babf");
    add(wall(front - back, ceiling - floor).rotateY(-Math.PI / 2).translate(x1, middle.y, middle.z), "#b3babf");
    add(wall(x1 - x0, front - back).rotateX(-Math.PI / 2).translate(middle.x, floor, middle.z), "#5c646b");
    add(wall(x1 - x0, front - back).rotateX(Math.PI / 2).translate(middle.x, ceiling, middle.z), "#dfe4e8");
    for (const lamp of lamps) add(new THREE.BoxGeometry(0.9, 0.03, 0.16).translate(lamp.x, ceiling - 0.03, lamp.z), "#ffffff", 2.1);
    const solid = (x: [number, number], y: [number, number], z: [number, number], tint: string, glow = 0) =>
      add(new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]).translate((x[0] + x[1]) / 2, floor + (y[0] + y[1]) / 2, (z[0] + z[1]) / 2), tint, glow);
    // Shelves against the back wall, a desk with a screen, a chair.
    const left = next() < 0.5;
    const shelf = left ? x0 + 0.06 : x1 - 0.86;
    for (let row = 0; row < 5; row++) {
      solid([shelf, shelf + 0.8], [0.3 + row * 0.38, 0.33 + row * 0.38], [back, back + 0.3], "#7d868d");
      let x = shelf + 0.03;
      while (x < shelf + 0.7) {
        const thick = 0.03 + next() * 0.05;
        if (next() < 0.86) solid([x, x + thick], [0.33 + row * 0.38, 0.33 + row * 0.38 + 0.2 + next() * 0.11], [back + 0.04, back + 0.25], ["#4f5962", "#8d979f", "#2f3840", "#aeb6bc", "#66727c"][Math.floor(next() * 5)]);
        x += thick + 0.006;
      }
    }
    const desk = left ? x1 - 0.92 : x0 + 0.08;
    const z = -1.9 + next() * 0.5;
    solid([desk, desk + 0.84], [0.71, 0.75], [z - 0.34, z + 0.34], "#9aa3aa");
    for (const x of [desk + 0.04, desk + 0.78]) solid([x, x + 0.03], [0, 0.71], [z - 0.3, z + 0.3], "#4b545b");
    solid([desk + 0.2, desk + 0.66], [0.86, 1.16], [z - 0.1, z - 0.08], "#1b2126");
    solid([desk + 0.41, desk + 0.45], [0.75, 0.88], [z - 0.11, z - 0.08], "#3a4248");
    solid([desk + 0.22, desk + 0.62], [0.44, 0.5], [z - 0.85, z - 0.45], "#2b3238");
    solid([desk + 0.22, desk + 0.62], [0.5, 1.02], [z - 0.88, z - 0.84], "#2b3238");
    // Some blinds are part way down.
    const drop = [0, 0.9, 0, 0, 0.5, 1.3, 0, 0.7][room];
    for (let y = 0; y < drop; y += 0.06) solid([x0 + 0.05, x1 - 0.05], [ceiling - floor - 0.05 - y, ceiling - floor - 0.04 - y], [front - 0.08, front - 0.035], "#b9c0c6");
  });
  const offices = mergeGeometries(geometries);
  geometries.forEach((geometry) => geometry.dispose());
  return offices;
}

/* Ticker along the front, with a message at one end and a running figure at the other. */

const STRIP = { width: X1 - X0 - 0.5, height: 0.6 };
const COLUMNS = Math.round((STRIP.width / STRIP.height) * 9);
type TickerProps = { message: string; total: { current: number }; money?: boolean; position?: Point };

export function Ticker({ message, total, money = true, position = [(X0 + X1) / 2, LOBBY + 0.425, 0.152] }: TickerProps) {
  const strip = useMemo(() => new Leds(COLUMNS, 1, [1.75, 1.95, 2.2]), []);
  useEffect(() => () => strip.dispose(), [strip]);
  useLiveFrame(() => {
    const amount = `${money ? "$" : ""}${total.current.toLocaleString("en-US")}`;
    strip.write([{ text: message, line: 0, from: 3 }, { text: amount, line: 0, from: COLUMNS - 2 - amount.length * 6 }]);
  });
  return (
    <mesh material={strip.material} position={position}>
      <planeGeometry args={[STRIP.width, STRIP.height]} />
    </mesh>
  );
}

/* Planting: grasses in stone troughs either side of the door. */

function Grasses({ troughs }: { troughs: { x: [number, number]; z: [number, number] }[] }) {
  const { blades, matrices, colors } = useMemo(() => {
    const blade = new THREE.PlaneGeometry(0.018, 1, 1, 6).translate(0, 0.5, 0);
    const position = blade.getAttribute("position");
    for (let index = 0; index < position.count; index++) {
      const y = position.getY(index);
      position.setX(index, position.getX(index) * (1 - y * 0.85));
      position.setZ(index, 0.34 * y * y);
    }
    blade.computeVertexNormals();
    const next = seeded(31);
    const item = new THREE.Object3D();
    const matrices: THREE.Matrix4[] = [];
    const colors: THREE.Color[] = [];
    for (const { x, z } of troughs) {
      const count = Math.round((x[1] - x[0]) * 210);
      for (let index = 0; index < count; index++) {
        const tuft = Math.floor(next() * 9);
        item.position.set(THREE.MathUtils.lerp(x[0], x[1], (tuft + 0.5 + (next() - 0.5) * 0.7) / 9), 0.5, THREE.MathUtils.lerp(z[0], z[1], 0.25 + next() * 0.5));
        item.rotation.set(0, next() * Math.PI * 2, 0);
        const tall = 0.45 + next() * 0.6;
        item.scale.set(1.2, tall, 0.5 + next());
        item.updateMatrix();
        matrices.push(item.matrix.clone());
        colors.push(new THREE.Color().setHSL(0.24 + next() * 0.07, 0.24 + next() * 0.12, 0.2 + next() * 0.2));
      }
    }
    return { blades: blade, matrices, colors };
  }, [troughs]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    if (!mesh.current) return;
    matrices.forEach((matrix, index) => { mesh.current?.setMatrixAt(index, matrix); mesh.current?.setColorAt(index, colors[index]); });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  }, [matrices, colors]);
  const box_ = useMemo(() => merge(troughs.map(({ x, z }) => box(x, [0, 0.52], z, 0.025))), [troughs]);
  const stone = useMemo(() => grain(matte("#6d7073", 0.88), [9, 9, 9], 0.12), []);
  useEffect(() => () => { box_.dispose(); stone.dispose(); blades.dispose(); }, [box_, stone, blades]);
  return (
    <>
      <mesh geometry={box_} material={stone} castShadow receiveShadow />
      <instancedMesh ref={mesh} args={[blades, undefined, matrices.length]} castShadow frustumCulled={false}>
        <meshStandardMaterial side={THREE.DoubleSide} roughness={0.8} />
      </instancedMesh>
    </>
  );
}
const LIT = new THREE.Color(1.3, 1.37, 1.46);
const TROUGHS: { x: [number, number]; z: [number, number] }[] = [
  { x: [4.6, 7.8], z: [1.0, 1.65] },
  { x: [-4.6, -2.2], z: [0.75, 1.35] },
];

// The spill through the glass throws everyone's shadow out across the pavement.
export const SPILL: Beam = { at: [DOOR.x + 0.6, 4.05, -6.1], aim: [DOOR.x - 1.4, 0, 6.5], color: "#e6eeff", power: 230, reach: 34, angle: 1.12 };
export const LOBBY_LAMPS: Lamp[] = [
  { at: [-2.6, 3.5, -3], color: "#eaf1ff", power: 17, reach: 11 },
  { at: [2, 3.5, -3.6], color: "#eaf1ff", power: 19, reach: 11 },
  { at: [6, 3.5, -3], color: "#eaf1ff", power: 17, reach: 11 },
  { at: [DOOR.x, 2.9, 1.2], color: "#e6eeff", power: 9, reach: 7 },
];

type RivalBuildingProps = { name: string; ticker: string; total: { current: number } };

export function RivalBuilding({ name, ticker, total }: RivalBuildingProps) {
  const kit = useMemo(() => {
    const shell = buildShell();
    const lobby = buildLobby();
    const materials = {
      concrete: grain(matte("#83878b", 0.86), [2.2, 2.2, 2.2], 0.1),
      ribs: grain(metal("#3d4247", 0.5), [1, 8, 1], 0.06),
      fins: metal("#8d9398", 0.42),
      frame: metal("#23272b", 0.45),
      canopy: metal("#2c3034", 0.4),
      roof: grain(matte("#71767a", 0.6), [3, 3, 3], 0.08),
      pale: matte("#c9ced2", 0.9),
      slats: grain(matte("#8f9498", 0.7), [6, 1, 6], 0.1),
      desk: grain(matte("#dfe2e4", 0.5), [5, 5, 5], 0.05),
      dark: matte("#24282c", 0.6),
      lamps: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.9, 3.1, 3.35) }),
      floor: new THREE.MeshStandardMaterial({ color: "#8f9498", roughness: 0.34 }),
      pane: glass("#1a242c", 0.16),
      upper: glass("#0d141a", 0.2),
    };
    const offices = buildOffices();
    const rooms = new THREE.MeshBasicMaterial({ vertexColors: true });
    return { shell, lobby, materials, offices, rooms };
  }, []);
  useEffect(() => () => {
    [...Object.values(kit.shell), ...Object.values(kit.lobby), ...Object.values(kit.materials), kit.offices, kit.rooms].forEach((item) => item.dispose());
  }, [kit]);

  const { shell, lobby, materials } = kit;
  return (
    <group>
      <mesh geometry={shell.concrete} material={materials.concrete} castShadow receiveShadow />
      <mesh geometry={shell.ribs} material={materials.ribs} receiveShadow />
      <mesh geometry={shell.fins} material={materials.fins} />
      <mesh geometry={shell.frame} material={materials.frame} castShadow />
      <mesh geometry={shell.canopy} material={materials.canopy} castShadow receiveShadow />
      <mesh geometry={shell.roof} material={materials.roof} />

      <mesh geometry={lobby.pale} material={materials.pale} receiveShadow />
      <mesh geometry={lobby.slats} material={materials.slats} />
      <mesh geometry={lobby.desk} material={materials.desk} castShadow receiveShadow />
      <mesh geometry={lobby.dark} material={materials.dark} castShadow />
      <mesh geometry={lobby.lamps} material={materials.lamps} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(X0 + X1) / 2, 0.012, -3.4]} material={materials.floor} receiveShadow>
        <planeGeometry args={[X1 - X0 - 0.2, 6.7]} />
      </mesh>

      <mesh geometry={kit.offices} material={kit.rooms} />
      <mesh position={[(X0 + X1) / 2, (SIGN + TOP) / 2 + 0.3, -0.34]} material={materials.upper}><planeGeometry args={[X1 - X0 - 0.2, TOP - SIGN - 0.6]} /></mesh>

      {/* Street glazing, left open at the door. */}
      {[[X0, DOOR.x - DOOR.half], [DOOR.x + DOOR.half, X1]].map(([from, to]) => (
        <mesh key={from} position={[(from + to) / 2, LOBBY / 2, -0.06]} material={materials.pane}><planeGeometry args={[to - from, LOBBY]} /></mesh>
      ))}
      <mesh position={[DOOR.x, (DOOR.height + 0.24 + LOBBY) / 2, -0.06]} material={materials.pane}><planeGeometry args={[DOOR.half * 2, LOBBY - DOOR.height - 0.24]} /></mesh>
      <mesh position={[X0 + 0.05, LOBBY / 2, -CORNER / 2]} rotation={[0, -Math.PI / 2, 0]} material={materials.pane}><planeGeometry args={[CORNER, LOBBY]} /></mesh>

      <CutLetters text={name} height={0.92} depth={0.14} lit={LIT} side="#5b6167" position={[(X0 + X1) / 2, (BAND + SIGN) / 2 - 0.02, 0]} />
      <Ticker message={ticker} total={total} />
      <Grasses troughs={TROUGHS} />

      {[-1.7, 0, 1.7].map((x) => (
        <mesh key={x} rotation={[Math.PI / 2, 0, 0]} position={[DOOR.x + x, 3.215, 1.05]}><circleGeometry args={[0.07, 20]} /><meshBasicMaterial color={[4.2, 4.4, 4.7]} /></mesh>
      ))}
    </group>
  );
}
