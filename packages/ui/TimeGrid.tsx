// What a time's box opens (./TimePicker.tsx): the working day's quarter hours all in view, an hour to a row, and beneath
// them Now and the rest of the day's hours. For the end of a stretch of time the hours are shaded from its start, as a
// calendar shades its days, and how long that is stands beneath. In a popover beside the box, or in a sheet on a phone.

import { clockAt } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { classes } from "./classes.ts";
import { DATES, TIMES } from "./date-words.ts";
import { Sheet } from "./Sheet.tsx";
import { Button } from "./Button.tsx";
import { columnsOf, minuteClock, QUARTER, timeAt } from "./times-of-day.ts";
import { useBeside } from "./useBeside.ts";
import { timeNow, type PickingTime } from "./usePickingTime.ts";
import { typeLook } from "./type.ts";
import { CLOSE } from "./words.ts";
import styles from "./time-grid.module.css";

interface GridProps {
  /** The grid's id; each time's is this and its minutes. */
  readonly id: string;
  readonly picking: PickingTime;
  readonly now: boolean;
  readonly onChoose: (time: string) => void;
}

/** A press in the grid leaves the keyboard in the box. */
const keepBox = (event: MouseEvent) => {
  event.preventDefault();
};

/** How a time is drawn: chosen, on the way from the start to the end, under the pointer or the keys, or not to be had. */
function lookOf(minutes: number, picking: PickingTime, over: number | null): string | undefined {
  const { start, first, chosen, typedNear, at } = picking;
  if (minutes === start) return styles.chosen;
  if (minutes < first) return styles.off;
  const looked = over ?? at ?? typedNear;
  const end = looked ?? chosen;
  const nearest = looked === null && chosen !== null && Math.abs(minutes - chosen) * 2 < QUARTER && minutes !== chosen;
  if (start !== null && end !== null) {
    if (minutes === end) return styles.chosen;
    return classes(minutes < end && styles.between, nearest && styles.nearest) || undefined;
  }
  if (minutes === chosen) return styles.chosen;
  if (minutes === looked) return styles.over;
  return nearest ? styles.nearest : undefined;
}

/** Beneath the hours: Now, or the stretch from its start, and the rest of the day's hours or the working day's. */
function Foot({ picking, over, now, onChoose }: Omit<GridProps, "id"> & { readonly over: number | null }) {
  const { start, chosen, typedNear, at, whole } = picking;
  const end = over ?? at ?? typedNear ?? chosen;
  const time = timeNow();
  return (
    <div className={styles.foot}>
      {start !== null && end !== null && end > start && (
        <span>
          {keptWhole(`${minuteClock(start)} ${DATES.until} ${minuteClock(end)}`)}
          <span className={styles.quiet}>{keptWhole(` · ${TIMES.long(end - start)}`)}</span>
        </span>
      )}
      {start !== null && (end === null || end <= start) && (
        <span>{keptWhole(`${DATES.from} ${minuteClock(start)}`)}</span>
      )}
      {start === null && now && (
        <button
          type="button"
          className={typeLook("body", styles.now)}
          onClick={() => {
            onChoose(time);
          }}
        >
          {TIMES.now} <span className={styles.quiet}>{keptWhole(clockAt(time))}</span>
        </button>
      )}
      <Button
        variant="secondary"
        size="small"
        words
        inRow
        className={styles.more}
        onClick={() => {
          picking.setWhole(!whole);
        }}
      >
        {whole ? TIMES.fewer : TIMES.more}
      </Button>
    </div>
  );
}

function Grid({ id, picking, now, onChoose }: GridProps) {
  const [over, setOver] = useState<number | null>(null);
  const { start, first, chosen } = picking;
  const cell = (minutes: number) => {
    const off = minutes < first;
    const long = start !== null && !off ? `, ${TIMES.long(minutes - start)}` : "";
    return (
      // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/interactive-supports-focus -- the box's own keys move in the grid and take a time
      <span
        key={minutes}
        id={`${id}-${String(minutes)}`}
        role="gridcell"
        aria-label={`${minuteClock(minutes)}${long}`}
        aria-selected={minutes === chosen}
        aria-disabled={off || undefined}
        className={classes(
          typeLook("secondary", styles.time),
          minutes % 60 === 0 && styles.hour,
          lookOf(minutes, picking, over),
          minutes === picking.at && styles.at,
        )}
        onPointerEnter={(event) => {
          // A finger has no place over a time before it takes it.
          if (event.pointerType === "mouse") setOver(off ? null : minutes);
        }}
        onClick={() => {
          if (!off) onChoose(timeAt(minutes));
        }}
      >
        {minutes % 60 === 0 ? minuteClock(minutes) : `:${String(minutes % 60)}`}
      </span>
    );
  };
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- only where a press leaves the keyboard
    <div onMouseDown={keepBox}>
      <div
        id={id}
        role="grid"
        tabIndex={-1}
        aria-label={TIMES.times}
        className={styles.grid}
        onPointerLeave={() => {
          setOver(null);
        }}
      >
        {columnsOf(picking.whole).map((hours) => (
          <div key={hours[0]?.[0]} role="rowgroup" className={styles.column}>
            {hours.map((quarters) => (
              <div key={quarters[0]} role="row" className={styles.row}>
                {quarters.map(cell)}
              </div>
            ))}
          </div>
        ))}
      </div>
      <Foot picking={picking} over={over} now={now} onChoose={onChoose} />
    </div>
  );
}

/** The grid beside the box, over everything. */
export function TimePopover({ box, ...grid }: GridProps & { readonly box: RefObject<HTMLElement | null> }) {
  const panel = useRef<HTMLDivElement>(null);
  useBeside(true, box, panel);
  return (
    <div ref={panel} popover="manual" className={typeLook("body", styles.popover)}>
      <Grid {...grid} />
    </div>
  );
}

/** The grid in a sheet on a phone, beneath a box of its own to type in. */
export function TimeSheet({
  title,
  children,
  onChoose,
  ...grid
}: GridProps & { readonly title: string; readonly children: (close: () => void) => ReactNode }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  return (
    <Sheet ref={sheet} title={title} closeLabel={CLOSE} onClose={grid.picking.close}>
      <div className={typeLook("body", styles.inSheet)}>
        {children(close)}
        <Grid
          {...grid}
          onChoose={(time) => {
            onChoose(time);
            close();
          }}
        />
      </div>
    </Sheet>
  );
}
