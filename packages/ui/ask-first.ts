// What asks before Escape puts back what is typed in an open row (./EditableRow.tsx): a drawer that asks before typed
// words are lost gives its own question here, for its rows to ask too. It is given the row's form and what puts the
// value back; with nothing that asks, the value is put back at once.

import { createContext } from "react";

export const AskFirst = createContext<(row: HTMLElement, putBack: () => void) => void>((_row, putBack) => {
  putBack();
});
