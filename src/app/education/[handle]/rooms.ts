/* Furnished rooms for the buildings creators own, open at the front like a doll's
   house. Light is worked out once per corner and stored in the geometry, so a room is
   a single cheap draw that can be dimmed. Metres; x is centred, the floor is y = 0 and
   the open front is z = 0. */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ModuleIcon } from "@/lib/education";
import { OWNED } from "./night-kit";
import type { Pose } from "./people";

export type Size = { width: number; height: number; depth: number };
type Span = [number, number];
export type Occupant = { x: number; y?: number; z: number; heading: number; pose: Pose; creator?: boolean };
export type Room = { geometry: THREE.BufferGeometry; people: Occupant[] };

const WOOD = "#a67a4c";
const PALE_WOOD = "#c9a578";
const WHITE = "#eceae4";
const CHAIR = "#3b4149";
const INK = "#20242a";
const CLOTH = ["#4f6d8c", "#8a5a44", "#5c7a5e", "#6b5b86", "#b0552f", "#3f5f6f"];

class Builder {
  people: Occupant[] = [];
  private parts: THREE.BufferGeometry[] = [];
  private lamps: THREE.Vector3[];

  constructor(readonly size: Size, readonly next: () => number) {
    const across = size.width > 3.4 ? [-size.width * 0.25, size.width * 0.25] : [0];
    this.lamps = across.flatMap((x) => [-size.depth * 0.3, -size.depth * 0.75].map((z) => new THREE.Vector3(x, size.height - 0.1, z)));
  }

