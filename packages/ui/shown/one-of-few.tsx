// The library page's choices: views, filters, cards, stars and the hair questions (./LibraryPage.tsx).

import { HAIR_QUESTION_WORDS, NO_ANSWERS, type HairAnswers } from "@maneman/web-kit/hair-questions";
import { ChoiceCard } from "../ChoiceCard.tsx";
import { Field, NumberInput } from "../Field.tsx";
import { HairQuestions } from "../HairQuestions.tsx";
import { RadioWithFields } from "../RadioWithFields.tsx";
import { Segmented } from "../Segmented.tsx";
import { StarRating } from "../StarRating.tsx";
import { ToggleButton } from "../ToggleButton.tsx";
import { ToggleGroup } from "../ToggleGroup.tsx";
import form from "../forms.module.css";
import { FacesDrawn } from "./faces.tsx";
import styles from "./library-page.module.css";
import { EVERY_GROUND, Kept, named, nothing, over, pressed, reached, shown, touched, type Sample } from "./sample.tsx";
import { DAYS, FIELDS, LONG_LINE, LONG_NAME, STATES } from "./words.ts";

/** The day's views, the first chosen. */
const segments = () => (
  <Kept<"day" | "week" | "month" | null> start="day">
    {(view, keep) => <Segmented label={DAYS.views} options={views} value={view} onChange={keep} />}
  </Kept>
);

const ratedAtOnce = () => Promise.resolve();
const unrated = () => <StarRating label={DAYS.stars} starLabel={DAYS.star} value={null} onRate={ratedAtOnce} />;

const LOOKS = ["words", "lead"] as const;

const card = (look: (typeof LOOKS)[number], checked: boolean, off = false) => (
  <ChoiceCard name={`library-${look}`} look={look} checked={checked} disabled={off} onChange={nothing}>
    {DAYS.service}
  </ChoiceCard>
);

const views = [
  ["day", DAYS.day],
  ["week", DAYS.week],
  ["month", DAYS.month, 3],
] as const;

const pill = (props: { pressed: boolean; count?: number; off?: boolean; onInk?: boolean }) => (
  <ToggleButton
    pressed={props.pressed}
    onInk={props.onInk ?? false}
    disabled={props.off}
    {...(props.count === undefined ? {} : { count: props.count })}
  >
    {DAYS.unpaid}
  </ToggleButton>
);

/** A choice with who does what next beneath it, as the technician's reasons have. */
const Lined = ({ pressed: on }: { pressed: boolean }) => (
  <ToggleButton pressed={on} sub={DAYS.howMany}>
    {DAYS.unpaid}
  </ToggleButton>
);

const applied = (name: string | undefined) => (
  <div className={styles.row}>
    <ToggleButton pressed removeLabel={DAYS.takeOff} onRemove={nothing}>
      {name}
    </ToggleButton>
  </div>
);

const pills = (chosen: string, choose: (view: string) => void) => (
  <ToggleGroup label={DAYS.views} className={styles.row}>
    {views.map(([view, words]) => (
      <ToggleButton
        key={view}
        pressed={view === chosen}
        onClick={() => {
          choose(view);
        }}
      >
        {words}
      </ToggleButton>
    ))}
  </ToggleGroup>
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

export const choices: readonly Sample[] = [
  ...shown(
    "Segmented",
    [
      [STATES.rest, segments],
      // One not chosen: the chosen one keeps its look under a pointer.
      over(segments, 1),
      pressed(segments, 1),
      reached(segments),
      [STATES.off, () => <Segmented disabled label={DAYS.views} options={views} value="day" onChange={nothing} />],
      [STATES.busy, () => <Segmented busy label={DAYS.views} options={views} value="day" onChange={nothing} />],
    ],
    ["page", "card"],
  ),
  ...shown(
    "ToggleButton",
    [
      ...touched((ground) => pill({ pressed: false, onInk: ground === "ink" })),
      [STATES.chosen, (ground) => pill({ pressed: true, onInk: ground === "ink" })],
      [STATES.count, (ground) => pill({ pressed: true, count: 3, onInk: ground === "ink" })],
      [STATES.off, (ground) => pill({ pressed: false, off: true, onInk: ground === "ink" })],
    ],
    EVERY_GROUND,
  ),
  ...shown("ToggleButton", [
    ["A second line", () => <Lined pressed={false} />],
    ["A second line, chosen", () => <Lined pressed />],
    ...named(
      "With a cross",
      touched(() => applied(FIELDS.cities[0])),
    ),
    [STATES.long, () => applied(LONG_NAME)],
  ]),
  ...shown("ToggleGroup", [
    [STATES.chosen, () => <Kept start="day">{(view, keep) => pills(view, keep)}</Kept>],
    reached(() => pills("day", nothing)),
  ]),
  ...shown(
    "ChoiceCard",
    LOOKS.flatMap((look) => [
      ...named(look === "words" ? "Its dot last" : "Its dot first", [
        ...touched(() => card(look, false)),
        [STATES.chosen, () => card(look, true)],
        [STATES.off, () => card(look, false, true)],
      ]),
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
  ...shown("StarRating", [
    [STATES.empty, unrated],
    reached(unrated),
    [STATES.viewOnly, () => <StarRating label={DAYS.stars} starLabel={DAYS.star} value={4} />],
  ]),
  ...shown("HairQuestions", [
    [STATES.empty, () => questions(NO_ANSWERS, null)],
    over(() => questions(NO_ANSWERS, null), 1),
    pressed(() => questions(NO_ANSWERS, null), 1),
    reached(() => questions(NO_ANSWERS, null), 1),
    [STATES.chosen, () => questions({ stage: "V", remedies: ["minoxidil"], skin: "" }, null)],
    [STATES.wrong, () => questions({ ...NO_ANSWERS, remedies: ["minoxidil"] }, DAYS.missedStage)],
  ]),
];
