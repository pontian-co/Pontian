"use client";

/* People, posed from motion capture. `Crowd` walks and waits; `Extras` are the many
   who hold a pose, drawn together. Everyone shares a few bodies and differs in
   clothes, colouring, height, stride and how they stand.
   Models: see public/education/people/LICENSE.txt. */

import { useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Outfit } from "@/lib/education";
import { OWNED, seeded } from "./night-kit";
import { useLiveFrame, useSet } from "./story-kit";

const FOLDER = "/education/people";
export type Family = "nurse" | "engineer";
const BODIES: Record<Family, string[]> = { nurse: ["nurse-a", "nurse-b"], engineer: ["engineer-a", "engineer-b", "engineer-c"] };
const files = (family: Family) => ({
  models: BODIES[family].map((name) => `${FOLDER}/${name}.glb`),
  textures: BODIES[family].flatMap((name) => [`${FOLDER}/${name}.webp`, `${FOLDER}/${name}-tint.webp`, `${FOLDER}/${name}-normal.webp`]),
});
const FILES: Record<Family, ReturnType<typeof files>> = { nurse: files("nurse"), engineer: files("engineer") };

// Multipliers on the photographed skin and hair of each body.
const SKIN = [[1, 1, 1], [1.08, 1.04, 1.06], [0.8, 0.7, 0.63], [0.6, 0.48, 0.42], [0.43, 0.33, 0.29], [0.92, 0.85, 0.8]];
const HAIR = [[1, 1, 1], [0.55, 0.55, 0.6], [1.9, 1.35, 0.95], [3.6, 2.6, 1.7], [0.8, 0.7, 0.65]];

export type Look = { body: number; top: string; low: string; hat: string; skin: number[]; hair: number[]; height: number; walk: 0 | 1; offset: number };

export function looks(family: Family, count: number, outfits: Outfit[], seed: number): Look[] {
  const next = seeded(seed);
  return Array.from({ length: count }, (_, index) => {
    const outfit = outfits[Math.floor(next() * outfits.length)];
    const draw = next();
    const body = family === "nurse" ? (draw < 0.7 ? 0 : 1) : draw < 0.36 ? 0 : draw < 0.74 ? 1 : 2;
    // The first engineer's fair hair was photographed against her skin, so she stays fair.
    const skin = family === "engineer" && body === 0 ? SKIN[Math.floor(next() * 2)] : SKIN[Math.floor(next() * SKIN.length)];
    const dark = skin[0] < 0.7;
    return {
      body, skin,
      top: outfit.top, low: outfit.low ?? outfit.top, hat: outfit.hat ?? "#f4f4f2",
      hair: family === "engineer" ? [1, 1, 1] : HAIR[dark ? Math.floor(next() * 2) : Math.floor(next() * HAIR.length)],
      height: 0.95 + next() * 0.1,
      walk: next() < 0.5 ? 0 : 1,
      offset: index * 0.37 + next(),
    };
  });
}

// The creator is the only person in yellow.
export const creatorLook = (family: Family): Look => family === "nurse"
  ? { body: 0, top: OWNED, low: OWNED, hat: OWNED, skin: [1.06, 1.02, 1.04], hair: [1.9, 1.35, 0.95], height: 1, walk: 0, offset: 0.6 }
  : { body: 1, top: OWNED, low: "#26344a", hat: OWNED, skin: [1.06, 1.02, 1.02], hair: [1, 1, 1], height: 1.02, walk: 0, offset: 0.6 };

type Source = { root: THREE.Object3D; walks: THREE.AnimationClip[]; strides: number[]; idle: THREE.AnimationClip; map: THREE.Texture; tint: THREE.Texture; normal: THREE.Texture; poses: Map<string, Posed> };

// Built once per loaded body and kept, since several sets use the same people.
const built = new WeakMap<object, Source>();

