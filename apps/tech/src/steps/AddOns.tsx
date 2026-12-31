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
import type { Problem } from "../frame/NotDone.tsx";
import { useSession } from "../session.ts";
import { Refused, useCame } from "./Refused.tsx";
import { AddSheet, priceOf } from "./AddOnSheet.tsx";
import own from "./add-ons.module.css";

const copy = steps.addOns;

interface Read {
  readonly offered: readonly AddOnOffer[];
  readonly added: readonly AddedAddOn[];
}

type Failed = keyof typeof copy.failed;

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
  const { noNetwork } = useSession();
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
              {...pressed("resend", props.onResend, noNetwork)}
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
            disabled={noNetwork}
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
  /** Why the last press did not go, and of which add-on. */
  const came = useCame<Problem & { readonly code: string }>();
  const [busy, once] = useOneAtATime();
  const add = (offer: AddOnOffer, added: () => void) =>
    once(async () => {
      came.begin();
      const answer = await api.addAddOn(jobId, offer.code);
      if (!answer.ok) {
        came.failed({ code: offer.code, words: copy.failed[failedOf(answer)], requestId: answer.requestId });
        // Refused as no longer offered: the list is read again, so it offers it no more.
        if (!unreachable(answer)) readAgain();
        return;
      }
      added();
      readAgain();
    });
  /** Null once it is off, or why it is not. */
  const takeOff = async (addOn: AddedAddOn): Promise<string | null> => {
    const answered: { refused: string | null } = { refused: null };
    await once(async () => {
      came.begin();
      const answer = await api.removeAddOn(jobId, addOn.code);
      if (answer.ok) came.went(copy.takenOff(addOn.name));
      else answered.refused = copy.failed[failedOf(answer) === "offline" ? "offline" : "unknown"];
      readAgain();
    });
    return answered.refused;
  };
  const resend = (addOn: AddedAddOn) =>
    once(async () => {
      came.begin();
      const answer = await api.resendAddOnLink(jobId, addOn.code);
      const { said, failed } = closeOut.payment;
      const words = answer.ok
        ? (said as Partial<Record<string, string>>)[answer.body.outcome]
        : (failed as Partial<Record<string, string>>)[answer.code];
      if (answer.ok && !linkNotSent(answer.body.outcome) && words !== undefined) came.went(words);
      else
        came.failed({
          code: addOn.code,
          words: words ?? failed.unknown,
          requestId: answer.ok ? null : answer.requestId,
        });
      if (answer.ok) readAgain();
    });
  return { busy, came, add, takeOff, resend };
}

/** Remove, asked once as the change of a demo is: for good, and what goes back or closes. */
function TakeOff(props: {
  readonly addOn: AddedAddOn;
  readonly onTake: () => Promise<string | null>;
  readonly onClose: () => void;
}) {
  const { noNetwork } = useSession();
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
      ready={!noNetwork}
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
  // Said until its link is paid, or it is off the visit.
  const unsent = read.added.some((each) => each.code === calls.came.problem?.code && mayResend(each));
  const close = () => {
    changed.current = true;
    setSheet(null);
    calls.came.begin();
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
        <Refused problem={unsent ? calls.came.problem : null} />
        {sheet !== null && (
          <AddSheet
            job={job}
            offered={read.offered}
            picked={sheet === "list" ? null : sheet}
            problem={calls.came.problem}
            busy={calls.busy}
            onPick={(offer) => {
              setSheet(offer ?? "list");
              calls.came.begin();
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
