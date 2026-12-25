// The agents the provider refused at a later step of a change, or once more, whatever is done to them there
// (./agent-table-rows.ts).

import { heldInEach, TABLES } from "./agent-table-rows.ts";

heldInEach(TABLES.again);
for (const step of ["as its questions were read", "at a question", "as it went live"] as const)
  heldInEach(["refused"], step);
