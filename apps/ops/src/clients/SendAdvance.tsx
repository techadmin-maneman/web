// Sending a client an advance link from their Payments tab: the hair system recommended for them, its fit price today,
// the share in Settings and what is left, read only, as the server will work them out; nothing is typed
// (docs/decisions/0432-an-advance-on-the-fit.md). The drawer copies Raise a custom order's buttons.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { ActionBar } from "@maneman/ui/ActionBar";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Refusal } from "@maneman/ui/Refusal";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { askLink } from "../content/common.ts";
import { useAsk } from "../lib/ask.ts";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import { clientsApi } from "./clients-api.ts";

type Offer = NonNullable<ClientRecord["advance"]>;

const copy = clients.advance;

/** The figures a link sent now would carry, as the record gives them. */
function Figures({ offer }: { offer: Offer }) {
  const { hair_system, price, share_percent, amount, hours } = offer;
  if (hair_system === null || price === null || share_percent === null || amount === null || hours === null)
    return null;
  return (
    <>
      <DescriptionList
        items={[
          { term: copy.rows.system, details: copy.rows.recommended(hair_system) },
          { term: copy.rows.price, details: copy.rows.withGst(rupees(price)) },
          { term: copy.rows.advance(share_percent), details: rupees(amount) },
          { term: copy.rows.balance, details: copy.rows.byLink(rupees(price - amount)) },
          { term: copy.rows.openFor, details: copy.rows.hours(hours) },
        ]}
      />
      <Note>{copy.refundable}</Note>
    </>
  );
}

function AdvanceForm({
  clientId,
  offer,
  onSent,
  onCancel,
}: {
  clientId: string;
  offer: Offer;
  onSent: () => void;
  onCancel: () => void;
}) {
  const [refused, setRefused] = useState<string | null>(offer.state === "ready" ? null : copy.refused[offer.state]);
  // A send the server answers as it would have opened the drawer: refused alike, with no figures that no longer hold.
  const [state, setState] = useState<Offer["state"] | "open">(offer.state);
  const { asking, ask, close } = useAsk();
  const send = async () => {
    const answer = await clientsApi.sendAdvanceLink(clientId);
    if (!answer.ok) return errorText(copy.errors, { code: answer.code });
    if (answer.body.outcome === "sent") onSent();
    else {
      // None can be sent now, so there is nothing left to ask.
      setState(answer.body.outcome);
      setRefused(copy.refused[answer.body.outcome]);
      close();
    }
    return null;
  };
  return (
    <div>
      {state !== "no_system" && state !== "unpriced" && <Figures offer={offer} />}
      {refused !== null && <Refusal className={form.error} said={refused} />}
      <ActionBar cancel={<CancelButton onClick={onCancel} />}>
        <Button variant="primary" disabled={state !== "ready"} onClick={ask}>
          {copy.send}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          act="link.send"
          {...askLink(offer.amount === null ? null : rupees(offer.amount))}
          sending={copy.sending}
          onYes={send}
          onNo={close}
        />
      )}
    </div>
  );
}

/** The head button of the Payment links panel, and its drawer; the caller shows it only while one may be sent. */
export function SendAdvance({ clientId, offer, onSent }: { clientId: string; offer: Offer; onSent: () => void }) {
  return (
    <DrawerButton size="small" icon={VERBS.send} label={copy.open} title={copy.title}>
      {(close) => (
        <AdvanceForm
          clientId={clientId}
          offer={offer}
          onSent={() => {
            onSent();
            close();
          }}
          onCancel={close}
        />
      )}
    </DrawerButton>
  );
}
