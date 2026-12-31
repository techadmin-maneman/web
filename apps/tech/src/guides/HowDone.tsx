// "How this visit is done", on a later job's preview and on the job (docs/prompts/tech-redesign.md, "Job"): a card of one
// row, the visit's steps counted at its end, opening the guide to that kind of visit.

import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { guides as copy } from "../content.ts";
import frame from "../frame/frame.module.css";

export function HowDone({ to, steps }: { readonly to: string; readonly steps: number }) {
  return (
    <Card>
      <ListRows className={frame.rowAlone}>
        <ListRow title={copy.howDone} end={copy.steps(steps)} to={to} />
      </ListRows>
    </Card>
  );
}
