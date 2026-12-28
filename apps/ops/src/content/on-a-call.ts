// What a visit says of the calls it was booked and moved on (docs/decisions/0476-a-visit-moved-on-a-call.md), in its
// drawer on the board and on its client's Visits.

import { keptWhole } from "@maneman/web-kit/kept-whole";

export const onACall = {
  /** A row of the drawer: "Moved", and beside it "On a call, Mon 21 Dec, 6:50 pm". */
  rows: { booked: "Booked", moved: "Moved" },
  how: "On a call",
  /** The same in a line of its own. */
  line: { booked: "Booked on a call", moved: "Moved on a call" },
  was: (when: string) => keptWhole(`Was ${when}`),
};
