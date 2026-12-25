// The page group's tiles, badges, steps and marks (./page.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge, type BadgeTone } from "../Badge.tsx";
import { badgeLook, Caps } from "../Caps.tsx";
import { IconMark, Initials } from "../Initials.tsx";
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

const tile = () => <StatTile to={here} label={FRAME.tiles[0].label} value={FRAME.tiles[0].value} />;

export const marks: readonly Sample[] = [
  ...shown("StatTile", [
    ...FRAME.tiles.map(
      (tile) =>
        [
          tile.label,
          () => (
            <StatTile to={here} label={tile.label} value={tile.value} tone={"tone" in tile ? tile.tone : "plain"} />
          ),
        ] as const,
    ),
    over(tile),
    reached(tile),
    [STATES.empty, () => <StatTile label={LISTS.payments} value={null} />],
  ]),
  ...shown("StatTiles", [
    [
      STATES.rest,
      () => (
        <StatTiles>
          {FRAME.tiles.map((tile) => (
            <StatTile key={tile.label} label={tile.label} value={tile.value} />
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
  ...shown("IconMark", [[STATES.rest, () => <IconMark d={ACTION_ICONS.calendar} />]]),
  ...shown("StepProgress", [[FRAME.stepOf, () => <StepProgress steps={stepStates(4, 1)} />]]),
  ...shown("NamedSteps", [[FRAME.stepOf, () => <NamedSteps names={FRAME.steps} reached={1} label={FRAME.stepOf} />]]),
  ...shown("ProgressLine", [
    ["Half", () => <ProgressLine value={0.5} />],
    ["Accent", () => <ProgressLine value={0.4} tone="accent" />],
  ]),
  ...shown("StepMark", [
    [
      "Done, now, to do, to fix",
      () => (
        <div className={styles.row}>
          <StepMark state="done" n={1} />
          <StepMark state="now" n={2} />
          <StepMark state="todo" n={3} />
          <StepMark state="fix" n={4} />
        </div>
      ),
    ],
  ]),
];
