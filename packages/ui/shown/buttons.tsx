// The library page's buttons and links (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { BRAND_MARKS, GLYPHS, ICONS, ICON_SIZES } from "@maneman/brand/icons";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ActionContent } from "../ActionContent.tsx";
import { ActionTips } from "../ActionTips.tsx";
import { BUTTON_VARIANTS, Button, ButtonLink, RowButton, type ButtonVariant } from "../Button.tsx";
import { BackButton, CancelButton } from "../CancelButton.tsx";
import { DocumentButton, DocumentLink } from "../DocumentLink.tsx";
import { HoldButton } from "../HoldButton.tsx";
import { Icon } from "../Icon.tsx";
import { IconActions } from "../icon-actions.ts";
import { IconButton } from "../IconButton.tsx";
import { IconLink } from "../IconLink.tsx";
import { Panel } from "../Panel.tsx";
import { Pressable } from "../Pressable.tsx";
import { Link } from "../router.tsx";
import { SearchInput } from "../SearchInput.tsx";
import { Shutter } from "../Shutter.tsx";
import { SkipLink } from "../SkipLink.tsx";
import { Spinner } from "../Spinner.tsx";
import { SubmitButton } from "../SubmitButton.tsx";
import { TextButton, TextLink } from "../TextLink.tsx";
import { ClearButton, Toolbar } from "../Toolbar.tsx";
import styles from "./library-page.module.css";
import {
  Held,
  EVERY_GROUND,
  focused,
  Force,
  Kept,
  named,
  nothing,
  opening,
  over,
  pressed,
  reached,
  shown,
  Stage,
  touched,
  type Ground,
  type Sample,
} from "./sample.tsx";
import { FRAME } from "./page-words.ts";
import { ACTS, FIELDS, LIBRARY, LONG_LINE, LONG_NAME, PEOPLE, STATES } from "./words.ts";

/** The looks made for navy; every other is drawn on the page and on a card. */
const ON_INK: readonly ButtonVariant[] = [
  "light",
  "gold",
  "outlineOnInk",
  "goldOnNavy",
  "outlineOnNavy",
  "dangerOnInk",
];
const SIZES = ["action", "control", "small"] as const;
const INK: readonly Ground[] = ["ink"];
const PAPER: readonly Ground[] = ["page", "card"];

/** One look of the button in all its states, named by the look. */
const look = (variant: ButtonVariant): readonly Sample[] =>
  shown(
    "Button",
    [
      [
        `${variant}, sizes`,
        () => (
          <div className={styles.row}>
            {SIZES.map((size) => (
              <Button key={size} variant={variant} size={size}>
                {ACTS.save}
              </Button>
            ))}
          </div>
        ),
      ],
      [
        `${variant}, states`,
        () => (
          <div className={styles.row} data-each>
            <Button variant={variant} size="control">
              {ACTS.save}
            </Button>
            {(["hover", "active", "focus-visible"] as const).map((as) => (
              <Force as={as} key={as}>
                <Button variant={variant} size="control">
                  {ACTS.save}
                </Button>
              </Force>
            ))}
            <Button variant={variant} size="control" busy>
              {ACTS.save}
            </Button>
            <Button variant={variant} size="control" disabled>
              {ACTS.save}
            </Button>
          </div>
        ),
      ],
    ],
    ON_INK.includes(variant) ? INK : PAPER,
  );

/** An action as the console draws it, its icon in place of its words. */
const asIcon = (action: ReactNode) => <IconActions.Provider value>{action}</IconActions.Provider>;

const pencil = asIcon(<TextButton icon={ACTION_ICONS.pencil}>{ACTS.change}</TextButton>);

const toned = (tone: "ink" | "plain" | "muted" | "brass" | "danger" | "strong") => (
  <TextLink href={here} tone={tone}>
    {ACTS.terms}
  </TextLink>
);

/** The words of an action drawn as its icon, shown as the keyboard comes to it. */
function TipShown() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const at = requestAnimationFrame(() => box.current?.querySelector("button")?.focus());
    return () => {
      cancelAnimationFrame(at);
    };
  }, []);
  return (
    <div ref={box}>
      <IconActions.Provider value>
        <Button variant="outline" size="control" icon={ACTION_ICONS.pencil}>
          {ACTS.change}
        </Button>
      </IconActions.Provider>
      <ActionTips />
    </div>
  );
}

