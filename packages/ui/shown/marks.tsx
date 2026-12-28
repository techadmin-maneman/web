// The page group's tiles, badges, steps and marks (./page.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge, type BadgeTone } from "../Badge.tsx";
import { badgeLook, Caps } from "../Caps.tsx";
import { Initials, LeadMark } from "../Initials.tsx";
import { NoValue } from "../NoValue.tsx";
import { NamedSteps, ProgressLine, StepProgress, stepStates } from "../Progress.tsx";
import { StatTile, StatTiles } from "../StatTile.tsx";
import { StepMark } from "../StepMark.tsx";
import { Tile, TileLink } from "../Tile.tsx";
import { FRAME, LISTS } from "./page-words.ts";
import styles from "./library-page.module.css";
import { EVERY_GROUND, focused, over, reached, shown, type Sample } from "./sample.tsx";
import { DAYS, LONG_NAME, PEOPLE, STATES } from "./words.ts";

const here = "#library";
const TONES: readonly BadgeTone[] = ["neutral", "done", "attention", "warning", "error"];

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

const tile = () => strip(FRAME.tiles.slice(0, 1));

export const marks: readonly Sample[] = [
  ...shown("StatTile", [
    ...FRAME.tiles.map((each) => [each.label, () => strip([each])] as const),
    over(tile),
    reached(tile),
    [
      STATES.empty,
      () => (
        <StatTiles>
          <StatTile label={LISTS.payments} value={<NoValue />} />
        </StatTiles>
      ),
    ],
  ]),
  ...shown("StatTiles", [[STATES.rest, () => strip(FRAME.tiles)]]),
  ...shown(
    "Tile",
    focused(() => <Tile>{DAYS.service}</Tile>),
  ),
  ...shown("TileLink", [[STATES.rest, () => <TileLink href={here}>{DAYS.service}</TileLink>]]),
  ...shown("Badge", [
    ...TONES.map((tone) => [FRAME.badges[tone], () => <Badge tone={tone}>{FRAME.badges[tone]}</Badge>] as const),
    [STATES.long, () => <Badge>{LONG_NAME}</Badge>],
  ]),
  ...shown(
    "Caps",
    [
      [
        STATES.rest,
        (ground) => (
          <div className={styles.row}>
            <Caps>{FRAME.caps}</Caps>
            <span className={badgeLook(ground === "ink" ? "onInk" : "brass")}>{FRAME.badges.done}</span>
          </div>
        ),
      ],
    ],
    EVERY_GROUND,
  ),
  ...shown("Initials", [
    [STATES.rest, () => <Initials name={PEOPLE.rohan} />],
    [STATES.small, () => <Initials small name={PEOPLE.rohan} />],
  ]),
  ...shown("LeadMark", [[STATES.rest, () => <LeadMark icon={ACTION_ICONS.calendar} />]]),
  ...shown("StepProgress", [[FRAME.stepOf, () => <StepProgress steps={stepStates(4, 1)} />]]),
  ...shown("NamedSteps", [[FRAME.stepOf, () => <NamedSteps names={FRAME.steps} reached={1} label={DAYS.service} />]]),
  ...shown("ProgressLine", [
    ["Half", () => <ProgressLine value={0.5} />],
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
