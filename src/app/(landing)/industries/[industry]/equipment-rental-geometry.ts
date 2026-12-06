// Side profiles and arm kinematics for the illustrative tracked excavator.
// Units are metres in the machine frame: x forward, y up, z to the right.
// The 3D scene extrudes these outlines and the static fallback draws them,
// so both views show the same machine.

export type Vec = [number, number];
export type Pose = { boom: number; stick: number; tool: number };
export type Tool = "bucket" | "breaker";

export const TRACK = { length: 4.4, height: 0.86, width: 0.6, gauge: 2 };
export const DECK_Y = 1;
export const ARM_Z = 0.15;
export const BOOM_PIVOT: Vec = [0.78, 1.72];
export const BOOM_ANCHOR: Vec = [1.28, 1.2];

const BOOM = bend([[-0.22, 0], [2.75, 1.12], [5.78, 0]], [0.46, 0.86, 0.4], 0.62);
const STICK = bend([[-0.72, 0.16], [0, 0], [3.02, 0]], [0.36, 0.56, 0.3], 0.6);
const BOOM_TIP: Vec = [5.6, 0];
// Lugs sit on the boom's lower and upper faces, where the cylinders attach.
export const BOOM_CYLINDER_LUG: Vec = [2.0, 0.28];
export const STICK_CYLINDER_BASE: Vec = [2.35, 1.36];
export const STICK_CYLINDER_LUG: Vec = [-0.6, 0.22];
export const TOOL_CYLINDER_BASE: Vec = [0.2, 0.42];
const STICK_TIP: Vec = [2.85, 0];

export const TRANSPORT_DUNNAGE = 0.12;

export function rotate([x, y]: Vec, angle: number): Vec {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c];
}

function add(a: Vec, b: Vec): Vec {
  return [a[0] + b[0], a[1] + b[1]];
}

// Rounds the knee of a two-part beam, the way a plate boom is rolled.
function bend([a, knee, b]: Vec[], [w0, w1, w2]: number[], cut: number) {
  const mix = (p: Vec, q: Vec, t: number): Vec => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const from = mix(knee, a, cut);
  const to = mix(knee, b, cut);
  const line: Vec[] = [a];
  const widths = [w0];
  for (let index = 0; index <= 10; index++) {
    const t = index / 10;
    line.push(mix(mix(from, knee, t), mix(knee, to, t), t));
    widths.push(t < 0.5 ? w1 + (w0 - w1) * cut * (1 - t * 2) ** 1.6 : w1 + (w2 - w1) * cut * (t * 2 - 1) ** 1.6);
  }
  return { line: [...line, b], widths: [...widths, w2] };
}

function beamOutline({ line, widths }: { line: Vec[]; widths: number[] }): Vec[] {
  const left: Vec[] = [];
  const right: Vec[] = [];
  line.forEach((point, index) => {
    const prev = line[Math.max(0, index - 1)];
    const next = line[Math.min(line.length - 1, index + 1)];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const half = widths[index] / 2;
    left.push([point[0] + nx * half, point[1] + ny * half]);
    right.push([point[0] - nx * half, point[1] - ny * half]);
  });
  return [...left, ...right.reverse()];
}

export const BOOM_OUTLINE = beamOutline(BOOM);
export const STICK_OUTLINE = beamOutline(STICK);

export const BUCKET_OUTLINE: Vec[] = [
  [-0.08, 0.2], [0.34, 0.4], [0.8, 0.39], [1.18, 0.17], [1.39, -0.22], [1.42, -0.66],
  [1.32, -1.08], [1.2, -0.84], [0.72, -0.5], [0.22, -0.2], [-0.12, -0.1],
];

export const BREAKER_PARTS = {
  bracket: { x0: -0.1, x1: 0.55, half: 0.3 },
  body: { x0: 0.55, x1: 1.95, radius: 0.24 },
  chisel: { x0: 1.95, x1: 2.45, radius: 0.075 },
};

export const CAB_OUTLINE: Vec[] = [[-0.1, 1.14], [1.25, 1.14], [1.32, 2.12], [1.12, 2.98], [-0.1, 2.98]];
export const CAB_Z: Vec = [-1.22, -0.32];
export const COUNTERWEIGHT_OUTLINE: Vec[] = [[-1.25, 1.06], [-1.25, 2.12], [-1.62, 2.12], [-1.9, 1.86], [-1.9, 1.32], [-1.68, 1.06]];

export type Box = { x: Vec; y: Vec; z: Vec };
export const HOUSE: Record<"deck" | "hood" | "compartment" | "sidePanel", Box> = {
  deck: { x: [-1.75, 1.35], y: [0.98, 1.14], z: [-1.25, 1.25] },
  hood: { x: [-1.25, -0.12], y: [1.14, 2.2], z: [-1.2, 1.2] },
  compartment: { x: [-0.12, 1.25], y: [1.14, 1.95], z: [0.62, 1.25] },
  sidePanel: { x: [-0.02, 1.12], y: [1.22, 1.87], z: [1.25, 1.275] },
};

export function trackOutline(segments = 10): Vec[] {
  const r = TRACK.height / 2;
  const reach = TRACK.length / 2 - r;
  const points: Vec[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = -Math.PI / 2 + (Math.PI * i) / segments;
    points.push([reach + Math.cos(angle) * r, r + Math.sin(angle) * r]);
  }
  for (let i = 0; i <= segments; i++) {
    const angle = Math.PI / 2 + (Math.PI * i) / segments;
    points.push([-reach + Math.cos(angle) * r, r + Math.sin(angle) * r]);
  }
  return points;
}

