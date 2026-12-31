// The library page's buttons and links (./LibraryPage.tsx).

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { BRAND_MARKS, CLIENT_ICONS, GLYPHS, ICONS, ICON_SIZES } from "@maneman/brand/icons";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ActionTips } from "../ActionTips.tsx";
import { BUTTON_VARIANTS, Button, ButtonLink, RowButton, type ButtonVariant } from "../Button.tsx";
import { BackButton, CancelButton } from "../CancelButton.tsx";
import { DocumentButton } from "../DocumentLink.tsx";
import { HoldButton } from "../HoldButton.tsx";
import { Icon } from "../Icon.tsx";
import { IconActions } from "../icon-actions.ts";
import { IconButton } from "../IconButton.tsx";
import { Panel } from "../Panel.tsx";
import { Pressable } from "../Pressable.tsx";
import { Link } from "../router.tsx";
import { SearchInput } from "../SearchInput.tsx";
import { Shutter } from "../Shutter.tsx";
import { SkipLink } from "../SkipLink.tsx";
import { Spinner } from "../Spinner.tsx";
import { TextButton, TextLink } from "../TextLink.tsx";
import { Toolbar } from "../Toolbar.tsx";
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
  shown,
  Stage,
  touched,
  type Ground,
  type Sample,
} from "./sample.tsx";
import { FRAME } from "./page-words.ts";
import { ACTS, FIELDS, LIBRARY, LONG_LINE, LONG_NAME, PEOPLE, STATES } from "./words.ts";

/** The looks made for navy; every other is drawn on the page and on a card. */
const ON_INK: readonly ButtonVariant[] = ["gold", "onNavy"];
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
            <Button variant={variant} size="control" busy busyLabel={ACTS.saving}>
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

const toned = (tone: "plain" | "muted" | "onNavy") => (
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
        <Button variant="secondary" size="control" icon={ACTION_ICONS.pencil}>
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
          <Button variant="secondary" size="control" icon={VERBS.book}>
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
        <Button variant="secondary" size="action">
          {LONG_LINE}
        </Button>
      ),
    ],
  ]),
  ...shown("RowButton", [
    ...touched(() => <RowButton>{ACTS.assign}</RowButton>),
    [STATES.icon, () => asIcon(<RowButton icon={VERBS.assign}>{ACTS.assign}</RowButton>)],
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
  ...shown("ButtonLink", [
    [
      STATES.busy,
      () => (
        <ButtonLink variant="primary" size="control" busy href={here}>
          {ACTS.book}
        </ButtonLink>
      ),
    ],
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
      ...touched(() => <IconButton d={ICONS.cross} label={ACTS.close} />),
      ["Edged", () => <IconButton edged d={ICONS.plus} label={ACTS.add} />],
      [STATES.off, () => <IconButton disabled d={GLYPHS.chevron} label={ACTS.next} />],
      [STATES.busy, () => <IconButton busy size="small" d={VERBS.send} label={ACTS.send} />],
      ["Small", () => <IconButton size="small" d={ICONS.cross} label={ACTS.close} />],
      [STATES.count, () => <IconButton to={here} d={GLYPHS.bell} label={ACTS.alerts} count={4} />],
      ["A count past 99", () => <IconButton to={here} d={GLYPHS.bell} label={ACTS.manyAlerts} count={120} />],
    ],
    EVERY_GROUND,
  ),
  ...shown(
    "TextLink",
    [["Tone: onNavy", () => toned("onNavy")], ...named("Tone: onNavy", [over(() => toned("onNavy"))])],
    ["ink"],
  ),
  ...shown("TextLink", [
    ...touched(() => <TextLink href={here}>{ACTS.all}</TextLink>),
    ...(["plain", "muted"] as const).map((tone) => [`Tone: ${tone}`, () => toned(tone)] as const),
    ...named("Tone: muted", [over(() => toned("muted"))]),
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
    [STATES.busy, () => <TextButton busy>{ACTS.change}</TextButton>],
    [STATES.off, () => <TextButton disabled>{ACTS.change}</TextButton>],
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
    "DocumentButton",
    touched(() => <DocumentButton icon={CLIENT_ICONS.receipt}>{ACTS.receipt}</DocumentButton>),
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
      [STATES.busy, () => <Shutter saving label={ACTS.photo} onTake={nothing} />],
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
              <Toolbar label={ACTS.search} end={FIELDS.found} onClear={nothing}>
                <SearchInput label={FIELDS.find} value={find} onChange={keep} />
              </Toolbar>
              <p className={styles.roomed}>{PEOPLE.rohan}</p>
            </Panel>
          )}
        </Kept>
      ),
    ],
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
  ...shown(
    "Spinner",
    [
      [
        "Sizes",
        () => (
          <div className={styles.row}>
            {(["sm", "md", "lg"] as const).map((size) => (
              <Spinner key={size} size={size} />
            ))}
          </div>
        ),
      ],
    ],
    EVERY_GROUND,
  ),
];
