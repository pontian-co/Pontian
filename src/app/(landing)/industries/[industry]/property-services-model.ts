export type Area = "driveway" | "patio" | "path" | "fence" | "gate";
export type AreaState = "scope" | "excluded" | "open" | "plain";
export type StopId = "birch" | "alder" | "cedar";
export type ViewId = "wide" | "side" | "front" | "back" | "street" | StopId;
export type Point = [number, number, number];
export type SceneLabel = { id: string; at: Point; title: string; detail?: string; state?: "ok" | "blocked"; lift?: number; drop?: boolean; minor?: boolean };
export type Pin = { id: "driveway" | "patio"; state: "ok" | "blocked"; reviewed?: boolean };

export type SceneInput = {
  kind: "scope" | "crew" | "review" | "route";
  view: ViewId;
  states: Partial<Record<Area, AreaState>>;
  selected: Area[];
  labels: SceneLabel[];
  approved?: boolean;
  pins?: Pin[];
  stop?: StopId | null;
  onPick?: (area: Area) => void;
  onPickStop?: (stop: StopId) => void;
};

/* Label anchors in the scene's metres: x west to east, z north to south,
   street at +z. The 2D plan uses the same layout at 1 unit = 10 cm. */
export const ANCHORS: Record<Area, Point> = {
  driveway: [0.2, 0.08, 11.3],
  patio: [2.6, 0.08, -7.4],
  path: [-7, 0.05, 3.2],
  fence: [-12.5, 1.32, -10.7],
  gate: [-8.4, 1.56, -1.3],
};
// The strip of patio that shows past the roof from the street side.
export const PATIO_FROM_FRONT: Point = [0.4, 0.08, -8.1];
export const SIDE_FENCE: Point = [-13, 1.32, -1.3];
export const STOP_ANCHORS: Record<StopId, Point> = { birch: [-32.5, 5.3, -15.2], alder: [4, 5.4, 0.2], cedar: [32.7, 5.2, -21.2] };
export const PIN_ANCHORS: Record<Pin["id"], Point> = { driveway: [-1.75, 0.04, 16.5], patio: [2.85, 1.8, -4.65] };