export type ArmFrame = {
  boomAngle: number;
  stickPivot: Vec;
  stickAngle: number;
  toolPivot: Vec;
  toolAngle: number;
  cylinders: { boom: [Vec, Vec]; stick: [Vec, Vec]; tool: [Vec, Vec] };
  // Where the rocker on the stick and the link to the tool meet the tool cylinder.
  rockerPivot: Vec;
  linkPin: Vec;
};

const ROCKER_PIVOT: Vec = [2.36, 0.02];
export const ROCKER = 0.56;
export const LINK = 0.54;
// The second pin on every tool; the link pushes on it to curl or dump.
export const LINK_PIN: Vec = [0.02, 0.3];

// The rocker and link are stiff bars, so their shared pin sits where both lengths agree.
function meet(a: Vec, b: Vec, fromA: number, fromB: number): Vec {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const gap = Math.hypot(dx, dy);
  const along = (fromA * fromA - fromB * fromB + gap * gap) / (2 * gap);
  const off = Math.sqrt(Math.max(0, fromA * fromA - along * along));
  return [a[0] + (dx * along - dy * off) / gap, a[1] + (dy * along + dx * off) / gap];
}

export function armFrame(pose: Pose): ArmFrame {
  const boomAngle = pose.boom;
  const stickAngle = pose.boom + pose.stick;
  const toolAngle = stickAngle + pose.tool;
  const onBoom = (point: Vec) => add(BOOM_PIVOT, rotate(point, boomAngle));
  const stickPivot = onBoom(BOOM_TIP);
  const onStick = (point: Vec) => add(stickPivot, rotate(point, stickAngle));
  const toolPivot = onStick(STICK_TIP);
  const rockerPivot = onStick(ROCKER_PIVOT);
  const linkPin = add(toolPivot, rotate(LINK_PIN, toolAngle));
  return {
    boomAngle,
    stickPivot,
    stickAngle,
    toolPivot,
    toolAngle,
    cylinders: {
      boom: [BOOM_ANCHOR, onBoom(BOOM_CYLINDER_LUG)],
      stick: [onBoom(STICK_CYLINDER_BASE), onStick(STICK_CYLINDER_LUG)],
      tool: [onStick(TOOL_CYLINDER_BASE), meet(rockerPivot, linkPin, ROCKER, LINK)],
    },
    rockerPivot,
    linkPin,
  };
}

// Boom and stick angles that put the tool pin at a point, with the tool held at an angle.
export function reachTo(pivot: Vec, toolAngle: number): Pose {
  const dx = pivot[0] - BOOM_PIVOT[0];
  const dy = pivot[1] - BOOM_PIVOT[1];
  const upper = BOOM_TIP[0];
  const fore = STICK_TIP[0];
  const gap = Math.min(upper + fore - 0.01, Math.max(upper - fore + 0.01, Math.hypot(dx, dy)));
  const boom = Math.atan2(dy, dx) + Math.acos((upper * upper + gap * gap - fore * fore) / (2 * upper * gap));
  const stick = -(Math.PI - Math.acos((upper * upper + fore * fore - gap * gap) / (2 * upper * fore)));
  const tool = toolAngle - boom - stick;
  return { boom, stick, tool: Math.atan2(Math.sin(tool), Math.cos(tool)) };
}

// The same, with the tool just touching a surface below it.
export function restOn(tool: Tool, x: number, toolAngle: number, surface = 0): Pose {
  return reachTo([x, surface - lowestPoint(toolShape(tool).map((point) => rotate(point, toolAngle)))], toolAngle);
}

function toolShape(tool: Tool): Vec[] {
  return tool === "bucket"
    ? BUCKET_OUTLINE
    : [
        [BREAKER_PARTS.bracket.x0, -0.3], [BREAKER_PARTS.bracket.x1, -0.3], [BREAKER_PARTS.body.x0, -0.24], [BREAKER_PARTS.body.x1, -0.24],
        [BREAKER_PARTS.chisel.x0, -0.075], [BREAKER_PARTS.chisel.x1, 0], [BREAKER_PARTS.chisel.x0, 0.075], [BREAKER_PARTS.body.x1, 0.24],
        [BREAKER_PARTS.body.x0, 0.24], [BREAKER_PARTS.bracket.x1, 0.3], [BREAKER_PARTS.bracket.x0, 0.3],
      ];
}

export function toolOutline(tool: Tool, frame: ArmFrame): Vec[] {
  return toolShape(tool).map((point) => add(frame.toolPivot, rotate(point, frame.toolAngle)));
}

export function onBoom(frame: ArmFrame, point: Vec): Vec {
  return add(BOOM_PIVOT, rotate(point, frame.boomAngle));
}

export function onStick(frame: ArmFrame, point: Vec): Vec {
  return add(frame.stickPivot, rotate(point, frame.stickAngle));
}

// The boom's upper face, pushed out so hydraulic lines ride on the steel.
export const BOOM_HOSE_PATH = beamOutline({ line: BOOM.line, widths: BOOM.widths.map((width) => width + 0.09) }).slice(0, BOOM.line.length);

export function placeOnArm(outline: Vec[], pivot: Vec, angle: number): Vec[] {
  return outline.map((point) => add(pivot, rotate(point, angle)));
}

export function boxOutline(box: Box): Vec[] {
  return [[box.x[0], box.y[0]], [box.x[1], box.y[0]], [box.x[1], box.y[1]], [box.x[0], box.y[1]]];
}

export function lowestPoint(points: Vec[]) {
  return points.reduce((low, point) => Math.min(low, point[1]), Infinity);
}

// Solved so the tool rests on the ground, or on dunnage when loaded.
export const POSES: Record<"display" | "parked" | "transport", Pose> = {
  display: restOn("bucket", 6.3, -1.95),
  parked: restOn("breaker", 4.6, -0.84),
  transport: restOn("bucket", 3.95, -2.75, TRANSPORT_DUNNAGE),
};
