// The library page's boxes and ticks (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { AddressFields } from "../AddressFields.tsx";
import { AddressSearch, SuggestionList } from "../AddressSearch.tsx";
import { CheckRow } from "../CheckRow.tsx";
import { CodeField } from "../CodeField.tsx";
import {
  Checkbox,
  ChoiceGroup,
  ChoiceOptions,
  DateInput,
  DayInput,
  Field,
  Fieldset,
  FileInput,
  Label,
  NumberInput,
  Radio,
  RangeInput,
  Select,
  TextArea,
  TextInput,
  type FieldControl,
} from "../Field.tsx";
import { SelectField, TextField } from "../FieldRows.tsx";
import { FilePick } from "../FilePick.tsx";
import { MobileInput } from "../MobileInput.tsx";
import { PhotoPick } from "../PhotoPick.tsx";
import { ScanField } from "../ScanField.tsx";
import { SearchInput } from "../SearchInput.tsx";
import { Stepper } from "../Stepper.tsx";
import { Switch } from "../Switch.tsx";
import { WordsField } from "../WordsField.tsx";
import { Icon } from "../Icon.tsx";
import styles from "./library-page.module.css";
import { EVERY_GROUND, Force, Kept, nothing, shown, Stage, touched, type Ground, type Sample } from "./sample.tsx";
import { FIELDS, LONG_LINE, LONG_NAME, PEOPLE, STATES } from "./words.ts";

/** A box in its field, with what it says beneath or what is wrong with it. */
const boxed = (box: (control: FieldControl) => React.ReactNode, said: { hint?: string; error?: string } = {}) => (
  <Field label={FIELDS.name} {...said}>
    {box}
  </Field>
);

const text = (ground: Ground, extra: { error?: string; value?: string; off?: boolean } = {}) => (
  <Field label={FIELDS.name} onInk={ground === "ink"} error={extra.error}>
    {(control) => (
      <TextInput
        {...control}
        onInk={ground === "ink"}
        disabled={extra.off}
        defaultValue={extra.value ?? PEOPLE.rohan}
      />
    )}
  </Field>
);

const tick = (props: { on?: boolean; some?: boolean; off?: boolean; label?: string }) => (
  <Checkbox
    label={props.label ?? FIELDS.tick}
    defaultChecked={props.on}
    some={props.some ?? false}
    disabled={props.off}
  />
);

