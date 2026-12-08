// Home's line to the questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md), beneath the visit's
// card while there is anything to ask.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { questions } from "../content.ts";
import { questionsOf } from "../lib/counts.ts";
import { useSession } from "../session.ts";

export function QuestionsRow() {
  const { me } = useSession();
  if (questionsOf(me) === null) return null;
  return (
    <ListRows>
      <ListRow icon={CLIENT_ICONS.chat} title={questions.row} meta={questions.rowMeta} to="/questions" chevron />
    </ListRows>
  );
}
