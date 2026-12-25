// Google's and Meta's spend on each of the days chosen, on the Marketing page (./MarketingScreen.tsx), each day's bars
// the same width with the same gap between, the days before marked on them, and every day's figures in a table beneath.

import { Disclosure } from "@maneman/ui/Disclosure";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { classes } from "@maneman/ui/classes";
import { addDays, shortWeekday } from "@maneman/web-kit/dates";
import { plainDate, plainDay } from "@maneman/web-kit/plain-date";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { marketing as copy } from "../content/marketing.ts";
import { useIsPhone } from "../lib/media.ts";
import { whole } from "./figures.ts";
import type { Marketing } from "./marketing-api.ts";
import { typeLook } from "@maneman/ui/type";
import s from "./marketing.module.css";

type SpendDay = Marketing["spend_days"][number];
const words = copy.byDay;
const TALLEST = 160;
const spendOf = (d: SpendDay) => d.google_ads + d.meta_ads;

/** Every day from the first to the last, a day the read has nothing for at nought. */
function everyDay(read: Marketing): SpendDay[] {
  const from = read.days.from ?? read.spend_days[0]?.day ?? read.days.to;
  const kept = new Map(read.spend_days.map((d) => [d.day, d]));
  const days: SpendDay[] = [];
  for (let day = from; day <= read.days.to; day = addDays(day, 1))
    days.push(kept.get(day) ?? { day, google_ads: 0, meta_ads: 0, leads: 0, booked: 0 });
  return days;
}

const Key = ({ look, children }: { look: string | undefined; children: ReactNode }) => (
  <span className={s.key}>
    <span className={classes(s.square, look)} aria-hidden="true" />
    {children}
  </span>
);

/** A day's room in the chart, in whole pixels, for as many days as fit its width: the bar and the gap beside it. */
function useWidths(n: number) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState({ pitch: 12, bar: 8 });
  useLayoutEffect(() => {
    const measure = () => {
      const pitch = Math.max(2, Math.floor((box.current?.clientWidth ?? 0) / n));
      const gap = Math.max(3, Math.round(pitch * (n > 14 ? 0.34 : 0.5)));
      setW({ pitch, bar: Math.max(2, pitch - gap) });
    };
    measure();
    const seen = new ResizeObserver(measure);
    if (box.current !== null) seen.observe(box.current);
    return () => {
      seen.disconnect();
    };
  }, [n]);
  return { box, w };
}

/** Above the bars, a week's figures; beneath, each day's weekday and date, or the date at the start of each week or few weeks. */
const FIGURES = 20;
const LABELS = { few: 36, many: 20 };
/** A date beneath the bars is about this wide a letter; the first starts at its bar, the rest are centred on theirs. */
const LETTER = 7;
const LABEL_GAP = 6;

/** Every how many days a date is written: a week, or as many weeks as keep the dates from running into each other. */
function markEvery(days: readonly SpendDay[], pitch: number): number {
  const longest = Math.max(0, ...days.map((d) => plainDate(d.day).length)) * LETTER;
  let step = 7;
  while (step * pitch + pitch / 2 < longest * 1.5 + LABEL_GAP && step < days.length) step += 7;
  return step;
}

interface Drawn {
  readonly w: { pitch: number; bar: number };
  readonly few: boolean;
  readonly every: number;
  readonly wide: number;
  readonly phone: boolean;
  readonly top: number;
  readonly tall: (n: number) => number;
}

/** A week's date beneath the bars: the first starts at its bar, one that would run off the end ends at its bar. */
function DateMark(props: { i: number; x: number; middle: number; end: number; wide: number; y: number; day: string }) {
  const { i, x, middle, end, wide, y, day } = props;
  const date = plainDate(day);
  const pastEnd = i > 0 && middle + (date.length * LETTER) / 2 > wide;
  let at = middle;
  if (i === 0) at = x;
  else if (pastEnd) at = end;
  return (
    <text className={classes(s.mark, i === 0 && s.first, pastEnd && s.last)} x={at} y={y}>
      {date}
    </text>
  );
}

