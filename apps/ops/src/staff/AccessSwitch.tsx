// The switch to roles on Staff (docs/decisions/0337-the-switch.md), for whoever runs access. Before it: each person's
// grants matched to roles, each role ticked to be given, and where a person's level would move, said; Use roles then
// gives the ticked roles and turns access control on. For a week after: when roles took over, and Switch back.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Checkbox, ChoiceGroup } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { longDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { SWITCH_BACK_DAYS } from "@rules/policy/roles.ts";
import { useState } from "react";
import type { AccessProposal, RolesBook, StaffList } from "../api.ts";
import { roles } from "../content/roles.ts";
import { useRunsAccess } from "../lib/access.ts";
import { grantWords, placeWords } from "../lib/grants.ts";
import { heldRoles, lossesOf, roleName, zonesOfCities } from "../lib/role-preview.ts";
import { rolesApi } from "../roles/index.ts";
import styles from "./staff.module.css";

const copy = roles.switching;

type Proposed = AccessProposal["people"][number]["roles"][number];
type Person = StaffList["people"][number];

const keyOf = (email: string, role: Proposed) => `${email}|${role.role}|${role.geography}|${role.place ?? ""}`;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Everything decided in the console changes with the switch, so it opens again from the top. */
const reopen = () => {
  window.location.reload();
};

/** "Supply chain: Manage to Act in Gurgaon; Money: View to None nationally."; empty where the roles keep every level. */
function movesOf(staff: StaffList, book: RolesBook, person: Person, kept: readonly Proposed[]): string {
  const grants = person.grants.map((grant) => ({
    department: grant.department,
    level: grant.level,
    place:
      grant.geography === "national" || grant.place === null
        ? { geography: "national" as const }
        : { geography: grant.geography, name: grant.place },
  }));
  const held = heldRoles(book, [...book.held.filter((each) => each.email === person.email), ...kept]);
  const said = lossesOf(grants, held, zonesOfCities(staff.zones)).map((loss) =>
    copy.at(
      loss.lost
        .map((each) => copy.lost(roles.areas[each.area], roles.levels[each.was], roles.levels[each.now ?? "none"]))
        .join(", "),
      loss.place.geography === "national"
        ? null
        : placeWords({ geography: loss.place.geography, place: loss.place.name }),
    ),
  );
  return said.length === 0 ? "" : `${said.join("; ")}.`;
}

function PersonProposed(props: {
  readonly staff: StaffList;
  readonly book: RolesBook;
  readonly person: Person;
  readonly proposed: readonly Proposed[];
  readonly left: ReadonlySet<string>;
  readonly onToggle: (key: string) => void;
}) {
  const { person, proposed, left } = props;
  const kept = proposed.filter((role) => !left.has(keyOf(person.email, role)));
  const grants = person.grants.map(grantWords).join(", ");
  const holds = props.book.held.some((each) => each.email === person.email);
  const moves = proposed.length === 0 && !holds ? copy.nothing : movesOf(props.staff, props.book, person, kept);
  const said = [person.active ? "" : copy.off, grants === "" ? "" : `${grants}.`, moves];
  return (
    <li className={form.rule}>
      <ChoiceGroup
        legend={<span className={styles.email}>{person.email}</span>}
        legendLook="title"
        hint={said.filter((each) => each !== "").join(" ")}
      >
        {proposed.map((role) => {
          const key = keyOf(person.email, role);
          return (
            <Checkbox
              key={key}
              label={copy.give(roles.person.held(roleName(props.book, role.role), placeWords(role)))}
              checked={!left.has(key)}
              onChange={() => {
                props.onToggle(key);
              }}
            />
          );
        })}
      </ChoiceGroup>
    </li>
  );
}

function SwitchToRoles({ staff, book }: { staff: StaffList; book: RolesBook }) {
  const [loaded, retry] = useLoad(rolesApi.proposal);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const proposedFor = (email: string) => loaded.value.people.find((each) => each.email === email)?.roles ?? [];
  // Everyone listed, those switched off too: their roles are given, for when they are let in again.
  const people = staff.people;
  const give = people.flatMap((person) =>
    proposedFor(person.email)
      .filter((role) => !left.has(keyOf(person.email, role)))
      .map((role) => ({ email: person.email, ...role })),
  );
  const toggle = (key: string) => {
    const next = new Set(left);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setLeft(next);
  };
  return (
    <Panel titleId="access-switch" title={copy.title}>
      <Note>{copy.note}</Note>
      {people.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <ul className={form.rules}>
          {people.map((person) => (
            <PersonProposed
              key={person.email}
              staff={staff}
              book={book}
              person={person}
              proposed={proposedFor(person.email)}
              left={left}
              onToggle={toggle}
            />
          ))}
        </ul>
      )}
      <div className={form.recordFoot}>
        <DeleteAction
          tone="primary"
          icon={ACTION_ICONS.power}
          name={copy.title}
          words={copy.use}
          typed={copy.typed}
          send={() => rolesApi.switchTo({ use: "roles", give })}
          refusal={(code) => errorText(copy.errors, { code })}
          onDeleted={reopen}
        />
      </div>
    </Panel>
  );
}

function RolesDecide({ rolesSince }: { rolesSince: string }) {
  const words = copy.decided;
  const until = new Date(Date.parse(rolesSince) + SWITCH_BACK_DAYS * DAY_MS);
  const mayGoBack = apiNow() < until.getTime();
  return (
    <Panel titleId="access-switch" title={words.title}>
      <Note>{words.since(longDate(rolesSince))}</Note>
      {mayGoBack && (
        <>
          <Note>{words.until(longDate(until.toISOString()))}</Note>
          <div className={form.recordFoot}>
            <DeleteAction
              tone="danger"
              icon={ACTION_ICONS.rotateCcw}
              name={words.title}
              words={words.back}
              send={() => rolesApi.switchTo({ use: "grants" })}
              refusal={(code) => errorText(words.errors, { code })}
              onDeleted={reopen}
            />
          </div>
        </>
      )}
    </Panel>
  );
}

/** The switch, for whoever runs access: to roles while grants decide, and back again within the week after. */
export function AccessSwitch({ staff, book }: { staff: StaffList; book: RolesBook }) {
  const runs = useRunsAccess();
  if (!runs) return null;
  if (book.model === "roles") return book.roles_since === null ? null : <RolesDecide rolesSince={book.roles_since} />;
  return <SwitchToRoles staff={staff} book={book} />;
}
