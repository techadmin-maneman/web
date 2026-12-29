// What Bolna's record of a call says where it was one made to us (docs/decisions/0471-what-a-call-to-us-comes-to.md): who rang,
// and what came of passing them to Care (https://www.bolna.ai/docs/post-call/execution-payload.md).

import { z } from "zod";
import type { CallerAsked, CallsAsked, CallsHeard, HeardFrom } from "./index.ts";

/** "Always store and compare numbers in E.164 format": https://www.bolna.ai/docs/customizations/block-incoming-callers.md */
const NUMBER = /^\+[1-9]\d{6,14}$/;

/** "Total duration of this transferred call in seconds", as text. */
const Passed = z.object({ duration: z.coerce.number().nullish().catch(null) });

const When = z.string().pipe(z.coerce.date());
export const HeardFields = {
  created_at: When.nullish().catch(null),
  telephony_data: z
    .object({
      call_type: z.string().nullish().catch(null),
      from_number: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  transfer_call_data: Passed.nullish().catch(null),
};
type Heard = { readonly [Name in keyof typeof HeardFields]?: z.infer<(typeof HeardFields)[Name]> };

/**
 * Who rang us, null for a call we placed. One that does not say which it is may be to us, for whoever asked of a call to us.
 * A number that is not whole, as one hidden or masked, is not known. Care took a call only where they were on it for some
 * time: a call nobody took may be "completed" there too.
 */
export function heardFrom({
  telephony_data: phone,
  transfer_call_data: passed,
  created_at: at,
}: Heard): HeardFrom | null {
  if (phone?.call_type === "outbound") return null;
  const from = phone?.from_number?.trim() ?? "";
  const took = (passed?.duration ?? 0) > 0 ? "taken" : "missed";
  return { mobileE164: NUMBER.test(from) ? from : null, passed: passed ? took : null, at: at ?? null };
}

/** As CALLING_PROVIDER names it. */
export const ITS_NAME = "bolna";

/**
 * "Bolna calls your endpoint from a fixed set of source IPs": https://www.bolna.ai/docs/tool-calling/custom-function-calls.md
 * It says so of tools and webhooks, and nothing of the question it asks as a call comes in.
 */
const ITS_ADDRESSES: ReadonlySet<string> = new Set(["13.203.39.153", "13.126.9.249", "13.202.133.53"]);
export const isItsAddress = (address: string | null): boolean => address !== null && ITS_ADDRESSES.has(address);

/** "contact_number", "agent_id" and "execution_id": https://www.bolna.ai/docs/customizations/identify-incoming-callers.md */
const Asked = z.object({
  contact_number: z.string().nullish(),
  agent_id: z.string().min(1).max(100),
  execution_id: z.string().min(1).max(100),
});

/** The call it asks us about before its agent speaks; null for what is no such question. */
export function callerAskedIn(query: Readonly<Record<string, string | undefined>>): CallerAsked | null {
  const asked = Asked.safeParse(query);
  if (!asked.success) return null;
  const { contact_number: number, agent_id: agent, execution_id: id } = asked.data;
  // A "+" left as it is in an address is read as a space.
  const from = (number ?? "").replace(/^ /, "+").trim();
  return { id, agent, mobileE164: NUMBER.test(from) ? from : null };
}

/** Where they are listed (https://www.bolna.ai/docs/api-reference/agent/v2/get_all_agent_executions.md). */
export function callsToUsAt({ agent, from, to, page }: CallsAsked, pageSize: string): string {
  const asked = new URLSearchParams({
    ...{ call_type: "inbound", from: from.toISOString(), to: to.toISOString() },
    ...{ page_number: String(page), page_size: pageSize },
  });
  return `/v2/agent/${encodeURIComponent(agent)}/executions?${asked.toString()}`;
}

const Listed = z.object({ data: z.array(z.unknown()), has_more: z.boolean() });
const ListedCall = z.object({ ...HeardFields, id: z.string().min(1), created_at: When });

/** Those listed that were made to us, and how many are not to be read; null where it is no list we can read. */
export function callsHeardIn(body: unknown): CallsHeard | null {
  const listed = Listed.safeParse(body);
  if (!listed.success) return null;
  const all = listed.data.data.map((call) => ListedCall.safeParse(call));
  const calls = all.flatMap(({ data: call }) => {
    if (call === undefined) return [];
    const heard = heardFrom(call);
    return heard === null ? [] : [{ id: call.id, mobileE164: heard.mobileE164, at: call.created_at }];
  });
  return { calls, unread: all.filter(({ success }) => !success).length, hasMore: listed.data.has_more };
}
