// Sharing an invite: which card, the consent its own photographs need, and then the preview
// of the invite. The card choice and the preview are one sheet, the whole screen; the consent is a sheet over it.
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
import { refer } from "../content.ts";
import { useShareFlow } from "./share-flow.ts";
import { ChoiceStep, ConsentStep, ContinueButton, ShareStep, Ways } from "./ShareSteps.tsx";

export function ShareSheet({ refer: opened, onClose }: { refer: Refer; onClose: (changed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const flow = useShareFlow(opened);
  const { step, problem, shareFailed } = flow;
  const isSharing = step === "share";

  // What is refused is said at the body's end, which a small screen or larger text puts out of sight, its button with it.
  useEffect(() => {
    dialog.current?.querySelector("[role=alert]")?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [problem, shareFailed]);

  return (
    <>
      <Sheet
        ref={dialog}
        title={isSharing ? refer.preview.title : refer.card.title}
        closeLabel={refer.close}
        whole
        busy={flow.busy}
        foot={isSharing ? <Ways flow={flow} /> : <ContinueButton flow={flow} />}
        onClose={() => {
          onClose(flow.changed());
        }}
      >
        {isSharing ? <ShareStep flow={flow} /> : <ChoiceStep flow={flow} />}
      </Sheet>
      {(step === "consent" || step === "composing") && (
        <ConsentStep flow={flow} onClose={() => dialog.current?.close()} />
      )}
    </>
  );
}
