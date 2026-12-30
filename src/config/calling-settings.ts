// What placing the AI calls of a flow, and keeping the agents that place them, need from the Worker's vars and secrets
// (docs/decisions/0441-calls-in-the-flows.md): the provider's key, the secret its webhook brings, and the only numbers
// that may be called where there is such a list.

import type { EnvironmentName } from "./environments.ts";
import type { Reader } from "./env-reader.ts";
import type { ProvidersRead } from "./settings-sections.ts";

export interface CallingSettings {
  readonly apiKey: string;
  /** The number calls come from; null for the provider's own. */
  readonly fromNumber: string | null;
  /** What the provider's webhook and our agents' tools prove themselves with: never null where the settings are taken. */
  readonly webhookToken: string | null;
  /** The only numbers called, always set on staging; empty for no such list. */
  readonly allowlist: readonly string[];
}

/**
 * Present when either setting names a real provider. CALL_AGENTS_PROVIDER has the agents kept there; CALLING_PROVIDER has
 * calls placed too, and only by agents kept there.
 */
export function readCalling(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): CallingSettings | null {
  const { CALLING_PROVIDER: places, CALL_AGENTS_PROVIDER: keeps } = providers;
  const isCalling = places !== undefined && places !== "none" && places !== "stub";
  if (isCalling && places !== keeps)
    read.problems.push("CALL_AGENTS_PROVIDER must be as CALLING_PROVIDER is: no call goes without an agent");
  if (!isCalling && (keeps === undefined || keeps === "none")) return null;
  const calling: CallingSettings = {
    apiKey: read.text("CALLING_API_KEY"),
    fromNumber: read.optionalText("CALLING_FROM_NUMBER"),
    webhookToken: read.optionalText("CALLING_WEBHOOK_TOKEN"),
    allowlist: read.mobiles("CALLING_ALLOWLIST"),
  };
  if (calling.webhookToken === null) {
    read.problems.push("CALLING_WEBHOOK_TOKEN is not set: our agents ask us with it during a call");
  } else if (calling.webhookToken.length < 32) {
    read.problems.push("CALLING_WEBHOOK_TOKEN must be at least 32 characters");
  }
  if (environment === "staging" && calling.allowlist.length === 0) {
    read.problems.push("CALLING_ALLOWLIST must name the staff numbers that staging may call");
  }
  return calling;
}

/**
 * What the one test call asks us with (src/routes/hooks/call-bookings.tests.ts): on staging alone, whatever is set elsewhere, and
 * whether or not anybody places calls there. Null has its route answer 404.
 */
export function readCallTestToken(read: Reader, environment: EnvironmentName | undefined): string | null {
  const token = environment === "staging" ? read.optionalText("CALL_TEST_TOKEN") : null;
  if (token !== null && token.length < 32) read.problems.push("CALL_TEST_TOKEN must be at least 32 characters");
  return token;
}

/** Whether a number may be called: any, unless there is a list and it does not name this one. */
export const mayCallNumber = (calling: Pick<CallingSettings, "allowlist"> | null, mobileE164: string): boolean =>
  calling === null || calling.allowlist.length === 0 || calling.allowlist.includes(mobileE164);
