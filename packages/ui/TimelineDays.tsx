// A log newest first, a day at a time (docs/decisions/0422-one-profile-one-timeline.md): each day a heading, each line what
// happened under its kind's icon, with whose it was beside it and the time at its end. The mark is ringed for the
// client's own line, filled in navy for ours and in green for what finished. Above it, TimelineKinds is the row of
// filters, each with how many it shows, on one line that slides sideways. The log oldest first is ./Timeline.tsx.
//
//   <TimelineDays days={[{ key: "2026-11-14", heading: "Today", lines: [
//     { key: "1", icon: ACTION_ICONS.calendar, what: "Visit done", to: path, by: "Imran", time: "10:34 am",
//       tone: "done" }] }]} />

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { Link } from "./router.tsx";
import type { TimelineTone } from "./Timeline.tsx";
import { ToggleButton } from "./ToggleButton.tsx";
import { ToggleGroup } from "./ToggleGroup.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./timeline-days.module.css";

export interface TimelineLine {
  readonly key: string;
  /** Its kind's icon, one of ACTION_ICONS. */
  readonly icon: string;
  /** What happened. */
  readonly what: string;
  /** Its record's path, which the whole line opens. */
  readonly to?: string | undefined;
  /** In place of a path, opens its record over the page, in a drawer. */
  readonly onOpen?: (() => void) | undefined;
  readonly by?: string | undefined;
  readonly text?: ReactNode;
  readonly time: string;
  readonly tone?: Exclude<TimelineTone, "waiting">;
}

export interface TimelineDay {
  readonly key: string;
  readonly heading: string;
  readonly lines: readonly TimelineLine[];
}

const TONE = { theirs: undefined, ours: styles.ours, done: styles.done } as const;

/** What happened and whose it was; a button holds both, so the words run on together as a link's do. */
function What({ line }: { readonly line: TimelineLine }) {
  const by = line.by !== undefined && <span className={typeLook("secondary", styles.by)}>{`\u00a0· ${line.by}`}</span>;
  if (line.onOpen !== undefined)
    return (
      <button
        type="button"
        className={classes(styles.link, styles.opener)}
        aria-haspopup="dialog"
        onClick={line.onOpen}
      >
        <span className={styles.named}>{line.what}</span>
        {by}
      </button>
    );
  return (
    <>
      {line.to === undefined ? (
        line.what
      ) : (
        <Link className={classes(styles.link, styles.named)} to={line.to}>
          {line.what}
        </Link>
      )}
      {by}
    </>
  );
}

function Days({ days }: { readonly days: readonly TimelineDay[] }) {
  return days.map((day) => (
    <section key={day.key}>
      <h3 className={typeLook("secondary", classes(strong, styles.day))}>{day.heading}</h3>
      <ol className={styles.list}>
        {day.lines.map((line) => (
          <li key={line.key} className={styles.line}>
            <span className={[styles.mark, TONE[line.tone ?? "theirs"]].filter(Boolean).join(" ")}>
              <Icon d={line.icon} size="sm" />
            </span>
            <div>
              <p className={typeLook("body", styles.what)}>
                <What line={line} />
              </p>
              {line.text !== undefined && <p className={typeLook("body", styles.text)}>{line.text}</p>}
            </div>
            <span className={typeLook("secondary", styles.time)}>{line.time}</span>
          </li>
        ))}
      </ol>
    </section>
  ));
}

/** The log, and beneath it `foot`, such as the button that shows what is earlier. */
export function TimelineDays({ days, foot }: { readonly days: readonly TimelineDay[]; readonly foot?: ReactNode }) {
  const hasFoot = foot !== undefined && foot !== null && foot !== false;
  return (
    <div className={styles.days}>
      <Days days={days} />
      {hasFoot && <div className={styles.foot}>{foot}</div>}
    </div>
  );
}

export interface TimelineKind<Kind extends string> {
  readonly kind: Kind;
  readonly name: string;
  readonly count: number;
}

/** The filters above the log: one chosen at a time, the first of them everything. */
export function TimelineKinds<Kind extends string>(props: {
  readonly label: string;
  readonly kinds: readonly TimelineKind<Kind>[];
  readonly chosen: Kind;
  readonly onChoose: (kind: Kind) => void;
}) {
  return (
    <ToggleGroup className={styles.kinds} label={props.label}>
      {props.kinds.map(({ kind, name, count }) => (
        <ToggleButton
          key={kind}
          pressed={kind === props.chosen}
          count={count}
          onClick={() => {
            props.onChoose(kind);
          }}
        >
          {name}
        </ToggleButton>
      ))}
    </ToggleGroup>
  );
}
