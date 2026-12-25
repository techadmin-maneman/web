// Every state a kind's agent can stand in, and what the API says of it. test/worker/calls/agent-table-rows.ts holds the
// first to be what the server says, and test/dom/ops-call-kind-words.test.ts has the page and the list say no more than is so.

interface StandsAs {
  readonly state: "up_to_date" | "updating" | "getting_ready" | "not_updated";
  readonly waits: boolean;
  /** Whether it was ever brought in step. */
  readonly isSynced: boolean;
  readonly fault: "unreachable" | "refused" | "too_long" | null;
  /** Whether it was refused, sent again by somebody and refused once more. */
  readonly again?: boolean;
  /** Which words its calls go by: those approved, the ones before, or none, as they wait. */
  readonly goesBy: "approved" | "before" | "none";
}

const WELL: StandsAs = { state: "up_to_date", waits: false, isSynced: true, fault: null, goesBy: "approved" };
const WAITS = { waits: true, goesBy: "none" } as const;

export const STANDINGS = {
  "first being made": { ...WELL, ...WAITS, state: "getting_ready", isSynced: false, fault: "unreachable" },
  "in step": WELL,
  "on its way": { ...WELL, state: "updating", goesBy: "before" },
  "stopped before its words were saved": { ...WELL, state: "updating", fault: "unreachable", goesBy: "before" },
  "half changed": { ...WELL, state: "updating", fault: "unreachable", goesBy: "before" },
  "with the questions of the words before": WELL,
  refused: { ...WELL, state: "not_updated", fault: "refused", goesBy: "before" },
  "too long": { ...WELL, state: "not_updated", fault: "too_long", goesBy: "before" },
  "refused before any words were live": {
    ...{ ...WELL, ...WAITS, state: "not_updated", isSynced: false, fault: "refused" },
  },
  "refused again": { ...WELL, state: "not_updated", fault: "refused", again: true, goesBy: "before" },
  "too long before any words were live": {
    ...{ ...WELL, ...WAITS, state: "not_updated", isSynced: false, fault: "too_long" },
  },
  "found missing by a call": { ...WELL, ...WAITS, state: "getting_ready" },
  "with a draft that waits": WELL,
} as const satisfies Readonly<Record<string, StandsAs>>;
export type Standing = keyof typeof STANDINGS;