  add(geometry: THREE.BufferGeometry, tint: string, glow = 0) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.deleteAttribute("uv");
    const position = flat.getAttribute("position");
    const normals = flat.getAttribute("normal");
    const colors = new Float32Array(position.count * 3);
    const point = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const toLamp = new THREE.Vector3();
    const color = new THREE.Color();
    for (let index = 0; index < position.count; index++) {
      point.fromBufferAttribute(position, index);
      normal.fromBufferAttribute(normals, index);
      let light = 0.17 + 0.05 * normal.y;
      for (const lamp of this.lamps) {
        toLamp.subVectors(lamp, point);
        const away = toLamp.lengthSq();
        light += (Math.max(0, normal.dot(toLamp.normalize())) * (1.7 / this.lamps.length) * (this.size.height / 2.6)) / (away * 0.55 + 0.7);
      }
      color.set(tint).multiplyScalar(glow || Math.min(1.15, light));
      // Lamplight is warm here; the rival's is not.
      colors.set(glow ? color.toArray() : [color.r * 1.06, color.g * 0.99, color.b * 0.88], index * 3);
    }
    flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(flat);
  }

  solid(x: Span, y: Span, z: Span, tint: string, glow = 0) {
    this.add(new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2), tint, glow);
  }

  round(radius: number, y: Span, x: number, z: number, tint: string, glow = 0) {
    this.add(new THREE.CylinderGeometry(radius, radius, y[1] - y[0], 24).translate(x, (y[0] + y[1]) / 2, z), tint, glow);
  }

  shell(wall = WHITE, floor = PALE_WOOD) {
    const { width, height, depth } = this.size;
    const plane = (w: number, h: number) => new THREE.PlaneGeometry(w, h, 8, 8);
    // Lining a hair inside the concrete, so the two never fight for the same pixel.
    const skin = 0.015;
    this.add(plane(width, height).translate(0, height / 2, -depth + skin), wall);
    this.add(plane(depth, height).rotateY(Math.PI / 2).translate(-width / 2 + skin, height / 2, -depth / 2), wall);
    this.add(plane(depth, height).rotateY(-Math.PI / 2).translate(width / 2 - skin, height / 2, -depth / 2), wall);
    this.add(plane(width, depth).rotateX(-Math.PI / 2).translate(0, skin * 0.6, -depth / 2), floor);
    this.add(plane(width, depth).rotateX(Math.PI / 2).translate(0, height - skin, -depth / 2), "#f4f2ec");
    for (const lamp of this.lamps) this.solid([lamp.x - 0.55, lamp.x + 0.55], [height - 0.07, height - 0.03], [lamp.z - 0.05, lamp.z + 0.05], "#fff1d6", 2.2);
  }

  person(x: number, z: number, heading: number, pose: Pose, y = 0) { this.people.push({ x, y, z, heading, pose }); }

  chair(x: number, z: number, heading: number) {
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const put = (from: [Span, Span, Span], tint: string) => {
      const [a, b, c] = from;
      this.add(new THREE.BoxGeometry(a[1] - a[0], b[1] - b[0], c[1] - c[0]).translate((a[0] + a[1]) / 2, (b[0] + b[1]) / 2, (c[0] + c[1]) / 2).applyMatrix4(new THREE.Matrix4().set(cos, 0, sin, x, 0, 1, 0, 0, -sin, 0, cos, z, 0, 0, 0, 1)), tint);
    };
    put([[-0.21, 0.21], [0.42, 0.46], [-0.2, 0.22]], CHAIR);
    put([[-0.21, 0.21], [0.46, 0.86], [-0.24, -0.2]], CHAIR);
    for (const side of [-0.19, 0.17]) for (const end of [-0.2, 0.18]) put([[side, side + 0.025], [0, 0.42], [end, end + 0.025]], "#8b9096");
  }

  // A desk against nothing, with whoever works at it facing `heading`.
  desk(x: number, z: number, options: { heading?: 0 | 1; screen?: string; seated?: boolean; width?: number } = {}) {
    const { heading = 0, screen = "#8fc4ff", seated = true, width = 1.15 } = options;
    const way = heading ? -1 : 1;
    this.solid([x - width / 2, x + width / 2], [0.7, 0.74], [z - 0.3, z + 0.3], WOOD);
    for (const side of [-width / 2 + 0.03, width / 2 - 0.06]) this.solid([x + side, x + side + 0.03], [0, 0.7], [z - 0.27, z + 0.27], "#8b9096");
    this.solid([x - 0.26, x + 0.26], [0.84, 1.16], [z + way * 0.12 - 0.012, z + way * 0.12 + 0.012], INK);
    const face = new THREE.PlaneGeometry(0.48, 0.28);
    if (way > 0) face.rotateY(Math.PI);
    this.add(face.translate(x, 1, z + way * 0.12 - way * 0.014), screen, 1.25);
    this.solid([x - 0.02, x + 0.02], [0.74, 0.86], [z + way * 0.13 - 0.01, z + way * 0.13 + 0.01], INK);
    this.chair(x, z - way * 0.62, heading ? Math.PI : 0);
    if (seated) this.person(x, z - way * 0.62, heading ? Math.PI : 0, "write");
  }

  shelves(from: number, to: number, rows = 5, z = -this.size.depth) {
    this.solid([from, to], [0.1, 0.12 + rows * 0.36], [z, z + 0.03], WOOD);
    for (const side of [from, to - 0.04]) this.solid([side, side + 0.04], [0, 0.14 + rows * 0.36], [z, z + 0.32], WOOD);
    for (let row = 0; row <= rows; row++) {
      const y = 0.1 + row * 0.36;
      this.solid([from, to], [y, y + 0.03], [z, z + 0.32], WOOD);
      if (row === rows) break;
      let x = from + 0.07;
      while (x < to - 0.12) {
        const thick = 0.03 + this.next() * 0.05;
        if (this.next() < 0.9) this.solid([x, x + thick], [y + 0.03, y + 0.03 + 0.19 + this.next() * 0.1], [z + 0.06, z + 0.26], this.next() < 0.14 ? OWNED : CLOTH[Math.floor(this.next() * CLOTH.length)]);
        x += thick + 0.006;
      }
    }
  }

  // A lit board on the back wall; `draw` fills it in its own 0 to 1 space.
  board(x: Span, y: Span, draw: (cell: (u: Span, v: Span, tint: string, glow?: number) => void) => void, base = "#161b22") {
    const z = -this.size.depth;
    this.solid(x, y, [z, z + 0.05], base);
    const at = (span: Span, part: Span): Span => [span[0] + (span[1] - span[0]) * part[0], span[0] + (span[1] - span[0]) * part[1]];
    draw((u, v, tint, glow = 1.2) => this.solid(at(x, u), at(y, v), [z + 0.05, z + 0.062], tint, glow));
  }

  plant(x: number, z: number) {
    this.round(0.16, [0, 0.36], x, z, "#d8d4ca");
    for (let leaf = 0; leaf < 16; leaf++) {
      const angle = leaf * 2.4;
      const lean = 0.35 + this.next() * 0.45;
      this.add(new THREE.SphereGeometry(0.1 + this.next() * 0.05, 7, 5).scale(0.5, 1.7, 0.18).rotateZ(-lean).rotateY(angle).translate(x + Math.cos(angle) * 0.16, 0.55 + this.next() * 0.5, z - Math.sin(angle) * 0.16), ["#4d7a4a", "#3d6840", "#6a9158"][leaf % 3]);
    }
  }

  finish(): Room {
    const geometry = mergeGeometries(this.parts);
    this.parts.forEach((part) => part.dispose());
    return { geometry, people: this.people };
  }
}

