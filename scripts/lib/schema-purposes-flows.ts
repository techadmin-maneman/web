// What the tables of the flows of messages are for, in a line each (./schema-purposes.ts holds the rest).

export const FLOW_PURPOSES = {
  flows: "Each flow of messages to clients: whether it is on, and what of it is locked (ADR 0436, ADR 0437).",
  flow_versions:
    "Each version of a flow: what starts it, whom it is for, when they leave it, and its steps; the newest published is in force, and one with no date is the draft (ADR 0436).",
  flow_runs:
    "Each person's way through a flow: what started it and what it is about, the instant its waits count from, the wait it stands at, and how it ended (ADR 0439).",
  flow_steps_done:
    "Each step a run has done or waits on, once: what it came to, what it made, and when the run goes on without a result (ADR 0439).",
} as const;
