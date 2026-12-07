"use client";

/* The creator's side of the street: a marquee arrow carrying their code, and the
   ring light and phone they film with. */

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { box, cylinder, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { metal, paint, type Point } from "@/app/(landing)/industries/[industry]/stage";
import { drawn, fontFamily, OWNED } from "./night-kit";
import { useLiveFrame, useSet } from "./story-kit";

const BODY = { left: -2.6, right: 1.15, half: 0.6 };
const HEAD = { tip: 2.45, half: 1.14 };
const THICK = 0.24;

function arrow(inset: number) {
  const { left, right, half } = BODY;
  // Moving every edge inward by the same distance; the head's slanted edges need their own offsets.
  const slope = Math.atan2(HEAD.half, HEAD.tip - right);
  const tip = HEAD.tip - inset / Math.sin(slope);
  const back = right + inset;
  const wing = (tip - back) * Math.tan(slope);
  const h = half - inset;
  return [[left + inset, -h], [back, -h], [back, -wing], [tip, 0], [back, wing], [back, h], [left + inset, h]].map(([x, y]) => new THREE.Vector2(x, y));
}

function bulbSpots(spacing: number) {
  const corners = arrow(0.085);
  const spots: THREE.Vector2[] = [];
  corners.forEach((from, index) => {
    const to = corners[(index + 1) % corners.length];
    const count = Math.max(1, Math.round(from.distanceTo(to) / spacing));
    for (let step = 0; step < count; step++) spots.push(from.clone().lerp(to, step / count));
  });
  return spots;
}

type MarqueeProps = { code: string; position: Point; turn: number };

export function Marquee({ code, position, turn }: MarqueeProps) {
  const { life } = useSet();
  const gl = useThree((state) => state.gl);
  const kit = useMemo(() => {
    const outer = new THREE.Shape(arrow(0));
    const can = new THREE.ExtrudeGeometry(outer, { depth: THICK, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 3 });
    // A raised lip round the edge, with the lit face set back inside it.
    const lip = new THREE.Shape(arrow(0));
    lip.holes.push(new THREE.Path(arrow(0.03)));
    const rim = new THREE.ExtrudeGeometry(lip, { depth: 0.07, bevelEnabled: false }).translate(0, 0, THICK);
    const face = new THREE.ShapeGeometry(new THREE.Shape(arrow(0.165))).translate(0, 0, THICK + 0.03);
    const family = fontFamily(gl.domElement);
    const label = drawn(1536, 320, (context, width, height) => {
      context.fillStyle = "#171400";
      context.textAlign = "center";
      context.textBaseline = "middle";
      let size = 230;
      do { size -= 4; context.font = `700 ${size}px ${family}`; } while (context.measureText(code).width > width - 30);
      context.strokeStyle = "#171400";
      context.lineWidth = size * 0.06;
      context.lineJoin = "round";
      context.fillText(code, width / 2, height / 2 + size * 0.03);
      context.strokeText(code, width / 2, height / 2 + size * 0.03);
    });
    const legs = merge([
      box([-1.5, -1.4], [-2.45, -0.4], [0.05, 0.15], 0.01), box([0.55, 0.65], [-2.45, -0.4], [0.05, 0.15], 0.01),
      box([-1.5, -1.4], [-2.45, -2.37], [-0.55, 0.75], 0.02), box([0.55, 0.65], [-2.45, -2.37], [-0.55, 0.75], 0.02),
      box([-1.5, 0.65], [-1.62, -1.56], [0.07, 0.13], 0.01),
    ]);
    return {
      can, rim, face, label, legs, spots: bulbSpots(0.168),
      yellow: paint(OWNED, 0.36),
      steel: metal("#4a4d50", 0.5),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(OWNED).multiplyScalar(0.96) }),
      text: new THREE.MeshBasicMaterial({ map: label, transparent: true }),
      bulb: new THREE.SphereGeometry(0.043, 14, 10),
      bulbs: new THREE.MeshBasicMaterial(),
    };
  }, [gl, code]);
  useEffect(() => () => { [kit.can, kit.rim, kit.face, kit.label, kit.legs, kit.yellow, kit.steel, kit.glow, kit.text, kit.bulb, kit.bulbs].forEach((item) => item.dispose()); }, [kit]);

  const bulbs = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const matrix = new THREE.Matrix4();
    kit.spots.forEach((spot, index) => bulbs.current?.setMatrixAt(index, matrix.makeTranslation(spot.x, spot.y, THICK + 0.055)));
    if (bulbs.current) bulbs.current.instanceMatrix.needsUpdate = true;
  }, [kit]);
  const color = useMemo(() => new THREE.Color(), []);
  useLiveFrame(() => {
    const mesh = bulbs.current;
    if (!mesh) return;
    // Light runs from the tail to the point, the way the sign sends people.
    kit.spots.forEach((spot, index) => {
      const along = (spot.x - BODY.left) / (HEAD.tip - BODY.left);
      const wave = THREE.MathUtils.euclideanModulo(along * 2.2 - life.current * 0.85, 1);
      const on = Math.max(0.16, Math.pow(wave, 1.6));
      mesh.setColorAt(index, color.setRGB(3.1 * on, 2.5 * on, 1.35 * on));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <group position={position} rotation={[0, turn, 0]}>
      <group position={[0, 2.45, 0]}>
        <mesh geometry={kit.can} material={kit.yellow} castShadow receiveShadow />
        <mesh geometry={kit.rim} material={kit.yellow} />
        <mesh geometry={kit.face} material={kit.glow} />
        <mesh material={kit.text} position={[(BODY.left + BODY.right) / 2 + 0.1, 0, THICK + 0.034]}><planeGeometry args={[3.42, 3.42 * (320 / 1536)]} /></mesh>
        <mesh geometry={kit.legs} material={kit.steel} castShadow />
        <instancedMesh ref={bulbs} args={[kit.bulb, kit.bulbs, kit.spots.length]} frustumCulled={false} />
      </group>
    </group>
  );
}

// `turn` is the way the ring faces; the phone films in the same direction.
export function RingLight({ position, turn }: { position: Point; turn: number }) {
  const kit = useMemo(() => {
    const leg = (angle: number) => {
      const foot = new THREE.Vector3(Math.cos(angle) * 0.42, 0.01, Math.sin(angle) * 0.42);
      const hub = new THREE.Vector3(0, 0.62, 0);
      const middle = foot.clone().add(hub).multiplyScalar(0.5);
      const tube = new THREE.CylinderGeometry(0.011, 0.011, foot.distanceTo(hub), 8);
      tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), hub.clone().sub(foot).normalize()));
      return tube.translate(middle.x, middle.y, middle.z);
    };
    const stand = merge([leg(0.4), leg(0.4 + (Math.PI * 2) / 3), leg(0.4 + (Math.PI * 4) / 3), cylinder(0.012, 1.0, "y", [0, 0.98, 0], 10), cylinder(0.026, 0.1, "y", [0, 0.62, 0], 12)]);
    const back = new THREE.TorusGeometry(0.25, 0.02, 12, 64).translate(0, 1.6, -0.03);
    const ring = new THREE.TorusGeometry(0.25, 0.034, 14, 72).translate(0, 1.6, 0.012);
    const phone = box([-0.042, 0.042], [1.51, 1.69], [-0.006, 0.006], 0.006);
    const screen = drawn(90, 190, (context, width, height) => {
      const sky = context.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, "#5f6f86"); sky.addColorStop(1, "#222a35");
      context.fillStyle = sky; context.fillRect(0, 0, width, height);
      context.fillStyle = OWNED; context.beginPath(); context.ellipse(45, 178, 36, 66, 0, 0, Math.PI * 2); context.fill();
      context.fillStyle = "#c98f68"; context.beginPath(); context.ellipse(45, 86, 17, 22, 0, 0, Math.PI * 2); context.fill();
      context.fillStyle = "#2a1b14"; context.beginPath(); context.ellipse(45, 72, 19, 15, 0, Math.PI, 0); context.fill();
      context.fillStyle = "#ff3b4e"; context.beginPath(); context.arc(14, 14, 5, 0, Math.PI * 2); context.fill();
    });
    return { stand, back, ring, phone, screen, dark: metal("#1c1e20", 0.5), light: new THREE.MeshBasicMaterial({ color: new THREE.Color(4.4, 4.5, 4.8) }), display: new THREE.MeshBasicMaterial({ map: screen, color: new THREE.Color(1.4, 1.4, 1.4) }) };
  }, []);
  useEffect(() => () => { Object.values(kit).forEach((item) => item.dispose()); }, [kit]);
  return (
    <group position={position} rotation={[0, turn, 0]}>
      <mesh geometry={kit.stand} material={kit.dark} castShadow />
      <mesh geometry={kit.back} material={kit.dark} />
      <mesh geometry={kit.ring} material={kit.light} />
      <mesh geometry={kit.phone} material={kit.dark} />
      <mesh position={[0, 1.6, -0.0075]} rotation={[0, Math.PI, 0]} material={kit.display}><planeGeometry args={[0.076, 0.165]} /></mesh>
    </group>
  );
}
