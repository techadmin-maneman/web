// A cohort opened beside its list, a PostHog one (./CohortsScreen.tsx) or one of people who have not booked yet
// (./LeadGroups.tsx): its people and how each is reached, and in their place the message to those who take one or the
// list of those to call, where the caller may do either (docs/decisions/0367-messaging-a-cohort.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { BackButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import type { Loaded } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useId, useState, type ReactNode } from "react";
import type { CohortTemplate } from "@rules/config/message-templates.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { useSaid } from "../lib/said.ts";
import { CohortCalls, type CohortCallList } from "./CohortCalls.tsx";
import { CohortSend, type CohortMessage } from "./CohortSend.tsx";

/** What the drawer opens in place of the people: the check before the cohort's message, or those to call. */
type Opened = "send" | "calls";

const WAYS = [
  { opens: "send", icon: ACTION_ICONS.send, label: copy.send.open },
  { opens: "calls", icon: ACTION_ICONS.phone, label: copy.calls.open },
] as const;

/**
 * At the drawer's foot under the people, what opens in their place. Drawn anew with them, it gives the keyboard to the
 * one they came back from.
 */
function PeopleFoot(props: {
  readonly ways: readonly (typeof WAYS)[number][];
  readonly from: Opened | null;
  readonly onOpen: (opened: Opened) => void;
}) {
  const cameFrom = useFocusOnMount<HTMLButtonElement>();
  return props.ways.map(({ opens, icon, label }) => (
    <Button
      key={opens}
      ref={opens === props.from ? cameFrom : null}
      icon={icon}
      variant="outline"
      size="small"
      onClick={() => {
        props.onOpen(opens);
      }}
    >
      {label}
    </Button>
  ));
}

export function CohortDrawer<Template extends CohortTemplate>(props: {
  readonly title: string;
  readonly loaded: Loaded<unknown>;
  readonly onRetry: () => void;
  /** How many are in it, once they have come. */
  readonly people: number;
  /** Null where the caller may not message it, or its people are sent none. */
  readonly message: CohortMessage<Template> | null;
  /** Null where the caller may not call them. */
  readonly calls: CohortCallList | null;
  readonly onClose: () => void;
  /** Its people, in a table named by the drawer's title. */
  readonly children: (titleId: string) => ReactNode;
}) {
  const { loaded, message, calls } = props;
  const titleId = useId();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [from, setFrom] = useState<Opened | null>(null);
  const [said, say] = useSaid();
  const sending = useOneAtATime();
  const ways = WAYS.filter(({ opens }) => (opens === "send" ? message : calls) !== null);
  const back = () => {
    setOpened(null);
  };
  const open = (next: Opened) => {
    setFrom(next);
    say(null);
    setOpened(next);
  };
  let foot: ReactNode;
  if (opened === "calls") foot = <BackButton onClick={back} />;
  else if (opened === null && props.people > 0 && ways.length > 0) {
    foot = <PeopleFoot ways={ways} from={from} onOpen={open} />;
  }
  return (
    <FormDrawer title={props.title} titleId={titleId} busy={sending[0]} foot={foot} onClose={props.onClose}>
      {opened === "send" && message !== null && (
        <CohortSend
          message={message}
          sending={sending}
          onSent={(words) => {
            say(words);
            back();
          }}
          onBack={back}
        />
      )}
      {opened === "calls" && calls !== null && <CohortCalls list={calls} />}
      {opened === null && (
        <>
          {loaded.state === "loading" && <PanelLoading />}
          {loaded.state === "failed" && <PanelFailed onRetry={props.onRetry} requestId={loaded.requestId} />}
          {loaded.state === "loaded" && props.children(titleId)}
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        </>
      )}
    </FormDrawer>
  );
}
