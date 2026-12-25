// The library page's pictures, charts and visits (./LibraryPage.tsx). The faces are drawn here: no photograph of anyone
// is kept in the code.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useState } from "react";
import { BarChart } from "../BarChart.tsx";
import { Compare, COMPARE_BEFORE } from "../Compare.tsx";
import { CompareLarge, ComparePair, type ComparePicture } from "../ComparePair.tsx";
import { cssToken } from "../cssToken.ts";
import { DayColumn } from "../DayColumn.tsx";
import { DayTimeline, DriveSwatch, KindSwatch, TimelineLegend, type TimelineKind } from "../DayTimeline.tsx";
import { PhotoCapture } from "../PhotoCapture.tsx";
import { Timeline } from "../Timeline.tsx";
import { TimelineDays, TimelineKinds } from "../TimelineDays.tsx";
import styles from "./library-page.module.css";
import { PICTURES } from "./page-words.ts";
import { Kept, nothing, opening, shown, touched, type Sample } from "./sample.tsx";
import { DAYS, LONG_LINE, PEOPLE, STATES } from "./words.ts";

/** A made-up face, with hair or without, as a picture the page can show. */
const face = (hair: string) =>
  URL.createObjectURL(
    new Blob(
      [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100"><path fill="${cssToken("--cool-200")}" d="M0 0h80v100H0z"/>
          <path fill="${cssToken("--navy-700")}" d="M8 100c0-18 14-24 32-24s32 6 32 24z"/><ellipse cx="40" cy="46" rx="19" ry="25" fill="${cssToken("--gilt")}"/>${hair}</svg>`,
      ],
      { type: "image/svg+xml" },
    ),
  );

const faceWithout = (): string => face("");

const faceWithHair = (): string =>
  face(`<path fill="${cssToken("--ink-900")}" d="M20 44c-2-18 6-26 20-26s22 8 20 26c-4-12-8-14-20-14s-16 2-20 14z"/>`);

const gone = (what: string) => ({ icon: ACTION_ICONS.eyeOff, gone: what });

/** The two faces, drawn once a sample: their colours are the page's own. */
function Faces({ children }: { children: (before: ComparePicture, after: ComparePicture) => React.ReactNode }) {
  const [both] = useState(() => ({
    before: { src: faceWithout(), alt: PICTURES.before, name: PICTURES.before },
    after: { src: faceWithHair(), alt: PICTURES.after, name: PICTURES.after },
  }));
  return children(both.before, both.after);
}

const pair = (opens: boolean) => (
  <Faces>
    {(before, after) => (
      <ComparePair
        before={before}
        after={after}
        caption={PICTURES.caption}
        aside={PICTURES.aside}
        {...(opens ? { open: { label: PICTURES.label, onOpen: nothing } } : {})}
      />
    )}
  </Faces>
);

const camera = (still: string | null, note: string | null) => (
  <PhotoCapture
    still={still}
    note={note}
    words={PICTURES.camera}
    onTaken={nothing}
    onRefused={nothing}
    onUse={nothing}
    onAgain={nothing}
    onClose={nothing}
  />
);

const KINDS = (Object.keys(PICTURES.kindNames) as TimelineKind[]).map((kind) => ({
  kind,
  name: PICTURES.kindNames[kind],
}));

const board = (
  <>
    <h4 id="library-board">{PICTURES.board}</h4>
    <DayTimeline
      label={PICTURES.board}
      labelledBy="library-board"
      steps={PICTURES.hours.map((label) => ({ key: label, label }))}
      now={2.5}
      rows={[
        {
          key: "karan",
          head: PEOPLE.karan,
          meta: PICTURES.jobs,
          load: 0.6,
          cells: [
            { key: "fit", span: 1, look: "done", kind: "fit", children: PEOPLE.rohan },
            { key: "late", span: 2, look: "late", kind: "service", drive: 0.3, children: PEOPLE.rohan },
            { key: "idle", span: 1, look: "idle" },
          ],
        },
        {
          key: "rohan",
          head: PEOPLE.rohan,
          meta: PICTURES.leave,
          tone: "warning",
          cells: [{ key: "leave", span: 4, look: "leave", children: PICTURES.leave }],
        },
      ]}
    />
  </>
);

const HOUR = 60;

export const pictures: readonly Sample[] = [
  ...shown("ComparePair", [
    [STATES.rest, () => pair(false)],
    ...touched(() => pair(true)).map(([state, draw]) => [`Opens: ${state}`, draw] as const),
    [
      "One picture deleted",
      () => (
        <Faces>
          {(before) => <ComparePair before={before} after={gone(PICTURES.noLook)} aside={PICTURES.aside} />}
        </Faces>
      ),
    ],
    [
      "Both deleted",
      () => <ComparePair before={gone(PICTURES.noPhoto)} after={gone(PICTURES.noLook)} aside={PICTURES.aside} />,
    ],
  ]),
  ...shown("CompareLarge", [
    [
      STATES.rest,
      () => (
        <Faces>
          {(before, after) => (
            <CompareLarge
              before={before}
              after={after}
              label={PICTURES.label}
              valueText={PICTURES.at}
              caption={PICTURES.caption}
            />
          )}
        </Faces>
      ),
    ],
  ]),
  ...shown("Compare", [
    [
      "A third of the way",
      () => (
        <Faces>
          {(before, after) => (
            <Compare label={PICTURES.label} valueText={PICTURES.at} start={30}>
              <img className={styles.picture} src={after.src} alt={after.alt} />
              <img className={COMPARE_BEFORE} src={before.src} alt={before.alt} />
            </Compare>
          )}
        </Faces>
      ),
    ],
  ]),
  opening("PhotoCapture", "The photo taken", "photo", () => <Faces>{(before) => camera(before.src, null)}</Faces>),
  opening("PhotoCapture", "Too dark", "photo-dark", () => (
    <Faces>{(before) => camera(before.src, PICTURES.dark)}</Faces>
  )),
  opening("PhotoCapture", "The camera", "camera", () => camera(null, null)),
  ...shown("Timeline", [
    [STATES.rest, () => <Timeline items={PICTURES.talk} />],
    [STATES.lines, () => <Timeline items={[{ key: "long", who: PEOPLE.rohan, text: LONG_LINE, tone: "theirs" }]} />],
  ]),
  ...shown("TimelineDays", [
    [
      STATES.rest,
      () => (
        <TimelineDays
          days={[
            {
              key: "today",
              heading: PICTURES.today,
              lines: [
                {
                  key: "visit",
                  icon: ACTION_ICONS.calendar,
                  what: PICTURES.finished,
                  to: "#library",
                  by: PEOPLE.karan,
                  time: PICTURES.talk[3].when,
                  tone: "done",
                },
                {
                  key: "note",
                  icon: ACTION_ICONS.stickyNote,
                  what: PICTURES.note,
                  onOpen: nothing,
                  text: PICTURES.noteText,
                  time: PICTURES.talk[0].when,
                  tone: "ours",
                },
              ],
            },
            {
              key: "yesterday",
              heading: PICTURES.yesterday,
              lines: [
                {
                  key: "booked",
                  icon: ACTION_ICONS.calendar,
                  what: PICTURES.booked,
                  time: PICTURES.talk[1].when,
                  tone: "theirs",
                },
              ],
            },
          ]}
        />
      ),
    ],
  ]),
  ...shown("TimelineKinds", [
    [
      STATES.chosen,
      () => (
        <Kept<(typeof PICTURES.kinds)[number]["kind"]> start="all">
          {(kind, keep) => <TimelineKinds label={PICTURES.show} kinds={PICTURES.kinds} chosen={kind} onChoose={keep} />}
        </Kept>
      ),
    ],
  ]),
  ...shown("DayTimeline", [[STATES.rest, () => board]]),
  ...shown("TimelineLegend", [
    [STATES.rest, () => <TimelineLegend label={PICTURES.legend} kinds={KINDS} nobody={PICTURES.nobody} />],
  ]),
  ...shown("KindSwatch", [
    [
      STATES.rest,
      () => (
        <div className={styles.row}>
          {KINDS.map(({ kind }) => (
            <KindSwatch key={kind} kind={kind} />
          ))}
        </div>
      ),
    ],
  ]),
  ...shown("DriveSwatch", [[STATES.rest, () => <DriveSwatch />]]),
  ...shown("DayColumn", [
    [
      STATES.rest,
      () => (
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
            },
            { key: "drive", start: 9.75 * HOUR, minutes: 20, look: "drive", title: PICTURES.drive },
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
      ),
    ],
  ]),
  ...shown("BarChart", [
    [STATES.rest, () => <BarChart label={PICTURES.sources} bars={PICTURES.bars} />],
    ["Out of a whole", () => <BarChart label={PICTURES.sources} bars={PICTURES.bars} outOf={100} />],
  ]),
];
