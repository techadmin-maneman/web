// PostHog, for the milestones from our own records and each client's facts, and for forgetting a client
// (docs/posthog/DESIGN.md), behind one interface. Only this file knows which implementation runs; only posthog.ts knows
// PostHog. Switched off, or with no project's token, it is null, and the milestones wait.

import type { UsageSettings } from "../../config/usage-settings.ts";
import type { ServerUsageEvent } from "../../config/usage-events.ts";
import type { ClientStage } from "../../domain/clients/client-stage.ts";
import type { Standing } from "../../policy/client-standing.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import { createPostHogUsage } from "./posthog.ts";
import { createStubUsage } from "./stub.ts";

/**
 * What PostHog keeps of a client, set on their person with each milestone: never an address
 * (docs/decisions/0390-a-clients-name-and-number-in-posthog.md).
 */
export interface UsageFacts {
  /**
   * "Ravi Kumar +919810012345": their name, then their number with no space in it. PostHog's search of people reads
   * this one field, so either finds them.
   */
  readonly name: string;
  readonly city: string | null;
  readonly stage: ClientStage;
  /** Where a fitted client stands; null for one never fitted. */
  readonly standing: Standing | null;
  /** The channel that brought them; "direct" where none did. */
  readonly channel: string;
  /** Their hair system package; null where none is chosen. */
  readonly package: string | null;
  readonly whatsapp_launches: boolean;
  readonly whatsapp_visits: boolean;
  /** The month, in India, they first reached us: 2026-09. */
  readonly lead_month: string;
}

/** What a milestone carries of its own, beside its name and time. */
interface UsageProperties {
  /** A payment's: whether it came through a payment link. */
  readonly by_link?: boolean;
  /** A cohort's message: which of the cohort templates it was. */
  readonly template?: string;
}

export interface UsageEventToSend {
  /** Our row's ID, so PostHog counts one sent twice once. */
  readonly uuid: string;
  /** A milestone; or `$set`, which only sets the client's facts, as the nightly pass sends. */
  readonly event: ServerUsageEvent | "$set";
  /** The client's key (src/domain/analytics/usage-key.ts). */
  readonly distinctId: string;
  readonly timestamp: string;
  readonly properties: UsageProperties;
  readonly facts: UsageFacts | null;
}

/** A batch taken; to try again later; or held, PostHog refusing the token itself, until someone puts it right. */
export type UsageSendOutcome =
  | { readonly kind: "sent" }
  | { readonly kind: "failed"; readonly error: string }
  | { readonly kind: "held"; readonly error: string };

/** A cohort Growth marked for the console in PostHog's builder, with "[console]" in its description. */
export interface UsageCohort {
  readonly id: number;
  readonly name: string;
  /** How many PostHog counts in it, ours or not. */
  readonly count: number;
  /** When PostHog last calculated it; null before it first has. */
  readonly calculatedAt: string | null;
  readonly calculating: boolean;
}

/** A page a client opened, or an event of ours they sent, as PostHog recorded it. */
export interface UsageRecent {
  readonly event: string;
  readonly at: string;
  /** The recording it falls in, where there is one. */
  readonly sessionId: string | null;
  /** The page's address, as PostHog was told of it. */
  readonly url: string | null;
  readonly properties: Readonly<Record<string, unknown>>;
}

/** What PostHog answered; or, as a send's outcome, to try again later or held until someone puts the key right. */
export type UsageRead<T> = { readonly kind: "read"; readonly value: T } | Exclude<UsageSendOutcome, { kind: "sent" }>;

export interface UsagePlatform {
  /** Where the project's pages are, for links to a person and a recording; null where there is no project. */
  readonly pages: string | null;
  send(events: readonly UsageEventToSend[]): Promise<UsageSendOutcome>;
  /** Deletes the person PostHog keeps under the key, with their events and recordings; held while there is no API key. */
  forget(key: string): Promise<UsageSendOutcome>;
  /**
   * A page of the cohorts marked for the console, from the `from`th PostHog lists; `next` is where the next page starts,
   * null after the last; `count`, how many PostHog lists in all, marked or not, where it says. Held while there is no
   * API key, as are the two below.
   */
  consoleCohorts(from: number): Promise<
    UsageRead<{
      readonly cohorts: readonly UsageCohort[];
      readonly next: number | null;
      readonly count: number | null;
    }>
  >;
  /** The keys of ours in a cohort, `whole` false where it held more than were read; gone where PostHog no longer has it. */
  cohortKeys(
    id: number,
  ): Promise<UsageRead<{ readonly keys: readonly string[]; readonly whole: boolean }> | { readonly kind: "gone" }>;
  /** The fifty newest pages opened and events of ours sent by the person under a key, newest first. */
  recentEvents(key: string): Promise<UsageRead<readonly UsageRecent[]>>;
}

/** PostHog as POSTHOG_PROVIDER names it: the stub, none, or the real one where its token is there. */
export function createUsagePlatform(
  providers: { readonly POSTHOG_PROVIDER: string },
  settings: UsageSettings,
  deps: VendorFetchDependencies,
): UsagePlatform | null {
  if (providers.POSTHOG_PROVIDER === "stub") return createStubUsage(deps.log);
  if (providers.POSTHOG_PROVIDER !== "posthog" || settings.token === null) return null;
  return createPostHogUsage({ ...settings, token: settings.token }, deps);
}
