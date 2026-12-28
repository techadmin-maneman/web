// What the agent that answers our line has at Bolna beside every other (docs/decisions/0472-the-main-line-answered.md): where it asks
// who is calling, the tool that passes a caller to Care, and the number it answers.

import { z } from "zod";
import type { AgentSpec } from "../../policy/call-agents.ts";
import { PASSES_ON } from "../../policy/words-to-us.ts";
import type { Edited, LineNumber } from "./agents.ts";
import { differences, isObject, withoutValues } from "./bolna-held.ts";

/** Where our API is asked who is calling, and the token it is asked with. */
export interface AsksUs {
  readonly url: string;
  readonly token: string;
}

const ASKS_AT = "ingest_source_config";
const TOOLS_AT = "tasks.0.tools_config.api_tools";
/** The settings only this agent has: on any other they were given it at Bolna. */
export const OF_THE_LINE: readonly string[] = [ASKS_AT, TOOLS_AT];
export const isOfTheLine = (part: string): boolean => OF_THE_LINE.some((path) => part.startsWith(path));
/** It may be given back masked, which is no change of anybody's. */
const TOKEN_AT = `${ASKS_AT}.source_auth_token`;

export const foundAt = (held: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((at, key) => (isObject(at) ? at[key] : undefined), held);

/** https://www.bolna.ai/docs/customizations/identify-incoming-callers.md */
export const asksUsOf = ({ toUs }: AgentSpec, asks: AsksUs | null) =>
  toUs === undefined || asks === null
    ? {}
    : { [ASKS_AT]: { source_type: "api", source_url: asks.url, source_auth_token: asks.token } };

/** Its own transfer tool, as https://www.bolna.ai/docs/api-reference/agent/v3/create.md has it. */
export const toolsOf = ({ toUs }: AgentSpec) =>
  toUs === undefined || toUs.care_number === null
    ? {}
    : {
        api_tools: {
          tools: [
            {
              name: PASSES_ON,
              key: "transfer_call",
              description: "Passes the caller to Care, where your words say Care are there and they ask for a person.",
              parameters: {
                type: "object",
                properties: { call_sid: { type: "string", description: "unique call id" } },
                required: ["call_sid"],
              },
            },
          ],
          tools_params: {
            [PASSES_ON]: {
              method: "POST",
              url: null,
              api_token: null,
              param: JSON.stringify({ call_transfer_number: toUs.care_number, call_sid: "%(call_sid)s" }),
            },
          },
        },
      };

/** What of the two is not as we sent it, by the names of its settings alone: they hold our token and a number. */
export function lineChanged(sent: unknown, held: unknown, notGiven: string[]): Edited[] {
  return OF_THE_LINE.flatMap((path) => {
    const ours = foundAt(sent, path);
    if (ours === undefined) return [];
    const theirs = foundAt(held, path);
    const missing: string[] = [];
    const isChanged = differences(ours, theirs, path, missing).some(({ part }) => part !== TOKEN_AT);
    notGiven.push(...missing.filter((part) => part !== TOKEN_AT));
    return isChanged ? [{ part: path, now: withoutValues(theirs) }] : [];
  });
}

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
