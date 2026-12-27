// A cohort's people in its drawer (./CohortDrawer.tsx): its own bar, a choice for each way they stand with how many
// do, and those chosen, each with where they stand, when we were last in touch, what brought them and how they are
// reached. A table at a desk; on a phone a row each, in the order they came.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { CellDetail, givesWay } from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import type { Column, TableView } from "@maneman/ui/useTableView";
import { fullDate, indiaDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import type { ReactNode } from "react";
import { hasName } from "@rules/lib/person-name.ts";
import { channelNamed } from "@rules/policy/channels.ts";
import { COHORT_STATUSES } from "@rules/policy/lead-groups.ts";
import { cohorts } from "../content/cohorts.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { lastWords } from "../lib/lead-standing.ts";
import { useIsPhone } from "../lib/media.ts";
import { phoneWords } from "../lib/phone.ts";
import { personPath } from "../route.ts";
import { dayOf } from "./cells.ts";
import type { CohortMember } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";
import { PeopleTable } from "./PeopleTable.tsx";
import { countOf, Mark, Square, StandingBar, type Shown, type Standing } from "./standing.tsx";

const copy = cohorts.people;

const dayJoined = (person: Person): string => fullDate(indiaDate(person.joined_at));

/** Someone in a cohort of either kind. */
export interface Person extends Omit<CohortMember, "city" | "stage"> {
  /** Their city, or the pincode they gave. */
  readonly place: string | null;
  /** A lead's step, where it says more than their status does, or a client's stage. */
  readonly step: string | null;
  /** The cohort they are in, where the list runs across them. */
  readonly cohort?: string;
}

/** Which list it is: a cohort of our own records, one of PostHog's, or everyone nobody has contacted. */
export type ListKind = "leads" | "members" | "untouched";

interface Told extends Column<Person> {
  readonly cell?: (person: Person) => ReactNode;
}

const nameOf = (person: Pick<Person, "name" | "mobile">): string => calledOf(person.name, person.mobile);

/** A number or a day, whole however narrow its column. */
const OneLine = ({ children }: { readonly children: string }) => <span className={styles.oneLine}>{children}</span>;

/** Their number beneath their name, unless it stands in its place. */
const numberOf = ({ name, mobile }: Person): string | null =>
  hasName(name) && mobile !== null ? phoneWords(mobile) : null;

const reachOf = ({ reach }: Person): string => (reach === "none" ? "" : copy.reach[reach]);

const named = (label: string): Told => ({ label, sort: nameOf });
const STATUS: Told = {
  label: cohorts.status,
  sort: (person) => COHORT_STATUSES.indexOf(person.status),
  cell: ({ status, step }) => <Mark status={status} step={step} />,
};
const CITY: Told = {
  label: copy.city,
  sort: (person) => person.place ?? "",
  choice: (person) => person.place ?? "",
  cell: ({ place }) => place ?? <NoValue />,
};
const LAST: Told = {
  label: copy.last,
  sort: (person) => person.last?.at ?? "",
  cell: ({ last }) =>
    last === null ? (
      <NoValue />
    ) : (
      <>
        {dayOf(last.at)}
        <CellDetail>{lastWords(last)}</CellDetail>
      </>
    ),
};
/** In a window little wider than a phone's, the last two columns stand beneath where each person came from. */
const NARROWEST = "third";

const SOURCE: Told = {
  label: copy.source,
  choice: (person) => channelNamed(person.channel),
  cell: (person) => (
    <>
      {channelNamed(person.channel)}
      {person.campaign !== null && <CellDetail>{person.campaign}</CellDetail>}
      <CellDetail once={NARROWEST} name={copy.joined}>
        {dayJoined(person)}
      </CellDetail>
      {person.reach !== "none" && (
        <CellDetail once={NARROWEST} name={copy.reachBy}>
          {reachOf(person)}
        </CellDetail>
      )}
    </>
  ),
};
const JOINED: Told = {
  label: copy.joined,
  givesWay: NARROWEST,
  sort: (person) => person.joined_at,
  cell: (person) => <OneLine>{dayJoined(person)}</OneLine>,
};
const REACH: Told = {
  label: copy.reachBy,
  givesWay: NARROWEST,
  choice: reachOf,
  cell: (person) => (person.reach === "none" ? <NoValue /> : reachOf(person)),
};

const LISTS: Readonly<Record<ListKind, readonly Told[]>> = {
  leads: [named(cohorts.leads.person), STATUS, CITY, LAST, SOURCE, JOINED, REACH],
  members: [
    named(cohorts.members.person),
    { ...STATUS, cell: ({ status }) => <Mark status={status} /> },
    CITY,
    { label: copy.stage, choice: (person) => person.step ?? "", cell: (person) => person.step },
    LAST,
    SOURCE,
    JOINED,
    REACH,
  ],
  untouched: [
    named(cohorts.leads.person),
    {
      label: copy.cohort,
      sort: (person) => person.cohort ?? "",
      choice: (person) => person.cohort ?? "",
      cell: (person) => person.cohort,
    },
    CITY,
    SOURCE,
    JOINED,
    REACH,
  ],
};

/** A list's columns; on a phone, whose rows keep the order they came in, none sorts. */
export const columnsOf = (kind: ListKind, phone: boolean): readonly Told[] =>
  phone ? LISTS[kind].map(({ sort: _sort, ...column }) => column) : LISTS[kind];

/** The cohort's bar over its choices: those not booked, or of PostHog's everyone, then each way its people stand. */
function Choices(props: {
  readonly kind: ListKind;
  readonly standing: Standing;
  readonly shown: Shown;
  readonly onShow: (shown: Shown) => void;
}) {
  const { standing, shown } = props;
  const choices = [
    props.kind === "members" ? (["all", copy.all] as const) : (["open", copy.notBooked] as const),
    ...COHORT_STATUSES.map((status) => [status, cohorts.statuses[status]] as const),
    ...(props.kind === "members" ? [] : [["all", copy.all] as const]),
  ];
  return (
    <div className={styles.standing}>
      <StandingBar standing={standing} lit={shown} />
      <ToggleGroup className={styles.choices} label={cohorts.status}>
        {choices.map(([choice, words]) => {
          const count = countOf(standing, choice);
          // The one chosen stays, though a message has since moved its last person on.
          if (count === 0 && choice !== shown) return null;
          return (
            <ToggleButton
              key={choice}
              pressed={choice === shown}
              count={count}
              onClick={() => {
                props.onShow(choice);
              }}
            >
              {choice !== "open" && choice !== "all" && <Square status={choice} />}
              {words}
            </ToggleButton>
          );
        })}
      </ToggleGroup>
    </div>
  );
}

/** What a phone's row says of someone beneath their name, a line for each thing. */
function Lines({ person, kind }: { readonly person: Person; readonly kind: ListKind }) {
  const { step, last } = person;
  const reached = dotted(numberOf(person), person.place);
  return (
    <span className={styles.lines}>
      {kind === "untouched" ? (
        <span>{person.cohort}</span>
      ) : (
        <span>
          <span className={styles.markLine}>
            <Mark status={person.status} />
          </span>
          {step !== null && ` · ${step}`}
        </span>
      )}
      {reached !== "" && <span>{reached}</span>}
      <span>{[channelNamed(person.channel), person.campaign].filter((word) => word !== null).join(", ")}</span>
      <span>{last === null ? copy.joinedOn(dayJoined(person)) : `${lastWords(last)}, ${dayOf(last.at)}`}</span>
    </span>
  );
}

function PhoneList({ view, kind }: { readonly view: TableView<Person>; readonly kind: ListKind }) {
  return (
    <>
      <Narrowing view={view} label={kind === "members" ? cohorts.members.find : cohorts.leads.find} />
      {view.matching > 0 && (
        <ListRows label={copy.list}>
          {view.shown.map((person) => (
            <ListRow
              key={person.id}
              mark={<Initials name={markOf(nameOf(person))} small />}
              title={nameOf(person)}
              meta={<Lines person={person} kind={kind} />}
              end={person.reach === "none" ? undefined : reachOf(person)}
              to={personPath(person.id)}
              chevron
            />
          ))}
        </ListRows>
      )}
      <TableEnd view={view} />
    </>
  );
}

export function CohortPeople(props: {
  readonly kind: ListKind;
  readonly titleId: string;
  readonly view: TableView<Person>;
  /** Of everyone in it, whatever the list is narrowed to. */
  readonly standing: Standing;
  readonly shown: Shown;
  readonly onShow: (shown: Shown) => void;
}) {
  const { kind, view, standing } = props;
  const phone = useIsPhone();
  const words = kind === "members" ? cohorts.members : cohorts.leads;
  if (countOf(standing, "all") === 0) return <EmptyState look="panel" line={words.none} />;
  return (
    <>
      {kind !== "untouched" && <Choices kind={kind} standing={standing} shown={props.shown} onShow={props.onShow} />}
      {phone && view.total > 0 ? (
        <PhoneList view={view} kind={kind} />
      ) : (
        <PeopleTable
          roomy
          view={view}
          titleId={props.titleId}
          words={words}
          named={(person) => {
            const number = numberOf(person);
            return {
              id: person.id,
              name: hasName(person.name) ? person.name : <OneLine>{nameOf(person)}</OneLine>,
              beneath: number === null ? null : <OneLine>{number}</OneLine>,
            };
          }}
          cells={(person) =>
            LISTS[kind].map(
              ({ label, cell, givesWay: when }) =>
                cell !== undefined && (
                  <td key={label} className={givesWay(when)}>
                    {cell(person)}
                  </td>
                ),
            )
          }
        />
      )}
    </>
  );
}
