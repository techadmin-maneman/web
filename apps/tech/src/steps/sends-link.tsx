// A one visit's close that sends the client their payment link: what it says of the link, and the question before it.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useState } from "react";
import type { EventBody, Job } from "../api.ts";
import { oneVisit, steps as copy } from "../content.ts";
import { theirs } from "../lang/index.ts";
import type { ClientChoice } from "../lib/progress.ts";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";

/** The payment link's line: for the product the client chose, by name, or in general where the phone has no choice. */
export function linkNote(job: Job, chosen: Extract<ClientChoice, { product: string }> | null): string {
  if (chosen === null) return oneVisit.closeNote;
  const product = job.products.find((one) => one.tier === chosen.product);
  return oneVisit.linkFor(theirs(product?.name ?? oneVisit.chosenProduct));
}

/** The close, asked first where it sends the client their link: what finishes it, and the question while it is up. */
export function useAskedFirst(props: {
  readonly job: Job;
  readonly clientChoice: ClientChoice | null;
  readonly sendsLink: boolean;
  readonly onFinish: (body: EventBody<"outcome">) => Promise<void>;
}) {
  const { job, clientChoice } = props;
  const [sure, setSure] = useState<EventBody<"outcome"> | null>(null);
  const unsure = () => {
    setSure(null);
  };
  const [, keep] = useSheetKeeps(unsure);
  const finish = (body: EventBody<"outcome">) => {
    if (!props.sendsLink) return props.onFinish(body);
    setSure(body);
    return undefined;
  };
  const question = sure !== null && (
    <ConfirmSheet
      act="visit.send-link"
      title={copy.outcome.sureLink}
      body={linkNote(job, clientChoice !== null && "product" in clientChoice ? clientChoice : null)}
      yes={copy.outcome.sendLinkAndClose}
      no={copy.cancel}
      onYes={() => keep(() => props.onFinish(sure))}
      onNo={unsure}
    />
  );
  return [finish, question] as const;
}
