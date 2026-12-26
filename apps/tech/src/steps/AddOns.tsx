// Add-ons added on the day (docs/decisions/0431-add-ons.md), as a demo is changed into a service (./ServiceInstead.tsx):
// under All steps, those on the visit with where each stands, then one row opening the list of those it may still take,
// and a light sheet with what the chosen one takes and costs. The client agrees in their app, and its link goes then.
// Each call is asked straight, with signal; with none, the rows stay as last read.

import { ICONS } from "@maneman/brand/icons";
import { takesAddOns } from "@rules/policy/add-ons.ts";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { endsLook, Fact } from "@maneman/ui/DescriptionList";
import { InlineMessage, messageLook } from "@maneman/ui/InlineMessage";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { Sheet, SheetClose, SheetPanel } from "@maneman/ui/Sheet";
import { focusIfLost } from "@maneman/ui/arrival";
import { classes } from "@maneman/ui/classes";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { rupees } from "@maneman/web-kit/money";
import { useEffect, useId, useRef, useState } from "react";
import { api, unreachable, type AddedAddOn, type AddOnOffer, type Job } from "../api.ts";
import { closeOut, steps } from "../content.ts";
import { linkNotSent } from "../lib/link-outcome.ts";
import { apiDate, clock } from "../lib/when.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./cannot-service.module.css";
import own from "./add-ons.module.css";

const copy = steps.addOns;
const facts = steps.serviceInstead;

type Failed = keyof typeof copy.failed;

interface Read {
  readonly offered: readonly AddOnOffer[];
  readonly added: readonly AddedAddOn[];
}

const failedOf = (answer: { readonly status: number; readonly code: string }): Failed => {
  if (answer.code === "offline") return "offline";
  return unreachable(answer) ? "unknown" : "not_offered";
};

/** The next visit's time where the offer would run into it; none from an API before it said so. */
const nextOf = (offer: AddOnOffer): string | null => (typeof offer.next_at === "string" ? clock(offer.next_at) : null);

/** What the client pays for it: free where a credit or code covers it all. */
const priceOf = (price: number): string => (price === 0 ? copy.free : facts.inclGst(rupees(price)));

/**
 * The row's line, where its link is not paid, with that kept on one line: "sent · not paid" broken after "not" reads as
 * paid. The rest breaks between its words, beside Resend and Remove at any text size.
 */
function LineKept({ line: said, state }: { readonly line: string; readonly state: string }) {
  // The price's figure and its two words after it each whole, apart: "Rs. 1,500" / "incl. GST ·", never "incl." alone.
  const line = said.replace(/(\d)\u00a0(\S+) (\S+)(?= · )/, "$1 $2\u00a0$3");
  if (state !== copy.notPaid || !line.endsWith(state)) return line;
  return (
    <>
      {line.slice(0, line.length - state.length)}
      <span className={own.kept}>{state}</span>
    </>
  );
}

/** Where one on the visit stands: waiting for the client's yes, booked, agreed, or its link paid or not. */
function stateOf(addOn: AddedAddOn): string {
  if (!addOn.agreed) return copy.waiting;
  if (addOn.from === "booking") return copy.booked;
  const url = addOn.link?.url ?? null;
  if (addOn.link === null || url === null) return copy.agreed;
  return addOn.link.paid ? copy.paid : copy.notPaid;
}

/** Its link, made and sent and not paid, may be texted again. */
const mayResend = (addOn: AddedAddOn): boolean =>
  addOn.from === "visit" && (addOn.link?.url ?? null) !== null && addOn.link?.paid === false;

/** What the visit may take and has taken, read again on each change; kept as last read where no answer came. */
function useAddOns(jobId: string): readonly [Read | null, () => void] {
  const [read, setRead] = useState<Read | null>(null);
  const [times, setTimes] = useState(0);
  useEffect(() => {
    let live = true;
    void api.addOns(jobId).then((answer) => {
      if (!live) return;
      if (answer.ok) setRead(answer.body);
      // Refused: the visit is no longer under way, or not this technician's.
      else if (!unreachable(answer)) setRead(null);
    });
    return () => {
      live = false;
    };
  }, [jobId, times]);
  return [
    read,
    () => {
      setTimes((each) => each + 1);
    },
  ];
}

/** When the visit would be done with it: its minutes from its booked end, or from now where that has gone by. */
function doneBy(job: Job, minutes: number): string {
  const from = Math.max(job.ends_at === null ? 0 : Date.parse(job.ends_at), apiDate().getTime());
  return clock(new Date(from + minutes * 60_000).toISOString());
}

