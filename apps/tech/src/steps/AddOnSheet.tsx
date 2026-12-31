// The sheet that adds an add-on to a visit (./AddOns.tsx), of two steps: those the visit may take, then what the one picked
// takes and costs, with Back to the list. It is held while the ask is on its way.

import { Button } from "@maneman/ui/Button";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { ProblemCard } from "@maneman/ui/ProblemCard";
import { Sheet } from "@maneman/ui/Sheet";
import { rupees } from "@maneman/web-kit/money";
import type { AddOnOffer, Job } from "../api.ts";
import { steps } from "../content.ts";
import { apiDate, clock } from "../lib/when.ts";
import type { Problem } from "../frame/NotDone.tsx";
import { useSession } from "../session.ts";
import { Refused } from "./Refused.tsx";
import styles from "./cannot-service.module.css";
import own from "./add-ons.module.css";

const copy = steps.addOns;
const facts = steps.serviceInstead;

/** The next visit's time where the offer would run into it; none from an API before it said so. */
const nextOf = (offer: AddOnOffer): string | null => (typeof offer.next_at === "string" ? clock(offer.next_at) : null);

/** What the client pays for it: free where a credit or code covers it all. */
export const priceOf = (price: number): string => (price === 0 ? copy.free : facts.inclGst(rupees(price)));

/** When the visit would be done with it: its minutes from its booked end, or from now where that has gone by. */
function doneBy(job: Job, minutes: number): string {
  const from = Math.max(job.ends_at === null ? 0 : Date.parse(job.ends_at), apiDate().getTime());
  return clock(new Date(from + minutes * 60_000).toISOString());
}

/** What the one picked takes and costs, and why it was not added. */
function OfferFacts(props: { readonly job: Job; readonly offer: AddOnOffer; readonly problem: Problem | null }) {
  const { job, offer, problem } = props;
  return (
    <>
      <DescriptionList>
        <Fact term={facts.takes} details={facts.doneBy(offer.minutes, doneBy(job, offer.minutes))} />
        <Fact term={facts.price} details={priceOf(offer.price)} />
        {offer.price > 0 && <Fact term={facts.payment} details={facts.byLink} />}
        {offer.in_kit !== null && (
          <Fact
            term={copy.inKit}
            details={offer.in_kit <= 0 ? <span className={own.none}>{copy.noneInKit}</span> : String(offer.in_kit)}
          />
        )}
      </DescriptionList>
      {offer.late && <ProblemCard title={copy.late(nextOf(offer))} />}
      <Refused problem={problem} />
    </>
  );
}

/** One sheet of two steps: those the visit may take, then the one picked, with Back to them. */
export function AddSheet(props: {
  readonly job: Job;
  readonly offered: readonly AddOnOffer[];
  readonly picked: AddOnOffer | null;
  readonly problem: Problem | null;
  readonly busy: boolean;
  /** Null for Back to the list. */
  readonly onPick: (offer: AddOnOffer | null) => void;
  readonly onAdd: (offer: AddOnOffer) => void;
  readonly onClose: () => void;
}) {
  const { offered, picked, busy, onPick, onAdd, onClose } = props;
  const { noNetwork } = useSession();
  // The last one offered was refused and is offered no more: Back has no list to go to.
  const back = () => {
    if (offered.length === 0) onClose();
    else onPick(null);
  };
  return (
    <Sheet
      title={picked === null ? copy.add : copy.addOne(picked.name)}
      closeLabel={copy.dismiss}
      held={busy}
      onBack={picked === null ? undefined : back}
      backLabel={steps.back}
      foot={
        picked === null ? null : (
          <Button
            variant="primary"
            size="action"
            busy={busy}
            busyLabel={copy.adding}
            disabled={noNetwork}
            onClick={() => {
              onAdd(picked);
            }}
          >
            {copy.addOne(picked.name)}
          </Button>
        )
      }
      onClose={onClose}
    >
      <div className={styles.panel}>
        {picked === null ? (
          <ListRows label={copy.label}>
            {offered.map((offer) => (
              <ListRow
                key={offer.code}
                title={offer.name}
                meta={copy.offerLine(priceOf(offer.price), offer.minutes, offer.in_kit)}
                chevron
                onClick={() => {
                  onPick(offer);
                }}
              />
            ))}
          </ListRows>
        ) : (
          <OfferFacts job={props.job} offer={picked} problem={props.problem} />
        )}
      </div>
    </Sheet>
  );
}
