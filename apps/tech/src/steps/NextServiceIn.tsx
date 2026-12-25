// At a service visit's close, the client's own days to their next service, with that day beneath
// (docs/decisions/0429-a-clients-own-service-interval.md): the same count as a consumable's (./Consumables.tsx).
import { ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { Field, NumberInput } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { SectionHead } from "@maneman/ui/SectionHead";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { isServiceEveryDays, SERVICE_EVERY_DAYS } from "@rules/policy/packages.ts";
import { useId, useState } from "react";
import type { Job, OutcomeRequest } from "../api.ts";
import type { Queued } from "../store/outbox.ts";
import { steps as copy } from "../content.ts";
import { daysAfter, todayInIndia } from "../lib/when.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./steps.module.css";
import consumables from "./consumables.module.css";
import styles from "./outcome.module.css";

type ServiceEvery = NonNullable<Job["service_every"]>;

/** Their days as the close starts: their own, else their package's. */
const daysNow = (every: ServiceEvery): number => every.own ?? every.package;

/** The most their days may be. A card kept on the phone may carry none: the package's limit then. */
const mostOf = (every: ServiceEvery): number => (isServiceEveryDays(every.most) ? every.most : SERVICE_EVERY_DAYS.max);

const isDaysFor = (every: ServiceEvery, days: number): boolean => isServiceEveryDays(days, mostOf(every));

/**
 * What the close sends for the days: nothing where they are as they were, null where they are back to their package's.
 * Days outside 7 to the most never go: the close waits for them to be put right.
 */
function daysToSend(every: ServiceEvery, days: number): number | null | undefined {
  if (days === daysNow(every)) return undefined;
  return days === every.package ? null : days;
}

/** The line under the count: the day it falls on, and against what. */
function lineOf(every: ServiceEvery, days: number, visitDay: string): string {
  if (!isDaysFor(every, days)) return copy.outcome.daysBetween(SERVICE_EVERY_DAYS.min, mostOf(every));
  const day = daysAfter(visitDay, days);
  if (days !== daysNow(every)) return copy.outcome.wasDays(day, daysNow(every));
  return days === every.package ? copy.outcome.packageUsual(day) : copy.outcome.packageIs(day, every.package);
}

function Figure({ days, most, onChange }: { days: number; most: number; onChange: (days: number) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const done = () => {
    const typed = Number.parseInt(typing ?? "", 10);
    if (Number.isFinite(typed)) onChange(Math.min(999, Math.max(0, typed)));
    setTyping(null);
  };
  if (typing === null) {
    return (
      <Button
        variant="outline"
        size="control"
        className={shared.number}
        aria-label={copy.outcome.typeDays}
        onClick={() => {
          setTyping(String(days));
        }}
      >
        {days}
      </Button>
    );
  }
  return (
    <Field label={copy.outcome.typeDays} labelHidden>
      {(control) => (
        <NumberInput
          {...control}
          autoFocus
          className={shared.number}
          inputMode="numeric"
          min={SERVICE_EVERY_DAYS.min}
          max={most}
          value={typing}
          onChange={(event) => {
            setTyping(event.target.value);
          }}
          onBlur={done}
          onKeyDown={(event) => {
            if (event.key === "Enter") done();
          }}
        />
      )}
    </Field>
  );
}

function NextServiceIn({
  job,
  every,
  days,
  onChange,
}: {
  job: Job;
  every: ServiceEvery;
  days: number;
  onChange: (days: number) => void;
}) {
  const said = useId();
  const head = useId();
  const visitDay = todayInIndia(new Date(job.starts_at));
  const step = (by: 1 | -1) => {
    onChange(Math.min(mostOf(every), Math.max(SERVICE_EVERY_DAYS.min, days + by)));
  };
  return (
    <section aria-labelledby={head}>
      <SectionHead id={head} size="list" title={copy.outcome.nextService} className={styles.summaryHead} />
      <ul className={shared.list}>
        <li className={shared.count}>
          <span className={shared.countLabel}>
            {copy.outcome.daysFromNow}
            <span
              className={
                isDaysFor(every, days) ? typeLook("body", shared.countUnit) : typeLook("body", shared.countOver)
              }
            >
              {lineOf(every, days, visitDay)}
            </span>
          </span>
          <span className={shared.stepper}>
            <IconButton
              edged
              className={consumables.step}
              d={ICONS.minus}
              size="md"
              weight="heavy"
              label={copy.outcome.dayFewer}
              aria-describedby={said}
              onClick={() => {
                step(-1);
              }}
            />
            <Figure days={days} most={mostOf(every)} onChange={onChange} />
            <IconButton
              edged
              className={consumables.step}
              d={ICONS.plus}
              size="md"
              weight="heavy"
              label={copy.outcome.dayMore}
              aria-describedby={said}
              onClick={() => {
                step(1);
              }}
            />
            <VisuallyHidden id={said} role="status">
              {copy.outcome.daysNow(days)}
            </VisuallyHidden>
          </span>
        </li>
      </ul>
    </section>
  );
}

/** The days a refused close sent, so putting it right starts from them; null where it sent none, or followed the package. */
function daysSent(refused: Queued | null): number | null {
  const sent = refused?.body as { service_every_days?: unknown } | null | undefined;
  return typeof sent?.service_every_days === "number" ? sent.service_every_days : null;
}

/**
 * The days at a service visit's close: the section to draw, the close's body with them added where changed, and the
 * close held while they are outside 7 to the most. At any other visit, nothing drawn and nothing added.
 */
export function useNextService(job: Job, refused: Queued | null) {
  const every = job.service_every;
  const [days, setDays] = useState(() => daysSent(refused) ?? (every === null ? 0 : daysNow(every)));
  const daysWrong = every !== null && !isDaysFor(every, days);
  const add = (body: OutcomeRequest): OutcomeRequest => {
    const given = every === null ? undefined : daysToSend(every, days);
    return given === undefined ? body : { ...body, service_every_days: given };
  };
  const section = every === null ? null : <NextServiceIn job={job} every={every} days={days} onChange={setDays} />;
  // Days outside 7 to the most hold the close until they are put right, and say so above it.
  const held = (ready: boolean, unfinished: string) =>
    daysWrong ? { ready: false, unfinished: copy.outcome.fixDays } : { ready, unfinished };
  return { add, held, section };
}
