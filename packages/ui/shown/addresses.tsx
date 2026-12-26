// The library page's address: its search, what the search finds, and its boxes (./ticks.tsx).

import { AddressFields } from "../AddressFields.tsx";
import { AddressSearch, SuggestionList } from "../AddressSearch.tsx";
import { TextInput } from "../Field.tsx";
import { useId } from "react";
import styles from "./library-page.module.css";
import { Kept, named, nothing, over, pressed, shown, TypedIn, type Sample } from "./sample.tsx";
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

/** Folded, as a form first shows it: the floor, the tower and the landmark behind their button. */
const folded = () => (
  <Kept<Readonly<Record<string, string>>> start={{}}>
    {(values, keep) => (
      <Kept start={true}>
        {(isFolded, fold) => (
          <div className={styles.form}>
            <AddressFields
              idPrefix="library-folded"
              valueOf={(part) => values[part] ?? ""}
              marked={[]}
              errorOf={() => ""}
              onChange={(part, value) => {
                keep({ ...values, [part]: value });
              }}
              words={FIELDS.address}
              folded={
                isFolded
                  ? {
                      onUnfold: () => {
                        fold(false);
                      },
                    }
                  : undefined
              }
            />
          </div>
        )}
      </Kept>
    )}
  </Kept>
);

const found = () => Promise.resolve({ ok: true as const, suggestions: FIELDS.places });

/** An answer still on its way. */
const looking = () => new Promise<never>(nothing);

/** The list hangs from the box it answers, which a form gives it. */
function Places({ active }: { readonly active: number }) {
  const id = useId();
  return (
    <div className={styles.listed}>
      <div className={styles.listBox}>
        <TextInput aria-label={FIELDS.building.label} value={FIELDS.typedPlace} onChange={nothing} />
        <SuggestionList
          listId={id}
          optionId={`${id}-option`}
          label={FIELDS.building.label}
          suggestions={FIELDS.places}
          active={active}
          onChoose={nothing}
        />
      </div>
    </div>
  );
}

export const addresses: readonly Sample[] = [
  ...shown("AddressSearch", [
    [
      STATES.rest,
      () => <AddressSearch value="" search={found} onType={nothing} onChoose={nothing} words={FIELDS.building} />,
    ],
    [
      STATES.finding,
      () => (
        <TypedIn words={FIELDS.typedPlace}>
          <Kept<string> start="">
            {(typed, keep) => (
              <AddressSearch value={typed} search={looking} onType={keep} onChoose={nothing} words={FIELDS.building} />
            )}
          </Kept>
        </TypedIn>
      ),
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
    [STATES.open, () => <Places active={0} />],
    ...named(STATES.open, [over(() => <Places active={-1} />, 1), pressed(() => <Places active={-1} />, 1)]),
  ]),
  ...shown("AddressFields", [
    [STATES.folded, folded],
    [STATES.filled, () => address(false)],
    [STATES.wrong, () => address(true)],
  ]),
];
