// Step 3: what was used, with quantities. Steppers rather than number
// fields, so a gloved hand never opens a keyboard; a measure steps by five, and
// a tap on the figure types it, for the count no stepper reaches quickly.
//
// The consumables are ops', set in the console and read with the job, which the
// phone keeps for a basement (docs/decisions/0087-consumables-and-stock.md). A
// stepper stands for each one the visit's service is expected to use, already
// at what it expects; "Add another" gives a stepper for any other one. The step
// sends each by its code, and "none used" is an answer too: an empty list.
//
// Each count is said as it changes, and each stepper names the count it
// changes, so a screen reader hears "Tape strips: 2" rather than nothing.

import { IconButton } from "@maneman/ui/IconButton";
import { ICONS } from "@maneman/brand/icons";
import { Card } from "@maneman/ui/Card";
import { useMissing } from "@maneman/ui/useMissing";
import { Button } from "@maneman/ui/Button";
import { Field, NumberInput } from "@maneman/ui/Field";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useId, useState } from "react";
import type { EventBody, Job } from "../api.ts";
import { steps as copy } from "../content.ts";
import { sayKnown, theirs } from "../lang/index.ts";
import { JobFailed } from "../frame/JobFailed.tsx";
import { ScreenLoading } from "../frame/States.tsx";
import type { Queued } from "../store/outbox.ts";
import { StepFrame } from "./StepFrame.tsx";
import { useStep } from "./useStep.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./steps.module.css";
import styles from "./consumables.module.css";
import { fitsNothingToday } from "../lib/progress.ts";
import { needsReason, shortfallOf, SHORT_REASONS, type ShortReason } from "@rules/policy/consumable-shortfall.ts";
import { Chips } from "./ProfileFields.tsx";
import { stoppedOf } from "./stopped.ts";

type Offered = Job["consumables"][number];

/** The stepper stops here, as the API does. */
const MOST = 999;

/** What one tap moves a measure by: solvent is used in fives of millilitres, tape strips one at a time. */
const STEP_BY_UNIT: Readonly<Record<string, number>> = { ml: 5, g: 5 };

/** One step on from a count, landing on the step's own figures: 12 ml goes up to 15 and down to 10. */
function stepped(count: number, step: number, by: 1 | -1): number {
  const next = by > 0 ? Math.floor(count / step) * step + step : Math.ceil(count / step) * step - step;
  return Math.min(MOST, Math.max(0, next));
}

