// The city the console is narrowed to (../lib/city.ts): a picker in the header at a desk, and on a phone a row of
// chips under Today's title and on More, and a list over Dispatch's visits. Each offers every city, then each city the
// person's roles reach; a person with one city is offered it alone. Until the cities are read its room is held, so
// nothing about it moves as they come.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ChoiceOptions, Field, Select } from "@maneman/ui/Field";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Popover } from "@maneman/ui/Popover";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { classes } from "@maneman/ui/classes";
import { Suspense } from "react";
import { shell, tables } from "../content.ts";
import { useCity } from "../lib/city.ts";
import styles from "./city.module.css";

const PickList = lazyScreen(() => import("@maneman/ui/PickList").then((module) => module.PickList));

/** Every city first, as null, then each of the person's; their one city alone where their roles keep to it. */
const choicesOf = (cities: readonly string[], everyCity: boolean): readonly (string | null)[] =>
  !everyCity && cities.length === 1 ? cities : [null, ...cities];

export function CityPicker({ className }: { readonly className?: string }) {
  const { city, cities, reading, everyCity, choose } = useCity();
  if (reading) return <div className={className} />;
  if (cities.length === 0) return null;
  const shown = city ?? tables.allCities;
  return (
    <Popover
      look="field"
      icon={ACTION_ICONS.mapPin}
      className={className}
      label={shell.city.label(shown)}
      title={shell.city.name}
      button={shown}
    >
      {(close) => (
        <Suspense fallback={null}>
          <PickList
            label={shell.city.name}
            items={choicesOf(cities, everyCity).map((each) => ({
              key: each ?? "",
              label: each ?? tables.allCities,
              chosen: each === city,
            }))}
            onChoose={(key) => {
              choose(key === "" ? null : key);
            }}
            onClose={close}
          />
        </Suspense>
      )}
    </Popover>
  );
}

export function CityChips({ className }: { readonly className?: string }) {
  const { city, cities, reading, everyCity, choose } = useCity();
  if (reading)
    return (
      <div className={className}>
        <div className={classes(styles.chips, styles.reading)} />
      </div>
    );
  if (cities.length === 0) return null;
  return (
    <ToggleGroup className={className} label={shell.city.name}>
      <div className={styles.chips}>
        {choicesOf(cities, everyCity).map((each) => (
          <ToggleButton
            key={each ?? ""}
            pressed={each === city}
            onClick={() => {
              choose(each);
            }}
          >
            {each ?? tables.allCities}
          </ToggleButton>
        ))}
      </div>
    </ToggleGroup>
  );
}

export function CitySelect({ className }: { readonly className?: string | undefined }) {
  const { city, cities, reading, everyCity, choose } = useCity();
  if (cities.length === 0 && !reading) return null;
  const choices = reading ? [city] : choicesOf(cities, everyCity);
  return (
    <Field label={shell.city.name} labelHidden>
      {(control) => (
        <Select
          {...control}
          pill
          className={className}
          value={city ?? ""}
          disabled={reading}
          onChange={(event) => {
            choose(event.currentTarget.value === "" ? null : event.currentTarget.value);
          }}
        >
          <ChoiceOptions choices={choices.map((each) => [each ?? "", each ?? tables.allCities])} />
        </Select>
      )}
    </Field>
  );
}
