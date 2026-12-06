"use client";

import { memo, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import styles from "./retail.module.css";
import { HARBOR_HOUSE_BLEND, LOCATIONS, REORDER, TRANSFER, location, type LocationId, type ProductId, type StockOption } from "./retail-data";

/*
 * One shelf bay, in metres: x across the bay, y up, z towards the shopper.
 * The 3D scene and the static elevation both place products from these
 * slots, so the same bags sit in the same places in either view.
 */

export type Vec3 = [number, number, number];

export const BAG = { width: 0.114, depth: 0.076, body: 0.186, fold: 0.052 };
export const BAG_HEIGHT = BAG.body + BAG.fold;
export const BAY = { width: 1.34, depth: 0.4, height: 1.6, plinth: 0.1, shelf: 0.03, levels: [0.13, 0.47, 0.81, 1.15], slots: 10, pitch: 0.126, header: [1.46, 1.6] as const };
// Set back from the edge, which leaves room for a chosen product to step forward.
const FRONT_Z = 0.075;
const BACK_Z = FRONT_Z - 0.115;
export const STEP_FORWARD = 0.062;

export const COLORS = {
  house: "#e6dccb",
  houseLabel: "#8a5230",
  reserve: "#3c3734",
  reserveLabel: "#efe8db",
  ceramic: "#f1f0ec",
  stoneware: "#aaa59c",
  oak: "#c4a37b",
  steel: "#303436",
  panel: "#a9b6bb",
  card: "#c69d6b",
  ink: "#17191a",
  select: "#fed603",
  ok: "#007dfe",
  blocked: "#f51625",
};

const column = (index: number, count = BAY.slots) => (index - (count - 1) / 2) * BAY.pitch;

/* Maya's briefing: the Harbor Street coffee bay on 3 June. */

export type BriefingBag = { key: string; product: "house" | "reserve"; at: Vec3 };

// Two rows of nine. The back row sits half a slot to the side so both rows read from the front.
const HOUSE_ROW = 9;
export const BRIEFING_BAGS: BriefingBag[] = [
  ...Array.from({ length: HARBOR_HOUSE_BLEND }, (_, index): BriefingBag => {
    const front = index < HOUSE_ROW;
    return {
      key: `house-${index}`,
      product: "house",
      at: [column(index % HOUSE_ROW, HOUSE_ROW) + (front ? 0 : BAY.pitch / 2), BAY.levels[2], front ? FRONT_Z : BACK_Z],
    };
  }),
  ...Array.from({ length: location("harbor").stock }, (_, index): BriefingBag => ({
    key: `reserve-${index}`,
    product: "reserve",
    at: [column(index, location("harbor").stock), BAY.levels[1], FRONT_Z],
  })),
];

export const BREWER_AT: Vec3 = [-0.4, BAY.levels[3], 0.04];
export const BREWER_BOX = { width: 0.17, height: 0.2 };
export const BREWER_BOXES: Vec3[] = [-0.46, -0.23, 0, 0.23, 0.46].map((x): Vec3 => [x, BAY.levels[0], 0.02]);
export const TASTING_AT: Vec3 = [0.27, BAY.levels[3], 0.05];
export const TASTING_CUPS = [-0.13, -0.065, 0, 0.065, 0.13];

export const PRICE_TAGS: { product: ProductId; at: Vec3 }[] = [
  { product: "brewer", at: [-0.4, BAY.levels[3], 0] },
  { product: "tasting", at: [0.27, BAY.levels[3], 0] },
  { product: "house", at: [0, BAY.levels[2], 0] },
  { product: "reserve", at: [0, BAY.levels[1], 0] },
];

export const BRIEFING_ANCHORS: Record<ProductId, Vec3> = {
  brewer: [BREWER_AT[0] - 0.05, BREWER_AT[1] + 0.17, BREWER_AT[2] + 0.04],
  tasting: [TASTING_AT[0] + 0.2, TASTING_AT[1] + 0.06, TASTING_AT[2] + 0.05],
  house: [column(8, 9) + 0.03, BAY.levels[2] + BAG_HEIGHT - 0.05, FRONT_Z + BAG.depth / 2],
  reserve: [column(0, location("harbor").stock) - 0.03, BAY.levels[1] + BAG_HEIGHT - 0.05, FRONT_Z + BAG.depth / 2],
};
export const BRIEFING_SIDES: Record<ProductId, Side> = { brewer: "left", reserve: "left", tasting: "top", house: "right" };
// A phone has no room beside the fixture, so chips go above it or over the shelf below.
export const BRIEFING_NARROW: Record<ProductId, ShelfLabel["narrow"]> = {
  brewer: { side: "top", lead: 70 },
  tasting: { side: "top", lead: 94 },
  house: { side: "bottom", lead: 58 },
  reserve: { side: "bottom", lead: 58 },
};

/* Stock: the Reserve Blend bay at each of the three stores. Bags fill the top shelf first. */

export const STOCK_BAY_X: Record<LocationId, number> = { harbor: -1.95, market: 0, riverside: 1.95 };

export function stockSlot(store: LocationId, index: number): Vec3 {
  const level = BAY.levels.length - 1 - Math.floor(index / BAY.slots);
  return [STOCK_BAY_X[store] + column(index % BAY.slots), BAY.levels[level], FRONT_Z];
}

export type StockBag = { key: string; store: LocationId; index: number };
export const STOCK_BAGS: StockBag[] = LOCATIONS.flatMap((item) => Array.from({ length: item.stock }, (_, index) => ({ key: `${item.id}-${index}`, store: item.id, index })));

// The transfer moves Market Square's last bags into the slots Harbor Street's forecast needs.
const harborStock = location("harbor").stock;
const marketStock = location("market").stock;
export const TRANSFER_MOVES = Array.from({ length: TRANSFER }, (_, step) => ({
  key: `market-${marketStock - TRANSFER + step}`,
  from: stockSlot("market", marketStock - TRANSFER + step),
  to: stockSlot("harbor", harborStock + step),
  step,
}));
export const HARBOR_GAPS = Array.from({ length: TRANSFER }, (_, step) => stockSlot("harbor", harborStock + step));

export type Carton = { id: "incoming" | "reorder"; at: Vec3; size: Vec3; bags: number };
export const CARTON = { size: [0.5, 0.27, 0.27] as Vec3, bags: 12 };
export const INCOMING_CARTON: Carton = { id: "incoming", at: [STOCK_BAY_X.riverside + 0.36, 0, 0.62], size: CARTON.size, bags: location("riverside").incoming };
// The order fills whole cartons, one on top of the other.
export const REORDER_CARTON: Carton = { id: "reorder", at: [STOCK_BAY_X.harbor + 0.06, 0, 0.62], size: [CARTON.size[0], CARTON.size[1] * (REORDER.quantity / CARTON.bags), CARTON.size[2]], bags: REORDER.quantity };

export const STOCK_ANCHOR_Y = BAY.height + 0.02;

/* Labels: HTML chips with an ink leader to a dot on the product. */

type Side = "left" | "right" | "top" | "bottom";
// `note` is the part of the detail dropped on narrow screens, where `narrow` places the chip.
export type ShelfLabel = { id: string; at: Vec3; side: Side; title: string; detail?: string; note?: string; state?: "ok" | "blocked" | "selected"; lead?: number; narrow?: { side: Side; lead: number } };

export function LabelLayer({ labels, layer }: { labels: ShelfLabel[]; layer: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={layer} className={styles.labels} aria-hidden="true">
      <svg className={styles.leaders}>
        {labels.map((label) => <line key={label.id} data-line={label.id} />)}
      </svg>
      {labels.map((label) => (
        <span key={label.id} className={styles.leaderDot} data-dot={label.id} />
      ))}
      {labels.map((label) => (
        <span key={label.id} className={styles.chip} data-chip={label.id} data-state={label.state}>
          <strong>{label.title}</strong>
          {label.detail && <span>{label.detail}{label.note && <em> · {label.note}</em>}</span>}
        </span>
      ))}
    </div>
  );
}

const EDGE = 8;
const NARROW = 480;

// The dot stays on its anchor; the chip sits beside or above it and slides to stay in frame.
export function placeLabels(layer: HTMLDivElement | null, labels: ShelfLabel[], project: (at: Vec3, id: string) => { x: number; y: number; visible: boolean }) {
  if (!layer) return;
  const width = layer.clientWidth;
  const height = layer.clientHeight;
  for (const label of labels) {
    const chip = layer.querySelector<HTMLElement>(`[data-chip="${label.id}"]`);
    const dot = layer.querySelector<HTMLElement>(`[data-dot="${label.id}"]`);
    const line = layer.querySelector<SVGLineElement>(`[data-line="${label.id}"]`);
    if (!chip || !dot || !line) continue;
    const { x, y, visible } = project(label.at, label.id);
    const w = chip.offsetWidth;
    const h = chip.offsetHeight;
    const { side, lead = 28 } = width < NARROW && label.narrow ? label.narrow : label;
    let left = side === "left" ? x - lead - w : side === "right" ? x + lead : x - w / 2;
    let top = side === "top" ? y - lead - h : side === "bottom" ? y + lead : y - h / 2;
    left = Math.min(Math.max(left, EDGE), width - w - EDGE);
    top = Math.min(Math.max(top, EDGE), height - h - EDGE);
    const endX = side === "left" ? left + w : side === "right" ? left : Math.min(Math.max(x, left + 10), left + w - 10);
    const endY = side === "top" ? top + h : side === "bottom" ? top : Math.min(Math.max(y, top + 8), top + h - 8);
    chip.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    dot.style.transform = `translate(${(x - 3.5).toFixed(1)}px, ${(y - 3.5).toFixed(1)}px)`;
    line.setAttribute("x1", x.toFixed(1));
    line.setAttribute("y1", y.toFixed(1));
    line.setAttribute("x2", endX.toFixed(1));
    line.setAttribute("y2", endY.toFixed(1));
    const opacity = visible ? "1" : "0";
    for (const element of [chip, dot, line as Element as HTMLElement]) element.style.opacity = opacity;
  }
}

/* Static elevation: the same bays drawn flat. It shows first, and stays when WebGL is off. */

type Bounds = { x: [number, number]; y: [number, number] };

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

function Elevation({ bounds, labels, children }: { bounds: Bounds; labels: ShelfLabel[]; children: ReactNode }) {
  const { ref, size } = useBox<HTMLDivElement>();
  const layer = useRef<HTMLDivElement>(null);
  const spanX = bounds.x[1] - bounds.x[0];
  const spanY = bounds.y[1] - bounds.y[0];
  useLayoutEffect(() => {
    if (!size.width) return;
    const scale = Math.min(size.width / spanX, size.height / spanY);
    const offsetX = (size.width - spanX * scale) / 2;
    const offsetY = (size.height - spanY * scale) / 2;
    placeLabels(layer.current, labels, ([x, y]) => ({ x: offsetX + (x - bounds.x[0]) * scale, y: offsetY + (bounds.y[1] - y) * scale, visible: true }));
  }, [size, labels, bounds, spanX, spanY]);
  return (
    <div ref={ref} className={styles.elevation}>
      <svg viewBox={`${bounds.x[0]} ${-bounds.y[1]} ${spanX} ${spanY}`} preserveAspectRatio="xMidYMid meet">
        <g transform="scale(1 -1)">{children}</g>
      </svg>
      <LabelLayer labels={labels} layer={layer} />
    </div>
  );
}

const STROKE = { stroke: COLORS.ink, strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const, strokeLinejoin: "round" as const };

function BayDrawing({ x = 0 }: { x?: number }) {
  const half = BAY.width / 2;
  return (
    <g transform={`translate(${x} 0)`}>
      <rect x={-half} y={0} width={BAY.width} height={BAY.header[0]} fill={COLORS.panel} />
      <rect x={-half} y={BAY.header[0]} width={BAY.width} height={BAY.header[1] - BAY.header[0]} fill={COLORS.steel} />
      <rect x={-half} y={0} width={BAY.width} height={BAY.plinth} fill={COLORS.steel} />
      {BAY.levels.map((level) => (
        <g key={level}>
          <rect x={-half + 0.03} y={level - BAY.shelf} width={BAY.width - 0.06} height={BAY.shelf} fill={COLORS.oak} {...STROKE} />
          <rect x={-half + 0.03} y={level - BAY.shelf - 0.03} width={BAY.width - 0.06} height={0.024} fill={COLORS.steel} />
        </g>
      ))}
      <rect x={-half} y={0} width={0.03} height={BAY.height} fill={COLORS.steel} />
      <rect x={half - 0.03} y={0} width={0.03} height={BAY.height} fill={COLORS.steel} />
    </g>
  );
}

type BagTone = "none" | "selected" | "proposed" | "dim";

function BagDrawing({ at, product, tone = "none", onPick }: { at: Vec3; product: "house" | "reserve"; tone?: BagTone; onPick?: () => void }) {
  const [x, y] = at;
  const half = BAG.width / 2;
  const body = COLORS[product];
  const fill = tone === "selected" ? mix(body, COLORS.select, 0.8) : tone === "proposed" ? mix(body, COLORS.ok, 0.8) : body;
  const label = product === "house" ? COLORS.houseLabel : COLORS.reserveLabel;
  return (
    <g transform={`translate(${x} ${y})`} onClick={onPick} className={onPick ? styles.pickable : undefined} opacity={tone === "dim" ? 0.35 : 1}>
      <path d={`M${-half} 0h${BAG.width}v${BAG.body}l-0.008 ${BAG.fold}h${-BAG.width + 0.016}l-0.008 ${-BAG.fold}z`} fill={fill} {...STROKE} strokeWidth={tone === "selected" ? 1.4 : 0.8} />
      <rect x={-half + 0.016} y={0.05} width={BAG.width - 0.032} height={0.07} fill={label} />
      <line x1={-half + 0.004} y1={BAG.body} x2={half - 0.004} y2={BAG.body} stroke={COLORS.ink} strokeOpacity={0.35} strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

function mix(a: string, b: string, k: number) {
  const parse = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const channel = (from: number, to: number) => Math.round(from + (to - from) * k).toString(16).padStart(2, "0");
  return `#${channel(r1, r2)}${channel(g1, g2)}${channel(b1, b2)}`;
}

function BrewerDrawing({ at, tone }: { at: Vec3; tone: BagTone }) {
  const [x, y] = at;
  const fill = tone === "selected" ? mix(COLORS.stoneware, COLORS.select, 0.42) : COLORS.stoneware;
  return (
    <g transform={`translate(${x} ${y})`} opacity={tone === "dim" ? 0.45 : 1}>
      <rect x={-0.05} y={0} width={0.1} height={0.012} fill={fill} {...STROKE} strokeWidth={0.8} />
      <path d="M-0.024 0.012h0.048l0.044 0.1h-0.136z" fill={fill} {...STROKE} strokeWidth={tone === "selected" ? 1.4 : 0.8} />
      <path d="M0.062 0.09q0.04 -0.004 0.03 -0.04" fill="none" {...STROKE} strokeWidth={0.8} />
    </g>
  );
}

function TastingDrawing({ at, tone }: { at: Vec3; tone: BagTone }) {
  const [x, y] = at;
  const board = tone === "selected" ? mix("#b99f78", COLORS.select, 0.42) : "#b99f78";
  const cup = tone === "selected" ? mix(COLORS.ceramic, COLORS.select, 0.42) : COLORS.ceramic;
  return (
    <g transform={`translate(${x} ${y}) scale(1.3)`} opacity={tone === "dim" ? 0.45 : 1}>
      <rect x={-0.17} y={0} width={0.34} height={0.018} fill={board} {...STROKE} strokeWidth={0.8} />
      {TASTING_CUPS.map((offset) => <path key={offset} d={`M${offset - 0.018} 0.018h0.036l0.006 0.042h-0.048z`} fill={cup} {...STROKE} strokeWidth={0.8} />)}
    </g>
  );
}

function BoxDrawing({ at }: { at: Vec3 }) {
  return <rect x={at[0] - BREWER_BOX.width / 2} y={at[1]} width={BREWER_BOX.width} height={BREWER_BOX.height} fill={COLORS.card} {...STROKE} strokeWidth={0.8} />;
}

export type BriefingFocus = "house" | "reserve" | "tasting" | "owned";
export const FOCUS_PRODUCT: Record<BriefingFocus, ProductId> = { house: "house", reserve: "reserve", tasting: "tasting", owned: "brewer" };

export function BriefingElevation({ focus, labels, onPick }: { focus: BriefingFocus; labels: ShelfLabel[]; onPick: (focus: BriefingFocus) => void }) {
  const selected = FOCUS_PRODUCT[focus];
  const tone = (product: ProductId): BagTone => (product === selected ? "selected" : "none");
  return (
    <Elevation bounds={{ x: [-1.9, 1.9], y: [-0.08, 1.78] }} labels={labels}>
      <BayDrawing />
      {BREWER_BOXES.map((at) => <BoxDrawing key={at[0]} at={at} />)}
      <g onClick={() => onPick("owned")} className={styles.pickable}><BrewerDrawing at={BREWER_AT} tone={tone("brewer")} /></g>
      <g onClick={() => onPick("tasting")} className={styles.pickable}><TastingDrawing at={TASTING_AT} tone={tone("tasting")} /></g>
      {[...BRIEFING_BAGS].toSorted((a, b) => a.at[2] - b.at[2]).map((bag) => {
        // A flat elevation can't show a row tucked behind another, so the back nine sit slightly higher.
        const at: Vec3 = bag.at[2] === FRONT_Z ? bag.at : [bag.at[0], bag.at[1] + 0.09, bag.at[2]];
        return <BagDrawing key={bag.key} at={at} product={bag.product} tone={tone(bag.product)} onPick={() => onPick(bag.product)} />;
      })}
    </Elevation>
  );
}

const STOCK_BOUNDS: Bounds = { x: [-3.05, 3.05], y: [-0.1, 2.05] };

// Kept apart from the labels: counts change with every bag that moves, and redrawing this each time drops frames in the 3D view.
const StockDrawing = memo(function StockDrawing({ option }: { option: StockOption }) {
  const moved = option === "transfer";
  const leaving = new Set(TRANSFER_MOVES.map((move) => move.key));
  return (
    <>
      {LOCATIONS.map((item) => <BayDrawing key={item.id} x={STOCK_BAY_X[item.id]} />)}
      {STOCK_BAGS.filter((bag) => !(moved && leaving.has(bag.key))).map((bag) => <BagDrawing key={bag.key} at={stockSlot(bag.store, bag.index)} product="reserve" />)}
      {moved
        ? TRANSFER_MOVES.map((move) => <BagDrawing key={move.key} at={move.to} product="reserve" tone="proposed" />)
        : HARBOR_GAPS.map((at, index) => <rect key={index} x={at[0] - BAG.width / 2} y={at[1] + 0.004} width={BAG.width} height={BAG_HEIGHT - 0.008} fill="none" stroke={COLORS.blocked} strokeWidth={1} strokeDasharray="3 2.5" vectorEffect="non-scaling-stroke" />)}
      {[INCOMING_CARTON, ...(moved ? [] : [REORDER_CARTON])].map((carton) => (
        <rect key={carton.id} x={carton.at[0] - carton.size[0] / 2} y={0} width={carton.size[0]} height={carton.size[1]} fill={carton.id === "reorder" ? "#e8f1fd" : "#f5f5f2"} stroke={carton.id === "reorder" ? COLORS.ok : COLORS.ink} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      ))}
    </>
  );
});

export function StockElevation({ option, labels }: { option: StockOption; labels: ShelfLabel[] }) {
  return <Elevation bounds={STOCK_BOUNDS} labels={labels}><StockDrawing option={option} /></Elevation>;
}
