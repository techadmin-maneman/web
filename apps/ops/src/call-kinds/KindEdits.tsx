// The drawer that changes a part of a kind of call, for whichever was pressed on its page.

import { useState } from "react";
import { newestShape } from "./came-first.ts";
import type { EditProps } from "./EditKind.tsx";
import { AddFind, AddLine, EditFind, EditLine } from "./EditList.tsx";
import { EditLow, EditNever, EditSetUp, EditText, EditTold } from "./EditParts.tsx";
import { EditLibrary } from "./KindFiles.tsx";

/** What is being changed: a part, or an answer or a line by its key, null for a new one. */
export type Editing =
  | { readonly what: "opening_en" | "opening_hi" | "brief" | "never" | "low_below" | "told" | "library" | "set_up" }
  | { readonly what: "find" | "line"; readonly key: string | null };

export function KindEdits({ editing, kind: now, ...rest }: EditProps & { readonly editing: Editing }) {
  // As it was opened: an answer somebody takes out meanwhile is still the one being changed here.
  const [kind] = useState(now);
  const props = { ...rest, kind };
  switch (editing.what) {
    case "opening_en":
    case "opening_hi":
    case "brief":
      return <EditText {...props} part={editing.what} />;
    case "never":
      return <EditNever {...props} />;
    case "low_below":
      return <EditLow {...props} />;
    case "told":
      return <EditTold {...props} />;
    case "library":
      return <EditLibrary {...props} />;
    case "set_up":
      return <EditSetUp {...props} />;
    case "find": {
      const find = newestShape(kind).finds.find(({ key }) => key === editing.key);
      return find === undefined ? <AddFind {...props} /> : <EditFind {...props} find={find} />;
    }
    case "line": {
      const line = newestShape(kind).scorecard.find(({ key }) => key === editing.key);
      return line === undefined ? <AddLine {...props} /> : <EditLine {...props} line={line} />;
    }
  }
}
