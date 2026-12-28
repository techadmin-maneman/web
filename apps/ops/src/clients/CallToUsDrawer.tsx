// A call they made to us (docs/decisions/0470-calls-to-us.md), read only, in the drawer its line on the Timeline opens
// (./Timeline.tsx): what it came to, the tasks it led to, what it found out, and what was said, as ./CallDrawer.tsx has
// them for a call the assistant made.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { ReadRow } from "@maneman/ui/RecordRows";
import { TextLink } from "@maneman/ui/TextLink";
import { HUNG_UP } from "@rules/policy/calls.ts";
import { tasks } from "../content.ts";
import { timeline } from "../content/timeline.ts";
import { useAccess } from "../lib/access.ts";
import { kindPath } from "../lib/task-links.ts";
import { FoundOut, Transcript } from "./CallDrawer.tsx";
import { momentOf, noteToUs, type About, type Of } from "./timeline-words.ts";

const copy = timeline.callToUs;
const { rows, length } = timeline.call;

type Call = Of<"call_to_us">;

/** A task of Care's by its name, which leads to it while what this call asked for is still to be done. */
function LedTo({ group, open }: Call["led_to"][number]) {
  const words = copy.task(tasks.groups[group]);
  return open ? (
    <TextLink tight to={kindPath(group)}>
      {words}
    </TextLink>
  ) : (
    words
  );
}

function toneOf({ told_problem, new_lead, result }: Call): BadgeTone {
  if (told_problem && result !== "asked_not_to_be_called") return "attention";
  return result === "done" || (new_lead && result === "call_later") ? "done" : "neutral";
}

export function CallToUsDrawer(props: { readonly call: Call; readonly about: About; readonly onClose: () => void }) {
  const { call, about } = props;
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/calls/{call_id}/transcript");
  const note = noteToUs(call);
  return (
    <Drawer title={copy.title} sub={about.name} onClose={props.onClose}>
      <div className={form.record}>
        <ReadRow label={rows.result} value={<Badge tone={toneOf(call)}>{copy.cameTo(call)}</Badge>} />
        {call.led_to.map((task) => (
          <ReadRow key={task.group} label={copy.ledTo} value={<LedTo {...task} />} />
        ))}
        <ReadRow label={rows.when} value={momentOf(call.at)} />
        {call.seconds > 0 && <ReadRow label={rows.length} value={length(call.seconds)} />}
        {note !== "" && <ReadRow label={rows.note} value={note} />}
      </div>
      <FoundOut found={call.found} />
      {mayRead && call.result !== HUNG_UP && <Transcript call={call} about={about} />}
    </Drawer>
  );
}
