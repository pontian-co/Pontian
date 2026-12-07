"use client";

/* Where the creator is now. They film on one side of the street, their sign sends
   their followers across it, and someone else's lobby fills up. */

import { useMemo, useRef } from "react";
import type { StreetStory } from "@/lib/education";
import { Marquee, RingLight } from "./creator-corner";
import { seeded, WetGround } from "./night-kit";
import { creatorLook, Crowd, looks, type Stance } from "./people";
import { DOOR, LOBBY_LAMPS, RivalBuilding, SPILL } from "./rival-building";
import { Labels, LightRig, StoryCamera, useLiveFrame, useSet, type Beam, type Framing, type Label, type Lamp } from "./story-kit";
import { passed, path, placeWalker, walker, type Walker } from "./walking";

const CREATOR = { x: -4.5, z: 8.3, heading: -1.2 };
const CAMERA = { x: -6.05, z: 8.85, turn: 1.94 };
const INSIDE = 5;

const route = path([[-31, 10.6], [-22, 9.2], [-14, 7.2], [-8, 5.4], [-3.6, 3.9], [-0.4, 2.5], [1.2, 1.35], [DOOR.x, 0.2], [DOOR.x, -0.7]]);
const TO_DOOR = route.getLength();

// Places to stand in the lobby, filled from the back so nobody walks through anyone.
const SPOTS: [number, number][] = [
  [5.3, -3.7], [3.6, -5.2], [-3.9, -5.4], [6.6, -2.6], [-1.6, -5.6], [1.3, -5.7], [4.3, -2.7], [-3.4, -3.9], [2.7, -4.2], [-0.5, -4.5],
  [5.5, -1.5], [-1.9, -3.4], [1.0, -3.9], [3.5, -1.5], [-3.5, -2.2], [0.1, -2.9], [6.9, -1.2], [-1.5, -1.8], [2.9, -2.8], [-0.1, -1.3],
];

function castStreet(entering: number, waiting: number, story: StreetStory) {
  const next = seeded(14);
  const seated = SPOTS.slice(0, INSIDE).map(([x, z]) => ({ x, z, heading: Math.atan2(5.4 - x, -4.9 - z) + (next() - 0.5) * 1.6 }));
  const walkers: Walker[] = Array.from({ length: entering + waiting }, (_, rank) => {
    const lane = (rank % 2 ? 0.43 : -0.43) + (next() - 0.5) * 0.24;
    const start = TO_DOOR - 1.4 - rank * 0.86 - next() * 0.3;
    if (rank >= entering) return walker(route, { start, end: TO_DOOR - 1.5 - (rank - entering) * 0.66, lane, facing: (next() - 0.5) * 0.5 });
    const [x, z] = SPOTS[INSIDE + rank];
    return walker(route, { start, end: TO_DOOR, lane, to: [x, z], via: [[DOOR.x + lane * 1.5 + (x - DOOR.x) * 0.2, -1.2 + (z + 1.2) * 0.25]], facing: Math.atan2(4.5 - x, -4.9 - z) + (next() - 0.5) * 2.2 });
  });
  return { seated, walkers, people: [...looks("nurse", INSIDE + walkers.length, story.outfits, 3), creatorLook("nurse")] };
}

const FRAMING: Framing = {
  wide: { target: [-0.9, 4.5, 2.2], from: [-0.46, 0.185, 0.88], width: 18.2, height: 13.6 },
  tall: { target: [-2, 3.5, 2.6], from: [-0.6, 0.21, 0.8], width: 15.6, height: 12 },
  side: 1,
};
const LAMPS: Lamp[] = [
  ...LOBBY_LAMPS,
  { at: [-6.7, 2.2, 3.9], color: "#ffd24a", power: 13, reach: 9 },
  { at: [-5.77, 1.6, 8.74], color: "#f4f7ff", power: 5.5, reach: 5 },
];
const ON_CREATOR: Beam = { at: [-8.5, 5.5, 13], aim: [CREATOR.x, 1, CREATOR.z], color: "#fff6e0", power: 170, reach: 14, angle: 0.2, soft: 1 };

export default function StreetSet({ story }: { story: StreetStory }) {
  const { clock, live, narrow, reflective } = useSet();
  const entering = narrow ? 10 : 14;
  const waiting = narrow ? 12 : 14;
  const cast = useMemo(() => castStreet(entering, waiting, story), [entering, waiting, story]);
  const total = useRef(0);
  useLiveFrame(() => {
    const sold = cast.walkers.filter((person) => person.after && passed(person, person.end - 0.5, clock.current)).length;
    total.current = (INSIDE + sold) * story.price;
  }, -4);
  const place = useMemo(() => (index: number, time: number, out: Stance) => {
    const person = cast.walkers[index - cast.seated.length];
    if (person) placeWalker(route, person, time, out);
    else Object.assign(out, cast.seated[index] ?? CREATOR);
  }, [cast]);
  // The first sits on the lobby glass under the ticker; the second at the creator's feet,
  // clear of the queue behind them.
  const labels = useMemo<Label[]>(() => [
    { text: story.labels[0], wide: [6.2, 2.95, 0.3], tall: [6.4, 2.5, 0.3], from: 9 },
    { text: story.labels[1], wide: [CREATOR.x, -0.25, CREATOR.z], from: 10.6, below: true },
  ], [story]);

  return (
    <>
      <StoryCamera framing={FRAMING} />
      <LightRig lamps={LAMPS} key_={SPILL} fill={ON_CREATOR} />
      <WetGround reach={[-1.5, 1, 19, 15]} mirror={!reflective ? 0 : narrow ? 0.35 : 0.5} live={live} />
      <RivalBuilding name={story.rival} ticker={story.ticker} total={total} />
      <Marquee code={story.code} position={[-7.3, 0, 2.7]} turn={-0.36} />
      <RingLight position={[CAMERA.x, 0, CAMERA.z]} turn={CAMERA.turn} />
      <Crowd family="nurse" people={cast.people} place={place} />
      <Labels labels={labels} />
    </>
  );
}
