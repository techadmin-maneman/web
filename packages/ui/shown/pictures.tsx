// The library page's pictures, charts and visits (./LibraryPage.tsx). Their faces are drawn (./faces.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useState, type ComponentProps, type ReactNode } from "react";
import { BarChart } from "../BarChart.tsx";
import { classes } from "../classes.ts";
import { Compare, COMPARE_BEFORE } from "../Compare.tsx";
import { CompareLarge, ComparePair, type ComparePicture } from "../ComparePair.tsx";
import { DayColumn } from "../DayColumn.tsx";
import { DayTimeline, DriveSwatch, KindSwatch, TimelineLegend, type TimelineKind } from "../DayTimeline.tsx";
import { Icon } from "../Icon.tsx";
import { Initials } from "../Initials.tsx";
import { LineChart } from "../LineChart.tsx";
import { NoValue } from "../NoValue.tsx";
import { Photo, type PhotoProps } from "../Photo.tsx";
import { PhotoCapture } from "../PhotoCapture.tsx";
import { PhotoFrame } from "../PhotoFrame.tsx";
import { PhotoLabel } from "../PhotoLabel.tsx";
import { QrCamera } from "../QrCamera.tsx";
import { TextButton } from "../TextLink.tsx";
import { Timeline } from "../Timeline.tsx";
import { TimelineDays, TimelineKinds } from "../TimelineDays.tsx";
import { typeLook } from "../type.ts";
import { faceWithHair, faceWithout } from "./faces.tsx";
import styles from "./library-page.module.css";
import { PICTURES } from "./page-words.ts";
import {
  focused,
  Kept,
  named,
  nothing,
  onCards,
  opening,
  over,
  pressed,
  reached,
  shown,
  type Sample,
} from "./sample.tsx";
import { DAYS, FIELDS, LONG_LINE, PEOPLE, STATES } from "./words.ts";

const gone = (what: string) => ({ icon: ACTION_ICONS.eyeOff, gone: what });

/** The two faces, drawn once a sample: their colours are the page's own. */
function Faces({ children }: { children: (before: ComparePicture, after: ComparePicture) => ReactNode }) {
  const [both] = useState(() => ({
    before: { src: faceWithout(), alt: PICTURES.before, name: PICTURES.before },
    after: { src: faceWithHair(), alt: PICTURES.after, name: PICTURES.after },
  }));
  return children(both.before, both.after);
}

/** What is drawn alike under a pointer: at rest, pressed, and reached with the keyboard. */
const pressedToo = (draw: () => ReactNode) => [...focused(draw), pressed(draw)];

/** One picture as wide as a row of three gives it. */
const photo = (over: Partial<PhotoProps> = {}) => (
  <Faces>
    {({ src, alt }) => (
      <div className={styles.photo}>
        <Photo src={src} alt={alt} shape="4/5" {...over} />
      </div>
    )}
  </Faces>
);

/** As wide as a phone, or as a console's panel gives one pair. */
const inPair = (drawn: ReactNode) => <div className={styles.phone}>{drawn}</div>;

const pair = (opens: boolean) =>
  inPair(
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
    </Faces>,
  );

