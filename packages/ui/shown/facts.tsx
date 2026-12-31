// The library page's facts, and the step that changes one (./LibraryPage.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import form from "../forms.module.css";
import { AddForm } from "../AddForm.tsx";
import { Button } from "../Button.tsx";
import { Definitions } from "../Definitions.tsx";
import { DescriptionLine, DescriptionList, Fact } from "../DescriptionList.tsx";
import { EditableRow } from "../EditableRow.tsx";
import { TextField, TextInput } from "../Field.tsx";
import { IconButton } from "../IconButton.tsx";
import { PriceLine, PriceRows } from "../PriceRows.tsx";
import { ReadLines, ReadRow } from "../RecordRows.tsx";
import { SettingPairs, ValueRow } from "../ValueRow.tsx";
import { FACTS, LISTS, PRICE } from "./page-words.ts";
import {
  Kept,
  nothing,
  onCards,
  opening,
  PressedOpen,
  refused,
  shown,
  taken,
  touched,
  type Sample,
  underForm,
} from "./sample.tsx";
import { ACTS, DAYS, FIELDS, LONG_LINE, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";

/** A change that is taken, and one that is not. */
const kept = () => Promise.resolve(null);

/** Rows stand in the pairs a record's page holds them in. */
const inPairs = (row: React.ReactNode) => <SettingPairs label={PEOPLE.rohan}>{row}</SettingPairs>;

const price = (opened: boolean) =>
  inPairs(
    <EditableRow
      label={FIELDS.price}
      value={FACTS.price}
      now={opened ? FACTS.price : undefined}
      words={FACTS.editing}
      opened={opened}
      start={(): string => (opened ? "2200" : "2000")}
      save={kept}
    >
      {(control, draft, setDraft) => (
        <TextInput
          {...control}
          width="amount"
          value={draft}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
          }}
        />
      )}
    </EditableRow>,
  );

/** A form that adds: its buttons stand under it on a page, and at the foot in a drawer. */
export const adding = (wrong: boolean) => (
  <Kept<string> start={DAYS.service}>
    {(name, keep) => (
      <AddForm
        title={FACTS.service}
        words={FACTS.add}
        errors={{ refused: SAID.notAdded }}
        boxes={["name"]}
        send={wrong ? refused : taken}
        onAdded={nothing}
        onCancel={nothing}
      >
        <div className={form.fields}>
          <TextField label={FIELDS.name} value={name} onChange={keep} maxLength={40} />
        </div>
      </AddForm>
    )}
  </Kept>
);

/** The facts, figures and rows a panel holds, and the form a drawer does. */
const IN_PANELS = [
  "DescriptionList",
  "PriceRows",
  "PriceLine",
  "EditableRow",
  "ValueRow",
  "ReadRow",
  "SettingPairs",
  "ReadLines",
  "AddForm",
];

