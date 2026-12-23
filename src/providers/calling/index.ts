// Whoever places our AI calls (docs/decisions/0441-calls-in-the-flows.md), behind one interface. A provider's own names,
// statuses and IDs stay in its own file beside this one: everything else knows a call by our reference and our results.

import type { CallResult } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flows.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import { createBolnaCalling } from "./bolna.ts";
import { createStubCalling } from "./stub.ts";

export interface CallToPlace {
  /** Ours, for this one try: what the provider is asked to give back with whatever it tells of the call. */
  readonly reference: string;
  readonly mobileE164: string;
  readonly language: "en" | "hi";
  readonly script: string;
  readonly asks: readonly Ask[];
}

/** `unknown` where no answer came: the call may have been placed, so it is never placed again. */
export type PlacedCall =
  | { readonly state: "placed"; readonly id: string }
  | { readonly state: "refused"; readonly code: string }
  | { readonly state: "unknown" };

export interface Turn {
  readonly who: "assistant" | "person";
  readonly said: string;
}

export interface EndedCall {
  readonly state: "ended";
  /** The reference the provider holds; null where it gives none back. */
  readonly reference: string | null;
  readonly result: CallResult;
  /** How long they spoke; 0 where nobody did. */
  readonly seconds: number;
  readonly transcript: readonly Turn[];
  readonly note: string | null;
  /** As the provider gave them, not checked yet against what was asked (../../policy/calls.ts). */
  readonly answers: Readonly<Record<string, unknown>>;
}

/** `unread` where the provider could not be asked, or gave what cannot be read. */
export type CallNow = EndedCall | { readonly state: "under_way" } | { readonly state: "unread" };

/** Which call a provider's message is about, and nothing else of it: what became of the call is read back. */
export interface CallNews {
  readonly id: string;
  readonly reference: string | null;
}

export interface CallingProvider {
  place(call: CallToPlace): Promise<PlacedCall>;
  /** Stops one the provider has not dialled yet; whether it did. */
  stop(id: string): Promise<boolean>;
  read(id: string): Promise<CallNow>;
  /** What the provider posts to us; null for a body that names no call. */
  newsOf(body: unknown): CallNews | null;
}

export interface CallingSettings {
  readonly apiKey: string;
  /** The provider's agent our scripts are given to. */
  readonly agentId: string;
  /** The number calls come from; null for the provider's own. */
  readonly fromNumber: string | null;
}

/** Whoever CALLING_PROVIDER names; null for "none", where no call is placed. */
export function createCallingProvider(
  provider: string,
  settings: CallingSettings | null,
  deps: VendorFetchDependencies,
): CallingProvider | null {
  if (provider === "bolna" && settings !== null) return createBolnaCalling(settings, deps);
  if (provider === "stub") return createStubCalling();
  return null;
}
