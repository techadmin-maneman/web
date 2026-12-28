// The messages and their Undo, one script fetched behind the first screen (./Said.tsx). The client's own part is handed
// in: imported here, it would split the client out of the first script.

import { Messages, type MessagesWords } from "@maneman/ui/Messages";
import { oneUndo } from "@maneman/ui/one-undo";
import { createElement } from "react";

export function messagesWith(...ways: Parameters<typeof oneUndo>) {
  const undoes = oneUndo(...ways);
  return (props: { readonly words: MessagesWords }) => createElement(Messages, { ...props, undoes });
}