/** The count, which a tap turns into a box to type it in; what is typed counts once the box is left. */
function Figure({ name, count, onChange }: { name: string; count: number; onChange: (count: number) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const done = () => {
    const typed = Number.parseInt(typing ?? "", 10);
    if (Number.isFinite(typed)) onChange(Math.min(MOST, Math.max(0, typed)));
    setTyping(null);
  };
  if (typing === null) {
    return (
      <Button
        variant="secondary"
        size="control"
        className={shared.number}
        aria-label={copy.consumables.type(theirs(name))}
        onClick={() => {
          setTyping(String(count));
        }}
      >
        {count}
      </Button>
    );
  }
  return (
    <Field label={copy.consumables.type(theirs(name))} labelHidden>
      {(control) => (
        <NumberInput
          {...control}
          autoFocus
          className={shared.number}
          inputMode="numeric"
          min={0}
          max={MOST}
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

/** What a refused step sent, by code, so the technician corrects it rather than counting again. */
function sentBefore(refused: Queued | null): Map<string, number> | null {
  const items = (refused?.body as { items?: unknown } | null | undefined)?.items;
  if (!Array.isArray(items)) return null;
  return new Map(
    items.flatMap((item: unknown) => {
      const line = item as { code?: unknown; quantity?: unknown };
      return typeof line.code === "string" && typeof line.quantity === "number" ? [[line.code, line.quantity]] : [];
    }),
  );
}

function Stepper({
  consumable,
  count,
  onChange,
}: {
  consumable: Offered;
  count: number;
  onChange: (count: number) => void;
}) {
  const said = useId();
  // The console's name, in the language now where the catalog holds it ("Tape strips").
  const name = sayKnown(consumable.name);
  const { unit } = consumable;
  const step = STEP_BY_UNIT[unit] ?? 1;
  const change = (by: 1 | -1) => {
    onChange(stepped(count, step, by));
  };
  return (
    <li className={shared.count}>
      <span className={shared.countLabel}>
        {name}
        <span className={typeLook("body", shared.countUnit)}>
          {copy.consumables.unit(consumable.unit, consumable.expected)}
        </span>
        <span
          className={
            count > consumable.in_kit ? typeLook("body", shared.countOver) : typeLook("body", shared.countUnit)
          }
        >
          {copy.consumables.inKit(consumable.in_kit, consumable.unit)}
        </span>
      </span>
      <span className={shared.stepper}>
        <IconButton
          edged
          className={styles.step}
          d={ICONS.minus}
          label={copy.consumables.less(theirs(name), step, unit)}
          aria-describedby={said}
          onClick={() => {
            change(-1);
          }}
        />
        <Figure name={name} count={count} onChange={onChange} />
        <IconButton
          edged
          className={styles.step}
          d={ICONS.plus}
          label={copy.consumables.more(theirs(name), step, unit)}
          aria-describedby={said}
          onClick={() => {
            change(1);
          }}
        />
        <VisuallyHidden id={said} role="status">
          {copy.consumables.count(theirs(name), count)}
        </VisuallyHidden>
      </span>
    </li>
  );
}

/** What else the kit holds, each one tap to add to the visit's use. */
function Picks({
  others,
  onPick,
}: {
  others: readonly { readonly code: string; readonly name: string }[];
  onPick: (code: string) => void;
}) {
  return (
    <ul className={shared.picks}>
      {others.map((each) => (
        <li key={each.code}>
          <Button
            variant="secondary"
            size="control"
            className={shared.pick}
            aria-label={copy.consumables.addOne(theirs(sayKnown(each.name)))}
            onClick={() => {
              onPick(each.code);
            }}
          >
            {sayKnown(each.name)}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** What the steppers shown say was used, each one counted above none. */
const usedOf = (shown: readonly string[], counts: ReadonlyMap<string, number>) =>
  shown.flatMap((code) => {
    const quantity = counts.get(code) ?? 0;
    return quantity > 0 ? [{ code, quantity }] : [];
  });

/** Whether the step owes a reason (src/policy/consumable-shortfall.ts), and the one picked, held to what is counted. */
function useWhyShort(job: Job, used: readonly { readonly code: string; readonly quantity: number }[]) {
  const [picked, setPicked] = useState<ShortReason | null>(null);
  const shortfall = shortfallOf({
    type: job.one_visit ? "first_fit" : (job.type ?? "service"),
    expected: job.consumables,
    used: new Map(used.map((each) => [each.code, each.quantity])),
    total: used.reduce((sum, each) => sum + each.quantity, 0),
  });
  const owed = needsReason(shortfall);
  const reason = owed ? picked : null;
  return { owed, short: shortfall.short.length > 0, reason, waiting: owed && reason === null, pick: setPicked };
}

/** Why less was used than expected, or nothing: one tap, for ops' check of the kit. */
function WhyShort({ why, isMissed }: { why: ReturnType<typeof useWhyShort>; isMissed: boolean }) {
  if (!why.owed) return null;
  return (
    <Chips
      title={why.short ? copy.consumables.whyShort : copy.consumables.whyNone}
      options={SHORT_REASONS.map((id) => ({ id, label: copy.consumables.shortReasons[id] }))}
      isChosen={(id) => id === why.reason}
      onChoose={why.pick}
      isMissed={isMissed}
    />
  );
}

/** "Add item", and what it opens: an item picked shuts it. */
function AddItem({ others, onPick }: Parameters<typeof Picks>[0]) {
  const [adding, setAdding] = useState(false);
  return (
    <Card>
      <Button
        variant="secondary"
        size="small"
        inRow
        icon={ICONS.plus}
        aria-expanded={adding}
        onClick={() => {
          setAdding(!adding);
        }}
      >
        {copy.consumables.add}
      </Button>
      {adding && (
        <Picks
          others={others}
          onPick={(code) => {
            onPick(code);
            setAdding(false);
          }}
        />
      )}
    </Card>
  );
}

/** The step once the job is in hand: its steppers start from the job, so they are made with it. */
function Counting({
  job,
  refused,
  onFinish,
  onBack,
}: {
  job: Job;
  refused: Queued | null;
  onFinish: (body: EventBody<"consumables">) => Promise<void>;
  onBack: () => void;
}) {
  const offered = job.consumables;
  const before = sentBefore(refused);
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(
    () => before ?? new Map(offered.map((each) => [each.code, each.expected])),
  );
  const [shown, setShown] = useState<readonly string[]>(() =>
    offered.filter((each) => each.expected > 0 || (before?.get(each.code) ?? 0) > 0).map((each) => each.code),
  );

  const listed = shown.flatMap((code) => offered.find((each) => each.code === code) ?? []);
  const others = offered.filter((each) => !shown.includes(each.code));
  const used = usedOf(shown, counts);
  const why = useWhyShort(job, used);
  const missing = useMissing({ why: why.waiting ? "" : null });

  return (
    <StepFrame
      job={job}
      title={copy.titles.consumables}
      missing={missing}
      notice={stoppedOf(refused, copy.corrected.other)}
      onBack={onBack}
      onAction={() => onFinish(why.reason === null ? { items: used } : { items: used, short_reason: why.reason })}
    >
      {listed.length > 0 && (
        <Card>
          <ul className={shared.list}>
            {listed.map((consumable) => (
              <Stepper
                key={consumable.code}
                consumable={consumable}
                count={counts.get(consumable.code) ?? 0}
                onChange={(count) => {
                  setCounts(new Map(counts).set(consumable.code, count));
                }}
              />
            ))}
          </ul>
        </Card>
      )}
      {offered.length === 0 && (
        <Card>
          <p className={typeLook("body", shared.note)}>{copy.consumables.nothingOffered}</p>
        </Card>
      )}
      {others.length > 0 && (
        <AddItem
          others={others}
          onPick={(code) => {
            setShown([...shown, code]);
            setCounts(new Map(counts).set(code, Math.max(1, counts.get(code) ?? 0)));
          }}
        />
      )}
      <WhyShort why={why} isMissed={missing.at("why") !== null} />
    </StepFrame>
  );
}

export function Consumables({ id }: { id: string }) {
  const { loaded, retry, refused, queued, finish, back } = useStep(id, "consumables");

  if (loaded.state === "loading") return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }
  // A consultation and fit that fitted nothing today, declined or booked for later, is counted as the consultation it
  // ends as: nothing is expected of the kit, and nothing used asks no reason, as the API asks none.
  const job = fitsNothingToday(loaded.value, queued)
    ? {
        ...loaded.value,
        one_visit: false,
        type: "consultation" as const,
        consumables: loaded.value.consumables.map((each) => ({ ...each, expected: 0 })),
      }
    : loaded.value;
  return <Counting job={job} refused={refused} onFinish={finish} onBack={back} />;
}
