/* Getting people from where they are to where they end up, along a shared route. */

import * as THREE from "three";
import { smoothstep } from "./night-kit";
import type { Stance } from "./people";

export const SPEED = 1.45;
const SLOWING = 0.55;

type Spot = [number, number];

export const path = (points: Spot[]) => new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, "centripetal");

// Someone follows the route from `start` to `end` metres along it, keeping to a lane,
// then may leave it for a place of their own.
export type Walker = { start: number; end: number; lane: number; after: THREE.CatmullRomCurve3 | null; afterLength: number; facing: number; delay?: number };

export function walker(route: THREE.CatmullRomCurve3, options: Omit<Walker, "after" | "afterLength"> & { to?: Spot; via?: Spot[] }): Walker {
  const { to, via = [], ...rest } = options;
  if (!to) return { ...rest, after: null, afterLength: 0 };
  const at = new THREE.Vector3();
  const along = new THREE.Vector3();
  onRoute(route, rest.end / route.getLength(), rest.lane, at, along);
  const after = path([[at.x, at.z], ...via, to]);
  return { ...rest, after, afterLength: after.getLength() };
}

function onRoute(route: THREE.CatmullRomCurve3, u: number, lane: number, at: THREE.Vector3, along: THREE.Vector3) {
  const t = Math.min(1, Math.max(0, u));
  route.getPointAt(t, at);
  route.getTangentAt(t, along);
  at.x += along.z * lane;
  at.z -= along.x * lane;
}

const at = new THREE.Vector3();
const along = new THREE.Vector3();

export function placeWalker(route: THREE.CatmullRomCurve3, person: Walker, time: number, out: Stance) {
  const length = route.getLength();
  const onWay = person.end - person.start;
  const total = onWay + person.afterLength;
  const free = SPEED * Math.max(0, time - (person.delay ?? 0));
  const brake = total - SLOWING;
  const walked = free < brake ? free : total - SLOWING * Math.exp(-(free - brake) / SLOWING);
  if (person.after && walked > onWay) {
    const u = Math.min(1, (walked - onWay) / person.afterLength);
    person.after.getPointAt(u, at);
    person.after.getTangentAt(u, along);
  } else onRoute(route, (person.start + walked) / length, person.lane, at, along);
  const heading = Math.atan2(along.x, along.z);
  const moving = smoothstep(0.03, 0.5, total - walked) * (person.delay === undefined ? 1 : smoothstep(0, 0.35, free));
  // Those with a place of their own turn to a set direction; the rest stay facing along the route.
  const goal = person.after ? person.facing : heading + person.facing;
  const turn = Math.atan2(Math.sin(goal - heading), Math.cos(goal - heading));
  out.x = at.x;
  out.z = at.z;
  out.heading = heading + turn * (1 - smoothstep(0.03, 0.5, total - walked));
  out.walked = walked;
  out.moving = moving;
}

export const passed = (person: Walker, metres: number, time: number) => SPEED * Math.max(0, time - (person.delay ?? 0)) > metres - person.start;
