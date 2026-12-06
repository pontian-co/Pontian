import { loadStops, shipments, vehicles } from "./logistics-data";

// Geometry for Vehicle B's loading example, in metres. x runs from the front
// bulkhead to the rear door, y across the two pallet lanes.

export type ArrangementId = "initial" | "proposed";
export type Lane = 0 | 1;
export type Point = { x: number; y: number };
type Slot = { row: number; lane: Lane };
type Item = { key: string; shipment: string; stop: number };

export const CARGO = vehicles.B.cargo;
export const ROWS = 5;
export const PALLET_BASE = 0.14;
export const rowX = (row: number) => 0.05 + row * 1.22;
export const laneY: Record<Lane, number> = { 0: 0.15, 1: 1.3 };
const DOOR_X = CARGO.length + 0.22;
const stageX = (index: number) => CARGO.length + 1.5 + index * 1.3;
// Each lane has a strip of dock beside it, where its freight is set down or waits to be passed.
const asideY: Record<Lane, number> = { 0: -0.95, 1: CARGO.width - 0.05 };

export const items: Item[] = loadStops.flatMap(({ stop, shipment }) =>
  Array.from({ length: shipments[shipment].pallets }, (_, index) => ({ key: `${shipment}-${index + 1}`, shipment, stop })),
);

// Both arrangements use the same seven floor positions and stack nothing;
// only which pallet sits where changes. Every pallet keeps its lane.
export const arrangements: Record<ArrangementId, Record<string, Slot>> = {
  initial: {
    "KV-2041-1": { row: 0, lane: 0 }, "KV-2041-2": { row: 0, lane: 1 },
    "KV-2042-1": { row: 1, lane: 0 }, "KV-2042-2": { row: 1, lane: 1 }, "KV-2042-3": { row: 2, lane: 0 },
    "KV-2043-1": { row: 2, lane: 1 }, "KV-2043-2": { row: 3, lane: 0 },
  },
  proposed: {
    "KV-2043-2": { row: 0, lane: 0 }, "KV-2043-1": { row: 0, lane: 1 },
    "KV-2042-1": { row: 1, lane: 0 }, "KV-2042-2": { row: 1, lane: 1 }, "KV-2042-3": { row: 2, lane: 0 },
    "KV-2041-1": { row: 3, lane: 0 }, "KV-2041-2": { row: 2, lane: 1 },
  },
};

const slotPoint = (slot: Slot): Point => ({ x: rowX(slot.row), y: laneY[slot.lane] });

type Action = { key: string; kind: "stage" | "deliver"; lane: Lane; stageIndex: number };

// Unloading works from the door inward, lane by lane. Freight for a later
// stop that sits between the door and this stop's freight moves straight
// back along its lane to the space behind the truck, and is reloaded the
// same way before the truck drives on.
function stopActions(arrangement: ArrangementId, stop: number): Action[] {
  const slots = arrangements[arrangement];
  return ([0, 1] as Lane[]).flatMap((lane) => {
    const inLane = items.filter((item) => item.stop >= stop && slots[item.key].lane === lane).sort((a, b) => slots[b.key].row - slots[a.key].row);
    const target = inLane.filter((item) => item.stop === stop);
    if (target.length === 0) return [];
    const deepest = Math.min(...target.map((item) => slots[item.key].row));
    const sequence = inLane.filter((item) => slots[item.key].row >= deepest);
    const staged = sequence.filter((item) => item.stop !== stop);
    return sequence.map((item): Action => item.stop === stop
      ? { key: item.key, kind: "deliver", lane, stageIndex: -1 }
      : { key: item.key, kind: "stage", lane, stageIndex: staged.length - 1 - staged.indexOf(item) });
  });
}

export const blockingKeys = (arrangement: ArrangementId, stop: number) => stopActions(arrangement, stop).filter((action) => action.kind === "stage").map((action) => action.key);
export const blockersAt = (arrangement: ArrangementId, stop: number) => blockingKeys(arrangement, stop).length;

export type ViewId = "angle" | "side" | "rear" | "top" | "overhead";
export const viewLabels: Partial<Record<ViewId, string>> = { angle: "Three-quarter", side: "Side", rear: "Rear door", top: "Plan" };

