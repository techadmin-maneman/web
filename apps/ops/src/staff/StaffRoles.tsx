// A member of staff's roles on their record (docs/decisions/0335-roles.md): each one held, at its place, taken back
// with what that takes away; a role given, with what it adds; and what their roles let them see, by place.

import { VERBS } from "@maneman/brand/action-icons";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Field, Select } from "@maneman/ui/Field";
import { Held } from "@maneman/ui/hold-open";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Fact } from "@maneman/ui/DescriptionList";
import { typeLook } from "@maneman/ui/type";
import { errorText } from "@maneman/web-kit/refusal";
import type { Place, ZoneOfCity } from "@rules/policy/access.ts";
import { ROLE_PLACES, type HeldRole } from "@rules/policy/roles.ts";
import { useContext, useState } from "react";
import type { RolesBook, StaffList, StaffPerson } from "../api.ts";
import { roles } from "../content/roles.ts";
import { settingsGroupNames, settingsPageNames } from "../content/settings-shell.ts";
import { placeWords, whereOf, whereValue } from "../lib/staff-places.ts";
import {
  changeOf,
  heldRoles,
  roleName,
  settingsSaid,
  sightsOf,
  zonesOfCities,
  type PlaceChange,
  type PlaceSight,
} from "../lib/role-preview.ts";
import { rolesApi } from "../roles/index.ts";
import { WhereChoice } from "./StaffRecord.tsx";
import styles from "./staff.module.css";

const copy = roles.person;
const sight = roles.sight;

type Held = RolesBook["held"][number];

const heldBy = (book: RolesBook, email: string): Held[] => book.held.filter((each) => each.email === email);

/** "City manager · Gurgaon, Supply chain · National"; empty for none. */
export const rolesLine = (book: RolesBook, email: string): string =>
  heldBy(book, email)
    .map((each) => copy.held(roleName(book, each.role), placeWords(each)))
    .join(", ");

/** A place as the record says it: "National", "NCR zone", "Gurgaon". */
const placeOf = (place: Place) =>
  placeWords(place.geography === "national" ? { geography: "national", place: null } : { ...place, place: place.name });

/** A change's place: null for national, whose words say "nationally". */
const changePlace = (place: Place) => (place.geography === "national" ? null : placeOf(place));

/** "Dispatch, Clients. Settings: Prices, Words."; empty for nothing. */
function sectionsOf(each: Pick<PlaceSight, "entries" | "settings">): string {
  const settings = settingsSaid(each.settings).map((said) =>
    "group" in said ? settingsGroupNames[said.group] : settingsPageNames[said.tab],
  );
  return [
    each.entries.length === 0 ? "" : `${each.entries.map((entry) => sight.entries[entry]).join(", ")}.`,
    settings.length === 0 ? "" : `${sight.settings(settings.join(", "))}.`,
  ]
    .filter((said) => said !== "")
    .join(" ");
}

/** The first place's words; a narrower one's are what it adds, and its money only where that differs. */
function sightWords(each: PlaceSight, first: boolean): string {
  if (!first) {
    const money = each.money === null ? "" : sight.money[each.money];
    return sight.also([sectionsOf(each), money].filter((said) => said !== "").join(" "));
  }
  const money = each.money === null ? sight.noMoney : sight.money[each.money];
  return [sectionsOf(each), money].filter((said) => said !== "").join(" ");
}

/** What their roles let them open at each place they hold one, and the money they see, a row a place. */
function Sight({ roles: held, zoneOf }: { roles: readonly HeldRole[]; zoneOf: ZoneOfCity }) {
  const sights = sightsOf(held, zoneOf).filter(
    (each, at) => at === 0 || each.entries.length + each.settings.length > 0 || each.money !== null,
  );
  return (
    <section className={styles.roles} aria-labelledby="staff-sight">
      <h3 id="staff-sight" className={typeLook("card")}>
        {sight.title}
      </h3>
      {sights.length === 0 ? (
        <Note>{sight.nothing}</Note>
      ) : (
        <div className={form.record}>
          {sights.map((each, at) => (
            <Fact key={placeOf(each.place)} term={placeOf(each.place)} details={sightWords(each, at === 0)} />
          ))}
        </div>
      )}
    </section>
  );
}

