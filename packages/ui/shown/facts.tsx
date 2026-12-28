// The library page's facts, and the step that changes one (./LibraryPage.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import form from "../forms.module.css";
import { AddForm } from "../AddForm.tsx";
import { DescriptionLine, DescriptionList, Fact } from "../DescriptionList.tsx";
import { EditableRow, OpenRow } from "../EditableRow.tsx";
import { NumberInput, TextField, TextInput } from "../Field.tsx";
import { FigureGrid } from "../FigureGrid.tsx";
import { IconButton } from "../IconButton.tsx";
import { ChoiceRow, FigureRow, LinesRow, MoneyRow, ReadLines, ReadRow, TextRow } from "../RecordRows.tsx";
import { SettingRow, SettingValue } from "../SettingRow.tsx";
import { SettingPairs } from "../SettingsLayout.tsx";
import { FACTS, LISTS } from "./page-words.ts";
import {
  focused,
  Kept,
  named,
  nothing,
  onCards,
  opening,
  PressedOpen,
  reached,
  refused,
  shown,
  taken,
  touched,
  type Sample,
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
  "FigureGrid",
  "EditableRow",
  "OpenRow",
  "TextRow",
  "LinesRow",
  "FigureRow",
  "MoneyRow",
  "ChoiceRow",
  "ReadRow",
  "SettingRow",
  "SettingValue",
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
  ...shown("FigureGrid", [[STATES.rest, () => <FigureGrid figures={FACTS.figures} />]]),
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
  ...shown("OpenRow", [
    ...touched(() =>
      inPairs(<OpenRow mayChange label={FIELDS.every} value={FACTS.every} words={FACTS.editing} onOpen={nothing} />),
    ),
    [
      STATES.viewOnly,
      () =>
        inPairs(
          <OpenRow mayChange={false} label={FIELDS.every} value={FACTS.every} words={FACTS.editing} onOpen={nothing} />,
        ),
    ],
  ]),
  ...shown("TextRow", [
    [
      STATES.rest,
      () => inPairs(<TextRow mayChange label={FIELDS.name} value={PEOPLE.rohan} maxLength={40} save={kept} />),
    ],
    [STATES.empty, () => inPairs(<TextRow mayChange label={FIELDS.name} value="" maxLength={40} save={kept} />)],
    [
      STATES.long,
      () => inPairs(<TextRow mayChange label={FIELDS.name} value={LONG_NAME} maxLength={40} save={kept} />),
    ],
  ]),
  ...shown("LinesRow", [
    [
      STATES.rest,
      () =>
        inPairs(
          <LinesRow mayChange label={FACTS.notes} value={FACTS.noteLines} maxLength={200} lines={3} save={kept} />,
        ),
    ],
  ]),
  ...shown("FigureRow", [
    [
      STATES.rest,
      () =>
        inPairs(
          <FigureRow mayChange label={FIELDS.every} value={30} shown={FACTS.every} unit={FIELDS.days} save={kept} />,
        ),
    ],
  ]),
  ...shown("MoneyRow", [
    [STATES.rest, () => inPairs(<MoneyRow mayChange label={FIELDS.price} paise={200_000} save={kept} />)],
  ]),
  ...shown("ChoiceRow", [
    [
      STATES.rest,
      () =>
        inPairs(<ChoiceRow mayChange label={FACTS.technician} value="karan" choices={FACTS.technicians} save={kept} />),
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
  ...shown("SettingRow", [
    ...focused(() => (
      <SettingRow label={FACTS.radius} unit={FIELDS.metres}>
        {(control) => <NumberInput {...control} width="figure" defaultValue={150} />}
      </SettingRow>
    )),
    [
      STATES.wrong,
      () => (
        <SettingRow label={FACTS.wait} unit={FIELDS.minutes} error={FACTS.tooLong}>
          {(control) => <NumberInput {...control} width="figure" defaultValue={500} />}
        </SettingRow>
      ),
    ],
    // The row itself: a link to it by its name leaves the keyboard on it.
    ...named("The whole row", [
      reached(() => (
        <SettingRow id="library-setting" label={FACTS.radius} unit={FIELDS.metres}>
          {(control) => <NumberInput {...control} width="figure" defaultValue={150} />}
        </SettingRow>
      )),
    ]),
  ]),
  ...shown("SettingValue", [[STATES.viewOnly, () => <SettingValue label={FACTS.radius} value={FACTS.radiusNow} />]]),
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
    [STATES.filled, () => adding(false)],
    [STATES.wrong, () => <PressedOpen>{adding(true)}</PressedOpen>],
  ]),
]);
