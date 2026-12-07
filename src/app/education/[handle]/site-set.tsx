"use client";

/* An engineer's version of the story, in two chapters on one river. First his work lies
   about in a yard while his sign sends everyone over someone else's bridge. Then the
   same seventeen pieces go up as a bridge of his own. */

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { box, cylinder, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { beat, easeInOut, grain, matte, metal, paint, type Point } from "@/app/(landing)/industries/[industry]/stage";
import type { SiteStory } from "@/lib/education";
import { BANK, bridgePieces, BUILT_BY, DECK, EDGE, pathHeight, RAMP, WATER, WIDE, type Piece } from "./bridge-parts";
import { CutLetters, drawn, fontFamily, OWNED, smoothstep, WetGround } from "./night-kit";
import { creatorLook, Crowd, looks, type Stance } from "./people";
import { LedBoard } from "./led-board";
import { Labels, LightRig, SETTLED, StoryCamera, useLiveFrame, useSet, type Beam, type Framing, type Label, type Lamp } from "./story-kit";
import { path, placeWalker, SPEED, walker } from "./walking";

const RIVAL_Z = -13.5;
const RIVAL_DECK = 1.3;
const FOOT = -EDGE - 1.1 - RAMP;

const FRAMINGS: Framing[] = [
  { wide: { target: [-15.6, 2.2, -3.4], from: [-0.26, 0.35, 0.9], width: 28.5, height: 16.4 }, tall: { target: [-14, 1.6, -3], from: [-0.3, 0.42, 0.86], width: 25, height: 16 }, side: 1 },
  { wide: { target: [-7.4, 1.9, 0], from: [-0.66, 0.3, 0.72], width: 28, height: 14 }, tall: { target: [-9, 1.4, 0], from: [-0.72, 0.36, 0.68], width: 27, height: 15 }, side: 1 },
];

/* Banks: sheet piles holding back each side of the river. */

function pileWall(x: number, top: number, side: 1 | -1) {
  const piles: THREE.BufferGeometry[] = [];
  for (let index = 0; index < 116; index++) {
    const z = -20 + index * 0.42;
    const out = index % 2 ? 0.16 : 0;
    piles.push(box([x + side * (-0.1 + out) - 0.03, x + side * (-0.1 + out) + 0.03], [WATER - 1, top - 0.12], [z, z + 0.42], 0.004));
    piles.push(box([x + side * -0.1 - 0.02 + Math.min(0, side * 0.16), x + side * -0.1 + 0.02 + Math.max(0, side * 0.16)], [WATER - 1, top - 0.12], [z - 0.012, z + 0.012], 0.003));
  }
  return piles;
}

function buildBanks() {
  return {
    piles: merge([...pileWall(-EDGE - 0.15, BANK, 1), ...pileWall(EDGE + 0.15, DECK, -1)]),
    caps: merge([box([-EDGE - 0.65, -EDGE + 0.08], [BANK - 0.16, BANK + 0.02], [-20, 28], 0.02), box([EDGE - 0.08, EDGE + 0.65], [DECK - 0.16, DECK + 0.02], [-20, 28], 0.02)]),
  };
}

/* Someone else's bridge. */

function buildRival() {
  const z = RIVAL_Z;
  const body: THREE.BufferGeometry[] = [
    box([-EDGE - 1.4, EDGE + 1.4], [RIVAL_DECK - 0.28, RIVAL_DECK], [z - 2.1, z + 2.1], 0.02),
    box([-EDGE - 0.6, EDGE + 0.6], [RIVAL_DECK - 1.1, RIVAL_DECK - 0.28], [z + 1.3, z + 1.7], 0.02), box([-EDGE - 0.6, EDGE + 0.6], [RIVAL_DECK - 1.1, RIVAL_DECK - 0.28], [z - 1.7, z - 1.3], 0.02),
  ];
  for (const x of [-EDGE / 3, EDGE / 3]) body.push(box([x - 0.5, x + 0.5], [WATER - 1, RIVAL_DECK - 1.1], [z - 1.9, z + 1.9], 0.04));
  const rails: THREE.BufferGeometry[] = [];
  const lamps: THREE.BufferGeometry[] = [];
  for (const side of [-2, 2]) {
    rails.push(box([-EDGE - 1.2, EDGE + 1.2], [RIVAL_DECK + 0.98, RIVAL_DECK + 1.04], [z + side - 0.03, z + side + 0.03], 0.006), box([-EDGE - 1.2, EDGE + 1.2], [RIVAL_DECK + 0.5, RIVAL_DECK + 0.53], [z + side - 0.015, z + side + 0.015], 0.004));
    for (let index = 0; index <= 18; index++) { const x = -EDGE - 1.1 + (index * (EDGE * 2 + 2.2)) / 18; rails.push(box([x - 0.025, x + 0.025], [RIVAL_DECK, RIVAL_DECK + 1], [z + side - 0.025, z + side + 0.025], 0.004)); }
  }
  for (const x of [-9, -3, 3, 9]) {
    rails.push(cylinder(0.05, 4.2, "y", [x, RIVAL_DECK + 2.1, z - 1.9], 12), box([x - 0.04, x + 0.04], [RIVAL_DECK + 4.14, RIVAL_DECK + 4.22], [z - 1.9, z - 0.7], 0.01));
    lamps.push(box([x - 0.09, x + 0.09], [RIVAL_DECK + 4.1, RIVAL_DECK + 4.14], [z - 1.2, z - 0.7], 0.006));
  }
  return { body: merge(body), rails: merge(rails), lamps: merge(lamps) };
}

/* The pieces, resting on timber or flying to their places. */

const from = new THREE.Quaternion();
const to = new THREE.Quaternion();
const euler = new THREE.Euler();

function Pieces({ pieces, since }: { pieces: Piece[]; since: (time: number) => number }) {
  const { clock } = useSet();
  const groups = useRef<(THREE.Group | null)[]>([]);
  const kit = useMemo(() => ({
    steel: paint(OWNED, 0.4), concrete: grain(matte("#a9aba8", 0.86), [3, 3, 3], 0.1), mark: new THREE.MeshBasicMaterial({ color: new THREE.Color(OWNED).multiplyScalar(0.95) }),
    cable: metal("#9aa0a4", 0.4), line: new THREE.CylinderGeometry(0.014, 0.014, 24, 6).translate(0, 12, 0),
  }), []);
  useLiveFrame(() => {
    const time = since(clock.current);
    pieces.forEach((piece, index) => {
      const group = groups.current[index];
      if (!group) return;
      const u = beat(time, piece.start, piece.start + 1.75);
      const across = easeInOut(beat(u, 0.16, 0.86));
      const { yard, built } = piece;
      group.position.set(...(yard.at.map((value, axis) => value + (built.at[axis] - value) * across) as Point));
      group.position.y += Math.sin(Math.PI * u) ** 1.3 * 4.6;
      from.setFromEuler(euler.set(...yard.turn));
      to.setFromEuler(euler.set(...built.turn));
      group.quaternion.slerpQuaternions(from, to, easeInOut(beat(u, 0.1, 0.7)));
      const cable = group.parent?.children[index * 2 + 1];
      if (cable) { cable.visible = u > 0.02 && u < 0.97; cable.position.copy(group.position); cable.position.y += 0.3; }
    });
  }, -1);
  return (
    <group>
      {pieces.flatMap((piece, index) => [
        <group key={index} ref={(node) => { groups.current[index] = node; }}>
          {piece.parts.steel && <mesh geometry={piece.parts.steel} material={kit.steel} castShadow receiveShadow />}
          {piece.parts.bars && <mesh geometry={piece.parts.bars} material={kit.cable} />}
          {piece.parts.concrete && <mesh geometry={piece.parts.concrete} material={kit.concrete} castShadow receiveShadow />}
          {piece.parts.mark && <mesh geometry={piece.parts.mark} material={kit.mark} />}
        </group>,
        <mesh key={`cable-${index}`} geometry={kit.line} material={kit.cable} visible={false} />,
      ])}
    </group>
  );
}

// Timber under everything in the yard, and a price on a few of the pieces.
const TAGGED: Piece["kind"][] = ["pier", "span", "rail", "span", "gate", "ramp"];

function YardBits({ pieces, tags, level }: { pieces: Piece[]; tags: string[]; level: { current: number } }) {
  const gl = useThree((state) => state.gl);
  const group = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const timbers: THREE.BufferGeometry[] = [];
    pieces.forEach(({ kind, yard }, index) => {
      const [x, , z] = yard.at;
      if (kind === "rail" && index % 10 !== 5) return;
      const reach = kind === "span" ? 1.6 : kind === "pier" ? 1.2 : kind === "gate" ? 1.4 : 0.8;
      const centre = kind === "pier" ? x - 1.9 : kind === "gate" ? x + 1.7 : x;
      const deep = kind === "pier" ? 0.8 : kind === "rail" ? 0.6 : 1.9;
      for (const side of [-reach, reach]) timbers.push(box([centre + side - 0.1, centre + side + 0.1], [BANK, BANK + 0.16], [z - deep, z + deep], 0.012));
    });
    const family = fontFamily(gl.domElement);
    const used = new Set<number>();
    const cards = tags.map((tag, index) => {
      const found = pieces.findIndex((piece, at) => piece.kind === TAGGED[index] && !used.has(at) && (index !== 3 || at !== [...used].at(-1)));
      used.add(found);
      const { yard, kind } = pieces[found];
      const texture = drawn(256, 150, (context, width, height) => {
        context.fillStyle = tag === "Free" ? "#f6f4ec" : "#f6f4ec";
        context.fillRect(0, 0, width, height);
        context.fillStyle = "#1a1c20";
        context.font = `700 ${tag.length > 3 ? 84 : 100}px ${family}`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(tag, width / 2, height / 2 + 6);
      });
      const ahead = kind === "span" ? 2.3 : kind === "ramp" ? 2.2 : kind === "gate" ? 2.2 : 1.35;
      return { at: [yard.at[0] + (kind === "gate" ? 1.7 : kind === "pier" ? -1.9 : 0), BANK, yard.at[2] + ahead] as Point, texture, material: new THREE.MeshBasicMaterial({ map: texture, color: "#e4e4e4" }) };
    });
    return { timber: merge(timbers), wood: grain(matte("#8a6a48", 0.9), [9, 9, 2], 0.2), cards, stake: matte("#6b5238"), post: box([-0.025, 0.025], [0, 1], [-0.03, -0.005], 0.004) };
  }, [pieces, tags, gl]);
  useEffect(() => () => { kit.timber.dispose(); kit.post.dispose(); kit.cards.forEach(({ texture, material }) => { texture.dispose(); material.dispose(); }); }, [kit]);
  useLiveFrame(() => { if (group.current) { group.current.visible = level.current > 0.01; group.current.position.y = (level.current - 1) * 1.6; } }, -1);
  return (
    <group ref={group}>
      <mesh geometry={kit.timber} material={kit.wood} castShadow receiveShadow />
      {kit.cards.map(({ at, material }, index) => (
        <group key={index} position={at} rotation={[-0.12, -0.2, 0]}>
          <mesh geometry={kit.post} material={kit.stake} castShadow />
          <mesh position={[0, 1.12, 0]} material={material}><planeGeometry args={[1.5, 0.88]} /></mesh>
        </group>
      ))}
    </group>
  );
}

