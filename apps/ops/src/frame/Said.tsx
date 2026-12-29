// What the console says at the foot of its window, and its one Undo at a time: how one is sent, and what hears every press
// while one is offered or on its way (docs/decisions/0474-one-undo-at-a-time.md).

import { Messages } from "@maneman/ui/Messages";
import { oneUndo } from "@maneman/ui/one-undo";
import { putBack, saveFresh } from "../api.ts";

const undoes = oneUndo(putBack, saveFresh);

export const Said = () => <Messages undoes={undoes} />;
