// The library page's boxes and ticks (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useId, useState } from "react";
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
import { Icon } from "../Icon.tsx";
import { addresses } from "./addresses.tsx";
import styles from "./library-page.module.css";
import {
  EVERY_GROUND,
  focused,
  Kept,
  named,
  nothing,
  over,
  reached,
  shown,
  touched,
  type Ground,
  type Sample,
} from "./sample.tsx";
import { DAYS, FIELDS, LONG_LINE, LONG_NAME, PEOPLE, STATES } from "./words.ts";

/** A box in its field, with what it says beneath or what is wrong with it. */
const boxed = (
  label: string,
  box: (control: FieldControl) => React.ReactNode,
  said: { hint?: string; error?: string } = {},
) => (
  <Field label={label} {...said}>
    {box}
  </Field>
);

const amount = (value: string) => (control: FieldControl) => (
  <TextInput {...control} width="amount" defaultValue={value} />
);

const text = (
  ground: Ground,
  extra: { label?: string; error?: string; value?: string; off?: boolean; width?: "amount" } = {},
) => (
  <Field label={extra.label ?? FIELDS.name} onInk={ground === "ink"} error={extra.error}>
    {(control) => (
      <TextInput
        {...control}
        onInk={ground === "ink"}
        disabled={extra.off}
        {...(extra.width === undefined ? {} : { width: extra.width })}
        defaultValue={extra.value ?? PEOPLE.rohan}
      />
    )}
  </Field>
);

const tick = (props: { on?: boolean; off?: boolean; label?: string }) => (
  <Checkbox label={props.label ?? FIELDS.tick} defaultChecked={props.on} disabled={props.off} />
);

const dayAndNote = (
  <div className={styles.form}>
    {boxed(FIELDS.day, (control) => (
      <DateInput {...control} defaultValue="2026-12-26" />
    ))}
    {boxed(FIELDS.note, (control) => (
      <TextInput {...control} defaultValue={FIELDS.noteText} />
    ))}
  </div>
);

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

function Flip({ start = false, off = false }: { start?: boolean; off?: boolean }) {
  const id = useId();
  const [on, setOn] = useState(start);
  return (
    <div className={styles.row}>
      <span id={id}>{FIELDS.reminders}</span>
      <Switch
        checked={on}
        disabled={off}
        labelledBy={id}
        onToggle={() => {
          setOn(!on);
        }}
      />
    </div>
  );
}

const files = () => boxed(FIELDS.photos, (control) => <FileInput {...control} />);
const picked = () => boxed(FIELDS.photos, (control) => <FilePick {...control} words={FIELDS.file} />);

const days = (off: boolean) =>
  boxed(DAYS.howMany, (control) => <NumberInput {...control} disabled={off} width="figure" defaultValue={30} />);

const dayPill = () => (
  <div className={styles.row}>
    <DayInput pill aria-label={FIELDS.day} shown="Sat 26 Dec" defaultValue="2026-12-26" />
  </div>
);

const mobile = (ground: Ground, error?: string) => (
  <Field label={FIELDS.mobile} onInk={ground === "ink"} error={error}>
    {(control) => (
      <MobileInput
        {...control}
        prefix="+91"
        onInk={ground === "ink"}
        value={error === undefined ? PEOPLE.mobileDigits : ""}
        onChange={nothing}
      />
    )}
  </Field>
);

const photos = (look: "button" | "tile" | "words") => (
  <PhotoPick
    look={look}
    {...(look === "button" ? { icon: ACTION_ICONS.plus } : {})}
    label={FIELDS.photos}
    onPick={nothing}
  >
    {look === "tile" ? <Icon d={ACTION_ICONS.plus} size="md" /> : FIELDS.photos}
  </PhotoPick>
);

