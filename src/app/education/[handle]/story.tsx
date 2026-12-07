"use client";

/* Plays the story behind the chapters: one canvas, one set at a time. Chapters in the
   same place run on from each other; anything else fades through the page's black. */

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import type { Story as StoryData } from "@/lib/education";
import { Night, Picture } from "./night-kit";
import type { RoomPlan } from "./stage";
import { SetProvider, SETTLED, type SetState } from "./story-kit";

const AudienceSet = lazy(() => import("./audience-set"));
const StreetSet = lazy(() => import("./street-set"));
const OwnSet = lazy(() => import("./own-set"));
const ScottSet = lazy(() => import("./scott-set"));
const SiteSet = lazy(() => import("./site-set"));

type Chapter = { set: string; phase: number };
const CHAPTERS: Record<StoryData["kind"], Chapter[]> = {
  street: [{ set: "audience", phase: 0 }, { set: "street", phase: 0 }, { set: "scott", phase: 0 }, { set: "scott", phase: 1 }, { set: "scott", phase: 2 }, { set: "own", phase: 0 }],
  site: [{ set: "audience", phase: 0 }, { set: "site", phase: 0 }, { set: "scott", phase: 0 }, { set: "scott", phase: 1 }, { set: "scott", phase: 2 }, { set: "site", phase: 1 }],
};

function contents(set: string, story: StoryData, rooms: RoomPlan[]): ReactNode {
  if (set === "audience") return <AudienceSet family={story.family} outfits={story.outfits} />;
  if (set === "street" && story.kind === "street") return <StreetSet story={story} />;
  if (set === "own" && story.kind === "street") return <OwnSet story={story} rooms={rooms} />;
  if (set === "scott") return <ScottSet />;
  if (set === "site" && story.kind === "site") return <SiteSet story={story} />;
  return null;
}

type Shared = { still: boolean; narrow: boolean; reflective: boolean; layer: RefObject<HTMLDivElement | null> };
type HostProps = Shared & { set: string; phase: number; on: boolean; show: RefObject<number>; seen: RefObject<Set<string>>; onArrive: (set: string) => void; children: ReactNode };

function Arrived({ onArrive }: { onArrive: () => void }) {
  useEffect(onArrive, [onArrive]);
  return null;
}

// Keeps a set's time. The first visit to a phase plays it; after that it is simply done.
function SetHost({ set, phase, on, still, narrow, reflective, layer, show, seen, onArrive, children }: HostProps) {
  const live = useRef(false);
  const clock = useRef(0);
  const life = useRef(0);
  const cuts = useRef(0);
  const playing = useRef<string | null>(null);
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    live.current = on;
    if (!on) { playing.current = null; return; }
    const key = `${set}:${phase}`;
    if (playing.current === key) return;
    const runsOn = playing.current === `${set}:${phase - 1}` && !seen.current.has(key);
    if (!runsOn) cuts.current++;
    clock.current = still || seen.current.has(key) ? SETTLED : 0;
    seen.current.add(key);
    playing.current = key;
  }, [on, set, phase, still, seen]);
  useLayoutEffect(() => {
    // A set that is off screen needs no transforms worked out either.
    if (group.current) { group.current.visible = on; group.current.matrixWorldAutoUpdate = on; }
  }, [on]);
  useFrame((_, delta) => {
    if (!live.current || still) return;
    const step = Math.min(delta, 1 / 20);
    life.current += step;
    if (show.current > 0.3) clock.current += step;
  }, -5);
  const state = useMemo<SetState>(() => ({ live, clock, life, cuts, phase, still, narrow, reflective, layer }), [phase, still, narrow, reflective, layer]);
  const arrive = useCallback(() => onArrive(set), [onArrive, set]);
  return (
    <SetProvider value={state}>
      <group ref={group}>
        <Suspense fallback={null}>
          {children}
          <Arrived onArrive={arrive} />
        </Suspense>
      </group>
    </SetProvider>
  );
}

type DirectorProps = Shared & { story: StoryData; rooms: RoomPlan[]; chapter: number; onReady: () => void };

