// What the flows keep of someone, and what goes to them: what their data export leaves out, and what an erasure does, for
// ./personal-data.ts.

import type { PersonalTable } from "./personal-data.ts";

/** How one of our messages was sent. */
const MESSAGE_SENDING = [
  "queued_at",
  "due_at",
  "late_from",
  "sending_at",
  "provider_message_id",
  "attempts",
  "last_error",
];
/** The version of a flow a run is on, what started it, what it is about, and what its waits count from. */
const RUN_START = [
  "version",
  "walked_version",
  "on_version",
  "subject_kind",
  "subject_id",
  "event",
  "counted_from",
  "moment_at",
];

export const FLOW_TABLES: Readonly<Record<string, PersonalTable>> = {
  flow_events: {
    leftOut: ["id", "person_id", "event", "at", "looked_at"],
    whyLeftOut: "That something of theirs changed, kept a minute or so: the export gives the thing itself.",
    erasure: { deletes: true, why: "Deleted with their runs, as no flow of theirs goes on." },
  },
  flow_runs: {
    leftOut: ["id", "flow_id", "person_id", ...RUN_START, "step", "step_since", "step_left", "on_step", "on_left"],
    whyLeftOut:
      "Our keys, what its waits count from and where it stands; the export names the flow, and gives each of its steps.",
    erasure: {
      deletes: true,
      why: "Deleted with its steps, as nothing more is sent; the messages keep their kind and dates.",
    },
  },
  calls: {
    leftOut: [
      "id",
      "person_id",
      "made_to_us",
      "flow_run_id",
      "flow_id",
      "flow_step",
      "flow_version",
      "tries_most",
      "due_at",
      "ask_at",
      "provider",
      "provider_call_id",
      "number_left_at",
      "on_their_number",
      "missed",
      "missed_on",
      "first_placed_at",
      "created_at",
      "kind_id",
      "kind_version",
      "cost_cents",
      "judged",
      "score",
      "broken_now",
      "reviewed_by",
      "reviewed_at",
      "reviews",
      "passed",
      "told_problem",
      "settled_at",
      "call_back_at",
    ],
    whyLeftOut:
      "Our and the provider's keys, the kind of call among them, when each try was due and asked about and the first was made, when the number called stopped being theirs, what it cost us, and how our reviews of it add up; whether Care took one passed to them, whether we took it for a problem with their hair patch, when we read it and when Care were to call them back; the export names the flow, or says it was their call to us, and gives what was said, how it was first scored, the score it has now and each review.",
    erasure: { deletes: true, why: "Deleted, with what was said: no call is owed to an erased record." },
  },
  call_stops: {
    leftOut: ["id", "person_id"],
    whyLeftOut: "Our keys.",
    erasure: { deletes: true, why: "Deleted: there is no number left to call." },
  },
  call_reviews: {
    leftOut: ["id", "call_id", "person_id", "nth", "line", "answer", "broken", "by"],
    whyLeftOut: "Our keys, which of us reviewed it, and which line of our own scorecard they changed.",
    erasure: { deletes: true, why: "Deleted with the calls they are about." },
  },
  call_asks: {
    leftOut: ["id", "call_id", "person_id", "flow_id", "flow_step", "decided_by", "number_left_at"],
    whyLeftOut:
      "Our keys, which of us decided, and when the number asked about stopped being theirs; the export names the flow.",
    erasure: { deletes: true, why: "Deleted with the calls they are about." },
  },
  outbound_messages: {
    leftOut: [
      "id",
      "person_id",
      "subject_kind",
      "subject_id",
      ...MESSAGE_SENDING,
      "buttons",
      "template_version",
      "flow_run_id",
      "flow_step",
    ],
    whyLeftOut:
      "Our and WhatsApp's keys, how each message was sent, and the words on its buttons, the same for everyone.",
    erasure: {
      blanks: ["text", "buttons"],
      why: "The words go, and those of a message that names them to whoever invited them; that each was sent stays, its kind and dates. Any not yet sent is cancelled.",
    },
  },
};
