"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { CAPTURED, COUNTED, scottAreas, scottScreens, scottStats } from "@/lib/scott";
import styles from "./scott-showcase.module.css";

type ScottShowcaseProps = { overline: string; heading: string; lead: string };

// The size of Scott's platform: the counts, every area by name, and the real screens.
export function ScottShowcase({ overline, heading, lead }: ScottShowcaseProps) {
  const [active, setActive] = useState(0);
  const title = useId();
  const screen = scottScreens[active];

  return (
    <section id="scott" className={styles.showcase} aria-labelledby={title}>
      <div className={styles.head}>
        <div>
          <p className={styles.overline}>{overline}</p>
          <h2 id={title} className={styles.title}>{heading}</h2>
        </div>
        <p>{lead}</p>
      </div>

      <dl className={styles.stats}>
        {scottStats.map((stat) => <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}
      </dl>

      <div className={styles.areas}>
        {scottAreas.map((area) => (
          <div key={area.group}>
            <h3>{area.group}</h3>
            <ul>{area.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ))}
      </div>

      <div className={styles.gallery}>
        <div className={styles.tabs} role="tablist" aria-label="Screens from the platform">
          {scottScreens.map((item, index) => (
            <button key={item.file} type="button" role="tab" id={`${title}-tab-${index}`} aria-selected={index === active} aria-controls={`${title}-panel`} tabIndex={index === active ? 0 : -1} onClick={() => setActive(index)}
              onKeyDown={(event) => {
                const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
                if (!step) return;
                event.preventDefault();
                const next = (index + step + scottScreens.length) % scottScreens.length;
                setActive(next);
                document.getElementById(`${title}-tab-${next}`)?.focus();
              }}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {item.name}
            </button>
          ))}
        </div>
        <figure id={`${title}-panel`} role="tabpanel" aria-labelledby={`${title}-tab-${active}`} className={styles.frame}>
          <div className={styles.window}>
            <div className={styles.windowBar} aria-hidden="true"><i /><i /><i /><span>1500blueprint.com</span></div>
            <div className={styles.screens}>
              {scottScreens.map((item, index) => (
                <Image key={item.file} src={`/education/scott/${item.file}.png`} alt={index === active ? item.alt : ""} width={item.width} height={item.height} sizes="(max-width: 900px) 100vw, 800px" data-active={index === active || undefined} priority={index === 0} />
              ))}
            </div>
          </div>
          <figcaption><strong>{screen.name}.</strong> {screen.detail}</figcaption>
        </figure>
      </div>

      <p className={styles.caption}>Screens captured from the live platform on {CAPTURED}, with the account and tutor names changed. Code changes counted on {COUNTED}.</p>
    </section>
  );
}