export type Placement = Point & { gone: boolean; staged: boolean };

// Delivered freight is set down beside its lane, the first drop furthest from the door.
const delivered: Record<string, Placement> = Object.fromEntries(([0, 1] as Lane[]).flatMap((lane) =>
  items.filter((item) => arrangements.initial[item.key].lane === lane)
    .sort((a, b) => a.stop - b.stop || arrangements.initial[b.key].row - arrangements.initial[a.key].row)
    .map((item, index) => [item.key, { x: index < 3 ? stageX(2 - index) : DOOR_X, y: asideY[lane], gone: true, staged: false }])));

export function placements(arrangement: ArrangementId, step: number): Record<string, Placement> {
  const actions = step > 0 ? stopActions(arrangement, step) : [];
  return { ...loaded(arrangement, step), ...Object.fromEntries(actions.map((action) => [action.key, action.kind === "deliver"
    ? delivered[action.key]
    : { x: stageX(action.stageIndex), y: laneY[action.lane], gone: false, staged: true }])) };
}

// The load as it stands on arrival at a stop, before anything comes off.
function loaded(arrangement: ArrangementId, step: number): Record<string, Placement> {
  return Object.fromEntries(items.map((item) => [item.key, item.stop < step ? delivered[item.key] : { ...slotPoint(arrangements[arrangement][item.key]), gone: false, staged: false }]));
}

/* Moving freight. Every pallet keeps to its own lane: its rows in the truck,
   the dock behind them, and the strip beside that. Where pallets have to pass
   each other, a search finds the fewest moves that get them round, and the
   timeline overlaps those moves as tightly as it can without any touching. */

type Leg = { start: number; end: number; path: Point[]; reach: number[] };
export type Track = { key: string; from: Point; legs: Leg[] };
export type Timeline = { tracks: Track[]; total: number };

type Cell = { x: number; aside: boolean; links: number[]; park: boolean };
const DOCK_CELLS = 4;
const DOOR = ROWS;
const ASIDE = ROWS + DOCK_CELLS;
const cells: Cell[] = [
  ...Array.from({ length: ROWS }, (_, row): Cell => ({ x: rowX(row), aside: false, park: true, links: [row - 1, row + 1].filter((link) => link >= 0) })),
  ...[false, true].flatMap((aside) => Array.from({ length: DOCK_CELLS }, (_, index): Cell => {
    const first = aside ? ASIDE : DOOR;
    const along = [index - 1, index + 1].filter((next) => next >= 0 && next < DOCK_CELLS).map((next) => first + next);
    return {
      x: index === 0 ? DOOR_X : stageX(index - 1),
      aside,
      // The doorway itself stays clear: everything passes through it.
      park: aside || index > 0,
      links: [...along, (aside ? DOOR : ASIDE) + index, ...(!aside && index === 0 ? [ROWS - 1] : [])],
    };
  })),
];
const cellPoint = (cell: number, lane: Lane): Point => ({ x: cells[cell].x, y: cells[cell].aside ? asideY[lane] : laneY[lane] });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cellAt = (point: Point, lane: Lane) => cells.reduce((best, _, cell) => (distance(point, cellPoint(cell, lane)) < distance(point, cellPoint(best, lane)) ? cell : best), 0);

// Cells a pallet can reach without moving any other, with the way there.
function reachable(from: number, taken: number[]) {
  const back = new Map<number, number>([[from, from]]);
  const queue = [from];
  for (const cell of queue) for (const next of cells[cell].links) if (!back.has(next) && !taken.includes(next)) { back.set(next, cell); queue.push(next); }
  return queue.slice(1).filter((cell) => cells[cell].park).map((cell) => {
    const route = [cell];
    while (route[0] !== from) route.unshift(back.get(route[0]) ?? from);
    return route;
  });
}

const MOVE_COST = 30;
const decimetres = cells.map((cell) => Math.round(cell.x * 10));
const span = (a: number, b: number) => Math.abs(decimetres[a] - decimetres[b]) + (cells[a].aside === cells[b].aside ? 0 : 11);

type Step = { pallet: number; route: number[] };