export type RoomKind = ModuleIcon | "drills" | "cards" | "plan" | "stats" | "duels" | "ranks" | "talk" | "desk" | "home";
type Furnish = (room: Builder) => void;

const tiles = (columns: number, rows: number, tint: (index: number) => string, gap = 0.16) => (cell: (u: Span, v: Span, tint: string, glow?: number) => void) => {
  for (let index = 0; index < columns * rows; index++) {
    const u = index % columns;
    const v = rows - 1 - Math.floor(index / columns);
    cell([(u + gap / 2) / columns, (u + 1 - gap / 2) / columns], [(v + gap / 2) / rows, (v + 1 - gap / 2) / rows], tint(index), 1.05);
  }
};

const FURNISH: Record<RoomKind, Furnish> = {
  // Shelves of questions, and people working through them.
  bank: (room) => {
    const { width: w, depth: d } = room.size;
    room.shelves(-w / 2 + 0.1, w / 2 - 0.1, room.size.height > 3 ? 7 : 5);
    room.desk(-w * 0.25, -d * 0.36);
    if (w > 3.4) room.desk(w * 0.22, -d * 0.36);
    room.person(w * 0.06, -d + 0.95, Math.PI - 0.3, "stand");
  },
  // Rows of desks under a clock.
  exam: (room) => {
    const { width: w, height: h, depth: d } = room.size;
    const columns = w > 3.4 ? [-w * 0.32, 0, w * 0.32] : [-w * 0.23, w * 0.23];
    const rows = d > 3.6 ? [-d * 0.28, -d * 0.66] : [-d * 0.42];
    for (const z of rows) for (const x of columns) room.desk(x, z, { heading: 1, width: 1.02 });
    room.add(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 36).rotateX(Math.PI / 2).translate(0, h * 0.74, -d + 0.04), "#f7f5ef", 1.1);
    room.solid([-0.016, 0.016], [h * 0.74, h * 0.74 + 0.25], [-d + 0.07, -d + 0.08], INK, 0.02);
    room.solid([0, 0.17], [h * 0.74 - 0.014, h * 0.74 + 0.014], [-d + 0.07, -d + 0.08], INK, 0.02);
  },
  // Five cards for today, four of them done.
  daily: (room) => {
    const { width: w, height: h, depth: d } = room.size;
    room.board([-w * 0.42, w * 0.42], [h * 0.42, h * 0.8], (cell) => {
      for (let card = 0; card < 5; card++) {
        cell([card / 5 + 0.02, (card + 1) / 5 - 0.02], [0.12, 0.88], card < 4 ? OWNED : "#3a424d", card < 4 ? 1.15 : 0.5);
        if (card < 4) { cell([card / 5 + 0.075, card / 5 + 0.095], [0.36, 0.5], INK, 0.02); cell([card / 5 + 0.095, card / 5 + 0.135], [0.36, 0.42], INK, 0.02); cell([card / 5 + 0.115, card / 5 + 0.135], [0.36, 0.7], INK, 0.02); }
      }
    });
    room.plant(-w / 2 + 0.35, -d + 0.4);
    room.plant(w / 2 - 0.35, -d + 0.4);
  },
  // The creator teaching, live.
  live: (room) => {
    const { width: w, height: h, depth: d } = room.size;
    const big = w > 3.4;
    const stage = big ? 0.42 : 0.16;
    room.solid([-w * 0.42, w * 0.42], [0, stage], [-d, -d + 1.15], WOOD);
    room.board([-w * 0.04, w * 0.42], [h * 0.36, h * 0.78], (cell) => {
      const beat = [0.45, 0.45, 0.5, 0.45, 0.4, 0.86, 0.14, 0.5, 0.45, 0.45, 0.58, 0.45, 0.45];
      beat.forEach((level, index) => { const after = beat[index + 1] ?? level; cell([0.05 + index * 0.069, 0.05 + (index + 1) * 0.069], [Math.min(level, after) - 0.015, Math.max(level, after) + 0.015], OWNED, 1.5); });
    });
    room.people.push({ x: -w * 0.17, y: stage, z: -d + 0.62, heading: 0.2, pose: "teach", creator: true });
    const rows = big ? [-d * 0.5, -d * 0.24] : [-d * 0.34];
    const seats = big ? [-w * 0.34, -w * 0.12, w * 0.12, w * 0.34] : [-w * 0.26, w * 0.04, w * 0.32];
    for (const z of rows) for (const x of seats) { room.chair(x, z, Math.PI); room.person(x, z, Math.PI, "sit"); }
  },
  // A reading room around one large open book.
  notes: (room) => {
    const { width: w, depth: d } = room.size;
    room.shelves(-w / 2 + 0.1, -w * 0.12, 5);
    room.shelves(w * 0.12, w / 2 - 0.1, 5);
    room.solid([-w * 0.3, w * 0.3], [0.7, 0.75], [-d * 0.62, -d * 0.3], WOOD);
    for (const x of [-w * 0.27, w * 0.25]) room.solid([x, x + 0.06], [0, 0.7], [-d * 0.58, -d * 0.34], WOOD);
    for (const side of [-1, 1]) {
      room.add(new THREE.BoxGeometry(0.46, 0.035, 0.6).rotateZ(side * 0.1).translate(side * 0.235, 0.8, -d * 0.46), "#fbf8ee", 1);
      for (let line = 0; line < 6; line++) room.add(new THREE.BoxGeometry(0.34, 0.006, 0.02).rotateZ(side * 0.1).translate(side * 0.235, 0.825, -d * 0.46 - 0.2 + line * 0.075), line ? "#8d8a80" : OWNED, line ? 0.4 : 1);
    }
    for (const x of [-w * 0.2, w * 0.2]) { room.chair(x, -d * 0.2, Math.PI); room.person(x, -d * 0.2, Math.PI, "write"); }
    room.chair(0, -d * 0.74, 0);
    room.person(0, -d * 0.74, 0, "write");
  },
  // Pairs at round tables.
  tutors: (room) => {
    const { width: w, height: h, depth: d } = room.size;
    for (const [x, z] of w > 3.4 ? [[-w * 0.26, -d * 0.34], [w * 0.25, -d * 0.62]] : [[0, -d * 0.42]]) {
      room.round(0.48, [0.7, 0.74], x, z, WOOD);
      room.round(0.04, [0, 0.7], x, z, "#8b9096");
      for (const side of [-1, 1]) { room.chair(x + side * 0.74, z, -side * Math.PI / 2); room.person(x + side * 0.74, z, -side * Math.PI / 2, side > 0 ? "sit" : "write"); }
      room.solid([x - 0.16, x + 0.16], [0.742, 0.75], [z - 0.11, z + 0.11], "#fbf8ee", 1);
    }
    room.board([-w * 0.36, w * 0.36], [h * 0.46, h * 0.8], tiles(6, 2, (index) => (index % 5 === 1 ? OWNED : CLOTH[index % CLOTH.length])), "#23282f");
    room.plant(w / 2 - 0.35, -d * 0.2);
  },
  courses: (room) => {
    const { width: w, height: h, depth: d } = room.size;
    room.board([-w * 0.36, w * 0.36], [h * 0.36, h * 0.84], (cell) => { cell([0.04, 0.96], [0.2, 0.95], "#2f5f92", 1); cell([0.44, 0.49], [0.44, 0.74], WHITE, 1.4); cell([0.49, 0.54], [0.5, 0.68], WHITE, 1.4); cell([0.04, 0.96], [0.07, 0.12], "#4a525d", 0.6); cell([0.04, 0.6], [0.07, 0.12], OWNED, 1.5); });
    for (const x of [-w * 0.24, w * 0.24]) { room.chair(x, -d * 0.36, Math.PI); room.person(x, -d * 0.36, Math.PI, "sit"); }
  },
  drills: (room) => { const { width: w, depth: d } = room.size; for (const x of [-w * 0.24, w * 0.24]) room.desk(x, -d * 0.4, { screen: "#c9a3ff" }); room.board([-w * 0.3, w * 0.3], [room.size.height * 0.52, room.size.height * 0.8], tiles(4, 1, (index) => ["#8d63d9", OWNED, "#4f8fd0", "#58a06a"][index])); },
  cards: (room) => { const { width: w, height: h, depth: d } = room.size; room.board([-w * 0.42, w * 0.42], [h * 0.26, h * 0.84], tiles(6, 4, (index) => ((index * 7) % 5 === 0 ? OWNED : (index * 3) % 4 === 0 ? "#6f9fd0" : WHITE)), "#5c4a38"); room.person(-w * 0.16, -d * 0.5, Math.PI + 0.2, "film"); room.person(w * 0.2, -d * 0.36, Math.PI - 0.3, "stand"); },
  plan: (room) => { const { width: w, height: h, depth: d } = room.size; room.board([-w * 0.4, w * 0.4], [h * 0.28, h * 0.84], tiles(7, 5, (index) => (index < 16 ? OWNED : index === 16 ? "#ff7a59" : "#d6d3ca")), "#f4f1e8"); room.person(w * 0.18, -d * 0.48, Math.PI + 0.5, "teach"); },
  stats: (room) => { const { width: w, height: h, depth: d } = room.size; room.board([-w * 0.4, w * 0.4], [h * 0.28, h * 0.84], (cell) => [0.24, 0.32, 0.3, 0.46, 0.58, 0.7, 0.86].forEach((level, index) => cell([0.07 + index * 0.126, 0.15 + index * 0.126], [0.08, 0.08 + level * 0.84], index > 4 ? OWNED : "#5f9bd8", 1.2))); room.person(-w * 0.2, -d * 0.42, Math.PI - 0.2, "listen"); },
  duels: (room) => { const { width: w, height: h, depth: d } = room.size; room.board([-w * 0.34, w * 0.34], [h * 0.5, h * 0.82], (cell) => { cell([0.04, 0.46], [0.14, 0.86], "#3f7fd0", 1.2); cell([0.54, 0.96], [0.14, 0.86], "#e0622a", 1.2); }); room.solid([-0.55, 0.55], [0.7, 0.74], [-d * 0.5, -d * 0.3], WOOD); for (const side of [-1, 1]) { room.chair(side * 0.86, -d * 0.4, -side * Math.PI / 2); room.person(side * 0.86, -d * 0.4, -side * Math.PI / 2, "write"); } },
  ranks: (room) => { const { width: w, height: h, depth: d } = room.size; room.board([-w * 0.38, w * 0.38], [h * 0.3, h * 0.86], (cell) => { for (let row = 0; row < 6; row++) { cell([0.05, 0.12], [0.84 - row * 0.15, 0.94 - row * 0.15], row ? "#6b7480" : OWNED, 1.2); cell([0.17, 0.92 - row * 0.1], [0.84 - row * 0.15, 0.94 - row * 0.15], row ? "#4f8fd0" : OWNED, 1); } }); room.person(-w * 0.12, -d * 0.45, Math.PI, "film"); room.person(w * 0.22, -d * 0.5, Math.PI + 0.3, "relax"); },
  talk: (room) => { const { width: w, depth: d } = room.size; room.solid([-w * 0.42, -w * 0.02], [0.16, 0.44], [-d + 0.15, -d + 0.95], "#b0552f"); room.solid([-w * 0.42, -w * 0.02], [0.44, 0.86], [-d + 0.15, -d + 0.34], "#b0552f"); room.person(-w * 0.31, -d + 0.66, 0, "sit"); room.person(-w * 0.12, -d + 0.66, 0.2, "sit"); room.person(w * 0.22, -d * 0.5, -1.2, "listen"); room.person(w * 0.06, -d * 0.28, -2.4, "relax"); room.round(0.3, [0.36, 0.4], w * 0.02, -d * 0.55, WOOD); room.plant(w / 2 - 0.35, -d + 0.4); },
  desk: (room) => { const { width: w, height: h, depth: d } = room.size; room.desk(0, -d * 0.4, { width: 1.5 }); room.shelves(-w / 2 + 0.1, -w * 0.06, 4); room.board([w * 0.02, w * 0.42], [h * 0.4, h * 0.78], tiles(3, 3, (index) => (index % 4 === 0 ? OWNED : "#c8cdd2"))); },
  home: (room) => { const { width: w, height: h, depth: d } = room.size; room.solid([-w * 0.3, w * 0.3], [0, 1.02], [-d * 0.72, -d * 0.58], WHITE); room.solid([-w * 0.32, w * 0.32], [1.02, 1.07], [-d * 0.74, -d * 0.55], WOOD); room.board([-w * 0.3, w * 0.3], [h * 0.56, h * 0.8], (cell) => cell([0.04, 0.96], [0.2, 0.8], OWNED, 1.2)); room.person(0, -d * 0.82, 0, "stand"); },
  manager: (room) => { const { width: w, height: h, depth: d } = room.size; room.desk(-w * 0.2, -d * 0.4, { width: 1.3 }); room.board([-w * 0.42, w * 0.42], [h * 0.42, h * 0.84], tiles(4, 2, (index) => ["#3f7fd0", "#2b3440", OWNED, "#2b3440", "#2b3440", "#58a06a", "#2b3440", "#3f7fd0"][index], 0.08)); room.person(w * 0.28, -d * 0.4, Math.PI + 0.4, "listen"); },
  path: (room) => FURNISH.plan(room),
  tools: (room) => FURNISH.drills(room),
  credits: (room) => FURNISH.ranks(room),
};

