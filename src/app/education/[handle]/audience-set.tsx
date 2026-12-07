"use client";

/* The opening: everyone who follows the creator, gathered around a clearing. On a wide
   screen the creator's name fills it and they stand at its far edge; on a phone the
   name is below the picture, so they take the middle. */

import { useMemo } from "react";
import type { Outfit } from "@/lib/education";
import { RingLight } from "./creator-corner";
import { seeded, WetGround } from "./night-kit";
import { creatorLook, Crowd, Extras, looks, type Extra, type Family, type Pose, type Stance } from "./people";
import { LightRig, StoryCamera, useSet, type Beam, type Framing, type Lamp } from "./story-kit";

type Clearing = { across: number; deep: number; rows: number; creator: [number, number] };
const WIDE: Clearing = { across: 12.2, deep: 11.4, rows: 5, creator: [0, -9.7] };
const TALL: Clearing = { across: 3.6, deep: 3.4, rows: 5, creator: [0, 0] };

function gather(family: Family, outfits: Outfit[], clearing: Clearing): Extra[] {
  const next = seeded(27);
  const spots: [number, number][] = [];
  for (let row = 0; row < clearing.rows; row++) {
    const a = clearing.across + row * 1.35;
    const b = clearing.deep + row * 1.35;
    const around = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    const count = Math.floor(around / (1.02 + row * 0.07));
    for (let index = 0; index < count; index++) {
      const angle = ((index + (row % 2) * 0.5 + (next() - 0.5) * 0.42) / count) * Math.PI * 2;
      const out = 1 + (next() - 0.5) * 0.07;
      spots.push([Math.cos(angle) * a * out, Math.sin(angle) * b * out]);
    }
  }
  const people = looks(family, spots.length, outfits, 6);
  return spots.map(([x, z], index) => {
    const draw = next();
    const pose: Pose = draw < 0.34 ? "phone" : draw < 0.5 ? "film" : draw < 0.68 ? "stand" : draw < 0.86 ? "listen" : "relax";
    const heading = Math.atan2(clearing.creator[0] - x, clearing.creator[1] - z);
    return { look: people[index], pose, x, y: 0, z, heading: heading + (next() - 0.5) * 0.5 };
  });
}

const FRAMING: Framing = {
  wide: { target: [0, 0, -0.4], from: [0, 0.92, 1], width: 31, height: 20.6, rise: -0.03 },
  tall: { target: [0, 0.6, 0], from: [0, 0.62, 1], width: 13.5, height: 9, rise: -0.1 },
  side: 0,
  push: 0.16,
};
const PALE = "#e6eeff";

export default function AudienceSet({ family, outfits }: { family: Family; outfits: Outfit[] }) {
  const { live, narrow, reflective } = useSet();
  const clearing = narrow ? TALL : WIDE;
  const people = useMemo(() => gather(family, outfits, clearing), [family, outfits, clearing]);
  const [x, z] = clearing.creator;
  const creator = useMemo(() => [creatorLook(family)], [family]);
  const place = useMemo(() => (_: number, __: number, out: Stance) => { Object.assign(out, { x, z, heading: 0.5 }); }, [x, z]);
  const lights = useMemo(() => {
    const overhead: Beam = { at: [x - 5, 15, z - 9], aim: [x, 0, z + 5], color: PALE, power: 900, reach: 44, angle: 0.95, soft: 1 };
    const onCreator: Beam = { at: [x + 1.5, 9, z + 6], aim: [x, 0.8, z], color: "#fff3d0", power: 420, reach: 18, angle: 0.2, soft: 1 };
    const lamps: Lamp[] = [
      { at: [x + 0.75, 1.6, z + 0.75], color: "#f4f7ff", power: 9, reach: 7 },
      { at: [x, 2.6, z + 0.2], color: "#ffd24a", power: 16, reach: 9 },
      { at: [-clearing.across - 2, 5, 3], color: "#cfdcf5", power: 34, reach: 17 },
      { at: [clearing.across + 2, 5, 3], color: "#cfdcf5", power: 34, reach: 17 },
    ];
    return { overhead, onCreator, lamps };
  }, [x, z, clearing]);
  return (
    <>
      <StoryCamera framing={FRAMING} />
      <LightRig lamps={lights.lamps} key_={lights.overhead} fill={lights.onCreator} moon={0.5} />
      <WetGround reach={[0, 0, clearing.across + 10, clearing.deep + 10]} mirror={!reflective ? 0 : narrow ? 0.3 : 0.4} live={live} />
      <Extras family={family} people={people} lite />
      <Crowd family={family} people={creator} place={place} />
      <RingLight position={[x + 0.95, 0, z + 1.25]} turn={Math.PI + 0.65} />
    </>
  );
}
