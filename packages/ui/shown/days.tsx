// The library page's days, times and choices (./LibraryPage.tsx).

import { HAIR_QUESTION_WORDS, NO_ANSWERS, type HairAnswers } from "@maneman/web-kit/hair-questions";
import type { DayRange } from "../calendar-days.ts";
import { ChoiceCard, TickBox } from "../ChoiceCard.tsx";
import { Chip } from "../Chip.tsx";
import { DateRange, DateRangeField } from "../DateRange.tsx";
import { DateStrip } from "../DateStrip.tsx";
import { Field, NumberInput } from "../Field.tsx";
import { HairQuestions } from "../HairQuestions.tsx";
import { RadioWithFields } from "../RadioWithFields.tsx";
import { Segmented } from "../Segmented.tsx";
import { SelectCard } from "../SelectCard.tsx";
import { StarRating } from "../StarRating.tsx";
import { TimeChoice } from "../TimeChoice.tsx";
import { TimePicker } from "../TimePicker.tsx";
import { ToggleButton } from "../ToggleButton.tsx";
import form from "../forms.module.css";
import { FacesDrawn } from "./faces.tsx";
import styles from "./library-page.module.css";
import {
  EVERY_GROUND,
  Force,
  Kept,
  named,
  nothing,
  opening,
  over,
  pressed,
  PressedOpen,
  reached,
  shown,
  touched,
  type Ground,
  type Sample,
} from "./sample.tsx";
import { DAYS, FIELDS, LONG_LINE, LONG_NAME, SAID, STATES } from "./words.ts";

const CHOSEN: DayRange = { from: "2026-12-01", to: "2026-12-23" };
const NONE: DayRange = { from: "", to: "" };
const TODAY: DayRange = { from: "2026-12-23", to: "2026-12-23" };
const AHEAD: DayRange = { from: "2026-12-28", to: "2026-12-30" };

const period = (start: DayRange) => (
  <Kept start={start}>
    {(range, keep) => <DateRange named label={DAYS.period} any={DAYS.any} range={range} onRange={keep} />}
  </Kept>
);

/** Days that are always chosen, opened in a sheet whatever the window: the technician app's leave. */
const periodInSheet = (
  <Kept start={AHEAD}>
    {(range, keep) => (
      <DateRangeField sheet whole label={DAYS.period} min={TODAY.from} range={range} cleared={TODAY} onRange={keep} />
    )}
  </Kept>
);

const periodField = (props: { start: DayRange; error?: string; off?: boolean }) => (
  <Kept start={props.start}>
    {(range, keep) => (
      <DateRangeField
        label={DAYS.period}
        error={props.error}
        disabled={props.off ?? false}
        range={range}
        onRange={keep}
      />
    )}
  </Kept>
);

const time = (props: { start: string; error?: string; off?: boolean }) => (
  <Kept start={props.start}>
    {(value, keep) => (
      <Field label={DAYS.start} error={props.error}>
        {(control) => (
          <TimePicker {...control} now label={DAYS.start} disabled={props.off ?? false} value={value} onTime={keep} />
        )}
      </Field>
    )}
  </Kept>
);

const strip = (name: string, start: string | null) => (
  <Kept<string | null> start={start}>
    {(day, keep) => <DateStrip name={name} days={DAYS.strip} chosen={day} onChoose={keep} />}
  </Kept>
);

const times = (name: string) => (
  <Kept<string | null> start="1000">
    {(chosen, keep) => (
      <TimeChoice
        name={name}
        periods={[
          { name: DAYS.morning, times: DAYS.times },
          { name: DAYS.afternoon, times: DAYS.laterTimes },
        ]}
        chosen={chosen}
        fullWord={DAYS.full}
        takenWord={DAYS.taken}
        onChoose={keep}
      />
    )}
  </Kept>
);

/** The day's views, the first chosen. */
const segments = () => (
  <Kept<"day" | "week" | "month" | null> start="day">
    {(view, keep) => <Segmented label={DAYS.views} options={views} value={view} onChange={keep} />}
  </Kept>
);