// A* over where a lane's pallets stand; cost is moves first, then metres.
function solveLane(from: number[], to: number[]): Step[] {
  type Node = { state: number[]; cost: number; previous?: Node; step?: Step };
  const left = (state: number[]) => state.reduce((sum, cell, index) => sum + (cell === to[index] ? 0 : MOVE_COST + span(cell, to[index])), 0);
  const open: Node[][] = [];
  const best = new Map<number, number>();
  const idOf = (state: number[]) => state.reduce((id, cell) => id * cells.length + cell, 0);
  const add = (node: Node) => {
    const id = idOf(node.state);
    if ((best.get(id) ?? Infinity) <= node.cost) return;
    best.set(id, node.cost);
    (open[node.cost + left(node.state)] ??= []).push(node);
  };
  add({ state: from, cost: 0 });
  for (let priority = 0; priority < open.length; priority++) {
    for (const node of open[priority] ?? []) {
      if ((best.get(idOf(node.state)) ?? 0) < node.cost) continue;
      if (node.state.every((cell, index) => cell === to[index])) {
        const steps: Step[] = [];
        for (let at: Node | undefined = node; at?.step; at = at.previous) steps.unshift(at.step);
        return steps;
      }
      node.state.forEach((cell, pallet) => {
        for (const route of reachable(cell, node.state)) {
          const goal = route[route.length - 1];
          // Nobody loads a pallet into a row it will only have to leave again.
          if (goal < ROWS && goal !== to[pallet]) continue;
          const length = route.slice(1).reduce((sum, next, index) => sum + span(route[index], next), 0);
          add({ state: node.state.map((other, index) => (index === pallet ? goal : other)), cost: node.cost + MOVE_COST + length, previous: node, step: { pallet, route } });
        }
      });
    }
  }
  return [];
}

// Corners become curves, so a pallet swings round rather than changing direction dead.
function roundedPath(points: Point[], turn: number): Point[] {
  return points.flatMap((point, index) => {
    const before = points[index - 1];
    const after = points[index + 1];
    if (!before || !after) return [point];
    const back = distance(point, before);
    const ahead = distance(point, after);
    const radius = Math.min(turn, back / 2, ahead / 2);
    const enter = { x: point.x + ((before.x - point.x) / back) * radius, y: point.y + ((before.y - point.y) / back) * radius };
    const leave = { x: point.x + ((after.x - point.x) / ahead) * radius, y: point.y + ((after.y - point.y) / ahead) * radius };
    const straight = Math.abs((enter.x - point.x) * (leave.y - point.y) - (enter.y - point.y) * (leave.x - point.x)) < 0.0001;
    if (straight) return [];
    return Array.from({ length: 9 }, (_, step) => {
      const t = step / 8;
      const bend = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
      return { x: bend(enter.x, point.x, leave.x), y: bend(enter.y, point.y, leave.y) };
    });
  });
}

function makeLeg(points: Point[], start: number, turn: number): Leg {
  const path = roundedPath(points, turn);
  const reach = path.reduce<number[]>((sums, point, index) => [...sums, index ? sums[index - 1] + distance(point, path[index - 1]) : 0], []);
  return { start, end: start + 260 + reach[reach.length - 1] * 105, path, reach };
}

// Heavy freight: it gathers speed, rolls, and takes longer to slow than to start.
const GATHER = 0.28;
const SLOW = 0.42;
const ROLL = 1 / (1 - (GATHER + SLOW) / 2);
function roll(t: number) {
  if (t < GATHER) return (ROLL * t * t) / (2 * GATHER);
  if (t < 1 - SLOW) return ROLL * (t - GATHER / 2);
  return 1 - (ROLL * (1 - t) ** 2) / (2 * SLOW);
}

// `raised` is how far off the floor the pallet is held: up before it rolls, down as it stops.
export function sampleTrack(track: Track, time: number): Point & { raised: number } {
  let point = track.from;
  for (const { start, end, path, reach } of track.legs) {
    if (time < start) break;
    const t = Math.min(1, (time - start) / (end - start));
    const along = roll(t) * reach[reach.length - 1];
    const next = Math.max(1, reach.findIndex((length) => length >= along));
    const part = t >= 1 ? 1 : (along - reach[next - 1]) / (reach[next] - reach[next - 1] || 1);
    point = t >= 1 ? path[path.length - 1] : { x: path[next - 1].x + (path[next].x - path[next - 1].x) * part, y: path[next - 1].y + (path[next].y - path[next - 1].y) * part };
    if (t < 1) return { ...point, raised: Math.min(1, t / 0.14, (1 - t) / 0.16) };
  }
  return { ...point, raised: 0 };
}