function usePeople(family: Family): Source[] {
  const models = useLoader(GLTFLoader, FILES[family].models);
  const textures = useLoader(THREE.TextureLoader, FILES[family].textures);
  return useMemo(() => models.map((model, index) => {
    const known = built.get(model);
    if (known) return known;
    const [map, tint, normal] = textures.slice(index * 3, index * 3 + 3).map((texture, slot) => {
      const copy = texture.clone();
      copy.flipY = false;
      copy.anisotropy = 8;
      if (slot === 0) copy.colorSpace = THREE.SRGBColorSpace;
      copy.needsUpdate = true;
      return copy;
    });
    let distances: Record<string, { metres: number }> = {};
    model.scene.traverse((node) => { if (node.userData.clips) distances = node.userData.clips; });
    const clip = (name: string) => {
      const found = THREE.AnimationClip.findByName(model.animations, name);
      if (!found) throw new Error(`${BODIES[family][index]} has no ${name} clip`);
      return found;
    };
    const source: Source = { root: model.scene, walks: [clip("walk0"), clip("walk1")], strides: [distances.walk0.metres, distances.walk1.metres], idle: clip("idle"), map, tint, normal, poses: new Map() };
    built.set(model, source);
    return source;
  }), [family, models, textures]);
}

/* Colouring: the photographs hold folds and shading; the tint map says which parts are
   cloth, skin or hair. Helmets have the last quarter of the sheet to themselves. */

const DYE = /* glsl */ `
  vec3 part = texture2D(tTint, vMapUv).rgb;
  vec3 dye = mix(vec3(1.0), SKIN, part.g);
  if (vMapUv.x < 0.5) dye *= mix(vec3(1.0), TOP, part.r) * mix(vec3(1.0), LOW, part.b);
  else if (vMapUv.x > 0.75 && vMapUv.y > 0.5) dye = HAT;
  else dye *= mix(vec3(1.0), HAIR, part.b);
  diffuseColor.rgb *= dye;`;

const surface = ({ map, normal }: Source) => new THREE.MeshStandardMaterial({ map, normalMap: normal, roughness: 0.82, alphaTest: 0.45, side: THREE.DoubleSide });

function personMaterial(source: Source, look: Look) {
  const material = surface(source);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tTint: { value: source.tint }, TOP: { value: new THREE.Color(look.top) }, LOW: { value: new THREE.Color(look.low) }, HAT: { value: new THREE.Color(look.hat) },
      SKIN: { value: new THREE.Vector3(...look.skin) }, HAIR: { value: new THREE.Vector3(...look.hair) },
    });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D tTint; uniform vec3 TOP, LOW, HAT, SKIN, HAIR;")
      .replace("#include <map_fragment>", `#include <map_fragment>\n${DYE}`);
  };
  material.customProgramCacheKey = () => "person";
  return material;
}

/* Walking */

// Where someone is: `walked` drives the stride, so feet never slide, and `moving`
// blends between walking (1) and standing (0).
export type Stance = { x: number; y: number; z: number; heading: number; walked: number; moving: number; visible: boolean };

type CrowdProps = { family: Family; people: Look[]; place: (index: number, time: number, out: Stance) => void; held?: { person: number; item: THREE.Object3D } };

export function Crowd({ family, people, place, held }: CrowdProps) {
  const { clock, life } = useSet();
  const sources = usePeople(family);
  const cast = useMemo(() => people.map((look, index) => {
    const source = sources[look.body];
    const object = SkeletonUtils.clone(source.root);
    const material = personMaterial(source, look);
    const spare: THREE.Object3D[] = [];
    object.traverse((node) => {
      if (node.name === "Bip01_R_Hand" && held?.person === index) node.add(held.item);
      if (!(node instanceof THREE.SkinnedMesh)) return;
      if (node.name.startsWith("lite")) { spare.push(node); return; }
      node.material = material;
      node.castShadow = true;
      node.receiveShadow = true;
      node.frustumCulled = false;
    });
    spare.forEach((node) => node.removeFromParent());
    object.scale.setScalar(look.height);
    const mixer = new THREE.AnimationMixer(object);
    return { object, material, mixer, walk: mixer.clipAction(source.walks[look.walk]), idle: mixer.clipAction(source.idle), stride: source.strides[look.walk] * look.height, look };
  }), [people, sources, held]);
  useEffect(() => {
    cast.forEach(({ walk, idle }) => { walk.play(); idle.play(); });
    return () => cast.forEach(({ material, mixer }) => { mixer.stopAllAction(); material.dispose(); });
  }, [cast]);

  const stance = useMemo<Stance>(() => ({ x: 0, y: 0, z: 0, heading: 0, walked: 0, moving: 0, visible: true }), []);
  useLiveFrame(() => {
    cast.forEach(({ object, mixer, walk, idle, stride, look }, index) => {
      Object.assign(stance, { y: 0, walked: 0, moving: 0, visible: true });
      place(index, clock.current, stance);
      object.visible = stance.visible;
      if (!stance.visible) return;
      object.position.set(stance.x, stance.y, stance.z);
      object.rotation.y = stance.heading;
      walk.time = THREE.MathUtils.euclideanModulo(stance.walked / stride + look.offset, 1) * walk.getClip().duration;
      // Standing sways there and back, so the clip never jumps at its end.
      const length = idle.getClip().duration - 0.1;
      idle.time = length * Math.abs(THREE.MathUtils.euclideanModulo((life.current * 0.8 + look.offset * 5) / length, 2) - 1);
      walk.setEffectiveWeight(stance.moving);
      idle.setEffectiveWeight(1 - stance.moving);
      mixer.update(0);
    });
  }, -1);

  return <>{cast.map(({ object }, index) => <primitive key={index} object={object} />)}</>;
}

