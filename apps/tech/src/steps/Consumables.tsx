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
//
// Opened again it stands at the last counts this phone gave (../store/counts.ts), since the kit moves by the difference
// between what is sent and what was sent before.

import { ICONS } from "@maneman/brand/icons";
import { Card } from "@maneman/ui/Card";
import { useAsync } from "@maneman/ui/useAsync";
import { useMissing } from "@maneman/ui/useMissing";
import { Button } from "@maneman/ui/Button";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Sheet } from "@maneman/ui/Sheet";
import { Stepper } from "@maneman/ui/Stepper";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { fitsNothingToday } from "../lib/progress.ts";
import { byCode, type Counts, sameCounts } from "../store/counts.ts";
import { lastCounts, type LastCounts } from "../store/deliver-counts.ts";
import { needsReason, shortfallOf, SHORT_REASONS, type ShortReason } from "@rules/policy/consumable-shortfall.ts";
import { Chips, NoteCard } from "./ProfileFields.tsx";
import { stoppedOf } from "./stopped.ts";

type Offered = Job["consumables"][number];

const NONE_TAKEN: ReadonlyMap<string, number> = new Map();

/** The stepper stops here, as the API does. */
const MOST = 999;

/** What one tap moves a measure by, landing on its own figures: solvent goes in fives, tape strips one at a time. */
const STEP_BY_UNIT: Readonly<Record<string, number>> = { ml: 5, g: 5 };

/** One consumable: its name, what is expected and what the kit holds, and its count. */
function Counted({
  consumable,
  count,
  taken,
  onChange,
}: {
  consumable: Offered;
  count: number;
  /** What this visit has already taken of it, which the kit's own figure leaves out. */
  taken: number;
  onChange: (count: number) => void;
}) {
  // The console's name, in the language now where the catalog holds it ("Tape strips").
  const name = theirs(sayKnown(consumable.name));
  const { unit } = consumable;
  const step = STEP_BY_UNIT[unit] ?? 1;
  return (
    <li className={shared.count}>
      <span className={shared.countLabel}>
        {sayKnown(consumable.name)}
        <span className={typeLook("body", shared.countUnit)}>
          {copy.consumables.unit(consumable.unit, consumable.expected)}
        </span>
        <span
          className={
            count > consumable.in_kit + taken ? typeLook("body", shared.countOver) : typeLook("body", shared.countUnit)
          }
        >
          {copy.consumables.inKit(consumable.in_kit, consumable.unit)}
        </span>
      </span>
      <Stepper
        value={count}
        step={step}
        max={MOST}
        onChange={onChange}
        onType={onChange}
        typeLabel={copy.consumables.type(name)}
        lessLabel={copy.consumables.less(name, step, unit)}
        moreLabel={copy.consumables.more(name, step, unit)}
        said={copy.consumables.count(name, count)}
      />
    </li>
  );
}

/** What the steppers shown say was used, each one counted above none. */
const usedOf = (shown: readonly string[], countOf: (code: string) => number) =>
  shown.flatMap((code) => {
    const quantity = countOf(code);
    return quantity > 0 ? [{ code, quantity }] : [];
  });

/**
 * Whether the step owes a reason (src/policy/consumable-shortfall.ts), and the one picked, held to what is counted. The
 * one sent before stands until something is short that was not expected then.
 */
function useWhyShort(job: Job, items: Counts["items"], { last, expected }: LastCounts) {
  const [picked, setPicked] = useState<ShortReason | null>(null);
  const shortfall = shortfallOf({
    type: job.one_visit ? "first_fit" : (job.type ?? "service"),
    expected: job.consumables,
    used: byCode({ items }),
    total: items.reduce((sum, each) => sum + each.quantity, 0),
  });
  const owed = needsReason(shortfall);
  const isNew = shortfall.short.some((each) => expected?.includes(each.code) === false);
  const reason = owed ? (picked ?? (isNew ? null : (last?.short_reason ?? null))) : null;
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

/** "Add item", and the sheet it opens: what else the kit holds, each added at one by a tap, which shuts it. */
function AddItem({ others, onPick }: { others: readonly Offered[]; onPick: (code: string) => void }) {
  const [adding, setAdding] = useState(false);
  const shut = () => {
    setAdding(false);
  };
  return (
    <>
      <Button
        variant="secondary"
        size="control"
        icon={ICONS.plus}
        onClick={() => {
          setAdding(true);
        }}
      >
        {copy.consumables.add}
      </Button>
      {adding && (
        <Sheet title={copy.consumables.add} closeLabel={copy.addOns.dismiss} onClose={shut}>
          <ListRows label={copy.consumables.add}>
            {others.map((each) => (
              <ListRow
                key={each.code}
                title={sayKnown(each.name)}
                label={copy.consumables.addOne(theirs(sayKnown(each.name)))}
                chevron={false}
                onClick={() => {
                  onPick(each.code);
                  shut();
                }}
              />
            ))}
          </ListRows>
        </Sheet>
      )}
    </>
  );
}

/** Puts the focus on the figure of an item just added: its row is where the technician goes on. */
function useFocusOnAdded(offered: readonly Offered[]) {
  const [added, setAdded] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const name = offered.find((each) => each.code === added)?.name;
  useEffect(() => {
    if (name === undefined) return;
    const figure = copy.consumables.type(theirs(sayKnown(name)));
    list.current?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(figure)}"]`)?.focus();
  }, [name]);
  return { list, setAdded };
}

