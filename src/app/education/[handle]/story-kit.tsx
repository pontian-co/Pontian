"use client";

/* What every set in the story shares: its clock, its camera, its lights and the
   labels pinned to it. A set is one place; its phases are the chapters set there. */

import { useFrame, type RenderCallback } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { Point } from "@/app/(landing)/industries/[industry]/stage";
import { smoothstep } from "./night-kit";

// A story time past the end of every scene: the state a chapter rests in.
export const SETTLED = 1000;

export type SetState = {
  live: RefObject<boolean>;
  // Seconds into the current phase, or SETTLED once it has been seen.
  clock: RefObject<number>;
  // Seconds of running time, for anything that never stops.
  life: RefObject<number>;
  // Counts hard cuts, so nothing eases across one.
  cuts: RefObject<number>;
  phase: number;
  still: boolean;
  narrow: boolean;
  reflective: boolean;
  layer: RefObject<HTMLDivElement | null>;
};

const SetContext = createContext<SetState | null>(null);
export const SetProvider = SetContext.Provider;

export function useSet() {
  const state = useContext(SetContext);
  if (!state) throw new Error("A set has to be inside the story");
  return state;
}

// useFrame for parts of a set: silent while another set is on.
export function useLiveFrame(callback: RenderCallback, priority = 0) {
  const { live } = useSet();
  useFrame((state, delta, frame) => { if (live.current) callback(state, delta, frame); }, priority);
}

/* Camera */

// `width` and `height` are what has to fit; `from` is the direction the camera looks from.
export type Shot = { target: Point; from: Point; width: number; height: number; rise?: number };
export type Framing = { wide: Shot; tall: Shot; side: -1 | 0 | 1; push?: number };

const FOV = 25;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const from = new THREE.Vector3();

export function StoryCamera({ framing }: { framing: Framing }) {
  const { clock, cuts, still } = useSet();
  const pointer = useRef({ x: 0, y: 0, easedX: 0, easedY: 0 });
  const pose = useRef<{ values: number[]; cut: number; shape: boolean } | null>(null);
  useEffect(() => {
    if (still) return;
    const move = (event: PointerEvent) => { if (event.pointerType === "mouse") Object.assign(pointer.current, { x: event.clientX / window.innerWidth - 0.5, y: event.clientY / window.innerHeight - 0.5 }); };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [still]);
  useLiveFrame(({ camera, size }, delta) => {
    const lens = camera as THREE.PerspectiveCamera;
    const aspect = size.width / size.height;
    const wide = aspect > 1.15;
    const shot = wide ? framing.wide : framing.tall;
    const beside = wide && framing.side !== 0;
    from.set(...shot.from).normalize();
    // Beside the words the model has a little over half the width, and less on a small
    // window, where the words take up more of it.
    const room = Math.min(0.54, Math.max(0.4, 0.54 - (1440 - size.width) * 0.00045));
    const fit = Math.max(shot.height / (2 * TAN * 0.92), shot.width / (2 * TAN * aspect * (beside ? room : 0.96)));
    const goal = [...shot.target, from.x, from.y, from.z, fit, beside ? framing.side * (0.43 + (0.54 - room) * 1.2) : 0, shot.rise ?? (wide ? -0.04 : -0.1)];
    const step = Math.min(delta, 0.05);
    if (!pose.current || pose.current.cut !== cuts.current || pose.current.shape !== wide || still) pose.current = { values: goal, cut: cuts.current, shape: wide };
    else pose.current.values = pose.current.values.map((value, index) => value + (goal[index] - value) * (1 - Math.exp(-step * 2.2)));
    const [tx, ty, tz, fx, fy, fz, base, shift, rise] = pose.current.values;

    const settle = 1 - Math.exp(-clock.current / 4.5);
    const push = framing.push ?? 0.1;
    const distance = base * (1 + push * (1 - settle));
    const hand = pointer.current;
    const ease = 1 - Math.exp(-step * 3);
    hand.easedX += (hand.x - hand.easedX) * ease;
    hand.easedY += (hand.y - hand.easedY) * ease;
    lens.position.set(fx, fy, fz).normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, (1 - settle) * -push + hand.easedX * 0.07).multiplyScalar(distance);
    lens.position.y += hand.easedY * -0.8;
    lens.position.x += tx; lens.position.y += ty; lens.position.z += tz;
    lens.lookAt(tx, ty, tz);
    lens.updateMatrixWorld();
    // Sliding the camera sideways moves the model off centre without skewing it.
    right.setFromMatrixColumn(lens.matrixWorld, 0);
    up.setFromMatrixColumn(lens.matrixWorld, 1);
    lens.position.addScaledVector(right, -shift * distance * TAN * aspect).addScaledVector(up, -rise * distance * TAN);
    Object.assign(lens, { aspect, fov: FOV, near: distance * 0.1, far: distance * 5 });
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
  }, -2);
  return null;
}