export function furnishedRoom(kind: RoomKind, size: Size, next: () => number): Room {
  const room = new Builder(size, next);
  room.shell();
  FURNISH[kind](room);
  return room.finish();
}

// One table, one whiteboard, one clock: what a tutor rents by the hour.
export function tutoringRoom(size: Size, next: () => number): Room {
  const { width: w, height: h, depth: d } = size;
  const room = new Builder(size, next);
  room.shell();
  room.board([-w * 0.36, w * 0.14], [h * 0.36, h * 0.78], (cell) => { cell([0.02, 0.98], [0.03, 0.97], "#fbfaf6", 1); cell([0.12, 0.62], [0.72, 0.77], "#3f5f8f", 0.5); cell([0.12, 0.5], [0.54, 0.59], "#3f5f8f", 0.5); cell([0.12, 0.7], [0.36, 0.41], "#b0402f", 0.6); }, "#9aa0a6");
  room.add(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 32).rotateX(Math.PI / 2).translate(w * 0.33, h * 0.7, -d + 0.04), "#f7f5ef", 1.05);
  room.solid([w * 0.33 - 0.012, w * 0.33 + 0.012], [h * 0.7, h * 0.7 + 0.17], [-d + 0.07, -d + 0.08], INK, 0.02);
  room.solid([w * 0.33, w * 0.33 + 0.12], [h * 0.7 - 0.01, h * 0.7 + 0.01], [-d + 0.07, -d + 0.08], INK, 0.02);
  room.solid([-0.2, 0.9], [0.7, 0.74], [-d * 0.5, -d * 0.28], WOOD);
  for (const x of [-0.16, 0.8]) room.solid([x, x + 0.05], [0, 0.7], [-d * 0.48, -d * 0.3], "#8b9096");
  room.chair(0.35, -d * 0.16, Math.PI);
  room.person(0.35, -d * 0.16, Math.PI, "write");
  room.people.push({ x: -w * 0.28, z: -d * 0.56, heading: 0.9, pose: "teach", creator: true });
  return room.finish();
}