function Bar({ d, i, was, drawn }: { d: SpendDay; i: number; was: number | null; drawn: Drawn }) {
  const { w, few, every, wide, phone, top, tall } = drawn;
  const x = i * w.pitch + Math.floor((w.pitch - w.bar) / 2);
  const middle = i * w.pitch + w.pitch / 2;
  const floor = top + TALLEST;
  const [meta, google] = [tall(d.meta_ads), tall(d.google_ads)];
  return (
    <g>
      {few && (
        <text className={s.figure} x={middle} y={top - 6}>
          {phone ? words.thousands(spendOf(d)) : whole(spendOf(d))}
        </text>
      )}
      <rect className={s.meta} x={x} y={floor - meta} width={w.bar} height={meta} />
      {google > 0 && (
        <rect className={s.google} x={x} y={floor - meta - google} width={w.bar} height={Math.max(0, google - 1)} />
      )}
      {was !== null && <rect className={s.was} x={x} y={floor - tall(was) - 1} width={w.bar} height={2} />}
      {few ? (
        <text x={middle} y={floor + 16}>
          <tspan className={s.weekday}>{shortWeekday(d.day)}</tspan>
          <tspan {...(phone ? { x: middle, dy: 16 } : { dx: 4 })}>{Number(d.day.slice(8))}</tspan>
        </text>
      ) : (
        i % every === 0 && (
          <DateMark i={i} x={x} middle={middle} end={x + w.bar} wide={wide} y={floor + 16} day={d.day} />
        )
      )}
    </g>
  );
}

function Chart({ days, wasOf }: { days: readonly SpendDay[]; wasOf: (i: number) => number | null }) {
  const most = Math.max(1, ...days.map((d, i) => Math.max(spendOf(d), wasOf(i) ?? 0)));
  const few = days.length <= 14;
  const phone = useIsPhone();
  const { box, w } = useWidths(days.length);
  const top = few ? FIGURES : 4;
  const every = markEvery(days, w.pitch);
  const wide = w.pitch * days.length;
  const drawn: Drawn = { w, few, every, wide, phone, top, tall: (n) => Math.round((n / most) * TALLEST) };
  const high = top + TALLEST + (few ? LABELS.few : LABELS.many);
  return (
    <div ref={box} className={s.chart}>
      <svg width={wide} height={high} viewBox={`0 0 ${String(wide)} ${String(high)}`} aria-hidden="true">
        {days.map((d, i) => (
          <Bar key={d.day} d={d} i={i} was={wasOf(i)} drawn={drawn} />
        ))}
        <rect className={s.floor} x={0} y={top + TALLEST} width={wide} height={1} />
      </svg>
    </div>
  );
}

export function ByDay({ read }: { read: Marketing }) {
  const days = everyDay(read);
  const before = read.before === null ? null : read.spend_days_before;
  const wasOf = (i: number): number | null => {
    if (before === null || read.before === null) return null;
    const day = addDays(read.before.from, i);
    const was = before.find((d) => d.day === day);
    return was === undefined ? 0 : spendOf(was);
  };
  return (
    <Panel titleId="by-day" title={words.title}>
      <div className={typeLook("secondary", s.keys)}>
        <Key look={s.google}>{words.google}</Key>
        <Key look={s.meta}>{words.meta}</Key>
        {before !== null && <Key look={s.before}>{words.before(days.length)}</Key>}
      </div>
      <Chart days={days} wasOf={wasOf} />
      <Disclosure className={s.more} summary={words.every}>
        <TableScroll labelledBy="by-day">
          <Table>
            <thead>
              <tr>
                <th scope="col">{words.day}</th>
                {[words.google, words.meta, words.leads, words.booked].map((h) => (
                  <th key={h} scope="col" className={FIGURE}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <RowHead>{plainDay(d.day)}</RowHead>
                  <td className={FIGURE}>{whole(d.google_ads)}</td>
                  <td className={FIGURE}>{whole(d.meta_ads)}</td>
                  <td className={FIGURE}>{d.leads}</td>
                  <td className={FIGURE}>{d.booked}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Disclosure>
    </Panel>
  );
}