/* Holding a pose */

export type Pose = "stand" | "listen" | "relax" | "phone" | "film" | "sit" | "write" | "teach";
type Posed = { geometry: THREE.BufferGeometry; hand: THREE.Vector3 };

const MOMENT: Record<Pose, number> = { stand: 1.2, listen: 4.6, relax: 8.3, phone: 2.4, film: 5.5, sit: 3, write: 6, teach: 7 };
const scratch = { from: new THREE.Vector3(), to: new THREE.Vector3(), turn: new THREE.Quaternion(), parent: new THREE.Quaternion(), world: new THREE.Quaternion() };

// Swings a limb so it points along `direction`, in the person's own space (+z ahead, +x their left).
function aim(bones: Map<string, THREE.Object3D>, joint: string, end: string, direction: [number, number, number]) {
  const bone = bones.get(`Bip01_${joint}`);
  const tip = bones.get(`Bip01_${end}`);
  if (!bone?.parent || !tip) return;
  bone.updateWorldMatrix(true, true);
  const { from, to, turn, parent, world } = scratch;
  tip.getWorldPosition(from).sub(bone.getWorldPosition(to)).normalize();
  turn.setFromUnitVectors(from, to.set(...direction).normalize());
  bone.getWorldQuaternion(world).premultiply(turn);
  bone.quaternion.copy(bone.parent.getWorldQuaternion(parent).invert().multiply(world));
  bone.updateWorldMatrix(false, true);
}

function nod(bones: Map<string, THREE.Object3D>, amount: number) {
  aim(bones, "Neck", "Head", [0, 1, 0.1 + amount * 0.55]);
}

const SHAPES: Partial<Record<Pose, (bones: Map<string, THREE.Object3D>) => void>> = {
  phone: (bones) => {
    aim(bones, "R_UpperArm", "R_Forearm", [-0.3, -0.92, 0.18]);
    aim(bones, "R_Forearm", "R_Hand", [0.42, 0.34, 0.84]);
    nod(bones, 0.9);
  },
  film: (bones) => {
    aim(bones, "R_UpperArm", "R_Forearm", [-0.34, 0.12, 0.9]);
    aim(bones, "R_Forearm", "R_Hand", [0.12, 0.86, 0.5]);
  },
  teach: (bones) => {
    aim(bones, "R_UpperArm", "R_Forearm", [-0.8, -0.28, 0.42]);
    aim(bones, "R_Forearm", "R_Hand", [-0.62, 0.5, 0.42]);
    aim(bones, "L_UpperArm", "L_Forearm", [0.3, -0.9, 0.2]);
    aim(bones, "L_Forearm", "L_Hand", [-0.2, 0.05, 0.95]);
  },
};
const seated = (bones: Map<string, THREE.Object3D>) => {
  const hips = bones.get("Bip01");
  if (hips) hips.position.y -= 0.42;
  for (const [side, x] of [["L", 0.12], ["R", -0.12]] as const) {
    aim(bones, `${side}_Thigh`, `${side}_Calf`, [x, -0.06, 1]);
    aim(bones, `${side}_Calf`, `${side}_Foot`, [0, -1, 0.04]);
    aim(bones, `${side}_Foot`, `${side}_Toe0`, [x * 0.6, -0.36, 0.93]);
    aim(bones, `${side}_UpperArm`, `${side}_Forearm`, [x * 1.6, -0.86, 0.42]);
    aim(bones, `${side}_Forearm`, `${side}_Hand`, [x * -1.4, 0.02, 0.98]);
  }
};
SHAPES.sit = seated;
SHAPES.write = (bones) => { seated(bones); nod(bones, 0.8); };

