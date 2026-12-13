// What Activity's log is narrowed to: who, the area, what was done and the days, each a pill that applies as it is
// chosen, on Activity's bar and above a client's own entries; Clear takes them all off. A client is found by name and
// picked (FindClient), and shown beside them, as what only a link narrows to is, as a filter to take off.

import type { Choice } from "@maneman/ui/Field";
import { SelectField } from "@maneman/ui/FieldRows";
import { SearchMenu } from "@maneman/ui/SearchMenu";
import { hasName } from "@rules/lib/person-name.ts";
import { PeriodRange } from "@maneman/ui/TableTools";
import { ClearButton } from "@maneman/ui/Toolbar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FAILED } from "../content/common.ts";
import { shell } from "../content.ts";
import { activity } from "../content/activity.ts";
import { useAccess } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { useClientsFound } from "../lib/clients-found.ts";
import { phoneWords } from "../lib/phone.ts";
import { staffName } from "../lib/who.ts";
import { activityApi } from "./activity-api.ts";
import { askedOf, narrows, staffPicked, type Filters } from "./filters.ts";
import styles from "./narrow.module.css";

const copy = activity.filters;

const choicesOf = <Key extends string>(all: string, named: Readonly<Record<Key, string>>): readonly Choice[] => [
  ["", all],
  ...(Object.entries(named) as [Key, string][]),
];

const AREAS = choicesOf(copy.allAreas, copy.areas);
const DONE = choicesOf(copy.allActions, copy.done);

/** The members of staff in the log, read once for this load of the console; asked again where it could not be read. */
let inLog: Promise<readonly string[]> | null = null;

function staffOnce(): Promise<readonly string[]> {
  inLog ??= activityApi.staff().then((answer) => {
    if (answer.ok) return answer.body.staff;
    inLog = null;
    return [];
  });
  return inLog;
}

/** Everyone, each kind of person, then each member of staff by name; two who share one, by their e-mail. */
function useWho(picked: string | undefined): readonly Choice[] {
  const [staff, setStaff] = useState<readonly string[]>([]);
  useEffect(() => {
    let current = true;
    void staffOnce().then((read) => {
      if (current) setStaff(read);
    });
    return () => {
      current = false;
    };
  }, []);
  const listed = picked === undefined || staff.includes(picked) ? staff : [...staff, picked];
  const shared = (name: string) => listed.filter((email) => staffName(email) === name).length > 1;
  const named = listed
    .map((email): Choice => [email, shared(staffName(email)) ? email : staffName(email), copy.byName])
    .sort(([, one], [, other]) => one.localeCompare(other));
  return [...choicesOf(copy.everyone, copy.kinds), ...named];
}

export function Narrow({
  filters,
  onApply,
  children,
}: {
  filters: Filters;
  onApply: (filters: Filters) => void;
  /** What else narrows the log, before the way to clear it all. */
  children?: ReactNode;
}) {
  const first = useRef<HTMLDivElement>(null);
  const shown = useRef(filters);
  useEffect(() => {
    const before = shown.current;
    if (before === filters) return;
    shown.current = filters;
    // A chip's cross goes with what it took off, as Clear does under a finger: the focus goes to the first list, not to
    // the page's top. A choice made by a finger may leave nothing focused too, and moves nothing.
    const takenOff = Object.keys(askedOf(filters)).length < Object.keys(askedOf(before)).length;
    if (takenOff && document.activeElement === document.body) first.current?.querySelector("select")?.focus();
  }, [filters]);
  const picked = staffPicked(filters);
  const who = useWho(picked);
  const chosen = <Key extends "area" | "kind">(name: Key) => ({
    value: filters[name] ?? "",
    onChange: (value: string) => {
      onApply({ ...filters, [name]: value === "" ? undefined : value });
    },
  });
  return (
    <>
      <div ref={first} className={styles.first}>
        <SelectField
          pill
          label={copy.who}
          choices={who}
          value={picked ?? filters.actor_kind ?? ""}
          onChange={(value) => {
            const person = value.includes("@");
            const kind = person ? "staff" : (value as NonNullable<Filters["actor_kind"]> | "");
            onApply({ ...filters, actor: person ? value : undefined, actor_kind: kind === "" ? undefined : kind });
          }}
        />
      </div>
      <SelectField pill label={copy.area} choices={AREAS} {...chosen("area")} />
      <SelectField pill label={copy.action} choices={DONE} {...chosen("kind")} />
      <PeriodRange
        period={{ from: filters.from ?? "", to: filters.to ?? "" }}
        onPeriod={({ from, to }) => {
          onApply({ ...filters, from: from === "" ? undefined : from, to: to === "" ? undefined : to });
        }}
      />
      {children}
      {narrows(filters) && (
        <ClearButton
          onClear={() => {
            onApply({ reads: filters.reads });
          }}
        />
      )}
    </>
  );
}

/** A client found by part of their name or four digits of their number, for whoever may look clients up. */
export function FindClient({ onPick }: { onPick: (client: { readonly id: string; readonly name: string }) => void }) {
  const mayFind = useAccess().mayCall("POST /api/clients/find");
  const [text, setText] = useState("");
  const { clients, state } = useClientsFound(text, mayFind);
  if (!mayFind) return null;
  const none = { settled: shell.palette.none, finding: copy.finding, failed: FAILED }[state];
  return (
    <SearchMenu
      label={copy.findClient}
      value={text}
      onChange={setText}
      none={none}
      groups={[
        {
          key: "clients",
          results: clients.map((client) => ({
            key: client.id,
            label: calledOf(client.name, client.mobile),
            ...(hasName(client.name) ? { detail: phoneWords(client.second_number ?? client.mobile) } : {}),
            onChoose: () => {
              setText("");
              onPick({ id: client.id, name: calledOf(client.name, client.mobile) });
            },
          })),
        },
      ]}
    />
  );
}