export const boxes: readonly Sample[] = [
  ...shown("Field", [
    ["With a hint", () => boxed(FIELDS.price, amount("2200"), { hint: FIELDS.now })],
    [STATES.wrong, () => boxed(FIELDS.price, amount("0"), { error: FIELDS.zero })],
    [STATES.lines, () => boxed(FIELDS.note, (control) => <TextInput {...control} />, { hint: LONG_LINE })],
  ]),
  ...shown(
    "TextInput",
    [
      ...focused((ground) => text(ground)),
      [STATES.empty, (ground) => text(ground, { value: "" })],
      [
        STATES.wrong,
        (ground) => text(ground, { label: FIELDS.price, value: "0", width: "amount", error: FIELDS.zero }),
      ],
      [STATES.off, (ground) => text(ground, { off: true })],
      [STATES.long, (ground) => text(ground, { value: LONG_NAME })],
    ],
    EVERY_GROUND,
  ),
  ...shown("NumberInput", [
    [STATES.rest, () => days(false)],
    [STATES.off, () => days(true)],
  ]),
  ...shown("DateInput", [
    [STATES.rest, () => boxed(FIELDS.day, (control) => <DateInput {...control} defaultValue="2026-12-26" />)],
    [STATES.off, () => boxed(FIELDS.day, (control) => <DateInput {...control} disabled defaultValue="2026-12-26" />)],
  ]),
  ...shown("DayInput", [["As a pill", dayPill], ...named("As a pill", [reached(dayPill)])]),
  ...shown("Select", [
    ...focused(() =>
      boxed(FIELDS.city, (control) => (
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
      () =>
        boxed(FIELDS.city, (control) => (
          <Select {...control} disabled>
            <option>{FIELDS.cities[0]}</option>
          </Select>
        )),
    ],
  ]),
  ...shown("ChoiceOptions", [
    [
      "In groups",
      () => (
        <Select aria-label={FIELDS.city}>
          <ChoiceOptions
            choices={FIELDS.cities.map((city, at) => (at < 2 ? [city, city] : [city, city, FIELDS.notYet]))}
          />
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
  ...shown("TextArea", [
    ...focused(() => boxed(FIELDS.note, (control) => <TextArea {...control} defaultValue={FIELDS.noteText} />)),
    [
      STATES.filled,
      () => (
        <Kept<string> start={FIELDS.noteText}>
          {(note, keep) =>
            boxed(FIELDS.note, (control) => (
              <TextArea
                {...control}
                count
                maxLength={60}
                value={note}
                onChange={(event) => {
                  keep(event.target.value);
                }}
              />
            ))
          }
        </Kept>
      ),
    ],
    [
      STATES.off,
      () => boxed(FIELDS.note, (control) => <TextArea {...control} disabled defaultValue={FIELDS.noteText} />),
    ],
  ]),
  ...shown(
    "MobileInput",
    [...focused((ground) => mobile(ground)), [STATES.wrong, (ground) => mobile(ground, FIELDS.noMobile)]],
    EVERY_GROUND,
  ),
  ...shown(
    "CodeField",
    [
      [STATES.empty, () => <CodeField label={FIELDS.code} value="" onChange={nothing} />],
      ["Typing", () => <CodeField label={FIELDS.code} value="419" onChange={nothing} />],
      [STATES.wrong, () => <CodeField invalid label={FIELDS.code} value="419027" onChange={nothing} />],
      over(() => <CodeField label={FIELDS.code} value="419" onChange={nothing} />),
      reached(() => <CodeField label={FIELDS.code} value="419" onChange={nothing} />),
      ...named(STATES.wrong, [reached(() => <CodeField invalid label={FIELDS.code} value="419" onChange={nothing} />)]),
      [STATES.checking, () => <CodeField checking label={FIELDS.code} value="419027" onChange={nothing} />],
      [STATES.off, () => <CodeField disabled label={FIELDS.code} value="419027" onChange={nothing} />],
    ],
    EVERY_GROUND,
  ),
  ...shown("SearchInput", [
    ...focused(() => <SearchInput label={FIELDS.find} value="" onChange={nothing} />),
    [STATES.filled, () => <SearchInput label={FIELDS.find} value={PEOPLE.rohan} onChange={nothing} />],
    [STATES.finding, () => <SearchInput finding label={FIELDS.find} value={PEOPLE.rohan} onChange={nothing} />],
  ]),
  ...shown("Checkbox", [
    ...focused(() => tick({})),
    [STATES.chosen, () => tick({ on: true })],
    [STATES.off, () => tick({ on: true, off: true })],
    [STATES.lines, () => tick({ label: LONG_LINE })],
  ]),
  ...shown("CheckRow", [
    ...focused(() => (
      <CheckRow done={false} onToggle={nothing}>
        {FIELDS.tick}
      </CheckRow>
    )),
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
    ...focused(() => <Radio name="library-rest" label={FIELDS.full} detail={FIELDS.fullDetail} />),
    [STATES.chosen, () => <Radio defaultChecked name="library-on" label={FIELDS.full} />],
    [STATES.off, () => <Radio disabled name="library-off" label={FIELDS.none} />],
  ]),
  ...shown(
    "ChoiceGroup",
    ([undefined, FIELDS.noRefund] as const).map((error, at) => [
      error === undefined ? STATES.rest : STATES.wrong,
      () => (
        <ChoiceGroup ruled legend={FIELDS.refund} error={error}>
          <Radio defaultChecked={error === undefined} name={`library-group-${String(at)}`} label={FIELDS.full} />
          <Radio name={`library-group-${String(at)}`} label={FIELDS.part} />
        </ChoiceGroup>
      ),
    ]),
  ),
  ...shown(
    "Fieldset",
    [
      [STATES.rest, () => <Fieldset legend={DAYS.service}>{dayAndNote}</Fieldset>],
      [
        STATES.off,
        () => (
          <Fieldset disabled legend={DAYS.service}>
            {dayAndNote}
          </Fieldset>
        ),
      ],
    ],
    ["card"],
  ),
  ...shown("Switch", [
    ...focused(() => <Flip />),
    [STATES.chosen, () => <Flip start />],
    [STATES.off, () => <Flip start off />],
  ]),
  ...shown("Stepper", [...touched(() => count(4)), ["At its least", () => count(0)], ["At its most", () => count(6)]]),
  ...shown("RangeInput", [[STATES.rest, () => <RangeInput aria-label={FIELDS.share} defaultValue={20} />]]),
  ...shown("FileInput", [[STATES.rest, files], over(files), reached(files)]),
  ...shown("FilePick", [[STATES.rest, picked], over(picked), reached(picked)]),
  ...shown("PhotoPick", [
    ["As a button", () => photos("button")],
    ["As a tile", () => photos("tile")],
    ["As words", () => photos("words")],
    ...named("As a button", [reached(() => photos("button"))]),
    ...named("As a tile", [reached(() => photos("tile"))]),
    ...named("As words", [reached(() => photos("words"))]),
  ]),
  ...addresses,
  ...shown("ScanField", [...focused(() => <ScanField words={FIELDS.scan} onScan={nothing} />)]),
];
