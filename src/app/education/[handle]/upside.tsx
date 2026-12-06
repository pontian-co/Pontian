"use client";

import { useId, useState, type CSSProperties } from "react";
import type { Creator } from "@/lib/education";
import styles from "./education.module.css";

const dollars = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;

type SliderProps = { label: string; value: number; min: number; max: number; step: number; format: (value: number) => string; onChange: (value: number) => void };

function Slider({ label, value, min, max, step, format, onChange }: SliderProps) {
  const id = useId();
  return (
    <div className={styles.slider}>
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{format(value)}</output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties} onChange={(event) => onChange(Number(event.target.value))} />
    </div>
  );
}

// Monthly revenue once the membership has been running longer than a member stays.
export function Upside({ upside }: { upside: Creator["upside"] }) {
  const [students, setStudents] = useState(upside.students);
  const [share, setShare] = useState(upside.share);
  const [price, setPrice] = useState(upside.price);
  const [months, setMonths] = useState(upside.months);
  const today = students * upside.oneOff;
  const joining = students * (share / 100);
  const members = joining * months;
  const membership = members * price;
  const remaining = (students - joining) * upside.oneOff;
  const total = membership + remaining;
  const widest = Math.max(today, total, 1);

  return (
    <div className={styles.upside}>
      <div className={styles.sliders}>
        <Slider label="Students who buy from you each month" value={students} min={10} max={upside.studentsMax} step={5} format={(value) => value.toLocaleString("en-US")} onChange={setStudents} />
        <Slider label="Share who choose the membership" value={share} min={5} max={100} step={5} format={(value) => `${value}%`} onChange={setShare} />
        <Slider label="Membership price per month" value={price} min={9} max={99} step={1} format={dollars} onChange={setPrice} />
        <Slider label="Months a member stays" value={months} min={1} max={12} step={1} format={(value) => `${value}`} onChange={setMonths} />
      </div>
      <div className={styles.result} aria-live="polite">
        <div className={styles.bar}>
          <p><span>Today, one {upside.oneOffLabel} each</span><strong>{dollars(today)}<small> a month</small></strong></p>
          <div className={styles.track}><i style={{ width: `${(today / widest) * 100}%` }} /></div>
        </div>
        <div className={styles.bar} data-kind="system">
          <p><span>With a membership</span><strong>{dollars(total)}<small> a month</small></strong></p>
          <div className={styles.track}>
            <i style={{ width: `${(membership / widest) * 100}%` }} />
            <i data-part="rest" style={{ width: `${(remaining / widest) * 100}%` }} />
          </div>
        </div>
        <p className={styles.resultNote}>
          {Math.round(members).toLocaleString("en-US")} members paying {dollars(price)} is {dollars(membership)} that recurs. The other {dollars(remaining)} is one-off sales to students who do not join.
        </p>
      </div>
    </div>
  );
}
