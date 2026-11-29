// The switch to roles on Staff (docs/decisions/0337-the-switch.md), for whoever runs access. Before it: each person's
// grants matched to roles, each role ticked to be given, and what a person would lose said; Use roles then gives the
// ticked roles and turns access control on. For a week after: when roles took over, and Switch back.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Checkbox } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { longDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { AccessProposal, RolesBook, StaffList } from "../api.ts";
import { roles } from "../content/roles.ts";
import { useRunsAccess } from "../lib/access.ts";
import { grantWords, placeWords } from "../lib/grants.ts";
import { heldRoles, lossesOf, roleName, zonesOfCities } from "../lib/role-preview.ts";
import { rolesApi } from "../roles/index.ts";

const copy = roles.switching;

type Proposed = AccessProposal["people"][number]["roles"][number];

const keyOf = (email: string, role: Proposed) => `${email}|${role.role}|${role.geography}|${role.place ?? ""}`;

/** A week from when roles took over, as the API allows switching back. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Everything decided in the console changes with the switch, so it opens again from the top. */
const reopen = () => {
  window.location.reload();
};

/** "Loses Money (Manage) in Gurgaon."; empty where the roles kept reach all the grants do. */
function lossWords(staff: StaffList, book: RolesBook, email: string, kept: readonly Proposed[]): string {
  const person = staff.people.find((each) => each.email === email);
  if (person === undefined) return "";
  const grants = person.grants.map((grant) => ({
    department: grant.department,
    level: grant.level,
    place:
      grant.geography === "national" || grant.place === null
        ? { geography: "national" as const }
        : { geography: grant.geography, name: grant.place },
  }));
  const held = heldRoles(book, [...book.held.filter((each) => each.email === email), ...kept]);
  const losses = lossesOf(grants, held, zonesOfCities(staff.zones));
  if (losses.length === 0) return "";
  const said = losses.map((loss) =>
    copy.at(
      loss.lost.map((each) => copy.lost(roles.areas[each.area], roles.levels[each.level])).join(", "),
      placeWords(
        loss.place.geography === "national"
          ? { geography: "national", place: null }
          : { geography: loss.place.geography, place: loss.place.name },
      ),
    ),
  );
  return copy.loses(said.join("; "));
}

function SwitchToRoles({ staff, book }: { staff: StaffList; book: RolesBook }) {
  const [loaded, retry] = useLoad(rolesApi.proposal);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const people = loaded.value.people.filter((person) => person.roles.length > 0);
  const keptOf = (email: string, proposed: readonly Proposed[]) =>
    proposed.filter((role) => !left.has(keyOf(email, role)));
  const give = people.flatMap((person) =>
    keptOf(person.email, person.roles).map((role) => ({ email: person.email, ...role })),
  );
  return (
    <Panel titleId="access-switch" title={copy.title}>
      <Note>{copy.note}</Note>
      {people.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <ul className={form.rules}>
          {people.map((person) => (
            <li key={person.email} className={form.rule}>
              <p className={form.period}>{person.email}</p>
              <p className={form.set}>
                {staff.people
                  .find((each) => each.email === person.email)
                  ?.grants.map(grantWords)
                  .join(", ")}
              </p>
              {person.roles.map((role) => {
                const key = keyOf(person.email, role);
                const name = roles.person.held(roleName(book, role.role), placeWords(role));
                return (
                  <Checkbox
                    key={key}
                    label={copy.give(name)}
                    checked={!left.has(key)}
                    onChange={() => {
                      const next = new Set(left);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      setLeft(next);
                    }}
                  />
                );
              })}
              {lossWords(staff, book, person.email, keptOf(person.email, person.roles)) !== "" && (
                <Note>{lossWords(staff, book, person.email, keptOf(person.email, person.roles))}</Note>
              )}
            </li>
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
  const until = new Date(Date.parse(rolesSince) + WEEK_MS);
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
              icon={ACTION_ICONS.powerOff}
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
