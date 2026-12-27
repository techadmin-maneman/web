// What a version of a kind of call changed, as its own page and its weeks both say it.

import type { components } from "../api-schema.ts";
import { callKinds as copy } from "../content/call-kinds.ts";

type Change = components["schemas"]["CallKindWeeks"]["approved"][number]["changes"][number];

/** "Brief", or "To find out: What they asked". */
export const changeWords = ({ part, name }: Pick<Change, "part" | "name">): string =>
  name === undefined ? copy.parts[part] : `${copy.parts[part]}: ${name}`;
