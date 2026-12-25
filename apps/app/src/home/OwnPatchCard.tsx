// The line on a patch we did not supply, as Home asks for it (./own-patch-ask.ts): beneath the visit it is for, and on
// the live card once the technician is waiting for it. Where their demo was changed into the service, its price is agreed
// to with the line, and its payment takes the line's place (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).

import { Button, ButtonLink } from "@maneman/ui/Button";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { rupees } from "@maneman/web-kit/money";
import { home } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./home.module.css";
import live from "./live-card.module.css";
import { useSession } from "../session.ts";
import type { OwnPatchAsk } from "./own-patch-ask.ts";

const copy = home.ownPatch;

function Agree({ ask, className }: { readonly ask: OwnPatchAsk; readonly className?: string | undefined }) {
  return (
    <Button
      variant="primary"
      size="action"
      className={className}
      busy={ask.busy}
      disabled={ask.offline}
      onClick={ask.accept}
    >
      {copy.agree}
    </Button>
  );
}

/** The service their demo was changed into: how long it takes, its price, and when its link comes, or nothing to pay. */
function Price({ ask, className }: { readonly ask: OwnPatchAsk; readonly className?: string | undefined }) {
  if (ask.changed === null) return null;
  const { minutes, price } = ask.changed;
  return <p className={className}>{price === 0 ? copy.nowFree(minutes) : copy.now(minutes, rupees(price))}</p>;
}

export function OwnPatchCard({ ask }: { readonly ask: OwnPatchAsk }) {
  return (
    <section className={styles.prompt} aria-labelledby="own-patch">
      <h2 className={typeLook("card", styles.promptTitle)} id="own-patch">
        {copy.title}
      </h2>
      <Price ask={ask} className={typeLook("body")} />
      <p className={typeLook("body")}>{copy.line}</p>
      {ask.failed && <InlineMessage tone="error">{copy.failed}</InlineMessage>}
      <Agree ask={ask} className={styles.accept} />
    </section>
  );
}

/** The same on the live card, beneath its title, drawn as its other panels are. */
export function OwnPatchPanel({ ask }: { readonly ask: OwnPatchAsk }) {
  return (
    <div className={live.panel} data-ground="card">
      <Price ask={ask} className={typeLook("secondary", live.panelLine)} />
      <p className={typeLook("secondary", live.panelLine)}>{copy.line}</p>
      <Agree ask={ask} />
      {ask.failed && (
        <p className={typeLook("secondary", live.problem)} role="alert">
          {copy.failed}
        </p>
      )}
    </div>
  );
}

/**
 * The payment of a demo changed into the service, on the live card once its price is agreed to: the link to pay by, that
 * ops settle it where there is none, or that it is paid or there was nothing to pay, while the technician, by name, is
 * still at it. Being closed, `servicing` null, it is the link alone, as the visit may have closed with nothing to pay.
 */
export function ChangedPayment({ servicing }: { readonly servicing: string | null }) {
  const { me } = useSession();
  const changed = me.own_patch?.accepted === true ? me.own_patch.changed : null;
  // Not there in a Home the phone kept from an earlier release.
  if (!changed) return null;
  if (servicing === null && changed.url === null) return null;
  const amount = rupees(changed.price);
  if (changed.payment === "paid" || changed.payment === "free") {
    if (servicing === null) return null;
    return (
      <p className={typeLook("secondary", live.line)}>
        {changed.payment === "paid" ? copy.paid(servicing) : copy.free(servicing)}
      </p>
    );
  }
  return (
    <div className={live.panel} data-ground="card">
      <p className={typeLook("secondary", live.panelLine)}>{changed.url === null ? copy.noLink(amount) : copy.sent}</p>
      {changed.url !== null && (
        <ButtonLink variant="primary" size="action" href={changed.url} target="_blank" rel="noopener">
          {copy.pay(amount)}
          <VisuallyHidden>{`, ${home.owed.newTab}`}</VisuallyHidden>
        </ButtonLink>
      )}
    </div>
  );
}
