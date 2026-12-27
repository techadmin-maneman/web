// The tries of a kind nobody has rung, as the console's API gives them, for the page tests of kinds of call.

import type { Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";

export const NOT_TRIED: Tries = {
  ...{ callers: [], stands: "not_tested", alone: null, averages: null, phones: [], latest: null },
  hours: { opens: 600, closes: 1140, rings: "now" },
};
