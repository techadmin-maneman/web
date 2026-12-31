// Sharing an invite: which card, the consent its own photographs need, and then the preview
// of the invite. The card choice and the preview are one sheet, the whole screen; the consent is a sheet over it.
//
// Choosing their own card without having agreed to the cards' lines opens those lines instead of choosing
// it. What the sheet does is ./share-flow.ts, and how each step draws it ./ShareSteps.tsx.
//
// Where the phone can share files, WhatsApp and Other apps send the card itself, as a photograph captioned with the
// invite's words; elsewhere WhatsApp's link sends the words, and the chat draws the card from the link (share.ts).
// The card is a file before the preview shows: a share must start on the tap, with nothing left to fetch.

import { Sheet } from "@maneman/ui/Sheet";
import { useEffect, useRef } from "react";
import { refer } from "../content.ts";
import { useShareFlow } from "./share-flow.ts";
import { ChoiceStep, ConsentStep, ContinueButton, ShareStep, Ways } from "./ShareSteps.tsx";

/** `onClose` is told whether anything was asked for, so the page behind reads the invite again. */
export function ShareSheet({ onClose }: { onClose: (asked: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const flow = useShareFlow();
  const { step, said, shareFailed, isKnown, busy } = flow;
  const isSharing = step === "share";

  // What failed is said at the body's end, which a small screen or larger text puts out of sight: brought up to the end
  // of the body's own room beneath it, its button with it.
  useEffect(() => {
    const alert = dialog.current?.querySelector("[role=alert]");
    const body = alert?.closest("[data-step-body]")?.parentElement;
    if (body) body.scrollTop = body.scrollHeight;
  }, [said, shareFailed, isKnown, busy]);

  return (
    <>
      <Sheet
        ref={dialog}
        title={isSharing ? refer.preview.title : refer.card.title}
        closeLabel={refer.close}
        whole
        busy={busy}
        held={busy}
        says={flow.drawn}
        foot={isSharing ? <Ways flow={flow} /> : <ContinueButton flow={flow} />}
        onClose={() => {
          onClose(flow.asked());
        }}
      >
        {isSharing ? <ShareStep flow={flow} /> : <ChoiceStep flow={flow} />}
      </Sheet>
      {step === "consent" && <ConsentStep flow={flow} onClose={() => dialog.current?.close()} />}
    </>
  );
}