/* Lights: every set burns the same number of each kind. Shaders are built for a light
   count, so moving between sets then never stops to build new ones. */

export type Lamp = { at: Point; color: string; power: number; reach: number };
export type Beam = { at: Point; aim: Point; color: string; power: number; reach: number; angle: number; soft?: number };
const LAMPS = 6;

type RigProps = { lamps: Lamp[]; key_: Beam; fill: Beam; moon?: number; level?: (lamp: number, time: number) => number; keyLevel?: (time: number) => number };

export function LightRig({ lamps, key_, fill, moon = 0.62, level, keyLevel }: RigProps) {
  const { clock, narrow } = useSet();
  const beams = useMemo(() => [key_, fill].map((beam, index) => {
    const light = new THREE.SpotLight(beam.color, beam.power, beam.reach, beam.angle, beam.soft ?? 0.9, 1.6);
    light.position.set(...beam.at);
    light.target.position.set(...beam.aim);
    if (index === 0) {
      light.castShadow = true;
      light.shadow.mapSize.setScalar(narrow ? 1024 : 2048);
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.02;
      light.shadow.radius = 3;
    }
    return light;
  }), [key_, fill, narrow]);
  useEffect(() => () => beams.forEach((beam) => beam.dispose()), [beams]);
  const bulbs = useRef<(THREE.PointLight | null)[]>([]);
  const keyLight = useRef<THREE.SpotLight>(null);
  useLiveFrame(() => {
    if (level) lamps.forEach((lamp, index) => { const bulb = bulbs.current[index]; if (bulb) bulb.intensity = lamp.power * level(index, clock.current); });
    if (keyLevel && keyLight.current) keyLight.current.intensity = key_.power * keyLevel(clock.current);
  }, -1);
  return (
    <>
      <directionalLight position={[-12, 16, 14]} intensity={moon} color="#d6dff2" />
      {beams.map((beam, index) => <primitive key={beam.uuid} ref={index === 0 ? keyLight : undefined} object={beam} />)}
      {beams.map((beam) => <primitive key={beam.target.uuid} object={beam.target} />)}
      {Array.from({ length: LAMPS }, (_, index) => {
        const lamp = lamps[index];
        return <pointLight key={index} ref={(node) => { bulbs.current[index] = node; }} position={lamp?.at ?? [0, -50, 0]} intensity={lamp?.power ?? 0} distance={lamp?.reach ?? 1} color={lamp?.color ?? "#fff"} />;
      })}
    </>
  );
}

/* Labels: HTML chips pinned to points in the set. */

export type Label = { text: string; wide: Point; tall?: Point; from: number; below?: boolean };
const spot = new THREE.Vector3();

export function Labels({ labels }: { labels: Label[] }) {
  const { layer, clock, live } = useSet();
  const chips = useRef<HTMLElement[]>([]);
  useEffect(() => {
    const host = layer.current;
    if (!host) return;
    chips.current = labels.map(({ text }) => {
      const chip = document.createElement("span");
      chip.textContent = text;
      host.append(chip);
      return chip;
    });
    return () => chips.current.forEach((chip) => chip.remove());
  }, [labels, layer]);
  useFrame(({ camera, size }) => {
    labels.forEach((label, index) => {
      const chip = chips.current[index];
      if (!chip) return;
      const shown = live.current ? smoothstep(label.from, label.from + 0.6, clock.current) : 0;
      chip.style.opacity = shown.toFixed(3);
      if (!shown) return;
      spot.set(...(size.width / size.height > 1.15 ? label.wide : label.tall ?? label.wide)).project(camera);
      const half = chip.offsetWidth / 2 + 10;
      const x = Math.min(size.width - half, Math.max(half, (spot.x * 0.5 + 0.5) * size.width));
      const y = (-spot.y * 0.5 + 0.5) * size.height + (1 - shown) * 8;
      chip.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${label.below ? "0" : "-100%"})`;
    });
  }, 2);
  return null;
}
