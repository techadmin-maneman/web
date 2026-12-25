// The boxes group's address: its search, what the search finds, and its boxes (./boxes.tsx).

import { AddressFields } from "../AddressFields.tsx";
import { AddressSearch, SuggestionList } from "../AddressSearch.tsx";
import styles from "./library-page.module.css";
import { Kept, named, nothing, over, pressed, shown, Stage, type Sample } from "./sample.tsx";
import { FIELDS, STATES } from "./words.ts";

const address = (marked: boolean) => (
  <Kept<Readonly<Record<string, string>>> start={{ ...FIELDS.addressValues, ...(marked ? { flat: "" } : {}) }}>
    {(values, keep) => (
      <div className={styles.form}>
        <AddressFields
          idPrefix={marked ? "library-marked" : "library-address"}
          valueOf={(part) => values[part] ?? ""}
          marked={marked ? ["flat"] : []}
          errorOf={(part) => (marked && part === "flat" ? FIELDS.addressMissing : "")}
          onChange={(part, value) => {
            keep({ ...values, [part]: value });
          }}
          words={FIELDS.address}
        />
      </div>
    )}
  </Kept>
);

const found = () => Promise.resolve({ ok: true as const, suggestions: FIELDS.places });

const places = (active: number) => (
  <Stage>
    <SuggestionList
      listId="library-places"
      optionId="library-place"
      label={FIELDS.building.label}
      suggestions={FIELDS.places}
      active={active}
      onChoose={nothing}
    />
  </Stage>
);

export const addresses: readonly Sample[] = [
  ...shown("AddressSearch", [
    [
      STATES.rest,
      () => <AddressSearch value="" search={found} onType={nothing} onChoose={nothing} words={FIELDS.building} />,
    ],
    [
      STATES.wrong,
      () => (
        <AddressSearch
          value=""
          error={FIELDS.noBuilding}
          search={found}
          onType={nothing}
          onChoose={nothing}
          words={FIELDS.building}
        />
      ),
    ],
  ]),
  ...shown("SuggestionList", [
    [STATES.open, () => places(0)],
    ...named(STATES.open, [over(() => places(-1)), pressed(() => places(-1))]),
  ]),
  ...shown("AddressFields", [
    [STATES.filled, () => address(false)],
    [STATES.wrong, () => address(true)],
  ]),
];