function Director({ story, rooms, chapter, onReady, ...shared }: DirectorProps) {
  const { gl, scene, camera, invalidate } = useThree();
  const chapters = CHAPTERS[story.kind];
  const wanted = chapters[Math.min(chapter, chapters.length - 1)];
  const [shown, setShown] = useState(wanted);
  const [arrived, setArrived] = useState<string[]>([]);
  const [prepared, setPrepared] = useState<string[]>([]);
  const seen = useRef(new Set<string>());
  const show = useRef(0);
  const frames = useRef(0);
  const announced = useRef(false);

  const ready = arrived.includes(shown.set);
  const following = chapters[Math.min(chapter + 1, chapters.length - 1)].set;
  // Build the next set while this one is being read.
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setPrepared((sets) => (sets.includes(following) ? sets : [...sets, following])), 1600);
    return () => clearTimeout(timer);
  }, [ready, following]);
  // A phone keeps only what it is about to need.
  const mounted = [...new Set([shown.set, wanted.set, ...prepared])].filter((set) => !shared.narrow || set === shown.set || set === wanted.set || set === following);

  const arrive = useCallback((set: string) => {
    setArrived((sets) => (sets.includes(set) ? sets : [...sets, set]));
    void gl.compileAsync(scene, camera).then(() => invalidate(), () => invalidate());
  }, [gl, scene, camera, invalidate]);

  useFrame((_, delta) => {
    const settled = wanted.set === shown.set && wanted.phase === shown.phase;
    const runsOn = wanted.set === shown.set && wanted.phase === shown.phase + 1 && !seen.current.has(`${wanted.set}:${wanted.phase}`);
    frames.current++;
    let goal = 1;
    if (!settled) {
      if (runsOn || show.current < 0.02) { setShown(wanted); frames.current = 0; goal = show.current; } else goal = 0;
    } else if (!ready || frames.current < 3) goal = 0;
    if (shared.still) show.current = goal;
    else show.current += Math.sign(goal - show.current) * Math.min(Math.abs(goal - show.current), Math.min(delta, 0.05) * (goal ? 2.4 : 5));
    if (show.current !== goal || !settled || frames.current < 4) invalidate();
    if (!announced.current && ready && frames.current > 3) { announced.current = true; onReady(); }
  }, -6);

  return (
    <>
      <Night level={0.55} />
      {mounted.map((set) => (
        <SetHost key={set} set={set} phase={set === shown.set ? shown.phase : 0} on={set === shown.set} show={show} seen={seen} onArrive={arrive} {...shared}>
          {contents(set, story, rooms)}
        </SetHost>
      ))}
      <Picture show={show} samples={shared.narrow ? 2 : 4} />
    </>
  );
}

// Calls `onSlow` when frames run long, so the picture can be made cheaper.
function Pace({ onSlow }: { onSlow: () => void }) {
  const run = useRef({ frames: -12, seconds: 0 });
  useFrame((_, delta) => {
    const { current } = run;
    // The first frames carry shader builds, and the one after a pause carries the pause.
    if (++current.frames <= 0 || delta > 2) return;
    current.seconds += delta;
    if (current.frames < 45 && current.seconds < 2.5) return;
    const slow = current.seconds / current.frames > 1 / 42;
    Object.assign(current, { frames: -4, seconds: 0 });
    if (slow) onSlow();
  });
  return null;
}

// Each step down draws fewer pixels; the last also drops the reflections, which draw
// the whole street a second time.
const SHARPNESS = [1, 0.75, 0.62];

type StoryProps = Omit<DirectorProps, "reflective"> & { active: boolean };

export default function Story({ active, still, ...director }: StoryProps) {
  const [step, setStep] = useState(0);
  return (
    <Canvas
      frameloop={!active ? "never" : still ? "demand" : "always"}
      shadows="percentage"
      dpr={Math.min(window.devicePixelRatio, 1.75) * SHARPNESS[step]}
      camera={{ fov: 25, position: [-12, 8, 30] }}
      gl={{ antialias: false, alpha: false, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
      style={{ position: "absolute", inset: 0 }}
      aria-hidden="true"
    >
      <Director still={still} reflective={step < 2} {...director} />
      {!still && step < 2 && <Pace onSlow={() => setStep((now) => Math.min(2, now + 1))} />}
    </Canvas>
  );
}
