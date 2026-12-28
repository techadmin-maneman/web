// The Timeline, the first tab of a person's page (docs/decisions/0422-one-profile-one-timeline.md): everything that has
// happened with them, newest first, a day at a time, narrowed to one kind by the row of filters above. It is read whole
// at once; a long story is shown a part at a time.

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { TimelineDays, TimelineKinds, type TimelineDay } from "@maneman/ui/TimelineDays";
import { failedRequestId, useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback, useEffect, useRef, useState } from "react";
import { timeline as copy } from "../content/timeline.ts";
import { callAsked, forgetCall } from "./call-asked.ts";
import { CallDrawer } from "./CallDrawer.tsx";
import { CallToUsDrawer } from "./CallToUsDrawer.tsx";
import { clientsApi } from "./clients-api.ts";
import { drawnOf, headingOf, type About, type Line, type Of } from "./timeline-words.ts";

const PART = 50;

type Kind = keyof typeof copy.kinds;
const KINDS = Object.keys(copy.kinds) as Kind[];

/** The filter a line is under: a follow-up set is one of the contacts, as is what our flows did or were let do. */
function kindOf({ kind }: Line): Kind {
  const isCall = kind === "call" || kind === "call_to_us" || kind === "call_ask";
  return isCall || kind === "follow_up" || kind === "message" ? "contact" : kind;
}

type Call = Of<"call"> | Of<"call_to_us">;
const isCall = (line: Line): line is Call => line.kind === "call" || line.kind === "call_to_us";

function daysOf(shown: readonly Line[], about: About, onCall: (call: Call) => void): TimelineDay[] {
  const days = Map.groupBy(shown, (line) => indiaDate(line.at));
  return [...days].map(([day, lines]) => ({
    ...{ key: day, heading: headingOf(day, about.today) },
    lines: lines.map((line) => {
      const drawn = drawnOf(line, about);
      if (!isCall(line)) return drawn;
      return {
        ...drawn,
        onOpen: () => {
          onCall(line);
        },
      };
    }),
  }));
}

function Story({ about }: { readonly about: About }) {
  const { lines } = about;
  const [kind, setKind] = useState<Kind>("all");
  const [parts, setParts] = useState(1);
  const [call, setCall] = useState<Call | null>(() => {
    const asked = callAsked();
    return lines.filter(isCall).find(({ id }) => id === asked) ?? null;
  });
  const log = useRef<HTMLDivElement>(null);
  const closeCall = () => {
    setCall(null);
    forgetCall();
  };
  const counts = KINDS.map((each) => ({
    ...{ kind: each, name: copy.kinds[each] },
    count: each === "all" ? lines.length : lines.filter((line) => kindOf(line) === each).length,
  })).filter(({ count }) => count > 0);
  // A kind whose last line has gone since, as a note taken off, is no longer offered.
  const chosen = counts.some((each) => each.kind === kind) ? kind : "all";
  const asked = lines.filter((line) => chosen === "all" || kindOf(line) === chosen);
  const shown = asked.slice(0, parts * PART);
  // The last press takes the button with it: the keyboard goes to the first line it brought.
  useEffect(() => {
    if (parts === 1) return;
    focusIfLost(log.current?.querySelectorAll("li")[(parts - 1) * PART] ?? null, { preventScroll: true });
  }, [parts]);
  if (lines.length === 0) return <EmptyState look="panel" icon={ACTION_ICONS.rotateCcwClock} line={copy.nothing} />;
  return (
    <div ref={log}>
      <TimelineKinds
        label={copy.show}
        kinds={counts}
        chosen={chosen}
        onChoose={(next) => {
          setKind(next);
          setParts(1);
        }}
      />
      <TimelineDays
        days={daysOf(shown, about, setCall)}
        foot={
          shown.length < asked.length && (
            <Button
              icon={VERBS.showMore}
              variant="secondary"
              size="small"
              onClick={() => {
                setParts(parts + 1);
              }}
            >
              {copy.earlier}
            </Button>
          )
        }
      />
      {call?.kind === "call" && <CallDrawer call={call} about={about} onClose={closeCall} />}
      {call?.kind === "call_to_us" && <CallToUsDrawer call={call} about={about} onClose={closeCall} />}
    </div>
  );
}

export function ClientTimeline(props: Pick<About, "clientId" | "name" | "isLead">) {
  const { clientId } = props;
  const load = useCallback(() => clientsApi.timeline(clientId), [clientId]);
  const [loaded, retry] = useLoad(load);
  return (
    <Panel titleId="client-timeline" title={copy.title}>
      {whenLoaded(loaded, {
        loading: <PanelLoading />,
        failed: <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />,
        loaded: ({ lines }) => <Story about={{ ...props, today: todayInIndia(apiNow()), lines }} />,
      })}
    </Panel>
  );
}
