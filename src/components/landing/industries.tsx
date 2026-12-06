"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play } from "lucide-react";
import { industries } from "@/lib/industries";
import styles from "./industries.module.css";

const IndustryModels = dynamic(() => import("./industry-models"), { ssr: false });

// The carousel also carries Education, which has its own front page instead of an industry page.
type Tile = { slug?: string; name: string; headline: string; tone: string; href: string; image?: string; noir?: boolean; imagePosition?: string };
const tiles: Tile[] = [
  ...industries.map((industry) => ({ ...industry, href: `/industries/${industry.slug}` })),
  { name: "Education", headline: "Platforms for creators who teach.", tone: "slate", href: "/education", image: "/pontian/education.jpg", noir: true, imagePosition: "center 60%" },
];
const count = tiles.length;
// Adjacent backgrounds differ; avoid red/blue text-background combinations.
const brandPairings = [
  { backgroundColor: "#007dfe", color: "#fed603" },
  { backgroundColor: "#fed603", color: "#007dfe" },
  { backgroundColor: "#f51625", color: "#fed603" },
  { backgroundColor: "#007dfe", color: "#fed603" },
  { backgroundColor: "#f51625", color: "#fed603" },
  { backgroundColor: "#007dfe", color: "#fed603" },
  { backgroundColor: "#fed603", color: "#f51625" },
  { backgroundColor: "#f51625", color: "#fed603" },
];
const slides = [...tiles, ...tiles, ...tiles];
const SLIDE_DURATION = 7000;
// Stills of each model's opening frame. Rebuild them with scripts/industry-stills.mjs after changing a tile's scene.
const still = (slug: string, shape: "wide" | "tall") => `/pontian/models/${slug}-${shape}.webp`;
function subscribeToMotionPreference(update: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

let webglSupport: boolean | undefined;
function hasWebGL() {
  if (webglSupport === undefined) {
    const context = document.createElement("canvas").getContext("webgl2");
    webglSupport = Boolean(context);
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webglSupport;
}

// The models' canvas lives in one element that moves to whichever tile has stopped in
// the middle. Everywhere else, and until it has drawn, the tile shows its still.
function useModels(section: { current: HTMLElement | null }, active: number, settled: number, allowed: boolean) {
  const slots = useRef<(HTMLElement | null)[]>([]);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState<string | null>(null);
  const current = tiles[settled].slug ?? null;
  // The canvas still holds the last tile's picture when it moves on.
  const [holder, setHolder] = useState(current);
  if (holder !== current) { setHolder(current); setReady(null); }

  useEffect(() => {
    const element = section.current;
    if (!element || !allowed) return;
    const start = () => {
      clearTimeout(timer);
      arriving.disconnect();
      if (!hasWebGL()) return;
      const layer = document.createElement("span");
      layer.className = styles.modelSlot;
      setHost(layer);
    };
    // A first visit spends up to a second building shaders. Do that while the hero is
    // being read, not while the page loads, unless the tiles are already on screen.
    const timer = setTimeout(start, 2000);
    const arriving = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) start(); });
    const seen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.25 });
    arriving.observe(element);
    seen.observe(element);
    return () => { clearTimeout(timer); arriving.disconnect(); seen.disconnect(); };
  }, [section, allowed]);

  useLayoutEffect(() => {
    const slot = slots.current[settled];
    if (host && slot && host.parentElement !== slot) slot.append(host);
  }, [host, settled]);

  const drawn = current !== null && ready === current;
  return { slots, host: allowed ? host : null, visible, current, drawn, shown: drawn && active === settled, onReady: setReady };
}

