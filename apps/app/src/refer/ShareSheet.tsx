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
import { focusIfLost } from "@maneman/ui/arrival";
import { useShareFlow } from "./share-flow.ts";
import { ChoiceStep, ConsentStep, ShareStep, TITLE_ID } from "./ShareSteps.tsx";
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
  return (
    <>
      <Sheet
        ref={dialog}
        labelledBy={TITLE_ID}
        className={styles.dialog}
        busy={flow.busy}
        says={step === "share" ? "share" : "choice"} // the two have one heading's id between them
        onClose={() => {
          onClose(flow.changed());
        }}
      >
        {step === "share" ? <ShareStep flow={flow} onClose={close} /> : <ChoiceStep flow={flow} onClose={close} />}
      </Sheet>
      {asks && <ConsentStep flow={flow} onClose={close} />}
    </>
  );
}
