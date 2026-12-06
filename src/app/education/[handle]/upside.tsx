"use client";

import { useId, useState, type CSSProperties } from "react";
import type { UpsideModel } from "@/lib/education";
import styles from "./education.module.css";

const dollars = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
const count = (value: number) => Math.round(value).toLocaleString("en-US");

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

type ResultProps = { todayLabel: string; today: number; systemLabel: string; recurring: number; rest: number; restRecurs?: boolean; note: string };

function Result({ todayLabel, today, systemLabel, recurring, rest, restRecurs, note }: ResultProps) {
  const widest = Math.max(today, recurring + rest, 1);
  return (
    <div className={styles.result} aria-live="polite">
      <div className={styles.bar}>
        <p><span>{todayLabel}</span><strong>{dollars(today)}<small> a month</small></strong></p>
        <div className={styles.track}><i style={{ width: `${(today / widest) * 100}%` }} /></div>
      </div>
      <div className={styles.bar} data-kind="system">
        <p><span>{systemLabel}</span><strong>{dollars(recurring + rest)}<small> a month</small></strong></p>
        <div className={styles.track}>
          <i style={{ width: `${(recurring / widest) * 100}%` }} />
          {rest > 0 && <i data-part={restRecurs ? "second" : "rest"} style={{ width: `${(rest / widest) * 100}%` }} />}
        </div>
      </div>
      <p className={styles.resultNote}>{note}</p>
    </div>
  );
}

// Monthly revenue once a membership has been running longer than a member stays.
function Members({ model }: { model: Extract<UpsideModel, { kind: "members" }> }) {
  const [students, setStudents] = useState(model.students);
  const [share, setShare] = useState(model.share);
  const [price, setPrice] = useState(model.price);
  const [months, setMonths] = useState(model.months);
  const joining = students * (share / 100);
  const members = joining * months;
  const recurring = members * price;
  const rest = (students - joining) * model.oneOff;
  return (
    <div className={styles.upside}>
      <div className={styles.sliders}>
        <Slider label="Students who buy from you each month" value={students} min={10} max={model.studentsMax} step={5} format={count} onChange={setStudents} />
        <Slider label="Share who choose the membership" value={share} min={5} max={100} step={5} format={(value) => `${value}%`} onChange={setShare} />
        <Slider label="Membership price per month" value={price} min={9} max={99} step={1} format={dollars} onChange={setPrice} />
        <Slider label="Months a member stays" value={months} min={1} max={12} step={1} format={(value) => `${value}`} onChange={setMonths} />
      </div>
      <Result
        todayLabel={`Today, one ${model.oneOffLabel} each`}
        today={students * model.oneOff}
        systemLabel="With a membership"
        recurring={recurring}
        rest={rest}
        note={`${count(members)} members paying ${dollars(price)} is ${dollars(recurring)} that recurs. The other ${dollars(rest)} is one-off sales to students who do not join.`}
      />
    </div>
  );
}

// Monthly revenue from firms that buy seats, plus individuals on their own plan.
function Seats({ model }: { model: Extract<UpsideModel, { kind: "seats" }> }) {
  const [sales, setSales] = useState(model.sales);
  const [firms, setFirms] = useState(model.firms);
  const [seats, setSeats] = useState(model.seats);
  const [seatPrice, setSeatPrice] = useState(model.seatPrice);
  const [members, setMembers] = useState(model.members);
  const fromFirms = firms * seats * seatPrice;
  const fromMembers = members * model.memberPrice;
  return (
    <div className={styles.upside}>
      <div className={styles.sliders}>
        <Slider label="Downloads you sell each month today" value={sales} min={10} max={model.salesMax} step={5} format={count} onChange={setSales} />
        <Slider label="Firms on a team plan" value={firms} min={1} max={model.firmsMax} step={1} format={count} onChange={setFirms} />
        <Slider label="Seats per firm" value={seats} min={2} max={40} step={1} format={count} onChange={setSeats} />
        <Slider label="Price per seat per month" value={seatPrice} min={15} max={150} step={5} format={dollars} onChange={setSeatPrice} />
        <Slider label={`Individual members at ${dollars(model.memberPrice)} a month`} value={members} min={0} max={model.membersMax} step={10} format={count} onChange={setMembers} />
      </div>
      <Result
        todayLabel={`Today, downloads at about ${dollars(model.oneOff)} each`}
        today={sales * model.oneOff}
        systemLabel="With team plans and members"
        recurring={fromFirms}
        rest={fromMembers}
        restRecurs
        note={`${count(firms)} firms with ${count(seats)} seats each is ${count(firms * seats)} seats and ${dollars(fromFirms)} a month. Individual members add ${dollars(fromMembers)}. Both recur.`}
      />
    </div>
  );
}

export function Upside({ model }: { model: UpsideModel }) {
  return model.kind === "members" ? <Members model={model} /> : <Seats model={model} />;
}