const compared = () =>
  inPair(
    <Faces>
      {(before, after) => (
        <Compare label={PICTURES.label} valueText={PICTURES.at} start={30}>
          <div>
            <img className={styles.picture} src={after.src} alt={after.alt} />
            <PhotoLabel at="end">{after.name}</PhotoLabel>
          </div>
          <div className={classes(styles.over, COMPARE_BEFORE)}>
            <img className={styles.picture} src={before.src} alt={before.alt} />
            <PhotoLabel at="start">{before.name}</PhotoLabel>
          </div>
        </Compare>
      )}
    </Faces>,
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

const camera = (some: Partial<ComponentProps<typeof PhotoCapture>>) => (
  <PhotoCapture
    takes={PICTURES.takes.slice(0, 1)}
    words={PICTURES.camera}
    onTaken={nothing}
    onAgain={nothing}
    onClose={nothing}
    {...some}
  />
);

const looked = (src: string, note: string | null) =>
  camera({ looking: { ...PICTURES.looking, src, note, onUse: nothing } });

/** Several to take, the first `count` of them taken. */
const several = (count: number, src: string) =>
  camera({
    takes: PICTURES.takes,
    taken: Object.fromEntries(PICTURES.takes.slice(0, count).map(({ key }) => [key, src])),
    refused: PICTURES.noCamera,
    done: { label: PICTURES.allTaken, onDone: nothing },
  });

const twoTaken = () => <Faces>{(before) => several(2, before.src)}</Faces>;

const KINDS = (Object.keys(PICTURES.kindNames) as TimelineKind[]).map((kind) => ({
  kind,
  name: PICTURES.kindNames[kind],
}));

/** A visit as the day's board writes it: a name to press, and beneath it when and what. */
const visit = (client: string, at: string, what: string) => (
  <span className={styles.visit}>
    <TextButton compact>{client}</TextButton>
    <span className={typeLook("caption", styles.state)}>{`${at} · ${what}`}</span>
  </span>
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
      now={4}
      rows={[
        {
          key: "nobody",
          head: PICTURES.nobody,
          mark: <Icon d={ACTION_ICONS.triangleExclamationPoint} size="sm" />,
          meta: PICTURES.oneJob,
          tone: "error",
          cells: [
            { key: "before", span: 6, look: "idle" },
            {
              key: "waits",
              span: 3,
              look: "unassigned",
              children: visit(PICTURES.clients[3], ELEVEN, PICTURES.kindNames.service),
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
              look: "done",
              kind: "fit",
              children: visit(PICTURES.clients[0], EIGHT, PICTURES.kindNames.fit),
            },
            {
              key: "late",
              span: 2,
              look: "late",
              kind: "service",
              children: visit(PICTURES.clients[1], NINE, PICTURES.kindNames.service),
            },
            { key: "idle", span: 2, look: "idle" },
            {
              key: "next",
              span: 4,
              look: "busy",
              kind: "replacement",
              drive: 1,
              children: visit(PICTURES.clients[2], ELEVEN, PICTURES.kindNames.replacement),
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

const UNEVEN = [
  { key: "long", label: LONG_LINE, value: 1_234_567, shown: "Rs. 12,34,567" },
  { key: "least", label: PICTURES.chats[1].label, value: 1, shown: "Rs. 1" },
  { key: "nought", label: PICTURES.chats[0].label, value: 0, shown: "0" },
  { key: "none", label: PICTURES.chats[2].label, value: null, shown: <NoValue /> },
];

/** What a panel holds. */
const IN_PANELS = ["TimelineDays", "TimelineKinds", "BarChart", "LineChart"];

export const pictures: readonly Sample[] = onCards(IN_PANELS, [
  ...shown("Photo", [
    [STATES.waiting, () => photo({ src: null, shape: "3/4" })],
    ["Didn’t load, in its screen’s words", () => photo({ failed: true, failedWords: PICTURES.noLoad })],
    ["Didn’t load, in a small room", () => photo({ failed: true, small: true, shape: "1/1", corner: "small" })],
    ...named(
      "Tries again",
      pressedToo(() => photo({ failed: true, onRetry: nothing })),
    ),
    ...named(
      "Opens",
      pressedToo(() => photo({ onOpen: nothing })),
    ),
  ]),
  ...shown("PhotoLabel", [
    [STATES.rest, () => photo({ label: PICTURES.aside })],
    ["Made by AI", () => photo({ label: "illustration" })],
    [STATES.lines, () => photo({ label: PICTURES.camera.title, labelAt: "end" })],
  ]),
  ...shown("PhotoFrame", [
    [
      STATES.rest,
      () => (
        <Faces>
          {(_, { src, alt, name }) => (
            <div className={classes(styles.photo, styles.framed)}>
              <PhotoFrame>
                <picture>
                  <img src={src} alt={alt} />
                </picture>
                <PhotoLabel at="start">{name}</PhotoLabel>
              </PhotoFrame>
            </div>
          )}
        </Faces>
      ),
    ],
  ]),
  ...shown("ComparePair", [
    [STATES.rest, () => pair(false)],
    ...named(
      "Opens",
      pressedToo(() => pair(true)),
    ),
    [
      "One picture deleted",
      () =>
        inPair(
          <Faces>
            {(before) => <ComparePair before={before} after={gone(PICTURES.noLook)} aside={PICTURES.aside} />}
          </Faces>,
        ),
    ],
    [
      "Both deleted",
      () =>
        inPair(<ComparePair before={gone(PICTURES.noPhoto)} after={gone(PICTURES.noLook)} aside={PICTURES.aside} />),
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
  opening("PhotoCapture", "The photo taken", "photo", () => <Faces>{(before) => looked(before.src, null)}</Faces>),
  opening("PhotoCapture", "Too dark", "photo-dark", () => (
    <Faces>{(before) => looked(before.src, PICTURES.dark)}</Faces>
  )),
  opening("PhotoCapture", "The camera", "camera", () => camera({})),
  opening("PhotoCapture", "The camera refused", "camera-refused", () => camera({ refused: PICTURES.noCamera })),
  opening("PhotoCapture", "Several, two taken", "camera-several", twoTaken),
  // After the frame itself and its cross.
  opening("PhotoCapture", "Several, a taken one pressed", "camera-pressed", pressed(twoTaken, 2)[1]),
  opening("PhotoCapture", "Several, all taken", "camera-all", () => (
    <Faces>{(before) => several(5, before.src)}</Faces>
  )),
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
  ...shown("DayTimeline", [
    [STATES.rest, () => board("library-board")],
    // Counted from the end, as the frame comes first only where it scrolls: a visit in sight on a phone too.
    over(() => board("library-board-over"), -3),
    reached(() => board("library-board-reached"), -3),
  ]),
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
    [STATES.rest, () => <BarChart label={PICTURES.reasons} bars={PICTURES.chats} />],
    ["Out of a whole", () => <BarChart label={PICTURES.sources} bars={PICTURES.bars} outOf={100} />],
    ["Nought, none and a long name", () => <BarChart label={PICTURES.reasons} bars={UNEVEN} />],
  ]),
  ...shown("LineChart", [
    [STATES.rest, () => <LineChart {...PICTURES.went} />],
    ["A gap, and lower", () => <LineChart {...PICTURES.wentLow} />],
  ]),
]);