// Just inside the closest two pallets ever stand: 1.22 m along a lane, 1.1 m across.
const touching = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1.215 && Math.abs(a.y - b.y) < 1.06;
const SAMPLE_MS = 12;

// A wide swing where there's room for one, a tight turn between parked pallets.
const TURNS = [0.6, 0.3, 0.06];

// Starts each move as soon as it can go without touching anything already moving.
function scheduleLane(tracks: Track[], steps: Step[], lane: Lane, from: number) {
  let earliest = from;
  for (const { pallet, route } of steps) {
    const track = tracks[pallet];
    const others = tracks.filter((other) => other !== track);
    const settled = lastMove(others);
    const clear = (leg: Leg) => {
      const trial = { ...track, legs: [leg] };
      for (let time = leg.start; time <= Math.max(leg.end, settled); time += SAMPLE_MS) {
        const at = sampleTrack(trial, time);
        if (others.some((other) => touching(at, sampleTrack(other, time)))) return false;
      }
      return true;
    };
    const path = route.map((cell) => cellPoint(cell, lane));
    let leg: Leg | undefined;
    let start = Math.max(earliest, lastMove([track]));
    while (!leg) {
      const options = TURNS.map((turn) => makeLeg(path, start, turn));
      leg = options.find(clear) ?? (start > settled ? options[options.length - 1] : undefined);
      if (!leg) start += 30;
    }
    track.legs.push(leg);
    earliest = start + 70;
  }
}

const lastMove = (tracks: Track[]) => Math.max(0, ...tracks.map((track) => track.legs.at(-1)?.end ?? 0));
const scaleTimeline = ({ tracks, total }: Timeline, scale: number): Timeline => ({
  total: total * scale,
  tracks: tracks.map((track) => ({ ...track, legs: track.legs.map((leg) => ({ ...leg, start: leg.start * scale, end: leg.end * scale })) })),
});

// Takes the load through each arrangement in turn, finishing one before starting the next.
function moveThrough([first, ...rest]: Record<string, Placement>[]): Timeline {
  const tracks = Object.entries(first).map(([key, { x, y }]): Track => ({ key, from: { x, y }, legs: [] }));
  let before = first;
  let start = 0;
  for (const stage of rest) {
    ([0, 1] as Lane[]).forEach((lane) => {
      const mine = tracks.filter((track) => [laneY[lane], asideY[lane]].some((y) => Math.abs(track.from.y - y) < 0.01));
      const stand = (at: Record<string, Placement>) => mine.map((track) => cellAt(at[track.key], lane));
      scheduleLane(mine, solveLane(stand(before), stand(stage)), lane, start + lane * 110);
    });
    start = lastMove(tracks) + 160;
    before = stage;
  }
  return { tracks: tracks.filter((track) => track.legs.length > 0), total: lastMove(tracks) };
}

// Jumping between states is a comparison, not a stop being worked, so it doesn't take as long.
const JUMP_MS = 2900;
const jumps = new Map<string, Timeline>();
export function movesBetween(from: SceneLayout, to: SceneLayout): Timeline {
  if (to.transition?.fromKey === from.key) return to.transition;
  const id = `${from.key}>${to.key}`;
  const known = jumps.get(id);
  if (known) return known;
  const moves = moveThrough([from.placements, to.placements]);
  const timeline = scaleTimeline(moves, Math.min(1, JUMP_MS / (moves.total || 1)));
  jumps.set(id, timeline);
  return timeline;
}

// Shared shape for anything the cargo scene or its plan-view fallback draws.
export type SceneItem = { key: string; shipment: string; label: string };
export type SceneTone = "selected" | "blocking" | "none";
export type FloorMark = { x: number; y: number; length: number; width: number; tone: "ok" | "alert" };
export type SceneLayout = { key: string; placements: Record<string, Placement>; transition?: Timeline & { fromKey: string } };

export const loadSceneItems: SceneItem[] = items.map((item) => ({ key: item.key, shipment: item.shipment, label: String(item.stop) }));

