// The tries of a kind nobody has rung, as the console's API gives them, for the page tests of kinds of call.

import type { Kind, Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";

export const NOT_TRIED: Tries = {
  ...{ revision: "11111111-1111-4111-8111-000000000001", retired: false },
  ...{ callers: [], stands: "not_tested", alone: null, averages: null, phones: [], latest: null },
  hours: { opens: 600, closes: 1140, rings: "now" },
};

/** The scores as they are answered: of the kind as the server has it then. */
export const triesFor = ({ revision, retired }: Kind, tries = NOT_TRIED): Tries => ({
  ...{ ...tries, revision },
  retired: retired !== null,
});
