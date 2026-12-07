"use client";

/* LED lettering: a ticker along a building, and a roadside message board on a trailer. */

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { box, cylinder, merge } from "@/app/(landing)/industries/[industry]/design-engineering-geometry";
import { metal, paint, type Point } from "@/app/(landing)/industries/[industry]/stage";
import { OWNED } from "./night-kit";

// A 5 x 7 dot font, one byte per column.
const GLYPHS: Record<string, string> = {
  "0": "3e5149453e", "1": "00427f4000", "2": "4261514946", "3": "2141454b31", "4": "1814127f10", "5": "2745454539", "6": "3c4a494930", "7": "0171090503", "8": "3649494936", "9": "064949291e",
  A: "7e1111117e", B: "7f49494936", C: "3e41414122", D: "7f4141221c", E: "7f49494941", F: "7f09090901", G: "3e4149497a", H: "7f0808087f", I: "00417f4100", J: "2040413f01", K: "7f08142241", L: "7f40404040", M: "7f020c027f",
  N: "7f0408107f", O: "3e4141413e", P: "7f09090906", Q: "3e4151215e", R: "7f09192946", S: "4649494931", T: "01017f0101", U: "3f4040403f", V: "1f2040201f", W: "3f4038403f", X: "6314081463", Y: "0708700807", Z: "6151494543",
  $: "242a7f2a12", ",": "0050300000", ".": "0060600000", ">": "0041221408", " ": "0000000000",
};
const LINE = 9;

export class Leds {
  private dots: Uint8Array;
  private texture: THREE.DataTexture;
  private shown = "";
  material: THREE.ShaderMaterial;

  constructor(readonly columns: number, readonly lines: number, color: [number, number, number]) {
    const rows = lines * LINE;
    this.dots = new Uint8Array(columns * rows);
    this.texture = new THREE.DataTexture(this.dots, columns, rows, THREE.RedFormat);
    this.texture.needsUpdate = true;
    this.material = new THREE.ShaderMaterial({
      uniforms: { tDots: { value: this.texture }, uGrid: { value: new THREE.Vector2(columns, rows) }, uColor: { value: new THREE.Vector3(...color) } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDots; uniform vec2 uGrid; uniform vec3 uColor;
        void main() {
          vec2 at = vUv * uGrid;
          float on = texture2D(tDots, (floor(at) + 0.5) / uGrid).r;
          float soft = fwidth(at.y);
          float lamp = 1.0 - smoothstep(0.42 - soft * 0.5, 0.42 + soft * 0.5, length(fract(at) - 0.5));
          // Too small to see as dots, the strip settles to an even tone.
          lamp = mix(lamp, 0.55, smoothstep(0.35, 0.9, soft));
          gl_FragColor = vec4(mix(vec3(0.004, 0.005, 0.006), mix(uColor * 0.007, uColor, on), lamp), 1.0);
        }`,
    });
  }

  // Each entry is text and the column it starts at, on its own line from the top.
  write(entries: { text: string; line: number; from: number }[]) {
    const key = entries.map(({ text, line, from }) => `${line}:${from}:${text}`).join("|");
    if (this.shown === key) return;
    this.shown = key;
    this.dots.fill(0);
    for (const { text, line, from } of entries) {
      [...text].forEach((letter, index) => {
        const glyph = GLYPHS[letter] ?? GLYPHS[" "];
        for (let column = 0; column < 5; column++) {
          const bits = parseInt(glyph.slice(column * 2, column * 2 + 2), 16);
          const x = from + index * 6 + column;
          if (x < 0 || x >= this.columns) continue;
          for (let row = 0; row < 7; row++) if (bits & (1 << row)) this.dots[((this.lines - line) * LINE - 2 - row) * this.columns + x] = 255;
        }
      });
    }
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.material.dispose();
    this.texture.dispose();
  }
}

// The trailer boards that stand at the roadside near works.
export function LedBoard({ lines, position, turn }: { lines: string[]; position: Point; turn: number }) {
  const kit = useMemo(() => {
    const columns = Math.max(...lines.map((line) => line.length)) * 6 + 5;
    const leds = new Leds(columns, lines.length, [2.9, 1.75, 0.35]);
    leds.write(lines.map((text, line) => ({ text, line, from: Math.round((columns - text.length * 6 + 1) / 2) })));
    const width = 5.2;
    const height = (width / columns) * lines.length * LINE;
    const w = width / 2 + 0.1;
    const low = 2.2;
    const frame = merge([
      box([-w, w], [low - 0.1, low], [-0.12, 0.1], 0.01), box([-w, w], [low + height, low + height + 0.1], [-0.12, 0.1], 0.01), box([-w, -w + 0.1], [low, low + height], [-0.12, 0.1], 0.01), box([w - 0.1, w], [low, low + height], [-0.12, 0.1], 0.01),
      box([-w, w], [low, low + height], [-0.12, -0.05], 0.01),
      box([-0.95, 0.95], [0.4, 0.95], [-0.55, 0.45], 0.05),
    ]);
    const dark = merge([box([-0.09, 0.09], [0.9, low], [-0.14, 0.04], 0.01), ...[-1.05, 1.05].map((x) => cylinder(0.31, 0.18, "x", [x, 0.31, 0], 24)), box([0.9, 2.2], [0.46, 0.54], [-0.06, 0.02], 0.01), box([2.12, 2.2], [0, 0.5], [-0.06, 0.02], 0.01)]);
    return { leds, width, height, low, frame, dark, yellow: paint(OWNED, 0.42), rubber: metal("#1d1f22", 0.7) };
  }, [lines]);
  useEffect(() => () => [kit.leds, kit.frame, kit.dark, kit.yellow, kit.rubber].forEach((item) => item.dispose()), [kit]);
  return (
    <group position={position} rotation={[0, turn, 0]}>
      <mesh geometry={kit.frame} material={kit.yellow} castShadow receiveShadow />
      <mesh geometry={kit.dark} material={kit.rubber} castShadow />
      <mesh position={[0, kit.low + kit.height / 2, 0.02]} material={kit.leds.material}><planeGeometry args={[kit.width, kit.height]} /></mesh>
    </group>
  );
}
