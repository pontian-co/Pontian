"use client";

import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useNarrow, useReducedMotion, useWebGL } from "@/app/(landing)/case-studies/models/model-frame";
import type { ModuleIcon, Story as StoryData } from "@/lib/education";
import styles from "./education.module.css";

const Story = dynamic(() => import("./story"), { ssr: false });

// The words have to survive anything that goes wrong in the 3D.
class Optional extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

// The chapter being read: the one crossing the middle of the space the words have.
function useChapter(root: RefObject<HTMLDivElement | null>) {
  const [chapter, setChapter] = useState(0);
  useEffect(() => {
    const story = root.current?.closest<HTMLElement>("[data-story]");
    if (!story) return;
    const read = () => {
      const stage = root.current?.getBoundingClientRect();
      const top = stage && stage.height < window.innerHeight * 0.8 ? stage.bottom : 0;
      const line = (top + window.innerHeight) / 2;
      const chapters = [...story.querySelectorAll<HTMLElement>("[data-chapter]")];
      setChapter(Math.max(0, chapters.findLastIndex((item) => item.getBoundingClientRect().top <= line)));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => { window.removeEventListener("scroll", read); window.removeEventListener("resize", read); };
  }, [root]);
  return chapter;
}

export type RoomPlan = { name: string; icon: ModuleIcon };

// Rebuild these with scripts/education-stills.mjs after changing a scene.
const STILLS: Record<StoryData["kind"], string[]> = {
  street: ["audience-nurse", "street", "scott-1", "scott-2", "scott-3", "own"],
  site: ["audience-engineer", "yard", "scott-1", "scott-2", "scott-3", "bridge"],
};

function Still({ name, first }: { name: string; first: boolean }) {
  return (
    <picture className={styles.still}>
      <source media="(max-width: 700px)" srcSet={`/education/stills/${name}-tall.webp`} />
      {/* A plain image: the pictures are already the right size, and the phone one is a different crop. */}
      <img src={`/education/stills/${name}-wide.webp`} alt="" fetchPriority={first ? "high" : undefined} />
    </picture>
  );
}

// Sits behind the chapters and stays in view while they scroll past.
export function Stage({ story, rooms }: { story: StoryData; rooms: RoomPlan[] }) {
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const still = useReducedMotion();
  const narrow = useNarrow();
  const webgl = useWebGL();
  const chapter = useChapter(root);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const playing = ready && !failed;
  return (
    <div ref={root} className={styles.stage} data-ready={playing || undefined} aria-hidden="true">
      {!playing && <Still key={chapter} name={STILLS[story.kind][Math.min(chapter, 5)]} first={chapter === 0} />}
      <div className={styles.live}>
        <Optional onFail={() => setFailed(true)}>
          {webgl && <Story story={story} rooms={rooms} chapter={chapter} layer={layer} active={active} still={still} narrow={narrow} onReady={() => setReady(true)} />}
        </Optional>
      </div>
      <div ref={layer} className={styles.chips} />
    </div>
  );
}
