// What every row of a flow is given: nothing in one is out until Publish, so a change has no Undo of its own; "Discard
// changes" puts the whole draft back.

import { EDITING } from "../content/common.ts";

export const DRAFT_ROW = { words: EDITING, undo: false } as const;
