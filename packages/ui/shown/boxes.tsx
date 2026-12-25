// The library page's boxes and ticks (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CodeField } from "../CodeField.tsx";
import {
  ChoiceOptions,
  DateInput,
  DayInput,
  Field,
  type FieldControl,
  Fieldset,
  NumberInput,
  RangeInput,
  Select,
  SelectField,
  TextArea,
  TextField,
  TextInput,
} from "../Field.tsx";
import { FilePick } from "../FilePick.tsx";
import { MobileInput } from "../MobileInput.tsx";
import { PhotoPick } from "../PhotoPick.tsx";
import { ScanField } from "../ScanField.tsx";
import { SearchInput } from "../SearchInput.tsx";
import { Icon } from "../Icon.tsx";
import { addresses } from "./addresses.tsx";
import { choices } from "./choices.tsx";
import styles from "./library-page.module.css";
import {
  EVERY_GROUND,
  focused,
  Given,
  Kept,
  named,
  nothing,
  over,
  reached,
  shown,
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
  extra: { label?: string; error?: string; value?: string; off?: boolean; locked?: boolean; width?: "amount" } = {},
) => (
  <Field label={extra.label ?? FIELDS.name} onInk={ground === "ink"} error={extra.error}>
    {(control) => (
      <TextInput
        {...control}
        onInk={ground === "ink"}
        disabled={extra.off}
        readOnly={extra.locked}
        {...(extra.width === undefined ? {} : { width: extra.width })}
        defaultValue={extra.value ?? PEOPLE.rohan}
      />
    )}
  </Field>
);

/** Two visits compared, each chosen from the days there were photographs, as Photos has them. */
const visits = (ground: Ground) => (
  <Kept<string> start={FIELDS.visits[1][0]}>
    {(chosen, keep) => (
      <Select
        look="card"
        onInk={ground === "ink"}
        label={FIELDS.before}
        shown={FIELDS.visits.find(([value]) => value === chosen)?.[1]}
        value={chosen}
        onChange={(event) => {
          keep(event.target.value);
        }}
      >
        <ChoiceOptions choices={FIELDS.visits} />
      </Select>
    )}
  </Kept>
);

