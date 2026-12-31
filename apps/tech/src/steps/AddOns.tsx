// Add-ons added on the day (docs/decisions/0431-add-ons.md), as a demo is changed into a service (./ServiceInstead.tsx):
// under All steps, those on the visit with where each stands, then one row opening a sheet: those it may still take, then
// what the chosen one takes and costs. The client agrees in their app, and its link goes then.
// Each call is asked straight, with signal; with none, the rows stay as last read.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { takesAddOns } from "@rules/policy/add-ons.ts";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Icon } from "@maneman/ui/Icon";
import { StepMark } from "@maneman/ui/StepMark";
import { messageLook } from "@maneman/ui/InlineMessage";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { focusIfLost } from "@maneman/ui/arrival";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { rupees } from "@maneman/web-kit/money";
import { useEffect, useRef, useState } from "react";
import { api, unreachable, type AddedAddOn, type AddOnOffer, type Job } from "../api.ts";
import { closeOut, steps } from "../content.ts";
import { linkNotSent } from "../lib/link-outcome.ts";
import { typeLook } from "@maneman/ui/type";
import { AddSheet, priceOf, type Failed } from "./AddOnSheet.tsx";
import own from "./add-ons.module.css";

const copy = steps.addOns;

interface Read {
  readonly offered: readonly AddOnOffer[];
  readonly added: readonly AddedAddOn[];
}

const failedOf = (answer: { readonly status: number; readonly code: string }): Failed => {
  if (answer.code === "offline") return "offline";
  return unreachable(answer) ? "unknown" : "not_offered";
};

/**
 * The row's line, where its link is not paid, with that kept on one line: "sent · not paid" broken after "not" reads as
 * paid. The rest breaks between its words, beside Resend and Remove at any text size.
 */