const shades = (ground: Ground) => (
  <Kept<string> start="1b">
    {(shade, keep) => (
      <SelectCard
        onInk={ground === "ink"}
        label={DAYS.shade}
        shown={DAYS.shades.find(({ value }) => value === shade)?.label}
        value={shade}
        options={DAYS.shades}
        onChange={keep}
      />
    )}
  </Kept>
);

const unrated = () => <StarRating label={DAYS.stars} starLabel={DAYS.star} value={null} onRate={nothing} />;

const LOOKS = ["filled", "ticked", "round"] as const;

const card = (look: (typeof LOOKS)[number], checked: boolean, off = false) => (
  <ChoiceCard name={`library-${look}`} look={look} checked={checked} disabled={off} onChange={nothing}>
    {look === "ticked" ? (
      <span className={styles.ticked}>
        <TickBox checked={checked} />
        {DAYS.service}
      </span>
    ) : (
      DAYS.service
    )}
  </ChoiceCard>
);

const views = [
  ["day", DAYS.day],
  ["week", DAYS.week],
  ["month", DAYS.month, 3],
] as const;

const pill = (props: { pressed: boolean; filled?: boolean; count?: number; off?: boolean; onInk?: boolean }) => (
  <ToggleButton
    pressed={props.pressed}
    filled={props.filled ?? false}
    onInk={props.onInk ?? false}
    disabled={props.off}
    {...(props.count === undefined ? {} : { count: props.count })}
  >
    {DAYS.unpaid}
  </ToggleButton>
);

const ASKED = { stage: true, remedies: true, skin: true };

const questions = (start: HairAnswers, missed: string | null) => (
  <Kept start={start}>
    {(answers, keep) => (
      <FacesDrawn>
        <HairQuestions
          asked={ASKED}
          answers={answers}
          words={HAIR_QUESTION_WORDS}
          missed={{ stage: missed, remedies: null }}
          onAnswers={keep}
        />
      </FacesDrawn>
    )}
  </Kept>
);

/** A number asked for under the way it belongs to. */
const numbered = (label: string, value: number) => (
  <div className={form.fields}>
    <Field className={form.field} label={label}>
      {(control) => <NumberInput {...control} width="figure" defaultValue={value} />}
    </Field>
  </div>
);