// Freezes a body in a pose as plain geometry.
function posed(source: Source, pose: Pose, lite: boolean): Posed {
  const key = `${pose}${lite ? "-lite" : ""}`;
  const known = source.poses.get(key);
  if (known) return known;
  const root = SkeletonUtils.clone(source.root);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(source.idle).play();
  mixer.setTime(MOMENT[pose]);
  const bones = new Map<string, THREE.Object3D>();
  const bodies: THREE.SkinnedMesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Bone) bones.set(node.name, node);
    if (node instanceof THREE.SkinnedMesh) bodies.push(node);
  });
  SHAPES[pose]?.(bones);
  root.updateMatrixWorld(true);
  const body = bodies.find((mesh) => mesh.name.startsWith("lite") === lite) ?? bodies[0];
  const { skeleton } = body;
  skeleton.update();
  const geometry = body.geometry.clone();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.getAttribute("skinIndex");
  const weight = geometry.getAttribute("skinWeight");
  const point = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const blend = new THREE.Matrix4();
  const bone = new THREE.Matrix4();
  for (let vertex = 0; vertex < position.count; vertex++) {
    blend.elements.fill(0);
    for (let slot = 0; slot < 4; slot++) {
      const share = weight.getComponent(vertex, slot);
      if (!share) continue;
      const joint = index.getComponent(vertex, slot);
      bone.multiplyMatrices(skeleton.bones[joint].matrixWorld, skeleton.boneInverses[joint]);
      for (let cell = 0; cell < 16; cell++) blend.elements[cell] += bone.elements[cell] * share;
    }
    point.fromBufferAttribute(position, vertex).applyMatrix4(blend);
    facing.fromBufferAttribute(normal, vertex).transformDirection(blend);
    position.setXYZ(vertex, point.x, point.y, point.z);
    normal.setXYZ(vertex, facing.x, facing.y, facing.z);
  }
  geometry.deleteAttribute("skinIndex");
  geometry.deleteAttribute("skinWeight");
  const hand = bones.get("Bip01_R_Hand")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
  mixer.stopAllAction();
  const result = { geometry, hand };
  source.poses.set(key, result);
  return result;
}

export type Extra = { look: Look; pose: Pose; x: number; y: number; z: number; heading: number };