function LineKept({ line: said, state }: { readonly line: string; readonly state: string }) {
  // The price's figure and its two words after it each whole, apart: "Rs. 1,500" / "incl. GST ·", never "incl." alone.
  const line = said.replace(/(\d)\u00a0(\S+) (\S+)(?= · )/, "$1 $2\u00a0$3");
  if (!line.endsWith(state)) return line;
  // A dot ends the line before the break, never a line of its own.
  const before = line.slice(0, line.length - state.length).replaceAll(" ·", "\u00a0·");
  return (
    <>
      {before}
      <span className={state === copy.notPaid ? own.kept : undefined}>{state}</span>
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

/** Taking one off is for good: asked once, saying what happens to what the client paid. */
function sureBody(addOn: AddedAddOn): string {
  const paid = addOn.price > 0 && (addOn.from === "booking" || addOn.link?.paid === true);
  return paid ? copy.sure.paid(rupees(addOn.price)) : copy.sure.none;
}

/** One on the visit: where it stands, Resend while its link is out and not paid, and Remove. */
function AddedRow(props: {
  readonly addOn: AddedAddOn;
  readonly busy: boolean;
  readonly onResend: () => void;
  readonly onRemove: () => void;
}) {
  const { addOn, busy } = props;
  const pressed = usePressed(busy);
  return (
    <ListRow
      mark={<StepMark state={addOn.agreed ? "done" : "todo"} />}
      title={addOn.name}
      meta={<LineKept line={copy.addedLine(priceOf(addOn.price), stateOf(addOn))} state={stateOf(addOn)} />}
      end={
        <span className={own.ends}>
          {mayResend(addOn) && (
            <Button
              variant="secondary"
              size="small"
              inRow
              inPair
              className={own.resend}
              aria-label={copy.resendOne(addOn.name)}
              {...pressed("resend", props.onResend)}
            >
              {copy.resend}
            </Button>
          )}
          <Button
            variant="secondary"
            size="control"
            className={own.bin}
            aria-label={copy.removeOne(addOn.name)}
            settling={busy}
            onClick={props.onRemove}
          >
            <Icon d={ACTION_ICONS.trash} size="md" />
          </Button>
        </span>
      }
    />
  );
}

/** Those on the visit, then the row that opens what it may still take. */
function Rows(props: {
  readonly read: Read;
  readonly busy: boolean;
  readonly onResend: (addOn: AddedAddOn) => void;
  readonly onRemove: (addOn: AddedAddOn) => void;
  readonly onList: () => void;
}) {
  const { added, offered } = props.read;
  return (
    <ListRows label={copy.label}>
      {added.map((addOn) => (
        <AddedRow
          key={addOn.code}
          addOn={addOn}
          busy={props.busy}
          onResend={() => {
            props.onResend(addOn);
          }}
          onRemove={() => {
            props.onRemove(addOn);
          }}
        />
      ))}
      {offered.length > 0 && (
        <ListRow
          icon={ICONS.plus}
          title={copy.add}
          meta={offered.map((offer) => offer.name).join(", ")}
          chevron
          onClick={props.onList}
        />
      )}
    </ListRows>
  );
}

/** The three calls, each asked once at a time: what adding came to, and what taking off or texting again said. */
function useCalls(jobId: string, readAgain: () => void) {
  const [problem, setProblem] = useState<Failed | null>(null);
  const [said, setSaid] = useState<{ readonly words: string; readonly time: number; readonly wrong: boolean } | null>(
    null,
  );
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
  /** Null once it is off, or why it is not. */
  const takeOff = async (addOn: AddedAddOn): Promise<string | null> => {
    const came: { refused: string | null } = { refused: null };
    await once(async () => {
      const answer = await api.removeAddOn(jobId, addOn.code);
      if (answer.ok) say(copy.takenOff(addOn.name), false);
      else came.refused = copy.failed[failedOf(answer) === "offline" ? "offline" : "unknown"];
      readAgain();
    });
    return came.refused;
  };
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
  return { busy, problem, setProblem, said, add, takeOff, resend };
}

/** Remove, asked once as the change of a demo is: for good, and what goes back or closes. */
function TakeOff(props: {
  readonly addOn: AddedAddOn;
  readonly onTake: () => Promise<string | null>;
  readonly onClose: () => void;
}) {
  const take = async () => {
    const refused = await props.onTake();
    if (refused === null) props.onClose();
    return refused;
  };
  return (
    <ConfirmSheet
      act="add-on.remove"
      tone="danger"
      title={copy.sure.title(props.addOn.name)}
      body={sureBody(props.addOn)}
      yes={copy.sure.yes}
      sending={copy.removing}
      no={copy.sure.no}
      onYes={take}
      onNo={props.onClose}
    />
  );
}

/** On a first fit, service or replacement under way; nothing on any other visit. */
export function AddOns({ job }: { readonly job: Job }) {
  if (job.type === null || !takesAddOns(job.type)) return null;
  return <OnTheVisit job={job} />;
}

/** Puts the focus on the row of one just added, once the visit is read again with it. */
function useFocusOnAdded(read: Read | null) {
  const rows = useRef<HTMLDivElement>(null);
  const added = useRef<string | null>(null);
  useEffect(() => {
    const name = read?.added.find((each) => each.code === added.current)?.name;
    if (name === undefined) return;
    added.current = null;
    const remove = rows.current?.querySelector(`[aria-label="${CSS.escape(copy.removeOne(name))}"]`);
    const row = remove?.closest("li");
    if (row === null || row === undefined) return;
    row.tabIndex = -1;
    row.focus();
  }, [read]);
  return { rows, added };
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
  const { rows, added } = useFocusOnAdded(read);
  const [taking, setTaking] = useState<AddedAddOn | null>(null);
  const calls = useCalls(job.id, () => {
    changed.current = true;
    readAgain();
  });
  // Read again under the open list with nothing left to offer: it goes, never an empty sheet.
  if (sheet === "list" && read?.offered.length === 0) setSheet(null);
  // Kept while a sheet is open, so a refusal read again with nothing left stays said until it is closed.
  if (read === null || (read.offered.length === 0 && read.added.length === 0 && sheet === null)) return null;
  const close = () => {
    changed.current = true;
    setSheet(null);
    calls.setProblem(null);
  };
  return (
    <Card>
      <div className={own.rows} ref={rows}>
        <Rows
          read={read}
          busy={calls.busy}
          onResend={(addOn) => void calls.resend(addOn)}
          onRemove={setTaking}
          onList={() => {
            setSheet("list");
          }}
        />
        {/* Here before anything is said, so a screen reader hears each answer; new words each time, so a repeat is heard. */}
        <p
          className={calls.said?.wrong === true ? messageLook({ tone: "error" }) : typeLook("secondary", own.said)}
          role="status"
        >
          {calls.said !== null && <span key={calls.said.time}>{calls.said.words}</span>}
        </p>
        {sheet !== null && (
          <AddSheet
            job={job}
            offered={read.offered}
            picked={sheet === "list" ? null : sheet}
            problem={calls.problem}
            busy={calls.busy}
            onPick={(offer) => {
              setSheet(offer ?? "list");
              calls.setProblem(null);
            }}
            onAdd={(offer) =>
              void calls.add(offer, () => {
                added.current = offer.code;
                close();
              })
            }
            onClose={close}
          />
        )}
        {taking !== null && (
          <TakeOff
            addOn={taking}
            onTake={() => calls.takeOff(taking)}
            onClose={() => {
              setTaking(null);
            }}
          />
        )}
      </div>
    </Card>
  );
}
