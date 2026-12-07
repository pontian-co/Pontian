"use client";

/* What the creator could have: the same street and the same followers, walking into a
   building with the creator's sign on it. One room for each part of the platform. */

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { box, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { metal } from "@/app/(landing)/industries/[industry]/stage";
import type { StreetStory } from "@/lib/education";
import { Marquee, RingLight } from "./creator-corner";
import { CutLetters, OWNED, seeded, smoothstep, WetGround } from "./night-kit";
import { layOut, occupants, Rooms, span, type RoomState } from "./owned-building";
import { creatorLook, Crowd, Extras, looks, type Extra, type Stance } from "./people";
import { Ticker } from "./rival-building";
import type { Size } from "./rooms";
import type { RoomPlan } from "./stage";
import { Labels, LightRig, StoryCamera, useLiveFrame, useSet, type Beam, type Framing, type Label, type Lamp } from "./story-kit";
import { passed, path, placeWalker, walker, type Walker } from "./walking";

const SIZE: Size = { width: 4.3, height: 3.2, depth: 4.2 };
const COLUMNS = 3;
const LEFT = -5.2;
const WIDTH = span({ size: SIZE, columns: COLUMNS });
const MIDDLE = LEFT + WIDTH / 2;
const ROOF = 6.92;

// The way in is the middle of the ground floor, so it goes to the part used every day,
// and the creator's own room goes above it.
function arrange(rooms: RoomPlan[]) {
  const rest = [...rooms];
  const take = (icon: RoomPlan["icon"]) => rest.splice(Math.max(0, rest.findIndex((room) => room.icon === icon)), 1)[0];
  const entrance = take("daily");
  const stage = take("live");
  return [rest[0], entrance, rest[1], rest[2], stage, rest[3]];
}
const TURN = [1.7, 0.3, 3, 4.3, 6.9, 5.6];

const route = path([[-31, 10.6], [-22, 9.2], [-14, 7.2], [-8, 5.4], [-3.6, 4.1], [-0.4, 2.9], [1.1, 1.7], [MIDDLE, 0.6], [MIDDLE, -0.4]]);
const TO_DOOR = route.getLength();
const SPOTS: [number, number][] = [[-1.5, -2.9], [1.4, -3], [-0.5, -3.1], [0.5, -2.4], [-1.4, -1.8], [1.5, -1.7], [-0.4, -1.6], [0.6, -1.1]];

const FRAMING: Framing = {
  wide: { target: [-0.1, 3.9, 1.8], from: [-0.2, 0.14, 0.97], width: 16.4, height: 11.4 },
  tall: { target: [-1.5, 3.4, 2.2], from: [-0.22, 0.17, 0.95], width: 17.6, height: 11 },
  side: 1,
};
const SPILL: Beam = { at: [MIDDLE, 6.4, 0.7], aim: [MIDDLE - 0.8, 0, 4.6], color: "#ffdc98", power: 230, reach: 30, angle: 1.15 };
const FRONT: Beam = { at: [-13, 7, 14], aim: [-2, 0.5, 4], color: "#e8edf8", power: 210, reach: 30, angle: 0.5, soft: 1 };
const LIT = new THREE.Color(OWNED).multiplyScalar(1.7);

export default function OwnSet({ story, rooms }: { story: StreetStory; rooms: RoomPlan[] }) {
  const { clock, live, narrow, reflective } = useSet();
  const entering = narrow ? 6 : 8;
  const waiting = narrow ? 11 : 14;
  const kit = useMemo(() => {
    const plan = arrange(rooms);
    const placed = layOut({ size: SIZE, columns: COLUMNS, kinds: plan.map((room) => room.icon), names: plan.map((room) => room.name), seed: 5 }, LEFT);
    const inside = occupants(placed, looks("nurse", 40, story.outfits, 12));
    const me = creatorLook("nurse");
    const people: Extra[] = [...inside.people, ...inside.creators.map(({ x, y, z, heading }) => ({ x, y, z, heading, pose: "teach" as const, look: me }))];
    const room = [...inside.room, ...inside.creators.map((item) => item.room)];
    const next = seeded(21);
    const walkers: Walker[] = Array.from({ length: entering + waiting }, (_, rank) => {
      const lane = (rank % 2 ? 0.43 : -0.43) + (next() - 0.5) * 0.22;
      const start = TO_DOOR - 1.6 - rank * 0.86 - next() * 0.3;
      if (rank >= entering) return walker(route, { start, end: TO_DOOR - 1.2 - (rank - entering) * 0.66, lane, facing: (next() - 0.5) * 0.5 });
      const [x, z] = SPOTS[rank];
      return walker(route, { start, end: TO_DOOR, lane, to: [MIDDLE + x, z], facing: Math.PI + (next() - 0.5) * 1.1 });
    });
    const lamps: Lamp[] = placed.map(({ at }) => ({ at: [at[0], at[1] + 2.3, 2.3], color: "#ffe4b8", power: 25, reach: 9 }));
    return { placed, people, room, walkers, crowd: looks("nurse", walkers.length, story.outfits, 3), lamps, studio: inside.creators[0] };
  }, [rooms, story, entering, waiting]);

  const light = useMemo(() => (room: number, time: number) => smoothstep(TURN[room], TURN[room] + 0.8, time), []);
  const state = useMemo(() => (index: number, time: number, out: RoomState) => { out.light = out.edge = light(index, time); }, [light]);
  const shown = useMemo(() => (index: number, time: number) => (light(kit.room[index], time) > 0.04 ? 1 : 0), [kit, light]);
  const place = useMemo(() => (index: number, time: number, out: Stance) => {
    placeWalker(route, kit.walkers[index], time, out);
    out.y = 0.14 * smoothstep(0.35, -0.1, out.z);
  }, [kit]);
  const members = useRef(0);
  const sign = useRef(0);
  const studio = useRef<THREE.Group>(null);
  useLiveFrame(() => {
    const here = kit.room.filter((room) => light(room, clock.current) > 0.5).length - (light(4, clock.current) > 0.5 ? 1 : 0);
    members.current = Math.max(0, here) + kit.walkers.filter((person) => person.after && passed(person, person.end, clock.current)).length;
    sign.current = smoothstep(0.2, 1.4, clock.current);
    if (studio.current) studio.current.visible = light(4, clock.current) > 0.3;
  }, -4);
  const labels = useMemo<Label[]>(() => [
    { text: story.own.labels[0], wide: [-3.2, -0.25, 6.2], tall: [-6.4, -0.2, 5.6], from: 8.4, below: true },
    { text: story.own.labels[1], wide: [5.4, -0.25, 3.4], tall: [7.6, -0.2, 2.6], from: 9.6, below: true },
  ], [story]);
  const posts = useMemo(() => ({ geometry: merge([-5, -2.6, 0, 2.6, 5].map((x) => box([MIDDLE + x - 0.04, MIDDLE + x + 0.04], [ROOF, ROOF + 1.9], [-0.62, -0.54], 0.01))), material: metal("#3a3d41", 0.5) }), []);

  return (
    <>
      <StoryCamera framing={FRAMING} />
      <LightRig lamps={kit.lamps} key_={SPILL} fill={FRONT} level={light} keyLevel={(time) => 0.2 + 0.8 * smoothstep(0.3, 6, time)} />
      <WetGround reach={[-1.5, 2, 19, 15]} mirror={!reflective ? 0 : narrow ? 0.35 : 0.5} live={live} />
      <Rooms rooms={kit.placed} size={SIZE} state={state} />
      <mesh geometry={posts.geometry} material={posts.material} />
      <Ticker message={story.own.ticker} total={members} money={false} position={[MIDDLE, ROOF + 0.36, 0.06]} />
      <CutLetters text={story.own.sign} height={0.8} depth={0.14} lit={LIT} side="#8f7a14" position={[MIDDLE, ROOF + 1.5, -0.5]} level={sign} />
      <Marquee code={story.code} position={[-6.9, 0, 3]} turn={-0.3} />
      {kit.studio && <group ref={studio}><RingLight position={[kit.studio.x - 0.95, kit.studio.y - 0.3, kit.studio.z + 0.75]} turn={Math.PI - 0.9} /></group>}
      <Extras family="nurse" people={kit.people} lift={0.16} shown={shown} />
      <Crowd family="nurse" people={kit.crowd} place={place} />
      <Labels labels={labels} />
    </>
  );
}
