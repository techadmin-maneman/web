// A city's record (docs/decisions/0198-cities-as-data.md): its name, its state for GST, its zone, and whether we serve
// it and offer it, each changed where it reads; a new name moves every row that names it. Beneath, the rules it sets
// for itself, each the national rule's until it sets its own, and the national rule's again once emptied. One that
// nothing but those names is deleted, with them (docs/decisions/0283-changed-and-deleted-while-unused.md).

import { useRef } from "react";
import type { Sent } from "@maneman/web-kit/api";
import { clockAt } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import type { paths } from "../api-schema.ts";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { figureOrNone, ValueRow } from "@maneman/ui/ValueRow";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { cities as words } from "../content/cities.ts";
import { useAccess } from "../lib/access.ts";
import { citiesApi } from "./cities-api.ts";
import type { KeptCity } from "./kept-city.ts";
import type { Cities, City, CityRuleName } from "./types.ts";
import styles from "./cities.module.css";
import { isOn, useSwitchOff } from "./SwitchOff.tsx";

const copy = words.form;
const rules = words.rules;

type Fields = Sent<paths["/api/cities/{name}"]["patch"]>;

/** The city as the API takes it, each field as it stands. */
const fieldsOf = (city: City): Fields => ({
  name: city.name,
  state_code: city.state_code ?? "",
  state: city.state ?? "",
  zone: city.zone,
  served: city.served,
  active: city.active,
});

interface Props {
  readonly city: City;
  readonly cities: Cities;
  /** Reads the page again, so a value kept shows as it now stands. */
  readonly reread: () => Promise<void>;
  /** Puts what the API kept on the page, by the name it was sent under. */
  readonly onKept: (was: string, city: KeptCity) => void;
  readonly onDeleted: () => void;
}

/** A rule's figure as it reads: "200 metres", "6:00 pm". */
const figureOf = (rule: CityRuleName, figure: number) =>
  rule === "reminder_hour"
    ? clockAt(`${String(figure).padStart(2, "0")}:00`)
    : `${String(figure)} ${rules.units[rule]}`;

/** A rule the city sets for itself: its figure, or the national rule's while it sets none. */
function OwnRule({
  city,
  cities,
  reread,
  rule,
}: Pick<Props, "city" | "cities" | "reread"> & { readonly rule: CityRuleName }) {
  const access = useAccess();
  const set = cities.rules.find((each) => each.city === city.name && each.rule === rule)?.value;
  const own = typeof set === "number" ? set : null;
  const unit = rules.units[rule];
  return (
    <ValueRow
      kind="figure"
      label={rules.names[rule]}
      value={own}
      shown={own === null ? rules.national(figureOf(rule, cities.national[rule])) : figureOf(rule, own)}
      unit={unit}
      rereads
      mayChange={access.mayCall("PATCH /api/cities/{name}/rules/{rule}")}
      save={async (typed) => {
        const figure = figureOrNone(typed);
        if (figure === undefined) return rules.errors.value;
        const answer =
          figure === null
            ? await citiesApi.removeRule(city.name, rule)
            : await citiesApi.setRule(city.name, rule, { value: figure });
        if (!answer.ok) {
          const held = answer.fields[1]?.startsWith("promotion_hours") === true ? "promotion_hours" : rule;
          return answer.code === "figures_conflict" ? rules.conflicts[held] : errorText(rules.errors, answer);
        }
        await reread();
        return null;
      }}
    />
  );
}

/** A city nothing but its own settings names, deleted at its record's foot, asked once. */
function DeleteCity({ city, onDeleted }: Pick<Props, "city" | "onDeleted">) {
  const mayDelete = useAccess().mayCall("DELETE /api/cities/{name}");
  if (!city.deletable || !mayDelete) return null;
  return (
    <div className={form.recordFoot}>
      <DeleteAction
        act="city.delete"
        name={city.name}
        send={() => citiesApi.deleteCity(city.name)}
        refusal={(code) => errorText(copy.errors, { code })}
        onDeleted={onDeleted}
      />
    </div>
  );
}