function LightTower({ position }: { position: Point }) {
  const kit = useMemo(() => {
    const lamps: THREE.BufferGeometry[] = [];
    const heads: THREE.BufferGeometry[] = [];
    for (const x of [-0.62, -0.21, 0.21, 0.62]) { heads.push(box([x - 0.18, x + 0.18], [6.5, 6.86], [-0.1, 0.04], 0.02)); lamps.push(box([x - 0.15, x + 0.15], [6.53, 6.83], [0.04, 0.05], 0.004)); }
    return {
      body: merge([box([-0.7, 0.7], [0.35, 1.25], [-0.5, 0.5], 0.05), ...[-0.62, 0.62].map((x) => cylinder(0.28, 0.16, "x", [x * 1.2, 0.28, 0], 20)), cylinder(0.05, 5.4, "y", [0, 3.9, 0], 12), ...heads]),
      lamps: merge(lamps), metal: metal("#5a5f64", 0.5), glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.2, 5.6) }),
    };
  }, []);
  return <group position={position} rotation={[0, 0.75, 0]}><mesh geometry={kit.body} material={kit.metal} castShadow /><mesh geometry={kit.lamps} material={kit.glow} /></group>;
}

/* Who goes where */

const away = path([[-42, 9.6], [-32, 9.4], [-22, 9.3], [-15.6, 8], [-12.4, 4.6], [-11.9, -1], [-12.1, -7], [-12.6, -11], [-11, -13.2], [-7, RIVAL_Z], [0, RIVAL_Z], [10, RIVAL_Z], [24, RIVAL_Z - 0.6]]);
const over = path([[-46, 7.5], [-36, 5], [-28, 1.8], [FOOT - 0.6, 0], [-EDGE, 0], [0, 0], [EDGE, 0], [EDGE + 6, -0.2], [EDGE + 18, -1.5]]);
const AWAY = away.getLength();
const OVER = over.getLength();
const buying = path([[-15.7, 2], [-15.3, 5.4], [-17, 9.6], [-21, 11.2], [-30, 12], [-44, 13.4]]);
const buyer = walker(buying, { start: 0, end: buying.getLength(), lane: 0, facing: 0, delay: 1.2 });
// The ramp's foot, where everyone waits until there is something to cross.
const GATHER = (() => { let best = 0; for (let metre = 0; metre < OVER; metre += 0.25) if (over.getPointAt(metre / OVER).x < FOOT - 0.9) best = metre; return best; })();