export function Industries() {
  const section = useRef<HTMLElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const categories = useRef<HTMLDivElement>(null);
  const position = useRef(count);
  const drag = useRef({ start: 0, scroll: 0, moved: false, down: false });
  const [active, setActive] = useState(0);
  const [settled, setSettled] = useState(0);
  const elapsed = useRef(0);
  const interacting = useRef(false);
  const wheelActive = useRef(false);
  const [pauseOverride, setPauseOverride] = useState<boolean | null>(null);
  const reducedMotion = useSyncExternalStore(subscribeToMotionPreference, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const paused = pauseOverride ?? reducedMotion;
  const models = useModels(section, active, settled, !reducedMotion);

  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    let visible = false;
    let frame = 0;
    let previous = performance.now();
    const observer = new IntersectionObserver(([entry]) => { visible = entry.intersectionRatio >= 0.25; }, { threshold: 0.25 });
    const releasePointer = () => { interacting.current = false; };
    window.addEventListener("pointerup", releasePointer);
    window.addEventListener("pointercancel", releasePointer);
    observer.observe(element);
    const tick = (now: number) => {
      const delta = Math.min(now - previous, 100);
      previous = now;
      if (!paused && visible && !document.hidden && !interacting.current && !wheelActive.current && !drag.current.down) {
        elapsed.current += delta;
        if (elapsed.current >= SLIDE_DURATION) {
          elapsed.current = 0;
          goTo(position.current + 1);
        }
      }
      categories.current?.style.setProperty("--industry-progress", String(elapsed.current / SLIDE_DURATION));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointerup", releasePointer);
      window.removeEventListener("pointercancel", releasePointer);
    };
  }, [paused]);

  useEffect(() => {
    const list = categories.current;
    const selected = list?.children[active] as HTMLElement | undefined;
    if (list && selected) list.scrollTo({ left: selected.offsetLeft - list.offsetLeft - (list.clientWidth - selected.offsetWidth) / 2, behavior: "instant" });
  }, [active]);

  function goTo(index: number, instant = false) {
    const element = rail.current;
    const card = element?.children[index] as HTMLElement | undefined;
    if (!element || !card) return;
    if (!instant) elapsed.current = 0;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left: card.offsetLeft - (element.clientWidth - card.offsetWidth) / 2, behavior: instant || reduceMotion ? "instant" : "smooth" });
  }

  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    let total = 0;
    let advanced = false;
    let started = 0;
    let release: ReturnType<typeof setTimeout>;
    const onWheel = (event: WheelEvent) => {
      // Leave vertical page scrolling and pinch-to-zoom to the browser.
      if (event.ctrlKey) return;
      const horizontal = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
      if (!horizontal || (!event.shiftKey && Math.abs(horizontal) <= Math.abs(event.deltaY))) return;
      event.preventDefault();
      elapsed.current = 0;
      wheelActive.current = true;
      const now = performance.now();
      if (!started) started = now;
      clearTimeout(release);
      // Treat the gesture and its momentum as one move, not many slides.
      release = setTimeout(() => {
        total = 0;
        advanced = false;
        started = 0;
        wheelActive.current = false;
      }, Math.max(220, 650 - (now - started)));
      if (advanced) return;
      total += horizontal * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1);
      if (Math.abs(total) >= 35) {
        advanced = true;
        goTo(position.current + Math.sign(total));
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(release);
      wheelActive.current = false;
      element.removeEventListener("wheel", onWheel);
    };
  }, []);

  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      elapsed.current = 0;
      const first = element.children[0] as HTMLElement;
      const second = element.children[1] as HTMLElement;
      const step = second.offsetLeft - first.offsetLeft;
      // A hidden/resizing preview can briefly report zero-width cards.
      if (!Number.isFinite(step) || step <= 0 || element.clientWidth === 0) return;
      const nearest = Math.round((element.scrollLeft + element.clientWidth / 2 - first.offsetLeft - first.offsetWidth / 2) / step);
      if (!Number.isFinite(nearest)) return;
      position.current = Math.max(0, Math.min(slides.length - 1, nearest));
      setActive(position.current % count);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (drag.current.down) return;
        if (position.current < count || position.current >= count * 2) goTo(count + position.current % count, true);
        else setSettled(position.current % count);
      }, 180);
    };
    const resize = new ResizeObserver(() => goTo(count + position.current % count, true));
    resize.observe(element);
    goTo(count, true);
    element.addEventListener("scroll", update, { passive: true });
    return () => { clearTimeout(timer); resize.disconnect(); element.removeEventListener("scroll", update); };
  }, []);

  return (
    <section ref={section} id="industries" className={styles.section} aria-label="Industries"
      onPointerDownCapture={() => { interacting.current = true; }}
      onPointerUpCapture={() => { interacting.current = false; }}
      onPointerCancelCapture={() => { interacting.current = false; }}>
      <div className={styles.toolbar}>
        <div ref={categories} className={styles.categories} aria-label="Choose an industry">
          {tiles.map((industry, index) => <button key={industry.name} type="button" aria-pressed={active === index} onClick={() => goTo(count + index)}><span className={styles.tabProgress} aria-hidden="true" /><span className={styles.tabLabel}>{industry.name}</span></button>)}
        </div>
      </div>
      <div className={styles.stage}>
        <div ref={rail} className={styles.rail} role="region" aria-roledescription="carousel" aria-label="Industries" tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); goTo(position.current + (event.key === "ArrowRight" ? 1 : -1)); }
          }}
          onPointerDown={(event) => {
            elapsed.current = 0;
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            drag.current = { start: event.clientX, scroll: event.currentTarget.scrollLeft, moved: false, down: true };
          }}
          onPointerMove={(event) => {
            if (!drag.current.down) return;
            const distance = event.clientX - drag.current.start;
            if (Math.abs(distance) > 6) {
              drag.current.moved = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              event.currentTarget.style.scrollSnapType = "none";
              event.currentTarget.scrollLeft = drag.current.scroll - distance;
            }
          }}
          onPointerUp={(event) => {
            drag.current.down = false;
            event.currentTarget.style.scrollSnapType = "";
            if (drag.current.moved) goTo(position.current);
          }}
          onPointerCancel={(event) => { drag.current.down = false; event.currentTarget.style.scrollSnapType = ""; }}
          onClickCapture={(event) => { if (drag.current.moved) { event.preventDefault(); event.stopPropagation(); drag.current.moved = false; } }}>
          {slides.map((industry, index) => {
            const lastWord = industry.headline.lastIndexOf(" ") + 1;
            const content = <>
              {industry.slug
                ? <>
                  <picture className={styles.still}>
                    <source media="(max-width: 600px)" srcSet={still(industry.slug, "tall")} />
                    <img src={still(industry.slug, "wide")} alt="" fetchPriority="low" decoding="async" draggable={false} />
                  </picture>
                  {Math.floor(index / count) === 1 && <span ref={(slot) => { models.slots.current[index % count] = slot; }} className={styles.modelSlot} aria-hidden="true" />}
                </>
                : <><span aria-hidden="true" className={`${styles.photo} ${industry.noir ? styles.noir : ""}`} style={{ backgroundImage: `url("${industry.image}")`, backgroundPosition: industry.imagePosition ?? "center" }} /><span aria-hidden="true" className={styles.photoShade} /></>}
              <span className={styles.caption} style={brandPairings[(index % count) % brandPairings.length]}><span className={styles.eyebrow}>{industry.name}</span><span className={styles.cardTitle}>{industry.headline.slice(0, lastWord)}<span className={styles.lastWord}>{industry.headline.slice(lastWord)} <ArrowUpRight aria-hidden="true" /></span></span></span>
              <span className={styles.cardBottom}><span>Explore solutions <ArrowUpRight size={17} /></span><span>0{index % count + 1} / 0{count}</span></span>
            </>;
            return <article key={index} className={`${styles.card} ${industry.slug ? styles.modelCard : styles[industry.tone]}`} aria-roledescription="slide" aria-label={`${index % count + 1} of ${count}: ${industry.name}`} aria-hidden={index !== count + active}>
            <Link href={industry.href} draggable={false} className={styles.cardLink} tabIndex={index === count + active ? 0 : -1} aria-label={`Explore ${industry.name} solutions`}>{content}</Link>
            <div className={styles.arrows}>
              <button type="button" tabIndex={index === count + active ? 0 : -1} aria-label="Previous industry" onClick={() => goTo(index - 1)}><ArrowLeft strokeWidth={1.4} /></button>
              <button type="button" tabIndex={index === count + active ? 0 : -1} aria-label="Next industry" onClick={() => goTo(index + 1)}><ArrowRight strokeWidth={1.4} /></button>
            </div>
          </article>; })}
        </div>
      </div>
      {models.host && createPortal(
        <span className={styles.model} data-shown={models.shown}>
          <IndustryModels current={models.current} next={tiles[(settled + 1) % count].slug ?? null} playing={models.drawn && models.visible && !paused} visible={models.visible} onReady={models.onReady} />
        </span>,
        models.host,
      )}
      <div className={styles.status}>
        <span aria-live={paused ? "polite" : "off"}>{tiles[active].name}</span>
        <div className={styles.playback}>
          <button type="button" className={styles.playbackButton} aria-label={paused ? "Play industry slideshow" : "Pause industry slideshow"} onClick={() => setPauseOverride(!paused)}>{paused ? <Play size={13} /> : <Pause size={13} />}</button>
          <span>0{active + 1} / 0{count}</span>
        </div>
      </div>
    </section>
  );
}
