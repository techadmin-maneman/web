// The add-ons the technician added at the visit under way (./add-on-asks.ts), each beneath the visit as the line on a
// patch we did not supply is (./OwnPatchCard.tsx): its length and price to agree to, then its payment in the place of
// "I agree" (docs/decisions/0431-add-ons.md).

import { Button, ButtonLink } from "@maneman/ui/Button";
import { capsLook } from "@maneman/ui/Caps";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { rupees } from "@maneman/web-kit/money";
import type { AddOnAsked } from "../api.ts";
import { home } from "../content.ts";
import { failedHere, repricedHere, sendingHere, type AddOnAsks } from "./add-on-asks.ts";
import styles from "./home.module.css";

const copy = home.addOns;

/** Once agreed: paid, nothing to pay, the link to pay by, or that we will message them where there is none yet. */
function Payment({ asked }: { readonly asked: AddOnAsked }) {
  const amount = rupees(asked.price);
  if (asked.payment === "paid") return <p className={styles.promptLine}>{copy.paid}</p>;
  if (asked.payment === "free") return <p className={styles.promptLine}>{copy.free}</p>;
  if (asked.url === null) return <p className={styles.promptLine}>{home.ownPatch.noLink(amount)}</p>;
  return (
    <>
      <p className={styles.promptLine}>{copy.sent}</p>
      <ButtonLink
        variant="primary"
        size="action"
        className={styles.accept}
        href={asked.url}
        target="_blank"
        rel="noopener"
      >
        {home.ownPatch.pay(amount)}
        <VisuallyHidden>{`, ${home.owed.newTab}`}</VisuallyHidden>
      </ButtonLink>
    </>
  );
}

function AddOnCard({ asks, asked }: { readonly asks: AddOnAsks; readonly asked: AddOnAsked }) {
  const id = `add-on-${asked.code}`;
  return (
    <section className={styles.prompt} aria-labelledby={id}>
      <h2 className={capsLook(styles.promptTitle)} id={id}>
        {asked.name}
      </h2>
      {asked.agreed ? (
        <Payment asked={asked} />
      ) : (
        <>
          <p className={styles.promptLine}>
            {asked.price === 0 ? copy.nowFree(asked.minutes) : copy.now(asked.minutes, rupees(asked.price))}
          </p>
          {failedHere(asks, asked) && (
            <InlineMessage tone="error">
              {repricedHere(asks, asked) ? copy.repriced : home.ownPatch.failed}
            </InlineMessage>
          )}
          <Button
            variant="primary"
            size="action"
            className={styles.accept}
            busy={sendingHere(asks, asked)}
            disabled={asks.offline}
            onClick={() => {
              asks.agree(asked);
            }}
          >
            {home.ownPatch.agree}
          </Button>
        </>
      )}
    </section>
  );
}

export function AddOnCards({ asks }: { readonly asks: AddOnAsks }) {
  return asks.asked.map((asked) => (
    <AddOnCard key={`${asked.appointment_id}:${asked.code}`} asks={asks} asked={asked} />
  ));
}
