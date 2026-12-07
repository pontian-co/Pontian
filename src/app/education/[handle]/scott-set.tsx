"use client";

/* Scott, in three chapters on one spot. He rents a single room in someone else's
   building; his own goes up around it, fifteen rooms; then it changes its name and
   starts a second wing. */

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { box, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { easeSettle, glass, grain, matte, paint } from "@/app/(landing)/industries/[industry]/stage";
import { CutLetters, OWNED, seeded, smoothstep, WetGround } from "./night-kit";
import { CASUAL, floorAt, layOut, occupants, Rooms, span, type PlacedRoom, type RoomState } from "./owned-building";
import { creatorLook, Crowd, Extras, looks, type Extra, type Stance } from "./people";
import { tutoringRoom, type RoomKind, type Size } from "./rooms";
import { Labels, LightRig, SETTLED, StoryCamera, useLiveFrame, useSet, type Beam, type Framing, type Label, type Lamp } from "./story-kit";
import { path, placeWalker, walker, type Walker } from "./walking";

const SIZE: Size = { width: 2.55, height: 2.45, depth: 3.1 };
const COLUMNS = 5;
const WIDTH = span({ size: SIZE, columns: COLUMNS });
const FIRST = 2;
const ROOF = floorAt(SIZE, 3);
const KINDS: RoomKind[] = ["home", "drills", "live", "bank", "cards", "exam", "courses", "live", "plan", "stats", "duels", "ranks", "talk", "tutors", "manager"];
const WING: RoomKind[] = ["exam", "courses", "bank", "cards"];
const WING_LEFT = WIDTH / 2 + 0.3;

// Rooms land nearest the first one first.
const ORDER = KINDS.map((_, index) => index).filter((index) => index !== FIRST).sort((a, b) => reach(a) - reach(b));
function reach(index: number) { return Math.abs((index % COLUMNS) - FIRST) + Math.floor(index / COLUMNS) * 1.1 + (index % 2) * 0.1; }

const FRAMINGS: Framing[] = [
  { wide: { target: [-0.7, 4.7, 1.4], from: [-0.3, 0.13, 0.94], width: 17.8, height: 14.6 }, tall: { target: [-0.8, 3.4, 1.4], from: [-0.3, 0.16, 0.94], width: 13.4, height: 10.5 }, side: -1 },
  { wide: { target: [0, 4.2, 1], from: [-0.18, 0.14, 0.97], width: 16.2, height: 12.4 }, tall: { target: [0, 3.7, 1], from: [-0.18, 0.15, 0.97], width: 15, height: 11 }, side: 1 },
  { wide: { target: [3, 4.2, 1], from: [0.12, 0.14, 0.97], width: 22.6, height: 12.6 }, tall: { target: [2.8, 3.6, 1], from: [0.2, 0.18, 0.94], width: 20, height: 11 }, side: -1 },
];

/* Someone else's building: rows of dark windows round one lit room. */

function buildRented() {
  const half = 7.4;
  const top = 11.6;
  const x = SIZE.width / 2 + 0.16;
  const y = floorAt(SIZE, 1);
  const walls = [
    box([-half, -x], [0, y], [-6, 0.02], 0.02), box([x, half], [0, y], [-6, 0.02], 0.02), box([-half, half], [y, top], [-6, 0.02], 0.02),
    box([-half - 0.1, half + 0.1], [top, top + 0.5], [-6.1, 0.14], 0.02), box([-half - 0.06, half + 0.06], [y + 0.02, y + 0.3], [-0.1, 0.12], 0.02),
  ];
  const panes: THREE.BufferGeometry[] = [];
  const sills: THREE.BufferGeometry[] = [];
  const hole = (cx: number, cy: number, w: number, h: number) => {
    panes.push(new THREE.PlaneGeometry(w, h).translate(cx, cy, 0.03));
    sills.push(box([cx - w / 2 - 0.07, cx + w / 2 + 0.07], [cy - h / 2 - 0.1, cy - h / 2], [0, 0.13], 0.008), box([cx - w / 2 - 0.05, cx + w / 2 + 0.05], [cy + h / 2, cy + h / 2 + 0.06], [0, 0.08], 0.008), box([cx - 0.022, cx + 0.022], [cy - h / 2, cy + h / 2], [0.02, 0.06], 0.004));
    for (const side of [-1, 1]) sills.push(box([cx + side * (w / 2 + 0.03) - 0.03, cx + side * (w / 2 + 0.03) + 0.03], [cy - h / 2, cy + h / 2], [0, 0.08], 0.006));
  };
  for (let column = 0; column < 7; column++) {
    const cx = -6 + column * 2;
    for (let row = 0; row < 3; row++) if (row !== 0) hole(cx, y + 1.95 + row * 2.6, 1.15, 1.55);
    if (Math.abs(cx) > 1.6) hole(cx, 1.5, 1.2, 1.7);
  }
  return { walls: merge(walls), panes: merge(panes), sills: merge(sills) };
}

function Rented({ level }: { level: { current: number } }) {
  const group = useRef<THREE.Group>(null);
  const kit = useMemo(() => ({ ...buildRented(), stone: grain(matte("#74787c", 0.88), [1.6, 1.6, 1.6], 0.1), dark: glass("#0c1116", 0.96), trim: matte("#95999c", 0.8) }), []);
  useLiveFrame(() => {
    if (!group.current) return;
    group.current.visible = level.current > 0.002;
    group.current.position.y = (level.current - 1) * 13;
  }, -1);
  return (
    <group ref={group}>
      <mesh geometry={kit.walls} material={kit.stone} castShadow receiveShadow />
      <mesh geometry={kit.sills} material={kit.trim} />
      <mesh geometry={kit.panes} material={kit.dark} />
      <CutLetters text="Rented platform" height={0.72} depth={0.12} lit={COOL} side="#5b6167" position={[0, floorAt(SIZE, 1) + 1.42, 0.1]} level={level} />
    </group>
  );
}
const COOL = new THREE.Color(1.2, 1.27, 1.36);
const LIT = new THREE.Color(OWNED).multiplyScalar(1.7);

/* The wing: two floors in, the next still a frame. */

function Frame({ level }: { level: { current: number } }) {
  const group = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const w = span({ size: SIZE, columns: 2 });
    const beams: THREE.BufferGeometry[] = [];
    for (const floor of [2, 3]) {
      const y = floorAt(SIZE, floor) - 0.1;
      for (const z of [-0.1, -SIZE.depth]) beams.push(box([WING_LEFT, WING_LEFT + w], [y, y + 0.14], [z - 0.06, z + 0.06], 0.008));
      for (let column = 0; column < 3; column++) { const x = WING_LEFT + 0.08 + column * (SIZE.width + 0.16); beams.push(box([x - 0.06, x + 0.06], [y, y + 0.14], [-SIZE.depth, -0.1], 0.008)); }
    }
    for (let column = 0; column < 3; column++) for (const z of [-0.1, -SIZE.depth]) { const x = WING_LEFT + 0.08 + column * (SIZE.width + 0.16); beams.push(box([x - 0.06, x + 0.06], [floorAt(SIZE, 2), floorAt(SIZE, 3)], [z - 0.06, z + 0.06], 0.008)); }
    return { steel: merge(beams), yellow: paint(OWNED, 0.42) };
  }, []);
  useLiveFrame(() => {
    if (!group.current) return;
    group.current.visible = level.current > 0.002;
    group.current.position.y = (1 - level.current) * 14;
  }, -1);
  return <group ref={group}><mesh geometry={kit.steel} material={kit.yellow} castShadow receiveShadow /></group>;
}

