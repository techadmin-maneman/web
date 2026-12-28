// The calls a client made to us, as the console reads them (../client-calls-to-us.e2e.ts), at the noon of ./timeline.ts.
// Every name, number and word is made up.

import type { OpsReply } from "../answer.ts";

type Timeline = OpsReply<"/api/clients/{id}/timeline">;

const NOBODY = { side: "nobody", name: null } as const;
const THEIRS = { side: "client", name: null } as const;
const ABOUT_NOTHING = { result: "done", passed: null, told_problem: false, new_lead: false } as const;
const TO_US = { ...ABOUT_NOTHING, kind: "call_to_us", by: THEIRS, led_to: [] as never[], visit: null } as const;
const TASK = { kind: "task", event: "opened", by: NOBODY, text: null, how: null, reason: null } as const;
const needed = (answer: string | null) => ({ name: "What they needed", type: "words", answer }) as const;

/** They told of a problem, spoke to Care, waited for them in vain, asked us to stop, only talked, were cut off, and hung up. */
export const CALLS_TO_US = {
  lines: [
    {
      ...{ ...TASK, id: "opened a-1", at: "2027-09-22T05:12:00.000Z", group: "told_problem" },
      opened_at: "2027-09-22T05:12:00.000Z",
    },
    {
      ...{ ...TO_US, id: "us-1", at: "2027-09-22T05:10:00.000Z", seconds: 130, told_problem: true },
      led_to: [{ group: "told_problem", open: true }],
      text: "The front edge lifts at the left since the gym. Wants it seen to this week.",
      found: [needed("Something wrong with their patch"), { name: "Wants a call back", type: "yes_no", answer: true }],
    },
    {
      ...{ ...TO_US, id: "us-2", at: "2027-09-21T06:12:00.000Z", result: "asked_for_person", passed: "taken" },
      ...{ seconds: 74, text: "Wanted to go over a bill with someone.", found: [needed("A bill")] },
    },
    {
      ...{ ...TO_US, id: "us-3", at: "2027-09-20T06:12:00.000Z", result: "asked_for_person", passed: "missed" },
      led_to: [{ group: "asked_for_person", open: false }],
      ...{ seconds: 40, text: "Wanted Care.", found: [needed(null)] },
    },
    {
      ...{ ...TO_US, id: "us-4", at: "2027-09-19T06:12:00.000Z", result: "asked_not_to_be_called" },
      ...{ seconds: 21, text: "The person asked not to be called.", found: [] },
    },
    { ...TO_US, id: "us-5", at: "2027-09-18T06:12:00.000Z", seconds: 60, text: "Asked how to wash it.", found: [] },
    {
      ...{ ...TO_US, id: "us-6", at: "2027-09-17T06:12:00.000Z", result: "failed", seconds: 1, text: null, found: [] },
      led_to: [{ group: "call_not_known", open: true }],
    },
    { ...TO_US, id: "us-7", at: "2027-09-16T05:02:00.000Z", result: "hung_up", seconds: 3, text: null, found: [] },
  ],
} satisfies Timeline;

/** The one line of somebody new who called, and asked to be called back. */
export const NEW_CALLER = {
  lines: [
    {
      ...{ ...TO_US, id: "us-8", at: "2027-09-22T05:05:00.000Z", result: "call_later", seconds: 58, new_lead: true },
      ...{ text: "Asked how the demo works. Wants to be called back in the evening.", found: [needed("A demo")] },
    },
  ],
} satisfies Timeline;

export const SAID_TO_US: OpsReply<"/api/clients/{id}/calls/{call_id}/transcript"> = {
  voice: "asha",
  turns: [
    { who: "assistant", said: "Hello, how can I help?" },
    { who: "person", said: "Haan, the front edge is lifting. Gym ke baad se." },
  ],
};