const loadLayouts = new Map<string, SceneLayout>();

// Between stops, whatever was moved off goes back on before this stop's freight can come out.
// It runs slower than a jump: how long this takes is the point of the example.
const WORK_PACE = 1.35;
export function loadLayout(arrangement: ArrangementId, step: number): SceneLayout {
  const key = `${arrangement}-${step}`;
  const known = loadLayouts.get(key);
  if (known) return known;
  const now = placements(arrangement, step);
  const layout: SceneLayout = step === 0
    ? { key, placements: now }
    : { key, placements: now, transition: { fromKey: `${arrangement}-${step - 1}`, ...scaleTimeline(moveThrough([placements(arrangement, step - 1), loaded(arrangement, step), now]), WORK_PACE) } };
  loadLayouts.set(key, layout);
  return layout;
}

export const slotMark = (row: number, lane: Lane, tone: FloorMark["tone"]): FloorMark => ({ x: rowX(row), y: laneY[lane], length: 1.2, width: 1, tone });

// Disruption: Vehicle A is off the road, so its freight waits on the depot
// dock. Recovery reloads Vehicle B with KV-2044 at the front, since it is
// delivered last; everything else moves back one row and one space is left.
export type RecoveryMode = "original" | "recovery";

const fleetPallets = (shipment: string, label: string) =>
  Array.from({ length: shipments[shipment].pallets }, (_, index): SceneItem => ({ key: `${shipment}-${index + 1}`, shipment, label }));

export const recoverySceneItems: SceneItem[] = [...loadSceneItems, ...fleetPallets("KV-2044", "6"), ...fleetPallets("KV-2045", "–")];

const dock = (index: number, lane: Lane): Placement => ({ x: stageX(index), y: laneY[lane], gone: false, staged: true });
const inTruck = (row: number, lane: Lane): Placement => ({ x: rowX(row), y: laneY[lane], gone: false, staged: false });

const recoverySlots: Record<string, Slot> = {
  "KV-2044-1": { row: 0, lane: 0 }, "KV-2044-2": { row: 0, lane: 1 },
  "KV-2043-2": { row: 1, lane: 0 }, "KV-2043-1": { row: 1, lane: 1 },
  "KV-2042-1": { row: 2, lane: 0 }, "KV-2042-2": { row: 2, lane: 1 }, "KV-2042-3": { row: 3, lane: 0 },
  "KV-2041-1": { row: 4, lane: 0 }, "KV-2041-2": { row: 3, lane: 1 },
};

// Fairholt's four stand to one side, clear of the way onto the truck.
const FAIRHOLT_Y = 3.75;
const fairholtOnDock: Record<string, Placement> = Object.fromEntries([0, 1, 2, 3].map((index) => [`KV-2045-${index + 1}`, {
  x: stageX(0) - 0.6 + Math.floor(index / 2) * 1.24, y: FAIRHOLT_Y + (index % 2) * 1.04, gone: false, staged: true,
}]));

export function recoveryLayout(mode: RecoveryMode): SceneLayout {
  const proposed = arrangements.proposed;
  const placementsFor: Record<string, Placement> = mode === "original"
    ? {
      ...Object.fromEntries(items.map((item) => [item.key, inTruck(proposed[item.key].row, proposed[item.key].lane)])),
      "KV-2044-1": dock(0, 0), "KV-2044-2": dock(0, 1),
      ...fairholtOnDock,
    }
    : {
      ...Object.fromEntries(Object.entries(recoverySlots).map(([key, slot]) => [key, inTruck(slot.row, slot.lane)])),
      ...fairholtOnDock,
    };
  return { key: `recovery-${mode}`, placements: placementsFor };
}

export function freeSlots(layout: SceneLayout) {
  const taken = new Set(Object.values(layout.placements).filter((point) => !point.gone && !point.staged).map((point) => `${point.x.toFixed(2)}:${point.y.toFixed(2)}`));
  const free: { row: number; lane: Lane }[] = [];
  for (let row = 0; row < ROWS; row++) for (const lane of [0, 1] as Lane[]) if (!taken.has(`${rowX(row).toFixed(2)}:${laneY[lane].toFixed(2)}`)) free.push({ row, lane });
  return free;
}
