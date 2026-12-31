// A demo changed into a service of the hair patch the client came with (docs/decisions/0425-clients-who-wear-their-own-
// hair-patch.md): a button beneath the demo's first task and under All steps, then a light sheet with how long it takes and
// what it costs, and one question, as it cannot be changed back. Both the offer and the change need signal, and what the
// phone still holds of the demo goes first, as its steps are not the service's (./service-change.ts).

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Sheet } from "@maneman/ui/Sheet";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect, useRef, useState } from "react";
import type { Job, ServiceInsteadOffer } from "../api.ts";
import { steps } from "../content.ts";
import { clock } from "../lib/when.ts";
import { useSession } from "../session.ts";
import { changeNow, offerOf, type NotChanged } from "./service-change.ts";
import styles from "./cannot-service.module.css";

const copy = steps.serviceInstead;

/** What the sheet says: what the service takes and costs, why it is not offered, or neither where nothing answered. */
interface Said {
  readonly offer: ServiceInsteadOffer | null;
  readonly problem: NotChanged | null;
}

function Offer({ offer }: { readonly offer: ServiceInsteadOffer }) {
  return (
    <DescriptionList>
      <Fact term={copy.takes} details={copy.doneBy(offer.minutes, clock(offer.ends_at))} />
      <Fact term={copy.price} details={offer.price === 0 ? copy.free : copy.inclGst(rupees(offer.price))} />
      {offer.price > 0 && <Fact term={copy.payment} details={copy.byLink} />}
    </DescriptionList>
  );
}

function InsteadSheet(props: { readonly said: Said; readonly onChange: () => void; readonly onClose: () => void }) {
  const { offer, problem } = props.said;
  const { noNetwork } = useSession();
  // One with no room is no mistake to put right: it is said as plain words.
  const plain = problem === "no_room";
  return (
    <Sheet
      title={copy.action}
      closeLabel={copy.dismiss}
      foot={
        offer === null ? undefined : (
          <Button variant="primary" size="action" disabled={noNetwork} onClick={props.onChange}>
            {copy.change}
          </Button>
        )
      }
      onClose={props.onClose}
    >
      <div className={styles.panel}>
        {problem !== null && offer === null && !plain && (
          <InlineMessage tone="error">{copy.failed[problem]}</InlineMessage>
        )}
        {plain && (
          <p className={styles.plain} role="status">
            {copy.failed.no_room}
          </p>
        )}
        {offer !== null && <Offer offer={offer} />}
      </div>
    </Sheet>
  );
}

export function ServiceInstead({ job, readAgain }: { readonly job: Job; readonly readAgain: () => void }) {
  const [said, setSaid] = useState<Said | null>(null);
  const [sure, setSure] = useState(false);
  const { noNetwork } = useSession();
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
  /** Still asked where trying again may do; said in the sheet where the day or the visit has moved on. */
  const change = async (): Promise<string | null> => {
    const problem = await changeNow(job.id);
    if (problem !== null && problem !== "no_room" && problem !== "not_offered") return copy.failed[problem];
    setSure(false);
    if (problem === null) {
      // The card says what the visit now is, and this goes with it.
      readCard();
      setSaid(null);
    } else setSaid({ offer: null, problem });
    return null;
  };
  const offer = said?.offer ?? null;
  return (
    <>
      <Button
        variant="secondary"
        size="control"
        busy={busy}
        busyLabel={said === null ? copy.checking : undefined}
        disabled={noNetwork}
        onClick={() => void open()}
      >
        {copy.action}
      </Button>
      {said !== null && !sure && (
        <InsteadSheet
          said={said}
          onChange={() => {
            setSure(true);
          }}
          onClose={close}
        />
      )}
      {offer !== null && sure && (
        <ConfirmSheet
          act="demo.to-service"
          title={copy.sure.title}
          body={offer.price === 0 ? copy.sure.free : copy.sure.body(rupees(offer.price))}
          yes={copy.change}
          sending={copy.changing}
          no={copy.sure.no}
          ready={!noNetwork}
          onYes={change}
          onNo={close}
        />
      )}
    </>
  );
}
