// What placing the AI calls of a flow needs from the Worker's vars and secrets
// (docs/decisions/0441-calls-in-the-flows.md): the provider's key and agent, the secret its webhook brings, and the only
// numbers that may be called where there is such a list.

import type { EnvironmentName } from "./environments.ts";
import type { Reader } from "./env-reader.ts";
import type { ProvidersRead } from "./settings-sections.ts";

export interface CallingSettings {
  readonly apiKey: string;
  /** The provider's agent our scripts are given to. */
  readonly agentId: string;
  /** The number calls come from; null for the provider's own. */
  readonly fromNumber: string | null;
  /** Null until the provider's webhook is set: the webhook route then answers 404, and each call is read on a timer. */
  readonly webhookToken: string | null;
  /** The only numbers called, always set on staging; empty for no such list. */
  readonly allowlist: readonly string[];
}

/** Present when CALLING_PROVIDER names a real provider; the stand-in and "none" hold nothing. */
export function readCalling(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): CallingSettings | null {
  const { CALLING_PROVIDER: provider } = providers;
  if (provider === undefined || provider === "none" || provider === "stub") return null;
  const calling: CallingSettings = {
    apiKey: read.text("CALLING_API_KEY"),
    agentId: read.text("CALLING_AGENT_ID"),
    fromNumber: read.optionalText("CALLING_FROM_NUMBER"),
    webhookToken: read.optionalText("CALLING_WEBHOOK_TOKEN"),
    allowlist: read.mobiles("CALLING_ALLOWLIST"),
  };
  if (calling.webhookToken !== null && calling.webhookToken.length < 32) {
    read.problems.push("CALLING_WEBHOOK_TOKEN must be at least 32 characters");
  }
  if (environment === "staging" && calling.allowlist.length === 0) {
    read.problems.push("CALLING_ALLOWLIST must name the staff numbers that staging may call");
  }
  return calling;
}

/** Whether a number may be called: any, unless there is a list and it does not name this one. */
export const mayCallNumber = (calling: Pick<CallingSettings, "allowlist"> | null, mobileE164: string): boolean =>
  calling === null || calling.allowlist.length === 0 || calling.allowlist.includes(mobileE164);
