"use client";

import { useState } from "react";
import { Check, Flame, X } from "lucide-react";
import type { Creator } from "@/lib/education";
import styles from "./education.module.css";

type DemoProps = Pick<Creator, "platform"> & Creator["demo"];

// A working slice of the product: one question in the exam's own format.
export function PlatformDemo({ platform, rail, streak, question }: DemoProps) {
  const [picked, setPicked] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const answers = question.choices.filter((choice) => choice.correct).length;
  const right = picked.filter((index) => question.choices[index].correct).length;
  // Select-all items lose a point for each wrong pick, as the exam scores them.
  const score = question.multiple ? Math.max(0, right - (picked.length - right)) : right;

  function toggle(index: number) {
    if (checked) return;
    if (!question.multiple) setPicked([index]);
    else setPicked(picked.includes(index) ? picked.filter((item) => item !== index) : [...picked, index]);
  }

  return (
    <div className={styles.app}>
      <div className={styles.appBar}>
        <span className={styles.appName}>{platform}</span>
        <span className={styles.appStreak}><Flame size={14} strokeWidth={2} aria-hidden="true" />{streak}</span>
      </div>
      <div className={styles.appBody}>
        <ul className={styles.appRail} aria-label="Sections of the platform, shown for illustration">
          {rail.map((item, index) => <li key={item} data-current={index === 1 || undefined}>{item}</li>)}
        </ul>
        <div className={styles.question}>
          <p className={styles.questionMeta}><span>{question.topic}</span><span>{question.position}</span></p>
          <p className={styles.stem}>{question.stem}</p>
          <p className={styles.instruction} id="demo-instruction">{question.instruction}</p>
          <div className={styles.choices} role="group" aria-labelledby="demo-instruction">
            {question.choices.map((choice, index) => {
              const selected = picked.includes(index);
              const state = !checked ? undefined : choice.correct ? "right" : selected ? "wrong" : undefined;
              return (
                <button key={choice.text} type="button" className={styles.choice} aria-pressed={selected} data-state={state} data-multiple={question.multiple || undefined} disabled={checked} onClick={() => toggle(index)}>
                  <span className={styles.choiceMark} aria-hidden="true">
                    {state === "right" ? <Check size={13} strokeWidth={2.5} /> : state === "wrong" ? <X size={13} strokeWidth={2.5} /> : null}
                  </span>
                  <span>{choice.text}</span>
                  {state && <span className={styles.srOnly}>{state === "right" ? "Correct answer" : "Not correct"}</span>}
                </button>
              );
            })}
          </div>
          <div className={styles.questionFoot}>
            {checked ? (
              <>
                <div className={styles.rationale} role="status">
                  <strong>{score} of {answers} {answers === 1 ? "point" : "points"}</strong>
                  <p>{question.rationale}</p>
                </div>
                <button type="button" className={styles.ghostButton} onClick={() => { setPicked([]); setChecked(false); }}>Try again</button>
              </>
            ) : (
              <button type="button" className={styles.checkButton} disabled={!picked.length} onClick={() => setChecked(true)}>Check answer</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