const spotAt = new THREE.Vector3();
const way = new THREE.Vector3();

const COOL = new THREE.Color(1.3, 1.37, 1.46);
const LIT = new THREE.Color(OWNED).multiplyScalar(1.7);
const SOFT = new THREE.Color(OWNED).multiplyScalar(1.3);
const FLOOD: Beam = { at: [-36, 15, 15], aim: [-20.5, 0, -2], color: "#eef3ff", power: 700, reach: 64, angle: 0.62, soft: 0.8 };
const FLOOD_ON: Beam = { at: [-15, 10, 15], aim: [-3, 0, 0], color: "#f3f1ea", power: 620, reach: 60, angle: 0.9, soft: 1 };
const FILL: Beam = { at: [-10, 8, 12], aim: [-13.5, 1, 3], color: "#fff6e0", power: 190, reach: 24, angle: 0.36, soft: 1 };
const FILL_ON: Beam = { at: [8, 9, 14], aim: [7, 0.5, 0], color: "#ffe9bd", power: 260, reach: 40, angle: 0.6, soft: 1 };
const LAMPS: Lamp[][] = [
  [...[-9, -3, 3, 9].map((x): Lamp => ({ at: [x, RIVAL_DECK + 3.7, RIVAL_Z - 0.6], color: "#e6eeff", power: 30, reach: 9 })), { at: [-14.6, 3.2, 5.4], color: "#ffd24a", power: 10, reach: 7 }, { at: [-24, 4, 1], color: "#dfe8ff", power: 18, reach: 14 }],
  [{ at: [-4, 4.4, 3.4], color: "#ffd24a", power: 11, reach: 10 }, { at: [3, 4.4, 3.4], color: "#ffd24a", power: 11, reach: 10 }, { at: [-EDGE - 0.4, 4.2, 0], color: "#ffd24a", power: 9, reach: 8 }, { at: [EDGE + 3.4, 3.8, 1.6], color: "#ffd24a", power: 15, reach: 10 }, { at: [FOOT, 3.2, 2.6], color: "#ffe4b8", power: 16, reach: 9 }],
];

