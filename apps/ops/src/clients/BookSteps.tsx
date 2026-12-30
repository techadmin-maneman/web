// Book a visit's steps (./BookVisit.tsx), numbered: the visit, a card a kind; the day, from a strip of the fortnight
// offered, each with how many starts are free, moved a fortnight at a time; and the time, under its part of the day,
// with the technician, whoever is free unless ops choose.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import { classes } from "@maneman/ui/classes";
import { DateStrip } from "@maneman/ui/DateStrip";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Checkbox, ChoiceGroup } from "@maneman/ui/Field";
import { rupees } from "@maneman/web-kit/money";
import { TimeChoice, type TimePeriod } from "@maneman/ui/TimeChoice";
import { typeLook } from "@maneman/ui/type";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { isAFitting } from "@rules/config/visit-types.ts";
import { type Reading } from "./book-availability.ts";
import { addDays, clockAt, shortWeekday, weekdayDate } from "@maneman/web-kit/dates";
import { type VisitAvailability } from "../api.ts";
import { useIsPhone } from "../lib/media.ts";
import styles from "./visit-dialog.module.css";
import { Choose } from "./book-choices.tsx";
import { CHOICES, copy, kindOf, STRIP_DAYS, type Choice, type Picked, type slotOf } from "./book-slot.ts";

type Day = VisitAvailability["days"][number];

/** The fortnight before the one shown, and the one after. */
function StripButtons(props: {
  readonly busy: boolean;
  readonly from: string | undefined;
  readonly firstDay: string | undefined;
  readonly onFrom: (from: string | undefined) => void;
}) {
  const { busy, firstDay, onFrom } = props;
  return (
    <div className={styles.days}>
      <Button
        icon={VERBS.previous}
        variant="secondary"
        size="small"
        className={styles.quiet}
        disabled={busy || props.from === undefined}
        onClick={() => {
          onFrom(firstDay === undefined ? undefined : addDays(firstDay, -STRIP_DAYS));
        }}
      >
        {copy.earlier}
      </Button>
      <Button
        icon={VERBS.next}
        variant="secondary"
        size="small"
        className={styles.quiet}
        disabled={busy || firstDay === undefined}
        onClick={() => {
          onFrom(firstDay === undefined ? undefined : addDays(firstDay, STRIP_DAYS));
        }}
      >
        {copy.later}
      </Button>
    </div>
  );
}

/** A step's name, numbered, over what it asks. */
function Step({ id, number, name }: { id: string; number: number; name: string }) {
  return (
    <h3 id={id} className={typeLook("card", styles.step)}>
      {copy.step(number, name)}
    </h3>
  );
}

/** Where add-ons are offered with the visit: those ticked, by code, whether the visit is free, and ticking one. */
interface AddOnTicks {
  readonly ticked: readonly string[];
  /** A free remake, whose add-ons are free too, as a credit's are. */
  readonly free: boolean;
  readonly onTicked: (ticked: readonly string[]) => void;
}

