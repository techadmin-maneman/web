// GA4's Measurement Protocol (docs/decisions/0362-tryon-look-shared.md): an event only the server knows of, put on the
// visitor GA4's own cookie names, in the session it was made in, so GA4's audiences and reports see it beside what
// the page sent. The protocol takes its secret in the address alone, so this file never logs the address. In test mode
// each event goes to the validation server, which counts nothing and answers what it would refuse.

import type { Ga4Settings } from "../../config/conversions.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { SendOutcome } from "../conversions/index.ts";
import type { SignalPlatform, SignalToSend } from "./index.ts";

const TIMEOUT_MS = 10_000;

/** Each signal as GA4 names it: the same event name the site's tag would have used. */
const EVENT_NAME: Readonly<Record<SignalToSend["signal"], string>> = { tryon_look_shared: "tryon_look_shared" };

/** The request's body; null for a signal with no GA4 visitor, which GA4 is never sent. */
export function ga4Body(signal: SignalToSend): Record<string, unknown> | null {
  if (signal.ga === null) return null;
  const sessionId = signal.ga.sessionId === null ? null : Number(signal.ga.sessionId);
  return {
    client_id: signal.ga.clientId,
    timestamp_micros: signal.occurredAt.getTime() * 1000,
    // Sent only for a visitor who did not decline the cookie bar (src/domain/attribution/retarget-signals.ts).
    consent: { ad_user_data: "GRANTED", ad_personalization: "GRANTED" },
    events: [
      {
        name: EVENT_NAME[signal.signal],
        params: {
          // GA4 puts an event in a session by its ID, and counts it engaged only with some time.
          ...(sessionId === null || !Number.isSafeInteger(sessionId) ? {} : { session_id: sessionId }),
          engagement_time_msec: 1,
        },
      },
    ],
  };
}

/** The validation server's words for what it would refuse, short; empty where it would take the event. */
function validationOf(body: unknown): string {
  const messages = (body as { validationMessages?: { description?: unknown }[] } | null)?.validationMessages ?? [];
  return messages
    .map((message) => (typeof message.description === "string" ? message.description : "invalid"))
    .join("; ")
    .slice(0, 300);
}

export function createGa4Signals(
  settings: Ga4Settings,
  testMode: boolean,
  deps: VendorFetchDependencies,
): SignalPlatform {
  const path = testMode ? "debug/mp/collect" : "mp/collect";
  const address = `https://www.google-analytics.com/${path}?measurement_id=${encodeURIComponent(
    settings.measurementId,
  )}&api_secret=${encodeURIComponent(settings.apiSecret)}`;
  return {
    async send(signal): Promise<SendOutcome> {
      const body = ga4Body(signal);
      if (body === null) return { kind: "refused", error: "no GA4 visitor" };
      const answer = await vendorFetch(
        deps,
        { vendor: "ga4-mp", step: testMode ? "validate" : "collect", timeoutMs: TIMEOUT_MS },
        address,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      );
      // GA4 counts a repeat as a second event: one that got no answer may have reached it, and is not sent again.
      if (answer instanceof VendorUnreachable) {
        return answer.timedOut
          ? { kind: "refused", error: `${answer.message}; not sent again, as GA4 would count it twice` }
          : { kind: "retry", error: answer.message };
      }
      if (answer.status >= 500 || answer.status === 429) return { kind: "retry", error: String(answer.status) };
      // GA4 answers 2xx to every send it receives, a wrong secret too; a 401 or 403 comes from in front of it, and
      // would refuse every send alike.
      if (answer.status === 401 || answer.status === 403) return { kind: "held", error: String(answer.status) };
      if (!answer.ok) return { kind: "refused", error: String(answer.status) };
      if (!testMode) return { kind: "sent" };
      const refused = validationOf(await answer.json().catch(() => null));
      return refused === "" ? { kind: "sent" } : { kind: "refused", error: refused };
    },
  };
}
