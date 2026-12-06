"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { stageLabelList, type StageLabels } from "./stage-labels";
import styles from "./education.module.css";

const StageScene = dynamic(() => import("./stage-scene"), { ssr: false });

function subscribeToMotion(update: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

// Sits behind the chapters and stays in view while they scroll past.
export function Stage({ labels }: { labels: StageLabels }) {
  const root = useRef<HTMLDivElement>(null);
  const story = useRef<HTMLElement | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  const still = useSyncExternalStore(subscribeToMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    story.current = element.closest<HTMLElement>("[data-story]");
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={root} className={styles.stage} data-ready={ready || undefined} aria-hidden="true">
      <StageScene labels={labels} story={story} layer={layer} active={active} still={still} onReady={() => setReady(true)} />
      <div ref={layer} className={styles.chips}>
        {stageLabelList(labels).map((text, index) => <span key={index}>{text}</span>)}
      </div>
    </div>
  );
}