function AddSheet(props: {
  readonly job: Job;
  readonly offer: AddOnOffer;
  readonly problem: Failed | null;
  readonly busy: boolean;
  readonly onAdd: () => void;
  readonly onClose: () => void;
}) {
  const { job, offer, problem, busy } = props;
  const titleId = useId();
  return (
    <Sheet labelledBy={titleId} rises={false} held={busy} onClose={props.onClose}>
      <SheetClose onClose={props.onClose}>{copy.dismiss}</SheetClose>
      <SheetPanel className={styles.panel}>
        <h2 className={typeLook("section", styles.title)} id={titleId}>
          {copy.addOne(offer.name)}
        </h2>
        <dl className={classes(endsLook, styles.facts)}>
          <Fact term={facts.takes} details={facts.doneBy(offer.minutes, doneBy(job, offer.minutes))} />
          <Fact term={facts.price} details={priceOf(offer.price)} />
          {offer.price > 0 && <Fact term={facts.payment} details={facts.byLink} />}
          {offer.in_kit !== null && (
            <Fact
              term={copy.inKit}
              details={offer.in_kit <= 0 ? <span className={own.none}>{copy.noneInKit}</span> : String(offer.in_kit)}
            />
          )}
        </dl>
        {offer.late && <ProblemCard title={copy.late(nextOf(offer))} />}
        {problem !== null && <InlineMessage tone="error">{copy.failed[problem]}</InlineMessage>}
        <Button variant="primary" size="action" busy={busy} busyLabel={copy.adding} onClick={props.onAdd}>
          {copy.addOne(offer.name)}
        </Button>
      </SheetPanel>
    </Sheet>
  );
}

function ListSheet(props: {
  readonly offered: readonly AddOnOffer[];
  readonly onPick: (offer: AddOnOffer) => void;
  readonly onClose: () => void;
}) {
  const titleId = useId();
  return (
    <Sheet labelledBy={titleId} rises={false} held={false} onClose={props.onClose}>
      <SheetClose onClose={props.onClose}>{copy.dismiss}</SheetClose>
      <SheetPanel className={styles.panel}>
        <h2 className={typeLook("section", styles.title)} id={titleId}>
          {copy.add}
        </h2>
        <ListRows label={copy.label}>
          {props.offered.map((offer) => (
            <ListRow
              key={offer.code}
              title={offer.name}
              meta={copy.offerLine(priceOf(offer.price), offer.minutes, offer.in_kit)}
              chevron
              onClick={() => {
                props.onPick(offer);
              }}
            />
          ))}
        </ListRows>
      </SheetPanel>
    </Sheet>
  );
}

/** Taking one off is for good: asked once, saying what happens to what the client paid. */
function sureBody(addOn: AddedAddOn): string {
  const paid = addOn.price > 0 && (addOn.from === "booking" || addOn.link?.paid === true);
  return paid ? copy.sure.paid(rupees(addOn.price)) : copy.sure.none;
}

/** One on the visit: where it stands, Resend while its link is out and not paid, and Remove. */
function AddedRow(props: {
  readonly addOn: AddedAddOn;
  readonly busy: boolean;
  readonly removing: boolean;
  readonly onResend: () => void;
  readonly onRemove: () => void;
}) {
  const { addOn, busy, removing } = props;
  const pressed = usePressed(busy);
  return (
    <ListRow
      icon={ICONS.tick}
      title={addOn.name}
      meta={<LineKept line={copy.addedLine(priceOf(addOn.price), stateOf(addOn))} state={stateOf(addOn)} />}
      end={
        <span className={own.ends}>
          {mayResend(addOn) && (
            <Button
              variant="secondary"
              size="small"
              inRow
              aria-label={copy.resendOne(addOn.name)}
              {...pressed("resend", props.onResend)}
            >
              {copy.resend}
            </Button>
          )}
          <Button
            variant="secondary"
            size="small"
            inRow
            aria-label={removing ? copy.removingOne(addOn.name) : copy.removeOne(addOn.name)}
            busy={removing}
            busyLabel={copy.removing}
            settling={busy && !removing}
            onClick={props.onRemove}
          >
            {copy.remove}
          </Button>
        </span>
      }
    />
  );
}

