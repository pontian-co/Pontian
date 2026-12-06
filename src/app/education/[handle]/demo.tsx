"use client";

import { useState } from "react";
import { Check, Flame, Plus, X } from "lucide-react";
import type { Demo, DemoQuestion, TeamMember } from "@/lib/education";
import styles from "./education.module.css";

// A working slice of the product, framed as the app it would sit in.
export function PlatformDemo({ platform, demo }: { platform: string; demo: Demo }) {
  return (
    <div className={styles.app}>
      <div className={styles.appBar}>
        <span className={styles.appName}>{platform}</span>
        {demo.kind === "question"
          ? <span className={styles.appStreak}><Flame size={14} strokeWidth={2} aria-hidden="true" />{demo.streak}</span>
          : <span className={styles.appFirm}>{demo.firm}</span>}
      </div>
      <div className={styles.appBody}>
        <ul className={styles.appRail} aria-label="Sections of the platform, shown for illustration">
          {demo.rail.map((item, index) => <li key={item} data-current={index === 1 || undefined}>{item}</li>)}
        </ul>
        {demo.kind === "question" ? <Question question={demo.question} /> : <Team path={demo.path} people={demo.people} assign={demo.assign} />}
      </div>
    </div>
  );
}

// One question in the exam's own format, scored the way the exam scores it.
function Question({ question }: { question: DemoQuestion }) {
  const [picked, setPicked] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const answers = question.choices.filter((choice) => choice.correct).length;
  const right = picked.filter((index) => question.choices[index].correct).length;
  // Select-all items lose a point for each wrong pick.
  const score = question.multiple ? Math.max(0, right - (picked.length - right)) : right;

  function toggle(index: number) {
    if (checked) return;
    if (!question.multiple) setPicked([index]);
    else setPicked(picked.includes(index) ? picked.filter((item) => item !== index) : [...picked, index]);
  }

  return (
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
  );
}

const share = (steps: TeamMember["steps"]) => Math.round((steps.filter((step) => step.done).length / steps.length) * 100);

// A manager's view: who is where on the training path, and assigning the next course.
function Team({ path, people, assign }: { path: string; people: TeamMember[]; assign: string }) {
  const [selected, setSelected] = useState(0);
  const [assigned, setAssigned] = useState<number[]>([]);
  const stepsOf = (index: number) => (assigned.includes(index) ? [...people[index].steps, { name: assign, done: false }] : people[index].steps);
  const person = people[selected];
  const steps = stepsOf(selected);
  const average = Math.round(people.reduce((total, _, index) => total + share(stepsOf(index)), 0) / people.length);

  return (
    <div className={styles.team}>
      <div className={styles.teamList}>
        <p className={styles.questionMeta}><span>{path}</span><span>{people.length} engineers, {average}% complete</span></p>
        {people.map((member, index) => {
          const done = share(stepsOf(index));
          return (
            <button key={member.name} type="button" className={styles.member} aria-pressed={index === selected} onClick={() => setSelected(index)}>
              <span className={styles.memberName}><strong>{member.name}</strong><span>{member.role}</span></span>
              <span className={styles.memberBar} aria-hidden="true"><i style={{ width: `${done}%` }} /></span>
              <span className={styles.memberShare}>{done}%</span>
            </button>
          );
        })}
      </div>
      <div className={styles.memberDetail} aria-live="polite">
        <p className={styles.questionMeta}><span>{person.name}</span><span>Last active {person.active}</span></p>
        <ul className={styles.steps}>
          {steps.map((step) => (
            <li key={step.name} data-done={step.done || undefined}>
              <span className={styles.stepMark} aria-hidden="true">{step.done && <Check size={12} strokeWidth={2.5} />}</span>
              <span>{step.name}</span>
              <span className={styles.srOnly}>{step.done ? "Completed" : "Not started"}</span>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.assignButton} disabled={assigned.includes(selected)} onClick={() => setAssigned([...assigned, selected])}>
          {assigned.includes(selected) ? <><Check size={15} strokeWidth={2} aria-hidden="true" />Assigned</> : <><Plus size={15} strokeWidth={2} aria-hidden="true" />Assign {assign}</>}
        </button>
      </div>
    </div>
  );
}