export const days: readonly Sample[] = [
  ...shown("DateRange", [
    ...touched(() => period(CHOSEN)),
    ...named("Its cross", [over(() => period(CHOSEN), 1), reached(() => period(CHOSEN), 1)]),
    [STATES.empty, () => period(NONE)],
  ]),
  opening("DateRange", STATES.open, "period", () => <PressedOpen>{period(CHOSEN)}</PressedOpen>),
  ...shown("DateRangeField", [
    [STATES.rest, () => periodField({ start: CHOSEN })],
    over(() => periodField({ start: CHOSEN })),
    reached(() => periodField({ start: CHOSEN })),
    [STATES.empty, () => periodField({ start: NONE })],
    [STATES.wrong, () => periodField({ start: NONE, error: DAYS.missed })],
    [STATES.off, () => periodField({ start: CHOSEN, off: true })],
    ["Always chosen", () => periodInSheet],
  ]),
  opening("DateRangeField", "Open in a sheet", "period-sheet", () => <PressedOpen>{periodInSheet}</PressedOpen>),
  ...shown("DateStrip", [
    [STATES.chosen, () => strip("library-days", "2026-12-26")],
    [STATES.empty, () => strip("library-days-none", null)],
    // The first day is full.
    reached(() => strip("library-days-reached", null), 1),
  ]),
  ...shown("TimeChoice", [
    [STATES.chosen, () => times("library-times")],
    reached(() => times("library-times-reached")),
  ]),
  ...shown("TimePicker", [
    [STATES.rest, () => time({ start: "10:30" })],
    over(() => time({ start: "10:30" })),
    reached(() => time({ start: "10:30" })),
    [STATES.empty, () => time({ start: "" })],
    [STATES.wrong, () => time({ start: "", error: SAID.choose })],
    [STATES.off, () => time({ start: "10:30", off: true })],
  ]),
  opening("TimePicker", STATES.open, "time", () => <PressedOpen>{time({ start: "10:30" })}</PressedOpen>),
  ...shown(
    "Segmented",
    [
      [STATES.rest, segments],
      // One not chosen: the chosen one keeps its look under a pointer.
      over(segments, 1),
      pressed(segments, 1),
      reached(segments),
      [STATES.off, () => <Segmented disabled label={DAYS.views} options={views} value="day" onChange={nothing} />],
    ],
    ["page", "card"],
  ),
  ...shown(
    "ToggleButton",
    [
      ...touched((ground) => pill({ pressed: false, onInk: ground === "ink" })),
      [STATES.chosen, (ground) => pill({ pressed: true, onInk: ground === "ink" })],
      ["Chosen, filled", (ground) => pill({ pressed: true, filled: true, onInk: ground === "ink" })],
      [STATES.count, (ground) => pill({ pressed: true, count: 3, onInk: ground === "ink" })],
      [STATES.off, (ground) => pill({ pressed: false, off: true, onInk: ground === "ink" })],
    ],
    EVERY_GROUND,
  ),
  ...shown("Chip", [
    ...touched(() => (
      <Chip removeLabel={DAYS.takeOff} onRemove={nothing}>
        {FIELDS.cities[0]}
      </Chip>
    )),
    [
      STATES.long,
      () => (
        <Chip removeLabel={DAYS.takeOff} onRemove={nothing}>
          {LONG_NAME}
        </Chip>
      ),
    ],
  ]),
  ...shown(
    "ChoiceCard",
    LOOKS.flatMap((look) => [
      [`${look}, at rest`, () => card(look, false)] as const,
      [`${look}, keyboard focus`, () => <Force as="focus-visible">{card(look, false)}</Force>] as const,
      [`${look}, chosen`, () => card(look, true)] as const,
      [`${look}, not usable`, () => card(look, false, true)] as const,
    ]),
  ),
  ...shown("ChoiceCard", [
    [
      STATES.lines,
      () => (
        <ChoiceCard name="library-lines" checked={false} onChange={nothing}>
          {LONG_LINE}
        </ChoiceCard>
      ),
    ],
  ]),
  ...shown("TickBox", [
    [STATES.rest, () => <TickBox checked={false} />],
    [STATES.chosen, () => <TickBox checked />],
  ]),
  ...shown("RadioWithFields", [
    [
      STATES.chosen,
      () => (
        <RadioWithFields chosen name="library-every" label={DAYS.everyFew} onChoose={nothing}>
          {numbered(DAYS.howMany, 30)}
        </RadioWithFields>
      ),
    ],
    [
      STATES.rest,
      () => (
        <RadioWithFields chosen={false} name="library-set" label={DAYS.setDay} onChoose={nothing}>
          {numbered(FIELDS.day, 5)}
        </RadioWithFields>
      ),
    ],
  ]),
  ...shown("SelectCard", [[STATES.rest, shades], reached(shades)], EVERY_GROUND),
  ...shown("StarRating", [
    [STATES.empty, unrated],
    over(unrated, 3),
    reached(unrated),
    [STATES.viewOnly, () => <StarRating label={DAYS.stars} starLabel={DAYS.star} value={4} />],
    [STATES.off, () => <StarRating disabled label={DAYS.stars} starLabel={DAYS.star} value={null} onRate={nothing} />],
  ]),
  ...shown("HairQuestions", [
    [STATES.empty, () => questions(NO_ANSWERS, null)],
    [STATES.chosen, () => questions({ stage: "V", remedies: ["minoxidil"], skin: "" }, null)],
    [STATES.wrong, () => questions({ ...NO_ANSWERS, remedies: ["minoxidil"] }, DAYS.missedStage)],
  ]),
];