/** A list that narrows a page: all of them, or one. */
const narrowed = (start: string) => (
  <Kept start={start}>
    {(chosen, keep) => (
      <Select
        pill
        width="choice"
        aria-label={FIELDS.city}
        value={chosen}
        onChange={(event) => {
          keep(event.target.value);
        }}
      >
        <option value="">{FIELDS.allCities}</option>
        <ChoiceOptions choices={FIELDS.cities.map((city) => [city, city])} />
      </Select>
    )}
  </Kept>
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

type FileState = Partial<Pick<React.ComponentProps<typeof FilePick>, "disabled" | "reading">>;

/** A report to choose, as Spend's import asks for one. */
const upload = (more: FileState = {}, error?: string) =>
  boxed(FIELDS.report, (control) => <FilePick {...control} {...more} accept=".csv,text/csv" onFile={nothing} />, {
    error,
  });

const report = new File(["Day,Campaign,Cost\n".repeat(2600)], FIELDS.reportName);
const longReport = new File(["Day,Campaign,Cost\n".repeat(90000)], FIELDS.reportLongName);

const uploaded = (file: File, more?: FileState, error?: string) => () => (
  <Given file={file}>{upload(more, error)}</Given>
);

const days = (more: { disabled?: boolean; readOnly?: boolean } = {}, error?: string) =>
  boxed(
    FIELDS.every,
    (control) => (
      <NumberInput
        {...control}
        {...more}
        width="figure"
        unit={FIELDS.days}
        defaultValue={error === undefined ? 30 : 0}
      />
    ),
    { error },
  );

const price = (typed: string) =>
  boxed(FIELDS.price, (control) => <NumberInput {...control} before={FIELDS.rupees} defaultValue={typed} />);

const cityBox = (error?: string) =>
  boxed(
    FIELDS.city,
    (control) => (
      <Select {...control}>
        {error !== undefined && <option value="">{FIELDS.choose}</option>}
        <ChoiceOptions choices={FIELDS.cities.map((city) => [city, city])} />
      </Select>
    ),
    { error },
  );

const note = (typed: string, error?: string) =>
  boxed(FIELDS.note, (control) => <TextArea {...control} defaultValue={typed} />, { error });

const find = (value: string) => <SearchInput label={FIELDS.find} value={value} onChange={nothing} />;

const dayPill = () => (
  <div className={styles.row}>
    <DayInput pill aria-label={FIELDS.day} shown="Sat 26 Dec" defaultValue="2026-12-26" />
  </div>
);

const mobile = (ground: Ground, error?: string, off = false) => (
  <Field label={FIELDS.mobile} onInk={ground === "ink"} error={error}>
    {(control) => (
      <MobileInput
        {...control}
        prefix="+91"
        disabled={off}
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
      over((ground) => text(ground)),
      [STATES.empty, (ground) => text(ground, { value: "" })],
      [
        STATES.wrong,
        (ground) => text(ground, { label: FIELDS.price, value: "0", width: "amount", error: FIELDS.zero }),
      ],
      [STATES.off, (ground) => text(ground, { off: true })],
      [STATES.locked, (ground) => text(ground, { locked: true })],
      [STATES.long, (ground) => text(ground, { value: LONG_NAME })],
    ],
    EVERY_GROUND,
  ),
  ...shown("NumberInput", [
    ...focused(() => days()),
    over(() => days()),
    [STATES.wrong, () => days({}, FIELDS.noDays)],
    [STATES.off, () => days({ disabled: true })],
    [STATES.locked, () => days({ readOnly: true })],
    ["In rupees", () => price("2200")],
    ["In lakhs", () => price("250000.50")],
  ]),
  ...shown("DateInput", [
    [STATES.rest, () => boxed(FIELDS.day, (control) => <DateInput {...control} defaultValue="2026-12-26" />)],
    [STATES.off, () => boxed(FIELDS.day, (control) => <DateInput {...control} disabled defaultValue="2026-12-26" />)],
  ]),
  ...shown("DayInput", [["As a pill", dayPill], ...named("As a pill", [reached(dayPill)])]),
  ...shown("Select", [
    ...focused(() => cityBox()),
    over(() => cityBox()),
    [STATES.wrong, () => cityBox(FIELDS.noCity)],
    [
      STATES.empty,
      () =>
        boxed(FIELDS.city, (control) => (
          <Select {...control}>
            <option value="">{FIELDS.choose}</option>
            <ChoiceOptions choices={FIELDS.cities.map((city) => [city, city])} />
          </Select>
        )),
    ],
    ...named(
      "As a pill",
      focused(() => narrowed("")),
    ),
    ["As a pill: Narrowed", () => narrowed("Delhi")],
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
  ...shown("Select", named("As a card", [...focused(visits), over(visits)]), EVERY_GROUND),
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
    ...focused(() => note(FIELDS.noteText)),
    over(() => note(FIELDS.noteText)),
    [STATES.wrong, () => note("", FIELDS.noteLong)],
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
    [
      ...focused((ground) => mobile(ground)),
      over((ground) => mobile(ground)),
      [STATES.wrong, (ground) => mobile(ground, FIELDS.noMobile)],
      [STATES.off, (ground) => mobile(ground, undefined, true)],
    ],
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
    ...focused(() => find("")),
    over(() => find("")),
    [STATES.filled, () => find(PEOPLE.rohan)],
    [STATES.finding, () => <SearchInput finding label={FIELDS.find} value={PEOPLE.rohan} onChange={nothing} />],
  ]),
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
  ...shown("RangeInput", [[STATES.rest, () => <RangeInput aria-label={FIELDS.share} defaultValue={20} />]]),
  ...shown("FilePick", [
    [STATES.rest, () => upload()],
    over(() => upload()),
    reached(() => upload()),
    [STATES.off, () => upload({ disabled: true })],
    [STATES.chosen, uploaded(report)],
    ...named(STATES.chosen, [over(uploaded(report)), reached(uploaded(report))]),
    [STATES.busy, uploaded(report, { reading: true, disabled: true })],
    [STATES.wrong, uploaded(report, {}, FIELDS.notReport)],
    [STATES.long, uploaded(longReport)],
  ]),
  ...shown("PhotoPick", [
    ["As a button", () => photos("button")],
    ["As a tile", () => photos("tile")],
    ["As words", () => photos("words")],
    ...named("As a button", [reached(() => photos("button"))]),
    ...named("As a tile", [reached(() => photos("tile"))]),
    ...named("As words", [reached(() => photos("words"))]),
  ]),
  ...choices,
  ...addresses,
  ...shown("ScanField", [...focused(() => <ScanField words={FIELDS.scan} onScan={nothing} />)]),
];
