// The library page's visits and days (./LibraryPage.tsx): the block in every look, the two boards, and their key.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { ComponentProps } from "react";
import { DayColumn } from "../DayColumn.tsx";
import { DayTimeline } from "../DayTimeline.tsx";
import { Icon } from "../Icon.tsx";
import { Initials } from "../Initials.tsx";
import { Legend, LegendMark } from "../Legend.tsx";
import { VisitBlock, type VisitKind, type VisitLook } from "../VisitBlock.tsx";
import styles from "./library-page.module.css";
import { PICTURES } from "./page-words.ts";
import { named, nothing, over, reached, shown, touched, type Sample } from "./sample.tsx";
import { DAYS, LONG_LINE, PEOPLE, STATES } from "./words.ts";

const KINDS = (Object.keys(PICTURES.kindNames) as VisitKind[]).map((kind) => ({
  key: kind,
  look: kind,
  name: PICTURES.kindNames[kind],
}));

const visit = (look: VisitLook, client: string, at: string, some: Partial<ComponentProps<typeof VisitBlock>> = {}) => (
  <VisitBlock
    key={client}
    look={look}
    size="board"
    title={client}
    lines={[`${at} · ${PICTURES.kindNames[look === "nobody" ? "service" : (look as VisitKind)]}`]}
    onOpen={nothing}
    {...some}
  />
);

const LATE = { words: "Late", tone: "error" } as const;
const UNDER_WAY = { words: "Under way", tone: "neutral" } as const;

/** Every look on one size of block, and what each may say. */
const blocks = (size: "board" | "week") => (
  <div className={styles.row}>
    {KINDS.map(({ look }, at) => (
      <div key={look} className={styles.visit}>
        {visit(look, PICTURES.clients[at % 4] ?? PEOPLE.karan, "9:00 am", {
          size,
          state: at % 2 === 0 ? LATE : UNDER_WAY,
        })}
      </div>
    ))}
    <div className={styles.visit}>{visit("service", LONG_LINE, "9:00 am", { size, state: LATE })}</div>
    <div className={styles.visit}>{visit("fit", PEOPLE.karan, "9:00 am", { size, done: true })}</div>
  </div>
);

const [EIGHT, NINE, , ELEVEN] = PICTURES.boardHours;

const board = (id: string) => (
  <>
    <h4 id={id}>{PICTURES.board}</h4>
    <DayTimeline
      label={PICTURES.board}
      labelledBy={id}
      steps={PICTURES.boardHours.flatMap((label) => [
        { key: label, label },
        { key: `${label}, half past`, label: "" },
      ])}
      now={{ at: 4, time: "10:00 am", said: "Now, 10:00 am" }}
      rows={[
        {
          key: "nobody",
          head: PICTURES.nobody,
          mark: <Icon d={ACTION_ICONS.triangleExclamationPoint} size="sm" />,
          meta: PICTURES.oneJob,
          warns: true,
          cells: [
            { key: "before", span: 6, look: "idle" },
            {
              key: "waits",
              span: 3,
              look: "visits",
              children: visit("nobody", PICTURES.clients[3], ELEVEN),
            },
            { key: "after", span: 1, look: "idle" },
          ],
        },
        {
          key: "karan",
          head: PEOPLE.karan,
          mark: <Initials small name={PEOPLE.karan} />,
          meta: PICTURES.jobs,
          load: 0.8,
          cells: [
            {
              key: "fit",
              span: 2,
              look: "visits",
              children: visit("fit", PICTURES.clients[0], EIGHT, { done: true }),
            },
            {
              key: "late",
              span: 2,
              look: "visits",
              children: visit("service", PICTURES.clients[1], NINE, { state: LATE }),
            },
            { key: "idle", span: 2, look: "idle" },
            {
              key: "next",
              span: 4,
              look: "visits",
              drive: 1,
              children: visit("replacement", PICTURES.clients[2], ELEVEN),
            },
          ],
        },
        {
          key: "leave",
          head: PICTURES.onLeave,
          mark: <Initials small name={PICTURES.onLeave} />,
          meta: PICTURES.noJobs,
          cells: [{ key: "leave", span: 10, look: "leave", children: PICTURES.leave }],
        },
      ]}
    />
  </>
);

const HOUR = 60;

const column = () => (
  <div className={styles.belowHour}>
    <DayColumn
      label={PICTURES.day}
      from={9 * HOUR}
      to={12 * HOUR}
      hour={(minute) => PICTURES.hours[minute / HOUR - 9] ?? ""}
      now={10 * HOUR}
      nowLabel={PICTURES.now}
      blocks={[
        {
          key: "fit",
          start: 9 * HOUR,
          minutes: 45,
          look: "done",
          title: PEOPLE.karan,
          meta: PICTURES.kindNames.fit,
          to: "#library",
        },
        { key: "drive", start: 10 * HOUR + 10, minutes: 20, look: "drive", title: PICTURES.drive },
        {
          key: "visit",
          start: 10.5 * HOUR,
          minutes: 90,
          look: "visit",
          title: PEOPLE.rohan,
          meta: DAYS.service,
          to: "#library",
        },
      ]}
    />
  </div>
);

export const visits: readonly Sample[] = [
  ...shown("DayTimeline", [
    [STATES.rest, () => board("library-board")],
    // Counted from the end, as the frame comes first only where it scrolls: a visit in sight on a phone too.
    over(() => board("library-board-over"), -3),
    reached(() => board("library-board-reached"), -3),
  ]),
  ...shown("VisitBlock", [
    ...touched(() => blocks("board")),
    ...named("First fit", [
      reached(
        () => blocks("board"),
        KINDS.findIndex(({ key }) => key === "fit"),
      ),
    ]),
    ["In a week", () => blocks("week")],
  ]),
  ...shown("Legend", [
    [STATES.rest, () => <Legend label={PICTURES.legend} items={KINDS} />],
    ["In their looks", () => <Legend filled label={PICTURES.legend} items={KINDS} />],
  ]),
  ...shown("LegendMark", [
    [
      STATES.rest,
      () => (
        <div className={styles.row}>
          {KINDS.map(({ look }) => (
            <LegendMark key={look} look={look} />
          ))}
          <LegendMark look="drive" />
        </div>
      ),
    ],
  ]),
  ...shown("DayColumn", [[STATES.rest, column], reached(column, 1)]),
];
