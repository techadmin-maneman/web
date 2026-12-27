// Sharing an invite: which card, the consent its own photographs need, and then the preview
// of the invite. The card choice and the preview fill the screen, as drawn; the consent is a sheet over it.
//
// Choosing their own card without having agreed to the cards' lines opens those lines instead of choosing
// it. What the sheet does is ./share-flow.ts, and how each step draws it ./ShareSteps.tsx.
//
// Where the phone can share files, WhatsApp and Other apps send the card itself, as a photograph captioned with the
// invite's words; elsewhere WhatsApp's link sends the words, and the chat draws the card from the link (share.ts).
// The card is made a file before the share step shows: a share must start on the tap, with nothing left to fetch.

import { Sheet } from "@maneman/ui/Sheet";
import { useEffect, useRef } from "react";
import type { Refer } from "../api.ts";
import { refer as copy } from "../content.ts";
import { focusIfLost } from "@maneman/ui/arrival";
import { useShareFlow } from "./share-flow.ts";
import { ChoiceStep, ConsentFoot, ConsentStep, ShareStep, TITLE_ID } from "./ShareSteps.tsx";
import styles from "./refer.module.css";

export function ShareSheet({ refer: opened, onClose }: { refer: Refer; onClose: (changed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const flow = useShareFlow(opened);
  const { step } = flow;

  // Each step's heading takes the focus the last step's button took with it.
  useEffect(() => {
    focusIfLost(dialog.current?.querySelector("h2") ?? null);
  }, [step]);

  const close = () => dialog.current?.close();
  const asks = step === "consent" || step === "composing";
  const head = asks
    ? { title: copy.consent.title, closeLabel: copy.close, foot: <ConsentFoot flow={flow} /> }
    : { labelledBy: TITLE_ID, className: styles.dialog };
  return (
    <Sheet
      ref={dialog}
      {...head}
      busy={flow.busy}
      says={step} // the choice and the share have one heading's id between them
      onClose={() => {
        onClose(flow.changed());
      }}
    >
      {step === "choice" && <ChoiceStep flow={flow} onClose={close} />}
      {asks && <ConsentStep flow={flow} />}
      {step === "share" && <ShareStep flow={flow} onClose={close} />}
    </Sheet>
  );
}
