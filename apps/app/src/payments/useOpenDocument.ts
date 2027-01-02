// A document the API serves, opened in a tab of its own once it has come (packages/web-kit/documents.ts), and what the
// page says instead where the API would not give it.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { openDocument, type Opened } from "@maneman/web-kit/documents";
import { useState } from "react";
import { pressedBy } from "../api.ts";
import { payments } from "../content.ts";

/** `notReady`: what the page says of this document while it is not yet raised. */
export function useOpenDocument(url: string, notReady: string) {
  const [said, setSaid] = useState<Opened>("opened");
  const [busy, once] = useOneAtATime();
  const words: Record<Opened, string | null> = { opened: null, not_ready: notReady, failed: payments.notOpened };
  const open = () =>
    void once(async () => {
      const isTheirs = pressedBy();
      if (!isTheirs()) return;
      const came = await openDocument(url, isTheirs);
      if (isTheirs()) setSaid(came);
    });
  return { open, busy, refusal: words[said] };
}