/** "Money: None to Manage."; empty where money does not move. */
const moneyWords = (move: PlaceChange["money"]): string =>
  move === null ? "" : sight.moneyMove(roles.levels[move.was ?? "none"], roles.levels[move.now ?? "none"]);

/** "Adds in Gurgaon: Dispatch, Clients. Nationally: Reports."; empty for no change. */
const changeWords = (lead: typeof sight.adds, changes: readonly PlaceChange[]): string =>
  changes
    .map((change, at) =>
      (at === 0 ? lead : sight.further)(
        changePlace(change.place),
        [sectionsOf(change), moneyWords(change.money)].filter((said) => said !== "").join(" "),
      ),
    )
    .join(" ");

/** The kind of place a built-in role is given at, as the API holds it (ROLE_PLACES); undefined for any. */
const onlyAt = (role: string): Place["geography"] | undefined =>
  Object.entries(ROLE_PLACES).find(([key]) => key === role)?.[1];

function startOf(role: string, staff: StaffList): string {
  const only = onlyAt(role);
  const zone = staff.zones[0]?.name;
  const city = staff.cities[0];
  if (only === "zone" && zone !== undefined) return whereValue({ geography: "zone", place: zone });
  if (only === "city" && city !== undefined) return whereValue({ geography: "city", place: city });
  return "national";
}

interface GiveProps {
  readonly book: RolesBook;
  readonly staff: StaffList;
  readonly person: StaffPerson;
  readonly zoneOf: ZoneOfCity;
  readonly onGiven: (book: RolesBook) => void;
  readonly onCancel: () => void;
}

/**
 * A role and where it is given: the built-in roles and the business's own, a built-in one only at its kind of place.
 * Giving one, and adding a person with their first.
 */
