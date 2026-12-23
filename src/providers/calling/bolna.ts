// Bolna, who places the calls (https://www.bolna.ai/docs/). The agent there holds no words of ours: its prompt is the
// variables each call brings (docs/runbook/calls.md), and it answers `result` and `answers` as the data it extracts.

import { z } from "zod";

import type { CallingSettings } from "../../config/calling-settings.ts";
import { SAID_RESULTS, type CallResult } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flows.ts";
import { vendorFetch, VendorUnreachable, type VendorCall, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { CallingProvider, CallNow, Turn } from "./index.ts";

const API = "https://api.bolna.ai";
const TIMEOUT_MS = 10_000;

const UNDER_WAY: ReadonlySet<string> = new Set([
  "scheduled",
  "queued",
  "rescheduled",
  "initiated",
  "ringing",
  "in-progress",
  "call-disconnected",
]);
/** The final statuses that say how a call ended by themselves; any other but "completed" is a failure. */
const ENDED: Readonly<Record<string, CallResult>> = { "no-answer": "no_answer", busy: "busy" };

const Placed = z.object({ execution_id: z.string().min(1) });
const Execution = z.object({
  id: z.string().min(1),
  status: z.string(),
  conversation_duration: z.number().nullish(),
  transcript: z.string().nullish(),
  summary: z.string().nullish(),
  extracted_data: z.unknown().optional(),
  termination_reason: z.string().nullish(),
  context_details: z.object({ recipient_data: z.object({ reference: z.string().nullish() }).nullish() }).nullish(),
});
type Execution = z.infer<typeof Execution>;
const Extracted = z.object({
  result: z.enum(SAID_RESULTS).nullish().catch(null),
  answers: z.record(z.string(), z.unknown()).nullish().catch(null),
});

/** A question as the agent is given it, one a line. */
function askedAs(ask: Ask): string {
  const kinds = {
    yes_no: "true or false",
    day: "a date as YYYY-MM-DD",
    number: "a number",
    words: "a few words",
  } as const;
  const kind = ask.type === "one_of" ? `exactly one of: ${ask.options.join("; ")}` : kinds[ask.type];
  return `${ask.key}: ${ask.name} (${kind})`;
}

const TURN = /^\s*(assistant|user)\s*:\s*(.*)$/i;

/** The transcript as turns: a line with no name goes on with the turn before it. */
function turnsOf(transcript: string): Turn[] {
  const turns: { who: Turn["who"]; said: string }[] = [];
  for (const line of transcript.split("\n")) {
    const [, who, said = ""] = TURN.exec(line) ?? [];
    const last = turns.at(-1);
    if (who !== undefined)
      turns.push({ who: who.toLowerCase() === "user" ? "person" : "assistant", said: said.trim() });
    else if (last !== undefined && line.trim() !== "") last.said = `${last.said} ${line.trim()}`.trim();
  }
  return turns.filter(({ said }) => said !== "");
}

const referenceOf = ({ context_details }: Pick<Execution, "context_details">): string | null =>
  context_details?.recipient_data?.reference ?? null;

/**
 * What a final status comes to. A wish not to be called again counts however the call ended. A rejected call may be
 * "completed" too, so that alone never counts as done.
 */
function resultOf(call: Execution, seconds: number, said: CallResult | null): CallResult {
  if (said === "asked_not_to_be_called") return said;
  if (/voice ?-?_?mail/i.test(call.termination_reason ?? "")) return "voicemail";
  if (call.status !== "completed") return ENDED[call.status] ?? "failed";
  return seconds === 0 ? "no_answer" : (said ?? "failed");
}

/** How long they spoke: at least a second where the transcript has them, or where a result is named and no length given. */
function secondsOf(
  { conversation_duration: given }: Execution,
  turns: readonly Turn[],
  said: CallResult | null,
): number {
  const hasSpoken = turns.some(({ who }) => who === "person") || (typeof given !== "number" && said !== null);
  return Math.max(hasSpoken ? 1 : 0, Math.round(given ?? 0));
}

function callNow(call: Execution): CallNow {
  if (UNDER_WAY.has(call.status)) return { state: "under_way" };
  const extracted = Extracted.safeParse(call.extracted_data);
  const { result = null, answers = null } = extracted.success ? extracted.data : {};
  const transcript = turnsOf(call.transcript ?? "");
  const seconds = secondsOf(call, transcript, result);
  const note = call.summary?.trim() ?? "";
  return {
    state: "ended",
    reference: referenceOf(call),
    result: resultOf(call, seconds, result),
    seconds,
    transcript,
    note: note === "" ? null : note,
    answers: answers ?? {},
  };
}

export function createBolnaCalling(
  settings: Pick<CallingSettings, "apiKey" | "agentId" | "fromNumber">,
  deps: VendorFetchDependencies,
): CallingProvider {
  const ask = (step: string, path: string, body?: unknown) => {
    const call: VendorCall = { vendor: "calling", step, timeoutMs: TIMEOUT_MS };
    return vendorFetch(deps, call, `${API}${path}`, {
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
      headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" },
    });
  };
  const read = async (response: Response): Promise<unknown> => response.json().catch(() => null);

  return {
    name: "bolna",
    place: async ({ reference, mobileE164, language, script, asks }) => {
      const response = await ask("place", "/call", {
        agent_id: settings.agentId,
        recipient_phone_number: mobileE164,
        ...(settings.fromNumber === null ? {} : { from_phone_number: settings.fromNumber }),
        user_data: { reference, language, script, questions: asks.map(askedAs).join("\n") },
      });
      // Only a refusal says that nobody was called: a failure of theirs may have come after they dialled.
      if (response instanceof VendorUnreachable || response.status >= 500) return { state: "unknown" };
      if (!response.ok) return { state: "refused", code: String(response.status) };
      const placed = Placed.safeParse(await read(response));
      return placed.success ? { state: "placed", id: placed.data.execution_id } : { state: "unknown" };
    },
    stop: async (id) => {
      const response = await ask("stop", `/call/${encodeURIComponent(id)}/stop`, {});
      return !(response instanceof VendorUnreachable) && response.ok;
    },
    read: async (id) => {
      const response = await ask("read", `/executions/${encodeURIComponent(id)}`);
      if (response instanceof VendorUnreachable || !response.ok) return { state: "unread" };
      const call = Execution.safeParse(await read(response));
      return call.success && call.data.id === id ? callNow(call.data) : { state: "unread" };
    },
    newsOf: (body) => {
      const call = Execution.pick({ id: true, context_details: true }).safeParse(body);
      return call.success ? { id: call.data.id, reference: referenceOf(call.data) } : null;
    },
  };
}