const address = (marked: boolean) => (
  <Kept<Readonly<Record<string, string>>> start={FIELDS.addressValues}>
    {(values, keep) => (
      <div className={styles.form}>
        <AddressFields
          idPrefix={marked ? "library-marked" : "library-address"}
          valueOf={(part) => values[part] ?? ""}
          marked={marked ? ["pincode"] : []}
          errorOf={(part) => (marked && part === "pincode" ? FIELDS.addressMissing : "")}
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

const count = (start: number) => (
  <Kept start={start}>
    {(value, keep) => (
      <Stepper
        value={value}
        onChange={keep}
        max={6}
        lessLabel={FIELDS.fewer}
        moreLabel={FIELDS.extra}
        said={FIELDS.stripsSaid(value)}
      />
    )}
  </Kept>
);

const flip = (id: string, start: boolean, off = false) => (
  <div className={styles.row}>
    <span id={id}>{FIELDS.reminders}</span>
    <Kept start={start}>
      {(on, keep) => (
        <Switch
          checked={on}
          disabled={off}
          labelledBy={id}
          onToggle={() => {
            keep(!on);
          }}
        />
      )}
    </Kept>
  </div>
);

export const boxes: readonly Sample[] = [
  ...shown("Field", [
    ["With a hint", () => boxed((control) => <TextInput {...control} />, { hint: FIELDS.now })],
    [STATES.wrong, () => boxed((control) => <TextInput {...control} />, { error: FIELDS.zero })],
    [STATES.lines, () => boxed((control) => <TextInput {...control} />, { hint: LONG_LINE })],
  ]),
  ...shown(
    "TextInput",
    [
      ...touched((ground) => text(ground)),
      [STATES.empty, (ground) => text(ground, { value: "" })],
      [STATES.wrong, (ground) => text(ground, { error: FIELDS.zero })],
      [STATES.off, (ground) => text(ground, { off: true })],
      [STATES.long, (ground) => text(ground, { value: LONG_NAME })],
    ],
    EVERY_GROUND,
  ),
  ...shown("NumberInput", [
    [STATES.rest, () => boxed((control) => <NumberInput {...control} width="figure" defaultValue={30} />)],
    [STATES.off, () => boxed((control) => <NumberInput {...control} disabled width="figure" defaultValue={30} />)],
  ]),
  ...shown("DateInput", [
    [STATES.rest, () => boxed((control) => <DateInput {...control} defaultValue="2026-12-26" />)],
    [STATES.off, () => boxed((control) => <DateInput {...control} disabled defaultValue="2026-12-26" />)],
  ]),
  ...shown("DayInput", [
    [STATES.rest, () => boxed((control) => <DayInput {...control} shown="Sat 26 Dec" defaultValue="2026-12-26" />)],
    ["As a pill", () => <DayInput pill aria-label={FIELDS.day} shown="Sat 26 Dec" defaultValue="2026-12-26" />],
  ]),
  ...shown("Select", [
    ...touched(() =>
      boxed((control) => (
        <Select {...control}>
          <ChoiceOptions choices={FIELDS.cities.map((city) => [city, city])} />
        </Select>
      )),
    ),
    [
      "As a pill",
      () => (
        <Select pill width="choice" aria-label={FIELDS.city}>
          <option>{FIELDS.cities[0]}</option>
        </Select>
      ),
    ],
    [
      STATES.off,
      () => (
        <Select disabled aria-label={FIELDS.city}>
          <option>{FIELDS.cities[0]}</option>
        </Select>
      ),
    ],
  ]),
  ...shown("ChoiceOptions", [
    [
      "In groups",
      () => (
        <Select aria-label={FIELDS.city}>
          <ChoiceOptions choices={FIELDS.cities.map((city, at) => [city, city, at === 0 ? FIELDS.city : FIELDS.day])} />
        </Select>
      ),
    ],
  ]),
  ...shown("SelectField", [
    [
      STATES.rest,
      () => (
        <Kept<string> start={FIELDS.cities[0]}>
          {(city, keep) => (
            <SelectField
              label={FIELDS.city}
              value={city}
              onChange={keep}
              choices={FIELDS.cities.map((each) => [each, each])}
            />
          )}
        </Kept>
      ),
    ],
  ]),
  ...shown("TextField", [
    [
      STATES.rest,
      () => (
        <Kept<string> start={PEOPLE.rohan}>
          {(name, keep) => <TextField label={FIELDS.name} value={name} onChange={keep} maxLength={40} />}
        </Kept>
      ),
    ],
    [
      STATES.wrong,
      () => <TextField numeric label={FIELDS.price} value="0" error={FIELDS.zero} onChange={nothing} maxLength={6} />,
    ],
  ]),
  ...shown("Label", [
    [
      STATES.rest,
      (ground) => (
        <Label htmlFor="library-none" onInk={ground === "ink"}>
          {FIELDS.name}
        </Label>
      ),
    ],
  ]),
  ...shown("TextArea", [
    ...touched(() => boxed((control) => <TextArea {...control} defaultValue={FIELDS.noteText} />)),
    [STATES.off, () => boxed((control) => <TextArea {...control} disabled defaultValue={FIELDS.noteText} />)],
  ]),
  ...shown("WordsField", [
    [
      STATES.filled,
      () => (
        <Kept<string> start={FIELDS.noteText}>
          {(note, keep) => <WordsField optional label={FIELDS.note} text={note} max={60} onText={keep} />}
        </Kept>
      ),
    ],
    [STATES.off, () => <WordsField disabled label={FIELDS.note} text={FIELDS.noteText} max={200} onText={nothing} />],
  ]),
  ...shown(
    "MobileInput",
    [
      ...touched((ground) => (
        <MobileInput
          prefix="+91"
          onInk={ground === "ink"}
          aria-label={FIELDS.mobile}
          defaultValue={PEOPLE.mobileDigits}
        />
      )),
      [
        STATES.wrong,
        (ground) => <MobileInput prefix="+91" onInk={ground === "ink"} aria-label={FIELDS.mobile} aria-invalid />,
      ],
    ],
    EVERY_GROUND,
  ),
  ...shown(
    "CodeField",
    [
      [STATES.empty, () => <CodeField label={FIELDS.code} value="" onChange={nothing} />],
      ["Typing", () => <CodeField label={FIELDS.code} value="419" onChange={nothing} />],
      [STATES.wrong, () => <CodeField invalid label={FIELDS.code} value="419027" onChange={nothing} />],
      [STATES.off, () => <CodeField disabled label={FIELDS.code} value="419027" onChange={nothing} />],
    ],
    EVERY_GROUND,
  ),
  ...shown("SearchInput", [
    ...touched(() => <SearchInput label={FIELDS.find} value="" onChange={nothing} />),
    [STATES.filled, () => <SearchInput label={FIELDS.find} value={PEOPLE.rohan} onChange={nothing} />],
  ]),
  ...shown("Checkbox", [
    ...touched(() => tick({})),
    [STATES.chosen, () => tick({ on: true })],
    ["Some of them", () => tick({ some: true, label: FIELDS.some })],
    [STATES.off, () => tick({ on: true, off: true })],
    [STATES.lines, () => tick({ label: LONG_LINE })],
  ]),
  ...shown("CheckRow", [
    [
      STATES.rest,
      () => (
        <CheckRow done={false} onToggle={nothing}>
          {FIELDS.tick}
        </CheckRow>
      ),
    ],
    [
      STATES.chosen,
      () => (
        <CheckRow done onToggle={nothing}>
          {FIELDS.tick}
        </CheckRow>
      ),
    ],
  ]),
  ...shown("Radio", [
    ...touched(() => <Radio name="library-rest" label={FIELDS.full} detail={FIELDS.fullDetail} />),
    [STATES.chosen, () => <Radio defaultChecked name="library-on" label={FIELDS.full} />],
    [STATES.off, () => <Radio disabled name="library-off" label={FIELDS.none} />],
  ]),
  ...shown(
    "ChoiceGroup",
    ([undefined, FIELDS.zero] as const).map((error, at) => [
      error === undefined ? STATES.rest : STATES.wrong,
      () => (
        <ChoiceGroup ruled legend={FIELDS.refund} error={error}>
          <Radio defaultChecked name={`library-group-${String(at)}`} label={FIELDS.full} />
          <Radio name={`library-group-${String(at)}`} label={FIELDS.part} />
        </ChoiceGroup>
      ),
    ]),
  ),
  ...shown("Fieldset", [
    [STATES.rest, () => <Fieldset legend={FIELDS.refund}>{tick({})}</Fieldset>],
    [
      STATES.off,
      () => (
        <Fieldset disabled legend={FIELDS.refund}>
          {tick({})}
        </Fieldset>
      ),
    ],
  ]),
  ...shown("Switch", [
    ...touched(() => flip("library-switch", false)),
    [STATES.chosen, () => flip("library-switch-on", true)],
    [STATES.off, () => flip("library-switch-off", true, true)],
  ]),
  ...shown("Stepper", [
    [STATES.rest, () => count(4)],
    ["At its least", () => count(0)],
    ["At its most", () => count(6)],
  ]),
  ...shown("RangeInput", [[STATES.rest, () => <RangeInput aria-label={FIELDS.share} defaultValue={20} />]]),
  ...shown("FileInput", [[STATES.rest, () => <FileInput aria-label={FIELDS.file} />]]),
  ...shown("FilePick", [[STATES.rest, () => <FilePick words={FIELDS.file} />]]),
  ...shown(
    "PhotoPick",
    (["button", "tile", "words"] as const).map((look) => [
      `As ${look === "words" ? "words" : `a ${look}`}`,
      () => (
        <PhotoPick look={look} icon={ACTION_ICONS.plus} label={FIELDS.photos} onPick={nothing}>
          {look === "tile" ? <Icon d={ACTION_ICONS.plus} size="md" /> : FIELDS.photos}
        </PhotoPick>
      ),
    ]),
  ),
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
          error={FIELDS.zero}
          search={found}
          onType={nothing}
          onChoose={nothing}
          words={FIELDS.building}
        />
      ),
    ],
  ]),
  ...shown("SuggestionList", [
    [
      STATES.open,
      () => (
        <Stage>
          <SuggestionList
            listId="library-places"
            optionId="library-place"
            label={FIELDS.building.label}
            suggestions={FIELDS.places}
            active={0}
            onChoose={nothing}
          />
        </Stage>
      ),
    ],
  ]),
  ...shown("AddressFields", [
    [STATES.filled, () => address(false)],
    [STATES.wrong, () => address(true)],
  ]),
  ...shown("ScanField", [
    [STATES.rest, () => <ScanField words={FIELDS.scan} onScan={nothing} />],
    [
      STATES.focus,
      () => (
        <Force as="focus-visible">
          <ScanField words={FIELDS.scan} onScan={nothing} />
        </Force>
      ),
    ],
  ]),
];