export const facts: readonly Sample[] = onCards(IN_PANELS, [
  ...shown("DescriptionList", [
    [STATES.rest, () => <DescriptionList items={FACTS.items} />],
    [STATES.small, () => <DescriptionList size="small" items={FACTS.items} />],
    ["Close lines", () => <DescriptionList size="close" items={FACTS.items} />],
    [
      STATES.long,
      () => (
        <DescriptionList
          items={[
            { term: FIELDS.name, details: LONG_NAME },
            { term: FIELDS.note, details: LONG_LINE },
          ]}
        />
      ),
    ],
  ]),
  ...shown("Definitions", [[STATES.rest, () => <Definitions items={FACTS.items} />]]),
  ...shown("DescriptionLine", [[STATES.rest, () => <DescriptionLine items={FACTS.items} />]]),
  ...shown("Fact", [
    [
      STATES.rest,
      () => (
        <DescriptionList>
          <Fact term={FIELDS.mobile} details={PEOPLE.mobile} />
        </DescriptionList>
      ),
    ],
  ]),
  ...shown("PriceRows", [
    [
      STATES.rest,
      () => (
        <PriceRows label={FIELDS.price}>
          <PriceLine name={PRICE.patch}>{PRICE.patchAt}</PriceLine>
          <PriceLine name={PRICE.code} beside={<IconButton d={ICONS.cross} label={ACTS.remove} onClick={nothing} />}>
            {PRICE.codeAt}
          </PriceLine>
          <PriceLine name={PRICE.total} look="total">
            {PRICE.totalAt}
          </PriceLine>
          <PriceLine name={PRICE.advance}>{PRICE.advanceAt}</PriceLine>
          <PriceLine name={PRICE.toPay} look="last" note={PRICE.split}>
            {PRICE.toPayAt}
          </PriceLine>
        </PriceRows>
      ),
    ],
    [
      "Over a button that says it again",
      () => (
        <PriceRows label={FIELDS.price}>
          <PriceLine name={PRICE.discount}>
            <Button variant="secondary" size="small" onClick={nothing}>
              {ACTS.add}
            </Button>
          </PriceLine>
          <PriceLine name={PRICE.total} look="sum" note={PRICE.split}>
            {PRICE.toPayAt}
          </PriceLine>
        </PriceRows>
      ),
    ],
  ]),
  ...shown("PriceLine", [
    [
      STATES.long,
      () => (
        <PriceRows label={FIELDS.price}>
          <PriceLine name={LONG_NAME}>{PRICE.patchAt}</PriceLine>
        </PriceRows>
      ),
    ],
  ]),
  ...shown("EditableRow", [
    ...touched(() => price(false)),
    [
      STATES.viewOnly,
      () =>
        inPairs(
          <EditableRow
            label={FIELDS.price}
            value={FACTS.price}
            words={FACTS.editing}
            mayChange={false}
            start={() => ""}
            save={kept}
          >
            {(control) => <TextInput {...control} />}
          </EditableRow>,
        ),
    ],
  ]),
  opening("EditableRow", "Being changed", "edit-step", () => price(true)),
  ...shown("ValueRow", [
    [
      STATES.rest,
      () =>
        inPairs(
          <ValueRow kind="words" mayChange label={FIELDS.name} value={PEOPLE.rohan} maxLength={40} save={kept} />,
        ),
    ],
    [
      STATES.empty,
      () => inPairs(<ValueRow kind="words" mayChange label={FIELDS.name} value="" maxLength={40} save={kept} />),
    ],
    [
      STATES.long,
      () =>
        inPairs(<ValueRow kind="words" mayChange label={FIELDS.name} value={LONG_NAME} maxLength={40} save={kept} />),
    ],
    [
      "Lines",
      () =>
        inPairs(
          <ValueRow kind="lines" mayChange label={FACTS.notes} value={FACTS.noteLines} maxLength={200} save={kept} />,
        ),
    ],
    [
      "A figure",
      () =>
        inPairs(
          <ValueRow
            kind="figure"
            mayChange
            label={FIELDS.every}
            value={30}
            shown={FACTS.every}
            unit={FIELDS.days}
            save={kept}
          />,
        ),
    ],
    ["An amount", () => inPairs(<ValueRow kind="money" mayChange label={FIELDS.price} paise={200_000} save={kept} />)],
    [
      "A choice",
      () =>
        inPairs(
          <ValueRow
            kind="choice"
            mayChange
            label={FACTS.technician}
            value="karan"
            choices={FACTS.technicians}
            save={kept}
          />,
        ),
    ],
  ]),
  ...shown("ReadRow", [
    [STATES.rest, () => inPairs(<ReadRow label={FIELDS.mobile} value={PEOPLE.mobile} />)],
    [
      "With an action",
      () =>
        inPairs(
          <ReadRow
            label={LISTS.client}
            value={PEOPLE.rohan}
            action={<IconButton size="small" d={VERBS.change} label={ACTS.change} onClick={nothing} />}
          />,
        ),
    ],
  ]),
  ...shown("ReadLines", [[STATES.rest, () => <ReadLines>{FACTS.noteLines}</ReadLines>]]),
  ...shown("SettingPairs", [
    [
      STATES.rest,
      () =>
        inPairs(
          <>
            <ReadRow label={FIELDS.mobile} value={PEOPLE.mobile} />
            <ReadRow label={FIELDS.city} value={FIELDS.cities[0]} />
          </>,
        ),
    ],
  ]),
  ...shown("AddForm", [
    [STATES.filled, underForm(adding(false))],
    [STATES.wrong, underForm(<PressedOpen>{adding(true)}</PressedOpen>)],
  ]),
]);
