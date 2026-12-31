// A cohort opened beside its list, a PostHog one (./PosthogCohorts.tsx) or one of the people who reached us
// (./LeadGroups.tsx): its people, where each stands and how each is reached, and in their place the message to those
// who take one or the list of those to call, where the caller may do either (docs/decisions/0367-messaging-a-cohort.md).
// A row's own buttons open it on either at once. What is sent or called is for the people its list shows.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { BackButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Toast } from "@maneman/ui/Toast";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import type { Loaded } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView, type TableView } from "@maneman/ui/useTableView";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useId, useState, type ReactNode } from "react";
import type { CohortTemplate } from "@rules/config/message-templates.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import { REACHED_STATUSES } from "@rules/policy/lead-groups.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { foundBy } from "../lib/found-by.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { CohortCalls, type CohortCallList } from "./CohortCalls.tsx";
import { CohortPeople, columnsOf, type ListKind, type Person } from "./CohortPeople.tsx";
import { CohortSend, type CohortMessage } from "./CohortSend.tsx";
import { isShown, standingOf, type Shown } from "./standing.tsx";
import type { WhomChosen } from "./Whom.tsx";

/** What the drawer opens in place of the people: the check before the cohort's message, or those to call. */
export type Way = "send" | "calls";

/** Where a press on the page opens a cohort: its list on some of its people, or at once its message or call list. */
export interface OpenAt {
  readonly shown: Shown;
  readonly way: Way | null;
}

/** What is open in the people's place, and for whom of them. */
export interface Asked {
  readonly way: Way;
  /** The choice it opens on. */
  readonly whom: WhomChosen;
  /** The people the list was narrowed to by its search and its lists; undefined for all of them. */
  readonly among: readonly string[] | undefined;
  /** What it was narrowed by, beneath the title. */
  readonly by: string;
  /** Opened by the page's row, which it goes back to. */
  readonly fromRow: boolean;
}

const WAYS = [
  { opens: "send", icon: VERBS.send, label: copy.send.open },
  { opens: "calls", icon: VERBS.call, label: copy.calls.open },
] as const;

/**
 * At the drawer's foot under the people, what opens in their place. Drawn anew with them, it gives the keyboard to the
 * one they came back from.
 */
function PeopleFoot(props: {
  readonly ways: readonly (typeof WAYS)[number][];
  readonly from: Way | null;
  readonly onOpen: (opened: Way) => void;
}) {
  const cameFrom = useFocusOnMount<HTMLButtonElement>();
  return props.ways.map(({ opens, icon, label }) => (
    <Button
      key={opens}
      ref={opens === props.from ? cameFrom : null}
      icon={icon}
      variant="secondary"
      size="small"
      onClick={() => {
        props.onOpen(opens);
      }}
    >
      {label}
    </Button>
  ));
}

const mayBeAsked = ({ status }: Person): boolean => isOneOf(REACHED_STATUSES, status);

/** The words a list is narrowed by, each list's choice and then what is searched for. */
const narrowedBy = ({ columns, chosen, search }: TableView<Person>): string =>
  dotted(...columns.map((_, at) => chosen[at]), search.trim() === "" ? null : `“${search.trim()}”`);

/** Before its people have come. */
const NO_PEOPLE: readonly Person[] = [];

/** What stands in the people's place, and the way back from it: to them, or to the page where its row opened it. */
function useAsked(way: Way | null, onClose: () => void) {
  const [asked, setAsked] = useState<Asked | null>(
    way === null ? null : { way, whom: "not_contacted", among: undefined, by: "", fromRow: true },
  );
  const [from, setFrom] = useState<Way | null>(null);
  const toPeople = () => {
    setFrom(asked?.way ?? null);
    setAsked(null);
  };
  const back = asked?.fromRow === true ? onClose : toPeople;
  return { asked, setAsked, from, toPeople, back };
}

/** Its people, or that they are on their way or did not come. */
function People(props: {
  readonly loaded: Loaded<readonly Person[]>;
  readonly onRetry: () => void;
  readonly children: ReactNode;
}) {
  const { loaded } = props;
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={props.onRetry} requestId={loaded.requestId} />;
  return props.children;
}

interface Props<Template extends CohortTemplate> {
  readonly kind: ListKind;
  readonly title: string;
  /** How many are in it, in words: "16 came". */
  readonly who: (count: number) => string;
  /** How many the page said, until they have come. */
  readonly count: number;
  /** The days they joined in, as the page's choice says them. */
  readonly joined: string;
  readonly people: Loaded<readonly Person[]>;
  readonly onRetry: () => void;
  /** A message is out: where they stand has changed. */
  readonly onSent: () => void;
  readonly at: OpenAt;
  /** Null where the caller may not message it, or its people are sent none. */
  readonly message: CohortMessage<Template> | null;
  /** Null where the caller may not call them. */
  readonly calls: CohortCallList | null;
  readonly onClose: () => void;
}

export function CohortDrawer<Template extends CohortTemplate>(props: Props<Template>) {
  const { kind, people: loaded, message, calls, at } = props;
  const titleId = useId();
  const phone = useIsPhone();
  const [shown, setShown] = useState(at.shown);
  const { asked, setAsked, from, toPeople, back } = useAsked(at.way, props.onClose);
  const [said, say] = useSaid();
  const sending = useOneAtATime();
  const people = loaded.state === "loaded" ? loaded.value : NO_PEOPLE;
  // Kept here, so the people come back from the message or the call list as they were searched and narrowed.
  const view = useTableView(
    people.filter(({ status }) => isShown(shown, status)),
    columnsOf(kind, phone),
    { search: (person) => foundBy(person.name, person.mobile) },
  );
  const ways = WAYS.filter(({ opens }) => (opens === "send" ? message : calls) !== null);
  const open = (way: Way) => {
    say(null);
    setAsked({
      way,
      whom: shown === "contacted" ? "contacted" : "not_contacted",
      among: view.narrowed ? people.filter(view.keeps).map(({ id }) => id) : undefined,
      by: narrowedBy(view),
      fromRow: false,
    });
  };
  const asks =
    ways.length > 0 && people.some((each) => isShown(shown, each.status) && view.keeps(each) && mayBeAsked(each));
  const foot =
    asked === null
      ? asks && <PeopleFoot ways={ways} from={from} onOpen={open} />
      : asked.way === "calls" && <BackButton onClick={back} />;
  const count = loaded.state === "loaded" ? people.length : props.count;
  const sub = asked === null ? copy.sub(props.who(count), props.joined) : dotted(props.joined, asked.by);
  return (
    <Drawer
      wide
      // The choices of a message stay where they are on a phone as what each would reach changes beneath them.
      tall
      title={props.title}
      titleId={titleId}
      sub={sub}
      busy={sending[0]}
      foot={foot === false ? undefined : foot}
      onClose={props.onClose}
    >
      {asked?.way === "send" && message !== null && (
        <CohortSend
          message={message}
          asked={asked}
          sending={sending}
          onSent={(words, isAnyLeft) => {
            props.onSent();
            if (isAnyLeft) return;
            say(words);
            toPeople();
          }}
          onBack={back}
        />
      )}
      {asked?.way === "calls" && calls !== null && <CohortCalls list={calls} asked={asked} />}
      {asked === null && (
        <>
          <People loaded={loaded} onRetry={props.onRetry}>
            <CohortPeople
              kind={kind}
              titleId={titleId}
              view={view}
              standing={standingOf(people)}
              shown={shown}
              onShow={setShown}
            />
          </People>
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        </>
      )}
    </Drawer>
  );
}
