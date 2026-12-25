// The library page's pictures, charts and visits (./LibraryPage.tsx). Their faces are drawn (./faces.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useState } from "react";
import { BarChart } from "../BarChart.tsx";
import { classes } from "../classes.ts";
import { Compare, COMPARE_BEFORE } from "../Compare.tsx";
import { CompareLarge, ComparePair, type ComparePicture } from "../ComparePair.tsx";
import { DayColumn } from "../DayColumn.tsx";
import { DayTimeline, DriveSwatch, KindSwatch, TimelineLegend, type TimelineKind } from "../DayTimeline.tsx";
import { PhotoCapture } from "../PhotoCapture.tsx";
import { QrCamera } from "../ScanField.tsx";
import { Timeline } from "../Timeline.tsx";
import { TimelineDays, TimelineKinds } from "../TimelineDays.tsx";
import { faceWithHair, faceWithout } from "./faces.tsx";
import styles from "./library-page.module.css";
import { PICTURES } from "./page-words.ts";
import { focused, Kept, named, nothing, onCards, opening, over, reached, shown, type Sample } from "./sample.tsx";
import { DAYS, FIELDS, LONG_LINE, PEOPLE, STATES } from "./words.ts";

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

const compared = () => (
  <Faces>
    {(before, after) => (
      <Compare label={PICTURES.label} valueText={PICTURES.at} start={30}>
        <img className={styles.picture} src={after.src} alt={after.alt} />
        <img className={classes(styles.picture, styles.over, COMPARE_BEFORE)} src={before.src} alt={before.alt} />
      </Compare>
    )}
  </Faces>
);

const talk = () => (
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
            to: "#library",
            by: PEOPLE.rohan,
            time: PICTURES.talk[1].when,
            tone: "theirs",
          },
        ],
      },
    ]}
  />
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
      steps={PICTURES.boardHours.map((label) => ({ key: label, label }))}
      now={2}
      rows={[
        {
          key: "nobody",
          head: PICTURES.nobody,
          meta: PICTURES.oneJob,
          tone: "warning",
          cells: [
            { key: "before", span: 3, look: "idle" },
            { key: "waits", span: 1, look: "unassigned", kind: "service", children: PICTURES.clients[3] },
            { key: "after", span: 1, look: "idle" },
          ],
        },
        {
          key: "karan",
          head: PEOPLE.karan,
          meta: PICTURES.jobs,
          load: 0.8,
          cells: [
            { key: "fit", span: 1, look: "done", kind: "fit", children: PICTURES.clients[0] },
            { key: "late", span: 1, look: "late", kind: "service", children: PICTURES.clients[1] },
            { key: "idle", span: 1, look: "idle" },
            { key: "next", span: 2, look: "busy", kind: "replacement", drive: 0.3, children: PICTURES.clients[2] },
          ],
        },
        {
          key: "leave",
          head: PICTURES.onLeave,
          meta: PICTURES.noJobs,
          cells: [{ key: "leave", span: 5, look: "leave", children: PICTURES.leave }],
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

/** What a panel holds. */
const IN_PANELS = ["TimelineDays", "TimelineKinds", "BarChart"];

export const pictures: readonly Sample[] = onCards(IN_PANELS, [
  ...shown("ComparePair", [
    [STATES.rest, () => pair(false)],
    ...named(
      "Opens",
      focused(() => pair(true)),
    ),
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
  ...shown("Compare", [["A third of the way", compared], reached(compared)]),
  opening("PhotoCapture", "The photo taken", "photo", () => <Faces>{(before) => camera(before.src, null)}</Faces>),
  opening("PhotoCapture", "Too dark", "photo-dark", () => (
    <Faces>{(before) => camera(before.src, PICTURES.dark)}</Faces>
  )),
  opening("PhotoCapture", "The camera", "camera", () => camera(null, null)),
  opening("QrCamera", "No camera", "qr-camera", () => (
    <div className={styles.phone}>
      <QrCamera words={FIELDS.scan} onRead={nothing} />
    </div>
  )),
  ...shown("Timeline", [
    [STATES.rest, () => <Timeline items={PICTURES.talk} />],
    ["Still waiting", () => <Timeline items={[...PICTURES.talk.slice(0, 3), PICTURES.waiting]} />],
    [STATES.lines, () => <Timeline items={[{ key: "long", who: PEOPLE.rohan, text: LONG_LINE, tone: "theirs" }]} />],
  ]),
  ...shown("TimelineDays", [[STATES.rest, talk], over(talk), reached(talk)]),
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
  ...shown("DayColumn", [[STATES.rest, column], reached(column, 1)]),
  ...shown("BarChart", [
    [STATES.rest, () => <BarChart label={PICTURES.sources} bars={PICTURES.bars} />],
    ["Out of a whole", () => <BarChart label={PICTURES.sources} bars={PICTURES.bars} outOf={100} />],
  ]),
]);
