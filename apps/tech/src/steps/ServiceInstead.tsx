// A demo changed into a service of the hair patch the client came with (docs/decisions/0425-clients-who-wear-their-own-
// hair-patch.md): a button beneath the demo's first task and under All steps, then a light sheet with how long it takes and
// what it costs, and one question, as it cannot be changed back. Both the offer and the change need signal, and what the
// phone still holds of the demo goes first, as its steps are not the service's (./service-change.ts).

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { endsLook, Fact } from "@maneman/ui/DescriptionList";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Sheet, SheetClose, SheetPanel } from "@maneman/ui/Sheet";
import { classes } from "@maneman/ui/classes";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect, useId, useRef, useState } from "react";
import type { Job, ServiceInsteadOffer } from "../api.ts";
import { steps } from "../content.ts";
import { clock } from "../lib/when.ts";
import { changeNow, offerOf, type NotChanged } from "./service-change.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./cannot-service.module.css";

const copy = steps.serviceInstead;

/** What the sheet says: what the service takes and costs, why it is not offered, or neither where nothing answered. */
interface Said {
  readonly offer: ServiceInsteadOffer | null;
  readonly problem: NotChanged | null;
}

function Offer(props: {
  readonly offer: ServiceInsteadOffer;
  readonly problem: NotChanged | null;
  readonly busy: boolean;
  readonly onChange: () => void;
}) {
  const { offer, problem, busy, onChange } = props;
  return (
    <>
      <dl className={classes(endsLook, styles.facts)}>
        <Fact term={copy.takes} details={copy.doneBy(offer.minutes, clock(offer.ends_at))} />
        <Fact term={copy.price} details={offer.price === 0 ? copy.free : copy.inclGst(rupees(offer.price))} />
        {offer.price > 0 && <Fact term={copy.payment} details={copy.byLink} />}
      </dl>
      {problem !== null && <InlineMessage tone="error">{copy.failed[problem]}</InlineMessage>}
      <Button variant="primary" size="action" busy={busy} busyLabel={copy.changing} onClick={onChange}>
        {copy.change}
      </Button>
    </>
  );
}

function InsteadSheet(props: {
  readonly said: Said;
  readonly busy: boolean;
  readonly onChange: () => void;
  readonly onClose: () => void;
}) {
  const titleId = useId();
  const { offer, problem } = props.said;
  // One with no room is no mistake to put right: it is said as plain words.
  const plain = problem === "no_room";
  return (
    <Sheet labelledBy={titleId} rises={false} held={props.busy} onClose={props.onClose}>
      <SheetClose onClose={props.onClose}>{copy.dismiss}</SheetClose>
      <SheetPanel className={styles.panel}>
        <h2 className={typeLook("section", styles.title)} id={titleId}>
          {copy.action}
        </h2>
        {problem !== null && offer === null && !plain && (
          <InlineMessage tone="error">{copy.failed[problem]}</InlineMessage>
        )}
        {plain && (
          <p className={styles.plain} role="status">
            {copy.failed.no_room}
          </p>
        )}
        {offer !== null && <Offer offer={offer} problem={problem} busy={props.busy} onChange={props.onChange} />}
      </SheetPanel>
    </Sheet>
  );
}

export function ServiceInstead({ job, readAgain }: { readonly job: Job; readonly readAgain: () => void }) {
  const [said, setSaid] = useState<Said | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, once] = useOneAtATime();
  // The button, which the keyboard is on, goes once the card read again says the visit is no demo to change.
  const goes = useRef(false);
  useEffect(
    () => () => {
      if (goes.current) focusIfLost(document.querySelector("h1"), { preventScroll: true });
    },
    [],
  );
  const readCard = () => {
    goes.current = true;
    readAgain();
  };
  const close = () => {
    setSure(false);
    setSaid(null);
    // Read once its words have been, as they go with the card.
    if (said?.problem === "not_offered") readCard();
  };
  const open = () =>
    once(async () => {
      setSaid(await offerOf(job.id));
    });
  const change = (offer: ServiceInsteadOffer) =>
    once(async () => {
      setSure(false);
      setSaid({ offer, problem: null });
      const problem = await changeNow(job.id);
      if (problem === null) {
        // The card says what the visit now is, and this goes with it.
        readCard();
        setSaid(null);
      }
      // Still offered where trying again may do; not where the day or the visit has moved on.
      else setSaid({ offer: problem === "no_room" || problem === "not_offered" ? null : offer, problem });
    });
  const offer = said?.offer ?? null;
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        inRow
        className={styles.action}
        busy={busy}
        busyLabel={said === null ? copy.checking : undefined}
        onClick={() => void open()}
      >
        {copy.action}
      </Button>
      {said !== null && !sure && (
        <InsteadSheet
          said={said}
          busy={busy}
          onChange={() => {
            setSure(true);
          }}
          onClose={close}
        />
      )}
      {offer !== null && sure && (
        <ConfirmSheet
          onPaper
          safeLast
          title={copy.sure.title}
          body={offer.price === 0 ? copy.sure.free : copy.sure.body(rupees(offer.price))}
          yes={copy.change}
          no={copy.sure.no}
          onYes={() => void change(offer)}
          onNo={close}
        />
      )}
    </>
  );
}
