"use client";

/* A building the creator owns: furnished rooms open to the street, edged in yellow
   light, with its own name on the roof. Rooms can drop into place and light up. */

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { box, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { grain, matte, type Point } from "@/app/(landing)/industries/[industry]/stage";
import { drawn, fontFamily, OWNED, seeded } from "./night-kit";
import type { Extra, Look } from "./people";
import { furnishedRoom, type Occupant, type Room, type RoomKind, type Size } from "./rooms";
import { useLiveFrame, useSet } from "./story-kit";

const GAP = 0.16;
const BASE = 0.14;

export type Plan = { size: Size; columns: number; kinds: RoomKind[]; names?: string[]; seed: number };
export type PlacedRoom = Room & { at: Point; kind: RoomKind; name?: string };

export function span(plan: Pick<Plan, "size" | "columns">) { return plan.columns * (plan.size.width + GAP) + GAP; }
export const floorAt = (size: Size, row: number) => BASE + row * (size.height + GAP);

// Rooms fill each floor from the left, ground floor first. `at` is the middle of a room's open front.
export function layOut(plan: Plan, left = -span(plan) / 2): PlacedRoom[] {
  const next = seeded(plan.seed);
  const { width } = plan.size;
  return plan.kinds.map((kind, index) => ({
    ...furnishedRoom(kind, plan.size, next), kind, name: plan.names?.[index],
    at: [left + GAP + width / 2 + (index % plan.columns) * (width + GAP), floorAt(plan.size, Math.floor(index / plan.columns)), 0],
  }));
}

// Whoever is in a room, ready for <Extras>. Creators are left out: they are drawn on their own.
export function occupants(rooms: { at: Point; people: Occupant[] }[], cast: Look[]): { people: Extra[]; room: number[]; creators: { room: number; x: number; y: number; z: number; heading: number }[] } {
  const people: Extra[] = [];
  const room: number[] = [];
  const creators: { room: number; x: number; y: number; z: number; heading: number }[] = [];
  rooms.forEach(({ at, people: inside }, index) => inside.forEach((person) => {
    const spot = { x: at[0] + person.x, y: at[1] + (person.y ?? 0), z: at[2] + person.z, heading: person.heading };
    if (person.creator) { creators.push({ room: index, ...spot }); return; }
    people.push({ ...spot, pose: person.pose, look: cast[people.length % cast.length] });
    room.push(index);
  }));
  return { people, room, creators };
}

// `drop` 0 is in place and 1 is out of sight above; `edge` is the yellow line.
export type RoomState = { drop: number; light: number; edge: number };
type RoomsProps = { rooms: PlacedRoom[]; size: Size; state: (index: number, time: number, out: RoomState) => void; edge?: string };

// Each room brings its own piece of floor, wall and roof, so it can travel on its own.
export function Rooms({ rooms, size, state, edge = OWNED }: RoomsProps) {
  const { clock } = useSet();
  const gl = useThree((root) => root.gl);
  const kit = useMemo(() => {
    const { width: w, height: h, depth: d } = size;
    const x = w / 2 + GAP;
    const frame = merge([
      box([-x, x], [-GAP, 0], [-d - GAP, 0.1], 0.02), box([-x, x], [h, h + GAP], [-d - GAP, 0.1], 0.02),
      box([-x, -w / 2], [0, h], [-d - GAP, 0.1], 0.02), box([w / 2, x], [0, h], [-d - GAP, 0.1], 0.02),
      box([-x, x], [0, h], [-d - GAP, -d], 0.02),
    ]);
    const line = merge([box([-w / 2, w / 2], [h + GAP * 0.36, h + GAP * 0.64], [0.1, 0.115], 0.004)]);
    const family = fontFamily(gl.domElement);
    const plates = rooms.map(({ name }) => name ? drawn(1024, 96, (context, width, height) => {
      context.font = `500 62px ${family}`;
      context.textBaseline = "middle";
      context.textAlign = "center";
      context.fillStyle = "#fff";
      context.fillText(name, width / 2, height / 2 + 3);
    }) : null);
    return {
      frame, line, plates,
      concrete: grain(matte("#a5a198", 0.84), [2.4, 2.4, 2.4], 0.06),
      rooms: rooms.map(({ geometry }, index) => ({ geometry, material: new THREE.MeshBasicMaterial({ vertexColors: true }), glow: new THREE.MeshBasicMaterial(), plate: new THREE.MeshBasicMaterial({ map: plates[index], transparent: true }), back: new THREE.MeshBasicMaterial({ color: "#14120a" }) })),
    };
  }, [gl, rooms, size]);
  useEffect(() => () => {
    [kit.frame, kit.line, kit.concrete, ...kit.plates].forEach((item) => item?.dispose());
    kit.rooms.forEach(({ geometry, material, glow, plate, back }) => [geometry, material, glow, plate, back].forEach((item) => item.dispose()));
  }, [kit]);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const now = useMemo<RoomState>(() => ({ drop: 0, light: 1, edge: 1 }), []);
  const yellow = useMemo(() => new THREE.Color(edge), [edge]);
  useLiveFrame(() => {
    kit.rooms.forEach(({ material, glow, plate }, index) => {
      const group = groups.current[index];
      if (!group) return;
      Object.assign(now, { drop: 0, light: 1, edge: 1 });
      state(index, clock.current, now);
      group.visible = now.drop < 1;
      const [x, y, z] = rooms[index].at;
      group.position.set(x, y + now.drop * 16, z);
      material.color.setScalar(0.012 + now.light * 0.94);
      glow.color.copy(yellow).multiplyScalar(0.03 + now.edge * 1.2);
      plate.color.setScalar(0.08 + now.light * 1.25);
    });
  }, -1);
  return (
    <>
      {kit.rooms.map(({ geometry, material, glow, plate, back }, index) => (
        <group key={index} ref={(node) => { groups.current[index] = node; }}>
          <mesh geometry={kit.frame} material={kit.concrete} castShadow receiveShadow />
          <mesh geometry={geometry} material={material} />
          <mesh geometry={kit.line} material={glow} />
          {rooms[index].name && (
            <group position={[0, size.height - 0.24, 0.08]}>
              <mesh material={back}><boxGeometry args={[size.width, 0.48, 0.04]} /></mesh>
              <mesh position={[0, 0, 0.022]} material={plate}><planeGeometry args={[4.27, 0.4]} /></mesh>
            </group>
          )}
        </group>
      ))}
    </>
  );
}

// Colours for students in their own clothes.
export const CASUAL = [
  { top: "#8b3f3a", low: "#2f3d55" }, { top: "#5d7d9c", low: "#2c313a" }, { top: "#dcd7cb", low: "#33435c" }, { top: "#3d5a4c", low: "#8b7a62" },
  { top: "#37404d", low: "#4b5a70" }, { top: "#b98a5a", low: "#2f3d55" }, { top: "#6b5b86", low: "#2c313a" }, { top: "#98a5ad", low: "#3a3f47" },
];
