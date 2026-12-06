"use client";

/* One WebGL canvas for the whole carousel. The tile in the middle has it; the
   next one is built behind the scenes so its story starts without a wait. */

import { Canvas, createPortal } from "@react-three/fiber";
import { Suspense, lazy, useEffect, useMemo, useState, type ComponentType } from "react";
import * as THREE from "three";
import { TileTurn, type TileProps } from "@/app/(landing)/industries/[industry]/stage";

const load: Record<string, () => Promise<ComponentType<TileProps>>> = {
  construction: () => import("@/app/(landing)/industries/[industry]/construction-scene").then((scene) => scene.ConstructionTile),
  "design-engineering": () => import("@/app/(landing)/industries/[industry]/design-engineering-scene").then((scene) => scene.DesignTile),
  logistics: () => import("@/app/(landing)/industries/[industry]/logistics-load-scene").then((scene) => scene.LogisticsTile),
  manufacturing: () => import("@/app/(landing)/industries/[industry]/manufacturing-scene").then((scene) => scene.ManufacturingTile),
  retail: () => import("@/app/(landing)/industries/[industry]/retail-scene").then((scene) => scene.RetailTile),
  "property-services": () => import("@/app/(landing)/industries/[industry]/property-services-scene").then((scene) => scene.PropertyTile),
  "equipment-rental": () => import("@/app/(landing)/industries/[industry]/equipment-rental-scene").then((scene) => scene.EquipmentTile),
};
const TILES = Object.fromEntries(Object.entries(load).map(([slug, tile]) => [slug, lazy(() => tile().then((component) => ({ default: component })))]));

function TileScene({ slug, current, playing, onReady }: { slug: string; current: boolean; playing: boolean; onReady: (slug: string) => void }) {
  const [scene] = useState(() => new THREE.Scene());
  const [camera] = useState(() => new THREE.PerspectiveCamera(24));
  const turn = useMemo(() => ({ current, onDrawn: () => onReady(slug) }), [current, onReady, slug]);
  const Tile = TILES[slug];
  return createPortal(
    <TileTurn value={turn}>
      <Suspense fallback={null}><Tile playing={current && playing} /></Suspense>
    </TileTurn>,
    scene,
    { camera },
  );
}

// Long enough for the current story to finish before the next model is built.
const PREPARE_AFTER = 5200;

type IndustryModelsProps = { current: string | null; next: string | null; playing: boolean; visible: boolean; onReady: (slug: string) => void };

export default function IndustryModels({ current, next, playing, visible, onReady }: IndustryModelsProps) {
  const [prepared, setPrepared] = useState<string | null>(null);
  useEffect(() => {
    if (!next) return;
    void load[next]();
    const timer = setTimeout(() => setPrepared(next), PREPARE_AFTER);
    return () => clearTimeout(timer);
  }, [next]);
  const mounted = [...new Set([current, prepared === next ? next : null])].filter((slug) => slug !== null);
  return (
    <Canvas
      frameloop={visible ? "demand" : "never"}
      shadows="percentage"
      dpr={[1, 1.75]}
      gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      aria-hidden="true"
    >
      {mounted.map((slug) => <TileScene key={slug} slug={slug} current={slug === current} playing={playing} onReady={onReady} />)}
    </Canvas>
  );
}
