// Staging has no WhatsApp number of its own (docs/decisions/0375-the-whatsapp-menu.md): production hands its hook what
// the test phones send, over the binding to staging's Worker, since a request to our own zone would never reach it.

import type { Context } from "hono";
import { PUBLIC_ORIGIN } from "../config/environments.ts";
import type { AppEnv } from "./context.ts";

/** Where an event came from, whether it is a report on a message we sent, and what of it staging is handed. */
interface About {
  readonly mobileE164: string | null;
  readonly report: boolean;
  readonly handed: object;
}

/** How long production waits on staging, which may be down, before it takes the rest of what was posted. */
const LONGEST_MS = 10_000;

/**
 * Hands staging the events of the test phones, and answers those left for this environment: every one but the messages
 * those phones sent. A report on a message sent to one goes to both, since either may have sent it.
 */
export async function handToStaging<Event>(
  c: Context<AppEnv>,
  events: readonly Event[],
  about: (event: Event) => About,
): Promise<readonly Event[]> {
  const staging = c.var.config.settings.messaging.msg91?.staging ?? null;
  const worker = c.env.STAGING_API;
  if (staging === null || worker === undefined) return events;
  const fromTestPhone = (event: Event): boolean => staging.numbers.includes(about(event).mobileE164 ?? "");
  const handed = events.filter(fromTestPhone);
  if (handed.length === 0) return events;
  const status = await worker
    .fetch(`${PUBLIC_ORIGIN.staging}/api/hooks/msg91`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${staging.token}` },
      body: JSON.stringify(handed.map((event) => about(event).handed)),
      signal: AbortSignal.timeout(LONGEST_MS),
    })
    .then(
      (response) => response.status,
      () => null,
    );
  c.var.log.info("msg91_handed_to_staging", { events: handed.length, status });
  return events.filter((event) => !fromTestPhone(event) || about(event).report);
}