/** The three calls, each asked once at a time: what adding came to, and what taking off or texting again said. */
function useCalls(jobId: string, readAgain: () => void) {
  const [problem, setProblem] = useState<Failed | null>(null);
  const [said, setSaid] = useState<{ readonly words: string; readonly time: number; readonly wrong: boolean } | null>(
    null,
  );
  // The one being taken off, whose Remove says so until the answer comes.
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const say = (words: string, wrong: boolean) => {
    setSaid((last) => ({ words, wrong, time: (last?.time ?? 0) + 1 }));
  };
  const add = (offer: AddOnOffer, added: () => void) =>
    once(async () => {
      setProblem(null);
      const answer = await api.addAddOn(jobId, offer.code);
      if (!answer.ok) {
        setProblem(failedOf(answer));
        // Refused as no longer offered: the list is read again, so it offers it no more.
        if (!unreachable(answer)) readAgain();
        return;
      }
      added();
      readAgain();
    });
  const takeOff = (addOn: AddedAddOn) =>
    once(async () => {
      setRemoving(addOn.code);
      const answer = await api.removeAddOn(jobId, addOn.code);
      setRemoving(null);
      if (answer.ok) say(copy.takenOff(addOn.name), false);
      else say(copy.failed[failedOf(answer) === "offline" ? "offline" : "unknown"], true);
      readAgain();
    });
  const resend = (addOn: AddedAddOn) =>
    once(async () => {
      const answer = await api.resendAddOnLink(jobId, addOn.code);
      const payment = closeOut.payment;
      if (answer.ok) {
        const { outcome } = answer.body;
        const words = (payment.said as Partial<Record<string, string>>)[outcome] ?? payment.failed.unknown;
        say(words, linkNotSent(outcome));
        readAgain();
      } else if (answer.code === "rate_limited") say(payment.failed.rate_limited, true);
      else say(answer.code === "offline" ? payment.failed.offline : payment.failed.unknown, true);
    });
  return { busy, removing, problem, setProblem, said, add, takeOff, resend };
}

/** Remove, asked once as the change of a demo is: for good, and what goes back or closes. */
function TakeOff(props: { readonly addOn: AddedAddOn; readonly onYes: () => void; readonly onNo: () => void }) {
  return (
    <ConfirmSheet
      onPaper
      safeLast
      title={copy.sure.title(props.addOn.name)}
      body={sureBody(props.addOn)}
      yes={copy.sure.yes}
      no={copy.sure.no}
      onYes={props.onYes}
      onNo={props.onNo}
    />
  );
}

/** On a first fit, service or replacement under way; nothing on any other visit. */
export function AddOns({ job }: { readonly job: Job }) {
  if (job.type === null || !takesAddOns(job.type)) return null;
  return <OnTheVisit job={job} />;
}

function OnTheVisit({ job }: { readonly job: Job }) {
  const [read, readAgain] = useAddOns(job.id);
  const [sheet, setSheet] = useState<"list" | AddOnOffer | null>(null);
  // Read again after a change, or a sheet closed: where the row the keyboard would go back to has gone, the screen's
  // heading takes it.
  const changed = useRef(false);
  useEffect(() => {
    if (!changed.current) return;
    changed.current = false;
    focusIfLost(document.querySelector("h1"), { preventScroll: true });
  }, [read, sheet]);
  const [taking, setTaking] = useState<AddedAddOn | null>(null);
  const calls = useCalls(job.id, () => {
    changed.current = true;
    readAgain();
  });
  // Kept while a sheet is open, so a refusal read again with nothing left stays said until it is closed.
  if (read === null || (read.offered.length === 0 && read.added.length === 0 && sheet === null)) return null;
  const close = () => {
    changed.current = true;
    setSheet(null);
    calls.setProblem(null);
  };
  return (
    <div className={own.rows}>
      <ListRows label={copy.label}>
        {read.added.map((addOn) => (
          <AddedRow
            key={addOn.code}
            addOn={addOn}
            busy={calls.busy}
            removing={calls.removing === addOn.code}
            onResend={() => void calls.resend(addOn)}
            onRemove={() => {
              setTaking(addOn);
            }}
          />
        ))}
        {read.offered.length > 0 && (
          <ListRow
            icon={ICONS.plus}
            title={copy.add}
            meta={read.offered.map((offer) => offer.name).join(", ")}
            chevron
            onClick={() => {
              setSheet("list");
            }}
          />
        )}
      </ListRows>
      {/* Here before anything is said, so a screen reader hears each answer; new words each time, so a repeat is heard. */}
      <p
        className={calls.said?.wrong === true ? messageLook({ tone: "error" }) : typeLook("secondary", own.said)}
        role="status"
      >
        {calls.said !== null && <span key={calls.said.time}>{calls.said.words}</span>}
      </p>
      {sheet === "list" && <ListSheet offered={read.offered} onPick={setSheet} onClose={close} />}
      {sheet !== null && sheet !== "list" && (
        <AddSheet
          job={job}
          offer={sheet}
          problem={calls.problem}
          busy={calls.busy}
          onAdd={() => void calls.add(sheet, close)}
          onClose={close}
        />
      )}
      {taking !== null && (
        <TakeOff
          addOn={taking}
          onYes={() => {
            setTaking(null);
            void calls.takeOff(taking);
          }}
          onNo={() => {
            setTaking(null);
          }}
        />
      )}
    </div>
  );
}
