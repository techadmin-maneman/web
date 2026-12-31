// The library page's figures, badges, steps and marks (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { ReactElement } from "react";
import { Badge, type BadgeTone, StateWords } from "../Badge.tsx";
import { Dot } from "../Dot.tsx";
import { Caps } from "../Caps.tsx";
import { Initials, LeadMark } from "../Initials.tsx";
import { NoValue } from "../NoValue.tsx";
import { NamedSteps } from "../NamedSteps.tsx";
import { ProgressLine, StepProgress, stepStates } from "../Progress.tsx";
import { StatTile, StatTiles } from "../StatTile.tsx";
import { StepMark } from "../StepMark.tsx";
import { Tile, TileLink } from "../Tile.tsx";
import { FRAME, LISTS } from "./page-words.ts";
import styles from "./library-page.module.css";
import { EVERY_GROUND, focused, nothing, over, pressed, reached, shown, type Sample } from "./sample.tsx";
import { DAYS, LONG_NAME, PEOPLE, STATES } from "./words.ts";

const here = "#library";
const TONES: readonly BadgeTone[] = ["neutral", "done", "attention", "error"];

type Figure = (typeof FRAME.tiles)[number];

/** One figure in the strip that holds it. */
const strip = (tiles: readonly Figure[]) => (
  <StatTiles>
    {tiles.map((tile) => (
      <StatTile
        key={tile.label}
        to={here}
        label={tile.label}
        value={tile.value}
        tone={"tone" in tile ? tile.tone : "plain"}
      />
    ))}
  </StatTiles>
);

/** A dot is only ever beside its word. */
const dotted = (dot: ReactElement, words: string) => (
  <span>
    {dot} {words}
  </span>
);

const tile = () => strip(FRAME.tiles.slice(0, 1));

export const marks: readonly Sample[] = [
  ...shown("StatTile", [
    ...FRAME.tiles.map((each) => [each.label, () => strip([each])] as const),
    over(tile),
    pressed(tile),
    reached(tile),
    [
      STATES.waiting,
      () => (
        <StatTiles>
          <StatTile label={LISTS.payments} value={null} />
        </StatTiles>
      ),
    ],
    ["Opens a list on its page", () => <StatTile label={LISTS.payments} value={14} onOpen={nothing} />],
    ["Opens nothing", () => <StatTile label={LISTS.payments} value={14} />],
    [
      STATES.empty,
      () => (
        <StatTiles>
          <StatTile label={LISTS.payments} value={<NoValue />} />
        </StatTiles>
      ),
    ],
  ]),
  ...shown("StatTiles", [
    [STATES.rest, () => strip(FRAME.tiles)],
    [
      STATES.small,
      () => (
        <StatTiles size="small">
          {FRAME.tiles.map(({ label, value }) => (
            <StatTile key={label} size="small" label={label} value={value} />
          ))}
        </StatTiles>
      ),
    ],
  ]),
  ...shown(
    "Tile",
    focused(() => <Tile>{DAYS.service}</Tile>),
  ),
  ...shown("TileLink", [[STATES.rest, () => <TileLink href={here}>{DAYS.service}</TileLink>]]),
  ...shown("Badge", [
    ...TONES.map((tone) => [FRAME.badges[tone], () => <Badge tone={tone}>{FRAME.badges[tone]}</Badge>] as const),
    [STATES.long, () => <Badge>{LONG_NAME}</Badge>],
    ["Small", () => <Badge small>{FRAME.badges.neutral}</Badge>],
  ]),
  ...shown("StateWords", [
    ["Waiting", () => <StateWords tone="waiting">{FRAME.badges.attention}</StateWords>],
    ["Good", () => <StateWords tone="good">{FRAME.badges.done}</StateWords>],
    ["Needs you", () => <StateWords tone="needs">{FRAME.badges.error}</StateWords>],
  ]),
  ...shown("Dot", [
    ...TONES.map((tone) => [FRAME.badges[tone], () => dotted(<Dot tone={tone} />, FRAME.badges[tone])] as const),
    ["First fit", () => dotted(<Dot kind="fit" />, "First fit")],
    ["Service", () => dotted(<Dot kind="service" />, DAYS.service)],
    ["Demo", () => dotted(<Dot kind="consultation" />, "Demo")],
  ]),
  ...shown("Caps", [[STATES.rest, () => <Caps>{FRAME.caps}</Caps>]], EVERY_GROUND),
  ...shown("Initials", [
    [STATES.rest, () => <Initials name={PEOPLE.rohan} />],
    [STATES.small, () => <Initials small name={PEOPLE.rohan} />],
  ]),
  ...shown("LeadMark", [
    [STATES.rest, () => <LeadMark icon={ACTION_ICONS.calendar} />],
    ["A day", () => <LeadMark day="2026-12-28" />],
  ]),
  ...shown("StepProgress", [
    [FRAME.stepOf, () => <StepProgress steps={stepStates(4, 1)} />],
    ["With its words", () => <StepProgress steps={stepStates(4, 1)} words={FRAME.stepOf} />],
  ]),
  ...shown("NamedSteps", [[FRAME.stepOf, () => <NamedSteps names={FRAME.steps} reached={1} label={DAYS.service} />]]),
  ...shown("ProgressLine", [
    ["Half", () => <ProgressLine value={0.5} />],
    ["None, and all", () => [0, 1].map((value) => <ProgressLine key={value} className={styles.row} value={value} />)],
    ["With its words", () => <ProgressLine value={0.5} words={FRAME.stepOf} />],
    ["Accent", () => <ProgressLine value={0.4} tone="accent" />],
  ]),
  ...shown("StepMark", [
    [
      "Done, to fix, now, to do",
      () => (
        <div className={styles.row}>
          <StepMark state="done" n={1} />
          <StepMark state="fix" n={2} />
          <StepMark state="now" n={3} />
          <StepMark state="todo" n={4} />
        </div>
      ),
    ],
  ]),
];