const LAMPS: Lamp[] = [
  { at: [-4.4, 2.1, 2.4], color: "#ffe4b8", power: 18, reach: 8 }, { at: [0, 2.1, 1.4], color: "#ffe4b8", power: 11, reach: 5 }, { at: [4.4, 2.1, 2.4], color: "#ffe4b8", power: 18, reach: 8 },
  { at: [-2.9, 6.1, 2.4], color: "#ffe4b8", power: 27, reach: 9 }, { at: [2.9, 6.1, 2.4], color: "#ffe4b8", power: 27, reach: 9 },
  { at: [WING_LEFT + 2.8, 3.2, 2.4], color: "#ffe4b8", power: 27, reach: 9 },
];
const SPILL: Beam = { at: [0, 5.6, 0.7], aim: [-0.4, 0, 4.4], color: "#ffdc98", power: 210, reach: 30, angle: 1.2 };
const LAMPLIGHT: Beam = { at: [-9, 9, 13], aim: [-1.5, 1.5, 1.5], color: "#e3eaf8", power: 330, reach: 34, angle: 0.62, soft: 1 };

const route = path([[-24, 6.6], [-16, 5.6], [-10, 4.3], [-6, 3.2], [-2.6, 2.3], [-0.2, 1.5]]);
const END = route.getLength();
const left = (column: number) => -WIDTH / 2 + 0.16 + SIZE.width / 2 + column * (SIZE.width + 0.16);