/** The step once the job is in hand: its steppers start from the job, so they are made with it. */
function Counting({
  job,
  before: kept,
  refused,
  onFinish,
  onBack,
}: {
  job: Job;
  before: LastCounts;
  refused: Queued | null;
  /** Null where nothing is new to send. */
  onFinish: (body: EventBody<"consumables"> | null) => Promise<void>;
  onBack: () => void;
}) {
  const offered = job.consumables;
  const { last, landed, doubted } = kept;
  const before = byCode(last);
  // Only what is changed or added here is held: the rest follows the card, which may be read again meanwhile.
  const [counts, setCounts] = useState(NONE_TAKEN);
  const [more, setMore] = useState<readonly string[]>([]);
  const opensAt = last === null ? new Map(offered.map((each) => [each.code, each.expected])) : before;
  const countOf = (code: string) => counts.get(code) ?? opensAt.get(code) ?? 0;
  const standing = offered.filter((each) => each.expected > 0 || (before.get(each.code) ?? 0) > 0);
  const shown = [...new Set([...standing.map((each) => each.code), ...more])];

  const { list, setAdded } = useFocusOnAdded(offered);

  const listed = shown.flatMap((code) => offered.find((each) => each.code === code) ?? []);
  const others = offered.filter((each) => !shown.includes(each.code));
  // Sent before and offered no more: it goes again as it was, or the kit would be given it back; but for one the API
  // may have refused, as ops deleted it, which would be refused at every press.
  const unlisted = (last?.items ?? []).filter((item) => !("code" in item && shown.includes(item.code)));
  const isGone = (code: string) => doubted.includes(code) && !offered.some((each) => each.code === code);
  const items = [...usedOf(shown, countOf), ...unlisted].filter((item) => !("code" in item && isGone(item.code)));
  const why = useWhyShort(job, items, kept);
  const missing = useMissing({ why: why.waiting ? "" : null });

  const isDone = job.progress.steps_done.includes("consumables");
  const taken = isDone ? byCode(landed) : NONE_TAKEN;
  const body: Counts = why.reason === null ? { items } : { items, short_reason: why.reason };
  // Sent from another phone, whose counts this one does not know: the expected ones, looked at, are no news.
  const isLookedAt = last === null && isDone && !job.sent_back.some((one) => one.kind === "consumables");
  const expected = offered.flatMap((each) => (each.expected > 0 ? [{ code: each.code, quantity: each.expected }] : []));

  return (
    <StepFrame
      job={job}
      title={copy.titles.consumables}
      missing={missing}
      notice={stoppedOf(refused, copy.corrected.other)}
      onBack={onBack}
      onAction={() => onFinish(isLookedAt && sameCounts(body, { items: expected }) ? null : body)}
    >
      {listed.length > 0 && (
        <Card>
          <ul className={shared.list} ref={list}>
            {listed.map((consumable) => (
              <Counted
                key={consumable.code}
                consumable={consumable}
                count={countOf(consumable.code)}
                taken={taken.get(consumable.code) ?? 0}
                onChange={(count) => {
                  setCounts(new Map(counts).set(consumable.code, count));
                }}
              />
            ))}
          </ul>
        </Card>
      )}
      {offered.length === 0 && <NoteCard>{copy.consumables.nothingOffered}</NoteCard>}
      {others.length > 0 && (
        <AddItem
          others={others}
          onPick={(code) => {
            setMore((was) => [...was, code]);
            setAdded(code);
            setCounts(new Map(counts).set(code, Math.max(1, countOf(code))));
          }}
        />
      )}
      <WhyShort why={why} isMissed={missing.at("why") !== null} />
    </StepFrame>
  );
}

export function Consumables({ id }: { id: string }) {
  const { loaded, retry, refused, queued, finish, back } = useStep(id, "consumables");
  const [before, readAgain] = useAsync(useCallback(() => lastCounts(id), [id]));

  if (loaded.state === "loading" || before.state === "pending") return <ScreenLoading />;
  if (loaded.state === "failed") {
    return <JobFailed failed={loaded} onRetry={retry} />;
  }
  if (before.state === "failed") return <JobFailed failed={{ requestId: null, gone: false }} onRetry={readAgain} />;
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
  return <Counting job={job} before={before.value} refused={refused} onFinish={finish} onBack={back} />;
}