export function RoleFields(props: {
  readonly book: RolesBook;
  readonly staff: StaffList;
  readonly role: string;
  readonly where: string;
  readonly onChange: (role: string, where: string) => void;
}) {
  const { role } = props;
  const choices = [
    ...props.book.built_in.map((each) => [each.key, each.name] as const),
    ...props.book.custom.map((each) => [each.id, each.name] as const),
  ];
  return (
    <>
      <Field label={copy.role} className={form.field} box="role">
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={role}
            onChange={(event) => {
              props.onChange(event.target.value, startOf(event.target.value, props.staff));
            }}
          >
            {choices.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {onlyAt(role) !== "national" && (
        <WhereChoice
          staff={props.staff}
          value={props.where}
          onChange={(where) => {
            props.onChange(role, where);
          }}
          zonesOnly={onlyAt(role) === "zone"}
          citiesOnly={onlyAt(role) === "city"}
        />
      )}
    </>
  );
}

/** What a role given at a place adds to what a person sees; nothing where it adds nothing. */
export function RoleAdds(props: {
  readonly book: RolesBook;
  readonly before: readonly HeldRole[];
  readonly role: string;
  readonly where: string;
  readonly zoneOf: ZoneOfCity;
}) {
  const given = heldRoles(props.book, [{ role: props.role, ...whereOf(props.where) }]);
  const adds = changeOf(props.before, [...props.before, ...given], props.zoneOf).adds;
  return adds.length > 0 ? <Note>{changeWords(sight.adds, adds)}</Note> : null;
}

function GiveRole({ book, staff, person, zoneOf, onGiven, onCancel }: GiveProps) {
  const [role, setRole] = useState<string>("viewer");
  const [where, setWhere] = useState("national");
  const place = whereOf(where);
  const before = heldRoles(book, heldBy(book, person.email));
  return (
    <AddForm
      title={copy.give}
      words={{ add: copy.give }}
      errors={copy.errors}
      boxes={["role", "place"]}
      send={() => rolesApi.giveRole({ email: person.email, role, ...place })}
      onAdded={onGiven}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <RoleFields
          book={book}
          staff={staff}
          role={role}
          where={where}
          onChange={(chosen, at) => {
            setRole(chosen);
            setWhere(at);
          }}
        />
      </div>
      <RoleAdds book={book} before={before} role={role} where={where} zoneOf={zoneOf} />
    </AddForm>
  );
}

interface HeldRowProps {
  readonly book: RolesBook;
  readonly mine: readonly Held[];
  readonly held: Held;
  readonly zoneOf: ZoneOfCity;
  readonly mayTake: boolean;
  readonly onTaken: (book: RolesBook) => void;
}

/** A role they hold, at its place; taking it back says what it takes away. */
function HeldRow({ book, mine, held, zoneOf, mayTake, onTaken }: HeldRowProps) {
  const name = roleName(book, held.role);
  const rest = mine.filter((other) => other.id !== held.id);
  const takes = changeWords(sight.takes, changeOf(heldRoles(book, mine), heldRoles(book, rest), zoneOf).takes);
  const warning = (role: string) => (takes === "" ? copy.take.warning(role) : `${copy.take.warning(role)} ${takes}`);
  return (
    <li className={form.rule}>
      <p className={typeLook("section", form.period)}>{name}</p>
      <p className={typeLook("secondary", form.set)}>{placeWords(held)}</p>
      {mayTake && (
        <DeleteAction
          act="role.take"
          name={copy.held(name, placeWords(held))}
          words={{ ...copy.take, warning }}
          send={() => rolesApi.takeRole(held.id)}
          refusal={(code) => errorText(copy.errors, { code })}
          onDeleted={onTaken}
        />
      )}
    </li>
  );
}

export function StaffRoles(props: {
  readonly book: RolesBook;
  readonly staff: StaffList;
  readonly person: StaffPerson;
  readonly mayGive: boolean;
  /** Whether the book holds back roles beyond the viewer's places: anyone short of running access. */
  readonly partial: boolean;
  readonly onChanged: (book: RolesBook) => void;
}) {
  const { book, staff, person, mayGive } = props;
  const [giving, setGiving] = useState(false);
  const held = useContext(Held);
  const zoneOf = zonesOfCities(staff.zones);
  const mine = heldBy(book, person.email);
  const close = () => {
    setGiving(false);
  };
  return (
    <>
      <section className={styles.roles} aria-labelledby="staff-roles">
        <h3 id="staff-roles" className={typeLook("card")}>
          {copy.title}
        </h3>
        {props.partial && <Note>{copy.yourPlaces}</Note>}
        {mine.length === 0 ? (
          <Note>{copy.none}</Note>
        ) : (
          <ul className={form.rules} data-table="">
            {mine.map((held) => (
              <HeldRow
                key={held.id}
                book={book}
                mine={mine}
                held={held}
                zoneOf={zoneOf}
                mayTake={mayGive}
                onTaken={(next) => {
                  props.onChanged(next);
                  say({ words: SAID.removed });
                }}
              />
            ))}
          </ul>
        )}
        {mayGive && giving && (
          <DrawerStep title={copy.give} onBack={close}>
            <GiveRole
              book={book}
              staff={staff}
              person={person}
              zoneOf={zoneOf}
              onGiven={(next) => {
                props.onChanged(next);
                close();
                say({ words: SAID.added });
              }}
              onCancel={close}
            />
          </DrawerStep>
        )}
        {mayGive && (
          <div className={form.recordFoot}>
            <Button
              disabled={held}
              variant="secondary"
              size="small"
              icon={VERBS.add}
              onClick={() => {
                setGiving(true);
              }}
            >
              {copy.give}
            </Button>
          </div>
        )}
      </section>
      <Sight roles={heldRoles(book, mine)} zoneOf={zoneOf} />
    </>
  );
}