export default function ScottSet() {
  const { clock, live, phase, narrow, reflective } = useSet();
  // Chapters before this one are over; chapters after it have not begun.
  const since = useMemo(() => (chapter: number, time: number) => (phase > chapter ? SETTLED : phase === chapter ? time : 0), [phase]);

  const kit = useMemo(() => {
    const main = layOut({ size: SIZE, columns: COLUMNS, kinds: KINDS, seed: 9 });
    main[FIRST] = { ...main[FIRST], ...tutoringRoom(SIZE, seeded(4)) };
    const wing = layOut({ size: SIZE, columns: 2, kinds: WING, seed: 17 }, WING_LEFT);
    const placed: PlacedRoom[] = [...main, ...wing];
    const inside = occupants(placed, looks("nurse", 60, CASUAL, 31));
    const scott = { ...creatorLook("nurse"), body: 1, low: "#26344a", height: 1.03, hair: [1.5, 1.2, 0.9] };
    const teaching = inside.creators.filter((item) => item.room === FIRST);
    const people: Extra[] = [...inside.people, ...teaching.map(({ x, y, z, heading }) => ({ x, y, z, heading, pose: "teach" as const, look: scott }))];
    const room = [...inside.room, ...teaching.map((item) => item.room)];
    const next = seeded(8);
    // His queue, waiting for an hour each. Once there is a building they go in.
    const goals: [number, number][] = [[left(1) - 0.2, -0.7], [left(3) + 0.1, -0.6], [left(0) + 0.5, -0.9], [left(4) - 0.4, -0.7], [left(0) - 0.3, -0.6], [left(3) - 0.7, -0.9], [left(1) + 0.7, -0.5], [left(4) + 0.5, -1]];
    const queue: Walker[] = goals.map(([x, z], rank) => {
      const start = END - 1.9 - rank * 0.82;
      return walker(route, { start, end: start + 0.01, lane: (rank % 2 ? 0.16 : -0.16) + (next() - 0.5) * 0.12, to: [x, z], via: [[x, 0.9]], facing: Math.PI + (next() - 0.5) * 1.4, delay: 4.6 + rank * 0.28 });
    });
    // Tutors and creators arriving for the third chapter.
    const arriving: Walker[] = Array.from({ length: narrow ? 8 : 11 }, (_, rank) => walker(route, { start: END - 5 - rank * 1.02, end: END - 1.2 - rank * 0.74, lane: (rank % 2 ? 0.4 : -0.4) + (next() - 0.5) * 0.2, facing: 0.5 + (next() - 0.5) * 0.5, delay: 0 }));
    return { placed, people, room, queue, arriving, crowd: [...looks("nurse", queue.length, CASUAL, 41), ...looks("nurse", arriving.length, [{ top: "#2b3340", low: "#2b3340" }, { top: "#e4e0d6", low: "#2b3340" }, { top: "#46505e", low: "#20252d" }], 44)] };
  }, [narrow]);

  const landing = useMemo(() => (index: number) => (index >= KINDS.length ? 1.4 + (index - KINDS.length) * 0.55 : 1.1 + ORDER.indexOf(index) * 0.2), []);
  const light = useMemo(() => (index: number, time: number) => {
    if (index === FIRST) return 1;
    const begun = since(index >= KINDS.length ? 2 : 1, time);
    return smoothstep(landing(index) + 0.75, landing(index) + 1.35, begun);
  }, [since, landing]);
  const state = useMemo(() => (index: number, time: number, out: RoomState) => {
    out.light = light(index, time);
    out.edge = index === FIRST ? smoothstep(1.2, 2.2, since(1, time)) : out.light;
    if (index === FIRST) return;
    const fall = Math.min(1, Math.max(0, (since(index >= KINDS.length ? 2 : 1, time) - landing(index)) / 0.85));
    out.drop = fall <= 0 ? 1 : 1 - easeSettle(fall);
  }, [light, since, landing]);
  const shown = useMemo(() => (index: number, time: number) => (light(kit.room[index], time) > 0.04 ? 1 : 0), [kit, light]);
  const place = useMemo(() => (index: number, time: number, out: Stance) => {
    const waiting = kit.queue[index];
    if (waiting) placeWalker(route, waiting, since(1, time), out);
    else {
      const begun = since(2, time);
      out.visible = phase === 2;
      placeWalker(route, kit.arriving[index - kit.queue.length], begun, out);
    }
    out.y = 0.14 * smoothstep(0.35, -0.1, out.z);
  }, [kit, since, phase]);

  const rented = useRef(1);
  const firstName = useRef(0);
  const secondName = useRef(0);
  const frame = useRef(0);
  useLiveFrame(() => {
    const time = clock.current;
    rented.current = 1 - smoothstep(0.1, 1.9, since(1, time));
    firstName.current = smoothstep(4.4, 5.4, since(1, time)) * (1 - smoothstep(0.5, 1.1, since(2, time)));
    secondName.current = smoothstep(1.2, 2, since(2, time));
    const rise = Math.min(1, Math.max(0, (since(2, time) - 3.8) / 1.1));
    frame.current = rise <= 0 ? 0 : easeSettle(rise);
  }, -4);
  const lampLevel = useMemo(() => {
    const near = [[0, 1], [FIRST], [3, 4], [5, 6, 11], [8, 9, 13], [15, 16, 17, 18]];
    return (lamp: number, time: number) => near[lamp].reduce((sum, room) => sum + light(room, time), 0) / near[lamp].length;
  }, [light]);

  const labels = useMemo<Label[]>(() => [
    [
      { text: "One room, one student an hour", wide: [1.2, 2.72, 0.3] as const, tall: [3.9, 2, 0.3] as const, from: 1.4 },
      { text: "Everyone else waits", wide: [-5.4, -0.2, 3.4] as const, tall: [-3.4, -0.2, 2.8] as const, from: 2.6, below: true },
    ],
    [
      { text: "Full-length tests", wide: [left(0), floorAt(SIZE, 2) - 0.75, 0.2] as const, tall: [left(0), floorAt(SIZE, 2) - 1.35, 0.2] as const, from: 5.6 },
      { text: "Question bank", wide: [left(3), floorAt(SIZE, 1) - 0.75, 0.2] as const, tall: [left(3), floorAt(SIZE, 1) - 1.35, 0.2] as const, from: 6 },
      { text: "Tutor marketplace", wide: [left(3), floorAt(SIZE, 3) - 0.75, 0.2] as const, tall: [left(3), floorAt(SIZE, 3) - 1.35, 0.2] as const, from: 6.4 },
    ],
    [
      { text: "More exams", wide: [WING_LEFT + 2, floorAt(SIZE, 2) - 0.75, 0.2] as const, from: 4.8 },
      { text: "Tutors and creators", wide: [-5.6, -0.2, 3.4] as const, tall: [-3.4, -0.2, 3.6] as const, from: 6.2, below: true },
    ],
  ][phase].map((label) => ({ ...label, wide: [...label.wide], tall: "tall" in label && label.tall ? [...label.tall] : undefined }) as Label), [phase]);

  return (
    <>
      <StoryCamera framing={FRAMINGS[phase]} />
      <LightRig lamps={LAMPS} key_={SPILL} fill={LAMPLIGHT} level={lampLevel} keyLevel={(time) => 0.25 + 0.75 * smoothstep(1.5, 5, since(1, time))} />
      <WetGround reach={[1, 2, 21, 15]} mirror={!reflective ? 0 : narrow ? 0.35 : 0.5} live={live} />
      <Rented level={rented} />
      <Rooms rooms={kit.placed} size={SIZE} state={state} />
      <Frame level={frame} />
      <CutLetters text="1500 Blueprint" height={0.95} depth={0.14} lit={LIT} side="#8f7a14" position={[0, ROOF + 0.85, -0.4]} level={firstName} />
      <CutLetters text="PrepBlu" height={1.1} depth={0.14} lit={LIT} side="#8f7a14" position={[0, ROOF + 0.95, -0.4]} level={secondName} />
      <Extras family="nurse" people={kit.people} lift={0.16} shown={shown} />
      <Crowd family="nurse" people={kit.crowd} place={place} />
      <Labels labels={labels} />
    </>
  );
}
