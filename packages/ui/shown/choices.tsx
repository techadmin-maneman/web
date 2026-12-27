// The ticks, dots, switches and counts of the library page (./ticks.tsx).

import { useId, useState } from "react";
import { Checkbox, ChoiceGroup, Radio, RadioDot } from "../Field.tsx";
import { Stepper } from "../Stepper.tsx";
import { Switch } from "../Switch.tsx";
import styles from "./library-page.module.css";
import { focused, Kept, named, over, pressed, reached, shown, touched, type Sample } from "./sample.tsx";
import { FIELDS, LONG_LINE, STATES } from "./words.ts";

const tick = (props: {
  on?: boolean;
  off?: boolean;
  some?: boolean;
  row?: boolean;
  card?: boolean;
  label?: string;
}) => (
  <Checkbox
    card={props.card === true}
    end={props.card === true ? FIELDS.addOnPrice : undefined}
    row={props.row === true}
    some={props.some === true}
    label={props.label ?? FIELDS.tick}
    defaultChecked={props.on}
    disabled={props.off}
  />
);

const counted = (start: number, typed = false) => (
  <Kept start={start}>
    {(value, keep) => {
      const count = {
        value,
        onChange: keep,
        max: 6,
        lessLabel: FIELDS.fewer,
        moreLabel: FIELDS.extra,
        said: FIELDS.stripsSaid(value),
      };
      return typed ? <Stepper {...count} onType={keep} typeLabel={FIELDS.typeStrips} /> : <Stepper {...count} />;
    }}
  </Kept>
);

function Flip({ start = false, off = false, busy = false }: { start?: boolean; off?: boolean; busy?: boolean }) {
  const id = useId();
  const [on, setOn] = useState(start);
  return (
    <div className={styles.row}>
      <span id={id}>{FIELDS.reminders}</span>
      <Switch
        checked={on}
        disabled={off}
        busy={busy}
        labelledBy={id}
        onToggle={() => {
          setOn(!on);
        }}
      />
    </div>
  );
}

export const choices: readonly Sample[] = [
  ...shown("Checkbox", [
    ...touched(() => tick({})),
    [STATES.chosen, () => tick({ on: true })],
    ...named(STATES.chosen, [pressed(() => tick({ on: true }))]),
    ["Some", () => tick({ some: true })],
    [STATES.off, () => tick({ off: true })],
    ...named(STATES.chosen, [[STATES.off, () => tick({ on: true, off: true })]]),
    [STATES.lines, () => tick({ label: LONG_LINE })],
    ...named("In a checklist", [
      ...focused(() => tick({ row: true })),
      [STATES.chosen, () => tick({ row: true, on: true })],
      [STATES.lines, () => tick({ row: true, label: LONG_LINE })],
    ]),
    ...named("A card", [
      ...touched(() => tick({ card: true })),
      [STATES.chosen, () => tick({ card: true, on: true })],
      [STATES.off, () => tick({ card: true, off: true })],
      [STATES.lines, () => tick({ card: true, label: LONG_LINE })],
    ]),
  ]),
  ...shown("Radio", [
    ...touched(() => <Radio name="library-rest" label={FIELDS.full} detail={FIELDS.fullDetail} />),
    [STATES.chosen, () => <Radio defaultChecked name="library-on" label={FIELDS.full} />],
    [STATES.off, () => <Radio disabled name="library-off" label={FIELDS.none} />],
    ...named(STATES.chosen, [
      [STATES.off, () => <Radio defaultChecked disabled name="library-on-off" label={FIELDS.none} />],
    ]),
  ]),
  ...shown("RadioDot", [
    [STATES.rest, () => <RadioDot />],
    [STATES.chosen, () => <RadioDot chosen />],
    [STATES.off, () => <RadioDot off />],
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
  ...shown("Switch", [
    ...focused(() => <Flip />),
    pressed(() => <Flip />),
    [STATES.chosen, () => <Flip start />],
    ...named(STATES.chosen, [pressed(() => <Flip start />)]),
    [STATES.busy, () => <Flip start busy />],
    [STATES.off, () => <Flip start off />],
  ]),
  // On white, as the technician app's cards hold it.
  ...shown(
    "Stepper",
    [
      ...touched(() => counted(4)),
      ["At its least", () => counted(0)],
      ["At its most", () => counted(6)],
      ...named(
        "Typed too",
        touched(() => counted(4, true)),
      ),
      // The figure between the two buttons, pressed to be typed over.
      ...named("Its figure", [over(() => counted(4, true), 1), reached(() => counted(4, true), 1)]),
    ],
    ["card"],
  ),
];