/** The rules a city sets for itself, each beside the national one. */
function CityRules({ city, cities, reread }: Pick<Props, "city" | "cities" | "reread">) {
  return (
    <section className={styles.rules} aria-labelledby="city-rules">
      <h3 id="city-rules" className={typeLook("card", styles.rulesTitle)}>
        {rules.panel}
      </h3>
      <div className={form.record}>
        {cities.rule_names.map((rule) => (
          <OwnRule key={rule} city={city} cities={cities} reread={reread} rule={rule} />
        ))}
      </div>
    </section>
  );
}

/** The record's rows, so the switch-off question gives the keyboard back to the one that asked. */
const ROWS = {
  name: "city-name",
  stateCode: "city-state-code",
  state: "city-state",
  zone: "city-zone",
  served: "city-served",
  active: "city-offered",
} as const;

/** What a row's Save sends, how each is put back, and the question asked before a city is switched off. */
function useCityWrites({ city, reread, onKept }: Props) {
  const named = useRef(city.name);
  const put = async (name: string, fields: Fields) => {
    const answer = await citiesApi.changeCity(name, fields);
    if (!answer.ok) return errorText(copy.errors, answer);
    named.current = answer.body.city.name;
    onKept(name, answer.body.city);
    await reread();
    return null;
  };
  const send = (change: Partial<Fields>) => put(city.name, { ...fieldsOf(city), ...change });
  // Its one field as the box opened with it, the city's others as they stand. Off, putting it back could be a stop; with no
  // code or state, what it was is refused.
  const undo = (fieldOf: (typed: string) => Partial<Fields>) => (_saved: string, opened: string) => {
    const was = { ...fieldsOf(city), ...fieldOf(opened) };
    const isWhole = isOn(was) && was.state_code !== "" && was.state !== "";
    return isWhole ? () => put(named.current, was) : null;
  };
  const { save, panel } = useSwitchOff<Partial<Fields>>(city, send);
  const row = (id: string, fieldOf: (typed: string) => Partial<Fields>) => ({
    id,
    save: (typed: string) => save(fieldOf(typed), id),
    undo: undo(fieldOf),
  });
  return { row, panel };
}

export function CityRecord(props: Props) {
  const { city, cities, reread } = props;
  const mayChange = useAccess().mayCall("PATCH /api/cities/{name}");
  const { row, panel } = useCityWrites(props);
  const yesNo = [
    ["yes", copy.yes],
    ["no", copy.no],
  ] as const;
  return (
    <>
      <div className={form.record}>
        <ValueRow
          kind="words"
          {...row(ROWS.name, (typed) => ({ name: typed.trim() }))}
          label={copy.name}
          value={city.name}
          maxLength={60}
          mayChange={mayChange}
        />
        <ValueRow
          kind="words"
          {...row(ROWS.stateCode, (typed) => ({ state_code: typed.trim().toUpperCase() }))}
          label={copy.stateCode}
          value={city.state_code ?? ""}
          maxLength={2}
          mayChange={mayChange}
        />
        <ValueRow
          kind="words"
          {...row(ROWS.state, (typed) => ({ state: typed.trim() }))}
          label={copy.state}
          value={city.state ?? ""}
          maxLength={60}
          mayChange={mayChange}
        />
        <ValueRow
          kind="choice"
          {...row(ROWS.zone, (zone) => ({ zone: zone === "" ? null : zone }))}
          label={copy.zone}
          value={city.zone ?? ""}
          choices={[["", copy.noZone], ...cities.zones.map((zone) => [zone, zone] as const)]}
          mayChange={mayChange}
        />
        <ValueRow
          kind="choice"
          {...row(ROWS.served, (said) => ({ served: said === "yes" }))}
          label={copy.served}
          value={city.served ? "yes" : "no"}
          choices={yesNo}
          mayChange={mayChange}
        />
        <ValueRow
          kind="choice"
          {...row(ROWS.active, (said) => ({ active: said === "yes" }))}
          label={copy.active}
          value={city.active ? "yes" : "no"}
          choices={yesNo}
          mayChange={mayChange}
        />
      </div>
      {panel}
      <CityRules city={city} cities={cities} reread={reread} />
      <DeleteCity city={city} onDeleted={props.onDeleted} />
    </>
  );
}