/** A tick an add-on, in the kit's list of ticks: "Add dye: Rs. 800 · 30 min more", or free where the visit is. */
function AddOnBoxes({ ticks, offered, busy }: { ticks: AddOnTicks; offered: VisitAvailability; busy: boolean }) {
  const free = ticks.free || offered.pays === "credit" || offered.pays === "nothing";
  return (
    <div className={styles.field}>
      <ChoiceGroup legend={copy.addOns} legendLook="hidden" disabled={busy}>
        {offered.add_ons.map((addOn) => (
          <Checkbox
            key={addOn.code}
            checked={ticks.ticked.includes(addOn.code)}
            label={copy.addOn(addOn.name, free ? null : rupees(addOn.price.amount), addOn.minutes)}
            onChange={(event) => {
              const others = ticks.ticked.filter((code) => code !== addOn.code);
              ticks.onTicked(event.target.checked ? [...others, addOn.code] : others);
            }}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
}

/**
 * What is booked: the kind of visit, a card each; add-ons, where offered; the service or hair system; a word where it is
 * not recommended.
 */
export function WhatIsBooked(props: {
  choice: Choice;
  offered: VisitAvailability;
  busy: boolean;
  /**
   * While the read for another kind runs, the services drawn are the last kind's: they keep its name and stay where
   * they are, but none can be chosen, dimming once the read is seen to take a while.
   */
  reading: Reading;
  /** Null where no add-on is offered with the visit. */
  addOns: AddOnTicks | null;
  onChoice: (choice: Choice) => void;
  onTier: (tier: string) => void;
}) {
  const { choice, offered, busy, reading, onChoice, onTier } = props;
  const otherKind = reading.drawnKind !== kindOf(choice);
  return (
    <section className={styles.section} aria-labelledby="book-kind">
      <Step id="book-kind" number={1} name={copy.kind} />
      <div className={styles.kinds} role="radiogroup" aria-labelledby="book-kind">
        {CHOICES.map((each) => (
          <ChoiceCard
            key={each}
            name="book-kind"
            checked={choice === each}
            disabled={busy}
            onChange={() => {
              onChoice(each);
            }}
          >
            {copy.kinds[each]}
          </ChoiceCard>
        ))}
      </div>
      {props.addOns !== null && !otherKind && <AddOnBoxes ticks={props.addOns} offered={offered} busy={busy} />}
      {offered.services.length > 1 && (
        <div inert={otherKind} className={otherKind && reading.slow ? styles.finding : undefined}>
          <Choose
            label={isAFitting(reading.drawnKind) ? copy.hairSystem : copy.service}
            value={reading.tier ?? offered.service.tier}
            options={offered.services.map((service) => ({ value: service.tier, label: service.name }))}
            busy={busy}
            onChoose={onTier}
          />
        </div>
      )}
      {offered.recommended !== null && offered.recommended !== offered.service.tier && (
        <InlineMessage tone="note">
          {copy.notRecommended(
            offered.services.find((service) => service.tier === offered.recommended)?.name ?? offered.recommended,
          )}
        </InlineMessage>
      )}
    </section>
  );
}

/** A day's starts under its parts of the day, each a time to choose. */
function periodsOf(day: Day | undefined): TimePeriod[] {
  if (day === undefined) return [];
  return day.windows.map((window) => ({
    name: copy.periods[window.window],
    times: day.starts
      .filter((start) => start.time >= window.start && start.time < window.end)
      .map((start) => ({ id: start.starts_at, label: clockAt(start.time), open: true })),
  }));
}

/** The fortnight's days, each with how many starts are free; none can be chosen while the booking is sent. */
const stripDays = (offered: VisitAvailability, busy: boolean) =>
  offered.days.map((each) => ({
    date: each.date,
    weekday: shortWeekday(each.date),
    number: String(Number(each.date.slice(8))),
    label: `${weekdayDate(each.date)}, ${copy.free(each.starts.length)}`,
    open: each.starts.length > 0 && !busy,
    note: copy.free(each.starts.length),
  }));

/**
 * When and with whom: the day, from the strip, with the buttons that move it; its time, under its part of the day; and
 * the technician.
 */
export function WhenAndWho({
  offered,
  slot,
  chosen,
  busy,
  reading,
  from,
  onFrom,
  onPick,
}: {
  offered: VisitAvailability;
  slot: ReturnType<typeof slotOf>;
  /** The start chosen, or the first in the window asked for; null until one is. */
  chosen: string | null;
  busy: boolean;
  /**
   * While the read for these choices runs, the days and times drawn are another's: they stay where they are, so
   * nothing jumps, but none can be chosen, as none may be free for these; once the read is seen to take a while,
   * they dim and it is said.
   */
  reading: Reading;
  /** The first day asked for, before the strip moved, and moving it. */
  from: string | undefined;
  onFrom: (from: string | undefined) => void;
  onPick: (next: Partial<Picked>) => void;
}) {
  const { day, technicians, technician } = slot;
  // Sending, the days say so by their own look; the times have none for it, so they dim.
  const timeLook = classes(styles.section, (reading.slow || busy) && styles.finding);
  // A fortnight's squares, a week to a row, are too narrow on a phone for a day's word: there they scroll, as the
  // app's do.
  const phone = useIsPhone();
  return (
    <>
      <VisuallyHidden role="status">{reading.slow ? copy.loading : ""}</VisuallyHidden>
      <section className={styles.section} aria-labelledby="book-day">
        {/* The buttons that move the strip stay live through its read, so the one pressed keeps the focus. */}
        <div inert={reading.finding} className={classes(styles.read, reading.slow && styles.finding)}>
          <Step id="book-day" number={2} name={copy.day} />
          <DateStrip
            name="book-day"
            labelledBy="book-day"
            days={stripDays(offered, busy)}
            scrolls={phone}
            chosen={day?.date ?? null}
            onChoose={(date) => {
              onPick({ date, start: undefined, window: undefined });
            }}
          />
        </div>
        <StripButtons busy={busy} from={from} firstDay={offered.days[0]?.date} onFrom={onFrom} />
      </section>
      <section inert={reading.finding || busy} className={timeLook} aria-labelledby="book-time">
        <Step id="book-time" number={3} name={copy.time} />
        {day === undefined ? (
          <p className={typeLook("body", styles.note)}>{copy.noDays}</p>
        ) : (
          <>
            <TimeChoice
              name="book-time"
              labelledBy="book-time"
              periods={periodsOf(day)}
              chosen={chosen}
              fullWord={copy.full}
              takenWord={copy.taken}
              onChoose={(start) => {
                // Their own time stands in place of the window asked for, which would pick another once it goes.
                onPick({ start, window: undefined });
              }}
            />
            <Choose
              label={copy.technician}
              value={technician}
              options={[
                { value: "", label: copy.anyone },
                ...technicians.map((each) => ({
                  value: each.id,
                  label: copy.withDrive(each.name, each.added_drive_minutes),
                })),
              ]}
              busy={busy}
              onChoose={(next) => {
                onPick({ technician: next });
              }}
            />
          </>
        )}
      </section>
    </>
  );
}
