// A call they made to us (docs/decisions/0470-calls-to-us.md), read only, in the drawer its line on the Timeline opens
// (./Timeline.tsx): what it came to, the tasks and the visit it led to, what it found out, and what was said, as ./CallDrawer.tsx has
// them for a call the assistant made.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { Fact } from "@maneman/ui/DescriptionList";
import { TextLink } from "@maneman/ui/TextLink";
import { HUNG_UP } from "@rules/policy/calls.ts";
import { clients, tasks } from "../content.ts";
import { timeline } from "../content/timeline.ts";
import { useAccess } from "../lib/access.ts";
import { kindPath } from "../lib/task-links.ts";
import { clientPath } from "../route.ts";
import { FoundOut, Transcript } from "./CallDrawer.tsx";
import { momentOf, noteToUs, type About, type Of } from "./timeline-words.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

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

/** The visit it booked or moved, as it stands, which leads to their Visits; one cancelled is not listed there. */
function VisitLedTo({ visit, clientId }: { readonly visit: NonNullable<Call["visit"]>; readonly clientId: string }) {
  const type = clients.visits.types[visit.type];
  if (visit.cancelled) return timeline.visit.cancelled(type);
  return (
    <TextLink tight to={clientPath(clientId, "visits")}>
      {copy.visit(type, momentOf(visit.starts_at))}
    </TextLink>
  );
}

const OF_VISIT = {
  ...{ told_booked: STATE_TONES.call.told_wrong, told_moved: STATE_TONES.call.told_wrong },
  ...{ booked: STATE_TONES.call.done, moved: STATE_TONES.call.done },
};

function toneOf(call: Call): BadgeTone {
  const { told_problem, new_lead, result } = call;
  const came = copy.ofVisit(call);
  if (came !== null) return OF_VISIT[came];
  if (told_problem && result !== "asked_not_to_be_called") return STATE_TONES.call.problem;
  return result === "done" || (new_lead && result === "call_later") ? STATE_TONES.call.done : STATE_TONES.call.other;
}

export function CallToUsDrawer(props: { readonly call: Call; readonly about: About; readonly onClose: () => void }) {
  const { call, about } = props;
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/calls/{call_id}/transcript");
  const note = noteToUs(call);
  return (
    <Drawer title={copy.title} sub={about.name} onClose={props.onClose}>
      <div className={form.record}>
        <Fact term={rows.result} details={<Badge tone={toneOf(call)}>{copy.cameTo(call)}</Badge>} />
        {call.led_to.map((task) => (
          <Fact key={task.group} term={copy.ledTo} details={<LedTo {...task} />} />
        ))}
        {call.visit !== null && (
          <Fact term={copy.ledTo} details={<VisitLedTo visit={call.visit} clientId={about.clientId} />} />
        )}
        <Fact term={rows.when} details={momentOf(call.at)} />
        {call.seconds > 0 && <Fact term={rows.length} details={length(call.seconds)} />}
        {note !== "" && <Fact term={rows.note} details={note} />}
      </div>
      <FoundOut found={call.found} />
      {mayRead && call.result !== HUNG_UP && <Transcript call={call} about={about} />}
    </Drawer>
  );
}
