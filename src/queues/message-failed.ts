// Ops told of a message that failed for good (./messaging.ts), which they may send again from Tasks, or reach the client
// another way, unless they asked us not to contact them (docs/decisions/0413-leads-for-growth.md).

import { ALERT_WORDS } from "../config/alert-words.ts";
import type { Dependencies } from "../dependencies.ts";
import { askedNotAsClient } from "../lib/asked-not.ts";
import { messageFailedKey } from "../policy/alerts.ts";

interface Failed {
  readonly messageId: string;
  readonly kind: string;
  readonly personId: string;
  readonly attempts: number;
  readonly detail: string;
}

export async function alertFailed(db: D1Database, deps: Dependencies, failed: Failed): Promise<void> {
  const { messageId, kind, personId, attempts, detail } = failed;
  await deps.alertOnce({
    key: messageFailedKey(messageId),
    message: ALERT_WORDS.message_failed({
      message: `${messageId} (${kind})`,
      attempts,
      detail,
      askedNot: await askedNotAsClient(db, personId),
    }),
    link: `/clients/${personId}`,
  });
}