function extrasMaterial(source: Source, life: { value: number }, lift: { value: number }) {
  const material = surface(source);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { tTint: { value: source.tint }, uLife: life, uLift: lift });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec3 aTop, aLow, aHat, aSkin, aHair; attribute vec2 aMood; uniform float uLife;
        varying vec3 TOP, LOW, HAT, SKIN, HAIR; varying float vScreen;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        TOP = aTop; LOW = aLow; HAT = aHat; SKIN = aSkin; HAIR = aHair;
        // Nobody stands perfectly still.
        float tall = smoothstep(0.1, 1.7, position.y);
        transformed.x += sin(uLife * 0.9 + aMood.x * 6.28) * 0.014 * tall;
        transformed.z += sin(uLife * 0.7 + aMood.x * 17.0) * 0.011 * tall;
        // A phone lights the face and chest of whoever is holding it.
        vScreen = aMood.y * smoothstep(1.0, 1.35, position.y) * smoothstep(-0.1, 0.5, normal.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D tTint; uniform float uLift; varying vec3 TOP, LOW, HAT, SKIN, HAIR; varying float vScreen;")
      .replace("#include <map_fragment>", `#include <map_fragment>\n${DYE}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (uLift + vScreen * vec3(0.42, 0.5, 0.66));");
  };
  material.customProgramCacheKey = () => "extras";
  return material;
}

const PHONE = new THREE.BoxGeometry(0.075, 0.155, 0.009);
const SCREEN = new THREE.PlaneGeometry(0.068, 0.145).rotateY(Math.PI).translate(0, 0, -0.0052);

type ExtrasProps = {
  family: Family;
  people: Extra[];
  lite?: boolean;
  // Light added to everyone, for rooms brighter than the lamps can make them.
  lift?: number;
  // 0 hides someone, 1 shows them; asked every frame.
  shown?: (index: number, time: number) => number;
};

export function Extras({ family, people, lite = false, lift = 0, shown }: ExtrasProps) {
  const { clock, life } = useSet();
  const sources = usePeople(family);
  const group = useRef<THREE.Group>(null);
  const uniforms = useMemo(() => ({ life: { value: 0 }, lift: { value: lift } }), [lift]);
  const batches = useMemo(() => {
    const sorted = new Map<string, { body: number; pose: Pose; members: number[] }>();
    people.forEach(({ look, pose }, index) => {
      const key = `${look.body}-${pose}`;
      const batch = sorted.get(key) ?? { body: look.body, pose, members: [] };
      batch.members.push(index);
      sorted.set(key, batch);
    });
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    return [...sorted.values()].map(({ body, pose, members }) => {
      const source = sources[body];
      const { geometry, hand } = posed(source, pose, lite);
      const shape = geometry.clone();
      const count = members.length;
      const paint = (name: string, read: (look: Look) => number[]) => {
        const values = new Float32Array(count * 3);
        members.forEach((member, slot) => values.set(read(people[member].look), slot * 3));
        shape.setAttribute(name, new THREE.InstancedBufferAttribute(values, 3));
      };
      paint("aTop", (look) => color.set(look.top).toArray());
      paint("aLow", (look) => color.set(look.low).toArray());
      paint("aHat", (look) => color.set(look.hat).toArray());
      paint("aSkin", (look) => look.skin);
      paint("aHair", (look) => look.hair);
      const phones = pose === "phone" || pose === "film";
      const mood = new Float32Array(count * 2);
      members.forEach((member, slot) => mood.set([people[member].look.offset % 1, phones ? 1 : 0], slot * 2));
      shape.setAttribute("aMood", new THREE.InstancedBufferAttribute(mood, 2));
      const mesh = new THREE.InstancedMesh(shape, extrasMaterial(source, uniforms.life, uniforms.lift), count);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const matrices = members.map((member) => {
        const { x, y, z, heading, look } = people[member];
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.setScalar(look.height);
        dummy.updateMatrix();
        return dummy.matrix.clone();
      });
      matrices.forEach((matrix, slot) => mesh.setMatrixAt(slot, matrix));
      const extras: THREE.InstancedMesh[] = [];
      const inHand = new THREE.Matrix4();
      if (phones) {
        const held = new THREE.Matrix4().makeRotationX(pose === "phone" ? 0.75 : 0.08).setPosition(hand.x + 0.01, hand.y + 0.075, hand.z + 0.05);
        inHand.copy(held);
        const place = new THREE.Matrix4();
        for (const [part, material] of [[PHONE, new THREE.MeshStandardMaterial({ color: "#15171a", roughness: 0.4 })], [SCREEN, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.75, 2.2) })]] as const) {
          const phone = new THREE.InstancedMesh(part, material, count);
          phone.frustumCulled = false;
          matrices.forEach((matrix, slot) => phone.setMatrixAt(slot, place.multiplyMatrices(matrix, held)));
          extras.push(phone);
        }
      }
      return { mesh, members, matrices, extras, inHand, state: new Float32Array(count).fill(1) };
    });
  }, [people, sources, lite, uniforms]);
  useEffect(() => () => batches.forEach(({ mesh, extras }) => {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    mesh.dispose();
    extras.forEach((item) => { (item.material as THREE.Material).dispose(); item.dispose(); });
  }), [batches]);

  const scaled = useMemo(() => new THREE.Matrix4(), []);
  useLiveFrame(() => {
    setUniform(uniforms.life, life.current);
    if (!shown) return;
    batches.forEach(({ mesh, members, matrices, extras, inHand, state }) => {
      let changed = false;
      members.forEach((member, slot) => {
        const amount = shown(member, clock.current);
        if (amount === state[slot]) return;
        state[slot] = amount;
        changed = true;
        mesh.setMatrixAt(slot, scaled.copy(matrices[slot]).scale(scale.setScalar(Math.max(0.0001, amount))));
        scaled.multiply(inHand);
        extras.forEach((item) => item.setMatrixAt(slot, scaled));
      });
      if (changed) for (const item of [mesh, ...extras]) item.instanceMatrix.needsUpdate = true;
    });
  }, -1);

  return <group ref={group}>{batches.flatMap(({ mesh, extras }) => [mesh, ...extras]).map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}</group>;
}
const scale = new THREE.Vector3();
const setUniform = (uniform: { value: number }, value: number) => { uniform.value = value; };
