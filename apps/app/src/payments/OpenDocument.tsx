// A document the API serves, as a row to tap (./useOpenDocument.ts).

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { DocumentButton } from "@maneman/ui/DocumentLink";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import type { ReactNode } from "react";
import { useOpenDocument } from "./useOpenDocument.ts";

/** `notReady`: what the page says of this document while it is not yet raised. */
export function OpenDocument(props: { url: string; notReady: string; children: ReactNode }) {
  const { open, busy, refusal } = useOpenDocument(props.url, props.notReady);
  return (
    <>
      <DocumentButton icon={CLIENT_ICONS.receipt} busy={busy} onClick={open}>
        {props.children}
      </DocumentButton>
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
}