const here = "#library";

export const buttons: readonly Sample[] = [
  ...BUTTON_VARIANTS.flatMap(look),
  ...shown("Button", [
    [
      STATES.icon,
      () =>
        asIcon(
          <Button variant="primary" size="control" icon={ACTION_ICONS.plus}>
            {ACTS.book}
          </Button>,
        ),
    ],
    [
      STATES.long,
      () => (
        <Button variant="primary" size="action">
          {LONG_NAME}
        </Button>
      ),
    ],
    [
      STATES.lines,
      () => (
        <Button variant="outline" size="action">
          {LONG_LINE}
        </Button>
      ),
    ],
  ]),
  ...shown("RowButton", [
    ...touched(() => <RowButton>{ACTS.assign}</RowButton>),
    [STATES.icon, () => asIcon(<RowButton icon={ACTION_ICONS.pencil}>{ACTS.assign}</RowButton>)],
    [STATES.busy, () => <RowButton busy>{ACTS.assign}</RowButton>],
    [STATES.off, () => <RowButton disabled>{ACTS.assign}</RowButton>],
  ]),
  ...shown(
    "ButtonLink",
    touched(() => (
      <ButtonLink variant="primary" size="control" href={here}>
        {ACTS.book}
      </ButtonLink>
    )),
  ),
  ...shown("SubmitButton", [
    ...touched(() => <SubmitButton>{ACTS.save}</SubmitButton>),
    [STATES.busy, () => <SubmitButton busy>{ACTS.save}</SubmitButton>],
    [STATES.off, () => <SubmitButton disabled>{ACTS.save}</SubmitButton>],
  ]),
  ...shown("CancelButton", [
    ...touched(() => <CancelButton onClick={nothing} />),
    ["Keep", () => <CancelButton keep onClick={nothing} />],
    [STATES.off, () => <CancelButton disabled onClick={nothing} />],
  ]),
  ...shown("BackButton", [
    ...touched(() => <BackButton onClick={nothing} />),
    [STATES.off, () => <BackButton disabled onClick={nothing} />],
  ]),
  ...shown(
    "IconButton",
    [
      ...focused(() => <IconButton d={ICONS.cross} size="md" label={ACTS.close} />),
      ["Edged", () => <IconButton edged d={GLYPHS.bell} size="md" label={ACTS.more} />],
      [STATES.off, () => <IconButton disabled d={ICONS.cross} size="md" label={ACTS.close} />],
    ],
    EVERY_GROUND,
  ),
  ...shown("IconLink", [
    ...focused(() => <IconLink to={here} d={GLYPHS.bell} size="md" label={ACTS.all} />),
    [STATES.count, () => <IconLink to={here} d={GLYPHS.bell} size="md" label={`${ACTS.all}, 4`} count={4} />],
    ["A count past 99", () => <IconLink to={here} d={GLYPHS.bell} size="md" label={`${ACTS.all}, 120`} count={120} />],
  ]),
  ...shown("TextLink", [["Tone: ink", () => toned("ink")], ...named("Tone: ink", [over(() => toned("ink"))])], ["ink"]),
  ...shown("TextLink", [
    ...touched(() => <TextLink href={here}>{ACTS.all}</TextLink>),
    ...(["plain", "muted", "brass", "danger", "strong"] as const).map(
      (tone) => [`Tone: ${tone}`, () => toned(tone)] as const,
    ),
    ...(["brass", "danger"] as const).flatMap((tone) => named(`Tone: ${tone}`, [over(() => toned(tone))])),
    [
      "In a new tab",
      () => (
        <TextLink href={here} newTab>
          {ACTS.terms}
        </TextLink>
      ),
    ],
    [STATES.lines, () => <TextLink href={here}>{LONG_LINE}</TextLink>],
  ]),
  ...shown("TextButton", [
    ...touched(() => <TextButton>{ACTS.change}</TextButton>),
    [STATES.icon, () => pencil],
    ...named(STATES.icon, [over(() => pencil), pressed(() => pencil), reached(() => pencil)]),
    [STATES.busy, () => <TextButton busy>{ACTS.change}</TextButton>],
    [STATES.off, () => <TextButton disabled>{ACTS.change}</TextButton>],
    ["Danger", () => <TextButton tone="danger">{ACTS.remove}</TextButton>],
  ]),
  ...shown("Link", [
    [STATES.rest, () => <Link to={here}>{ACTS.all}</Link>],
    [
      STATES.chosen,
      () => (
        <Link to={here} current>
          {ACTS.all}
        </Link>
      ),
    ],
  ]),
  ...shown(
    "DocumentLink",
    touched(() => <DocumentLink href={here}>{ACTS.download}</DocumentLink>),
  ),
  ...shown(
    "DocumentButton",
    touched(() => (
      <DocumentButton>
        <span>{ACTS.download}</span>
        <Icon d={ICONS.download} size="sm" />
      </DocumentButton>
    )),
  ),
  ...shown("Pressable", [
    ...focused(() => <Pressable>{ACTS.more}</Pressable>),
    [STATES.off, () => <Pressable disabled>{ACTS.more}</Pressable>],
  ]),
  ...shown("HoldButton", [
    ...focused(() => (
      <HoldButton sub={ACTS.holdSub} holdingLabel={ACTS.holding} onHeld={nothing}>
        {ACTS.hold}
      </HoldButton>
    )),
    [
      "Being held",
      () => (
        <Held>
          {(again) => (
            <HoldButton sub={ACTS.holdSub} holdingLabel={ACTS.holding} onHeld={again}>
              {ACTS.hold}
            </HoldButton>
          )}
        </Held>
      ),
    ],
  ]),
  ...shown(
    "Shutter",
    [
      ...focused(() => <Shutter label={ACTS.photo} onTake={nothing} />),
      pressed(() => <Shutter label={ACTS.photo} onTake={nothing} />),
      [STATES.off, () => <Shutter disabled label={ACTS.photo} onTake={nothing} />],
    ],
    INK,
  ),
  ...shown("SkipLink", [
    [
      STATES.focus,
      () => (
        <Stage>
          <Force as="focus-visible">
            <SkipLink onSkip={nothing}>{ACTS.skip}</SkipLink>
          </Force>
        </Stage>
      ),
    ],
  ]),
  ...shown("Toolbar", [
    [
      STATES.rest,
      () => (
        <Kept<string> start={PEOPLE.rohan}>
          {(find, keep) => (
            <Panel titleId="library-toolbar" title={FRAME.clients}>
              <Toolbar
                label={ACTS.search}
                end={
                  <>
                    <span>{FIELDS.found}</span>
                    <ClearButton onClear={nothing} />
                  </>
                }
              >
                <SearchInput label={FIELDS.find} value={find} onChange={keep} />
              </Toolbar>
              <p className={styles.roomed}>{PEOPLE.rohan}</p>
            </Panel>
          )}
        </Kept>
      ),
    ],
  ]),
  ...shown(
    "ClearButton",
    touched(() => <ClearButton onClear={nothing} />),
  ),
  ...shown("ActionContent", [
    ["In words", () => <ActionContent icon={undefined}>{ACTS.change}</ActionContent>],
    ["As its icon", () => asIcon(<ActionContent icon={ACTION_ICONS.pencil}>{ACTS.change}</ActionContent>)],
  ]),
  opening("ActionTips", STATES.focus, "tip", () => <TipShown />),
  ...shown(
    "Icon",
    [
      [
        "Sizes",
        () => (
          <div className={styles.row}>
            {(Object.keys(ICON_SIZES) as (keyof typeof ICON_SIZES)[]).map((size) => (
              <Icon key={size} d={GLYPHS.calendar} size={size} />
            ))}
            <Icon d={GLYPHS.calendar} size="lg" weight="heavy" />
          </div>
        ),
      ],
      [
        LIBRARY.icons,
        () => (
          <div className={styles.row}>
            {[...Object.entries({ ...ACTION_ICONS, ...ICONS, ...GLYPHS, ...BRAND_MARKS })].map(([name, d]) => (
              <Icon key={name} d={d} size="md" />
            ))}
          </div>
        ),
      ],
    ],
    EVERY_GROUND,
  ),
  ...shown("Spinner", [[STATES.rest, () => <Spinner />]], EVERY_GROUND),
];