export default function SiteSet({ story }: { story: SiteStory }) {
  const { clock, life, live, phase, narrow, reflective } = useSet();
  const built = phase === 1;
  const since = useMemo(() => (time: number) => (built ? time : 0), [built]);
  const kit = useMemo(() => {
    const pieces = bridgePieces();
    const count = narrow ? 24 : 32;
    const walkers = looks("engineer", count, story.outfits, 9);
    const customer = looks("engineer", 1, story.outfits, 2);
    const parcel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.12).translate(0.14, 0, 0), paint(OWNED, 0.45));
    parcel.castShadow = true;
    return { pieces, count, crowd: [...walkers, ...customer, creatorLook("engineer")], held: { person: count, item: parcel }, banks: buildBanks(), rival: buildRival() };
  }, [story, narrow]);
  const materials = useMemo(() => ({
    piles: metal("#4b4743", 0.72), cap: grain(matte("#9a9c99", 0.88), [2, 2, 2], 0.1), stone: grain(matte("#7d8185", 0.86), [1.6, 1.6, 1.6], 0.1), rail: metal("#6f757a", 0.45), lamp: new THREE.MeshBasicMaterial(),
  }), []);

  const yard = useRef(1);
  const rival = useRef(1);
  const sign = useRef(0);
  const ends = useRef(0);
  const lampColor = useMemo(() => new THREE.Color(), []);
  const lampMesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>(null);
  useLiveFrame(() => {
    const time = since(clock.current);
    yard.current = 1 - smoothstep(4, 5.6, time);
    rival.current = built ? 0.12 + 0.88 * (1 - smoothstep(0, 1, time)) : 1;
    sign.current = smoothstep(BUILT_BY - 0.4, BUILT_BY + 0.7, time);
    ends.current = smoothstep(0.4, 1.6, time);
    lampMesh.current?.material.color.copy(lampColor.setRGB(4.4, 4.6, 5)).multiplyScalar(rival.current ** 2);
  }, -4);

  const place = useMemo(() => (index: number, time: number, out: Stance) => {
    if (index === kit.count + 1) { Object.assign(out, built ? { x: FOOT - 0.4, y: BANK, z: 2.9, heading: -0.5 } : { x: -14.9, y: BANK, z: 4.2, heading: 0.1 }); return; }
    if (index === kit.count) {
      out.visible = !built && time < 14;
      placeWalker(buying, buyer, time, out);
      out.y = BANK;
      return;
    }
    const route = built ? over : away;
    const length = built ? OVER : AWAY;
    const gap = length / kit.count;
    const lane = (index % 2 ? 0.5 : -0.5) + Math.sin(index * 7.3) * 0.16;
    const going = built ? Math.max(0, time - BUILT_BY) * SPEED : life.current * SPEED;
    // Crossing never stops: whoever leaves at one end comes back into the dark at the other.
    const queueing = built && time < SETTLED;
    const metres = THREE.MathUtils.euclideanModulo((queueing ? GATHER - index * 0.82 : index * gap) + going, length);
    route.getPointAt(metres / length, spotAt);
    route.getTangentAt(metres / length, way);
    out.x = spotAt.x + way.z * lane;
    out.z = spotAt.z - way.x * lane;
    out.heading = Math.atan2(way.x, way.z);
    out.walked = going;
    out.moving = built ? smoothstep(0, 0.5, going) : 1;
    out.y = built ? pathHeight(out.x) : BANK + (RIVAL_DECK - BANK) * smoothstep(-EDGE - 2.6, -EDGE - 0.9, out.x) * (out.z < -11 ? 1 : 0);
  }, [kit, built, life]);

  const labels = useMemo<Label[]>(() => (built ? [
    { text: story.own.labels[0], wide: [FOOT + RAMP * 0.4, -0.3, 2.6], tall: [FOOT + RAMP * 0.5, -0.3, 2.6], from: BUILT_BY + 1, below: true },
    { text: story.own.labels[1], wide: [4.2, DECK - 1.4, 2], tall: [3, DECK - 2.2, 2], from: BUILT_BY + 2, below: true },
  ] : [
    { text: story.labels[0], wide: [-24.4, 0.1, 9.8], tall: [-21, 0.1, 10.4], from: 2, below: true },
    { text: story.labels[1], wide: [0.4, RIVAL_DECK + 5.2, RIVAL_Z], tall: [-2.4, RIVAL_DECK + 5.2, RIVAL_Z], from: 3.4 },
  ]), [built, story]);

  return (
    <>
      <StoryCamera framing={FRAMINGS[phase]} />
      <LightRig key={`light-${phase}`} lamps={LAMPS[phase]} key_={built ? FLOOD_ON : FLOOD} fill={built ? FILL_ON : FILL} moon={0.55} level={(lamp, time) => (built ? (lamp === 4 ? 1 : smoothstep(BUILT_BY - 0.4, BUILT_BY + 0.8, time)) : 1)} />
      <WetGround key={`river-${phase}`} reach={[-1, -3, 34, 24]} surface="water" level={WATER} mirror={!reflective ? 0 : narrow ? 0.35 : 0.5} live={live} life={life} />
      <WetGround reach={[-19, -2, 24, 19]} plate={[-EDGE - 20.5, 4, 20, 25]} surface="slabs" level={BANK} mirror={0} />
      <WetGround reach={[EDGE, -4, 17, 18]} plate={[EDGE + 10.5, 4, 10, 25]} surface="slabs" level={DECK} mirror={0} />
      <mesh geometry={kit.banks.piles} material={materials.piles} receiveShadow />
      <mesh geometry={kit.banks.caps} material={materials.cap} castShadow receiveShadow />

      <mesh geometry={kit.rival.body} material={materials.stone} castShadow receiveShadow />
      <mesh geometry={kit.rival.rails} material={materials.rail} />
      <mesh ref={lampMesh} geometry={kit.rival.lamps} material={materials.lamp} />
      <CutLetters text={story.rival} height={1.5} depth={0.16} lit={COOL} side="#5b6167" position={[-0.5, RIVAL_DECK + 2.35, RIVAL_Z + 2.05]} level={rival} />

      <Pieces pieces={kit.pieces} since={since} />
      <YardBits pieces={kit.pieces} tags={story.tags} level={yard} />
      {!built && <LightTower position={[-34, BANK, 2]} />}
      {!built && <LedBoard lines={["LINK IN BIO", `${story.link} >`]} position={[-13.9, BANK, 2.4]} turn={-0.28} />}

      <CutLetters text={story.own.sign} height={1.45} depth={0.16} lit={LIT} side="#8f7a14" position={[-0.4, DECK + 3, WIDE / 2 + 0.1]} level={sign} />
      <CutLetters text={story.own.from} height={0.85} depth={0.12} lit={LIT} side="#8f7a14" position={[FOOT + 0.2, BANK + 3, -2.6]} rotation={[0, -0.45, 0]} level={ends} />
      <CutLetters text={story.own.to} height={2.3} depth={0.2} lit={SOFT} side="#8f7a14" position={[EDGE + 3.4, DECK + 1.9, -2.4]} rotation={[0, -0.45, 0]} level={sign} />
      <Crowd family="engineer" people={kit.crowd} place={place} held={kit.held} />
      <Labels labels={labels} />
    </>
  );
}
