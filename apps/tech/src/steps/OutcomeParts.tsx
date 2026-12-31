// The outcome's result and its summary (docs/prompts/tech-redesign.md, "Outcome"; ./Outcome.tsx): Done or Partly done
// as radio rows under their heading, a consultation's question in the same form, and what the close sends.

import { Card } from "@maneman/ui/Card";
import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { SectionHead } from "@maneman/ui/SectionHead";
import type { Job } from "../api.ts";
import { badges, oneVisit, steps as copy } from "../content.ts";
import { IN_A_SET } from "../lib/sets.ts";
import { fitsNothingToday } from "../lib/progress.ts";
import type { Queued } from "../store/outbox.ts";
import { paidAndKept } from "./fit-approval-standing.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { AddOns } from "./AddOns.tsx";
import { ChangedLink } from "./ClosedParts.tsx";
import { changedAt } from "./own-patch-standing.ts";

/** The result, Done or Partly done, as radio rows under its heading (docs/prompts/tech-redesign.md, "Outcome"). */
export function Result(props: {
  chosen: "done" | "partial" | null;
  /** What a press found missing: "" for no result picked, else what Done waits for. */
  missed: string | null;
  onChoose: (value: "done" | "partial") => void;
}) {
  const options = [
    ["done", copy.outcome.done],
    ["partial", copy.outcome.partial],
  ] as const;
  return (
    <Card>
      <ChoiceGroup legend={copy.outcome.result} legendLook="title" ruled error={props.missed}>
        {options.map(([value, label]) => (
          <Radio
            key={value}
            name="result"
            label={label}
            checked={props.chosen === value}
            onChange={() => {
              props.onChoose(value);
            }}
          />
        ))}
      </ChoiceGroup>
    </Card>
  );
}

/** A consultation's one question, as the prototype asks it at once: "Going ahead with a fit?", Yes or Not now. */
export function GoingAheadRows(props: {
  answer: boolean | null;
  missed: string | null;
  onAnswer: (value: boolean) => void;
}) {
  const options = [
    [true, copy.outcome.yes],
    [false, copy.outcome.notNow],
  ] as const;
  return (
    <ChoiceGroup legend={copy.outcome.goingAhead} legendLook="title" ruled error={props.missed}>
      {options.map(([value, label]) => (
        <Radio
          key={String(value)}
          name="going-ahead"
          label={label}
          checked={props.answer === value}
          onChange={() => {
            props.onAnswer(value);
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

/**
 * How the visit is paid, by its badge; a one visit paid in the app before the fit, by its approval: paid, or nothing to
 * pay, and else no row, as nothing is paid at the visit (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). One
 * that fits nothing today has no row either: the close gives a payment back, or leaves it to ops. Nor has a demo changed
 * into a service, whose link stands by itself.
 */
export function paymentOf(job: Job, queued: readonly Queued[]): string | null {
  if (changedAt(job) !== null) return null;
  if (!job.pay_before_fit) return badges[job.badge];
  if (fitsNothingToday(job, queued)) return null;
  const approval = job.fit_approval;
  if (paidAndKept(approval)) return oneVisit.linkPaid;
  return approval?.state === "free" ? badges.free : null;
}

/** What the close sends, before it goes: whose visit, how it is paid, and the photographs and where they stand. */
export function Summary({ job }: { job: Job }) {
  const { events, frames, lost } = useOutbox();
  const waiting = frames.filter((frame) => frame.job_id === job.id).length;
  const sets = job.progress.steps_done.filter((step) => step === "before_photos" || step === "after_photos").length;
  const taken = sets * IN_A_SET + waiting;
  // How many alone once the phone has stopped saving: none can then be said to be on its way.
  const going = lost ? String(taken) : copy.outcome.uploading(taken);
  const photos = waiting > 0 ? going : copy.outcome.photosSent(taken);
  const rows = [
    [copy.outcome.client, job.client?.name ?? null],
    [copy.outcome.payment, paymentOf(job, events)],
    [copy.outcome.photos, photos],
  ] as const;
  return (
    <>
      <Card as="section" labelledBy="outcome-summary">
        <SectionHead id="outcome-summary" title={copy.outcome.summary} stands="plain" />
        <DescriptionList>
          {rows.map(([name, value]) => (value === null ? null : <Fact key={name} term={name} details={value} />))}
        </DescriptionList>
      </Card>
      <ChangedLink job={job} />
      <AddOns job={job} />
    </>
  );
}
