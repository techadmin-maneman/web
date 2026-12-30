// What the agent that answers our line has at Bolna beside every other (docs/decisions/0472-the-main-line-answered.md): where it asks
// who is calling, and the number it answers.

import { z } from "zod";
import type { AgentSpec } from "../../policy/call-agents.ts";
import type { LineNumber } from "./agents.ts";
import { isObject } from "./bolna-held.ts";

/** Where our API is asked during a call: the address each question adds its own end to, and the token it brings. */
export interface AsksUs {
  readonly url: string;
  readonly token: string;
}

export const ASKS_AT = "ingest_source_config";
export const foundAt = (held: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), held);

/** https://www.bolna.ai/docs/customizations/identify-incoming-callers.md */
export const asksUsOf = ({ toUs }: AgentSpec, asks: AsksUs | null) =>
  toUs === undefined || asks === null
    ? {}
    : { [ASKS_AT]: { source_type: "api", source_url: `${asks.url}/caller`, source_auth_token: asks.token } };

/** One ID, however it is written: the list of numbers has them with no dashes. */
const evened = (id: string): string => id.replaceAll("-", "").toLowerCase();
export const isSameId = (one: string, other: string): boolean => evened(one) === evened(other);
/** As a link names it: https://www.bolna.ai/docs/api-reference/inbound/agent.md */
export const withDashes = (id: string): string =>
  evened(id).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

/** https://www.bolna.ai/docs/api-reference/phone-numbers/get_all.md */
export const HeldNumbers = z
  .array(z.object({ id: z.string().min(1), phone_number: z.string().nullish(), agent_id: z.string().nullish() }))
  .transform((all): LineNumber[] =>
    all.map(({ id, phone_number: number, agent_id: agent }) => ({
      id,
      number: `+${(number ?? "").replace(/\D/g, "")}`,
      agent: agent === undefined || agent === "" ? null : agent,
    })),
  );
