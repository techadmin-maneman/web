// The library page's parts of a page: its heads, panels, tabs, menus, foot bar, tiles and badges (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ActionBar } from "../ActionBar.tsx";
import { Apart } from "../Apart.tsx";
import { Badge, type BadgeTone } from "../Badge.tsx";
import { Breadcrumbs } from "../Breadcrumbs.tsx";
import { Button } from "../Button.tsx";
import { badgeLook, Caps } from "../Caps.tsx";
import { Disclosure, DisclosureSign } from "../Disclosure.tsx";
import { IconMark, Initials } from "../Initials.tsx";
import { Columns, Split, Stack } from "../Layout.tsx";
import { Lockup, Mark, Wordmark } from "../Mark.tsx";
import { PageHeader } from "../PageHeader.tsx";
import { Panel } from "../Panel.tsx";
import { PopoverItem } from "../Popover.tsx";
import { NamedSteps, ProgressLine, StepProgress, stepStates } from "../Progress.tsx";
import { SectionHead } from "../SectionHead.tsx";
import { ChangeBar, SettingsLayout, SubNav } from "../SettingsLayout.tsx";
import { NavAccount, NavButton, NavGroup, NavItem, NavSubItem, NavSubItems, SideNav } from "../SideNav.tsx";
import { StatTile, StatTiles } from "../StatTile.tsx";
import { StepMark } from "../StepMark.tsx";
import { TabBar, TabBarItem } from "../TabBar.tsx";
import { TabButton, Tabs } from "../Tabs.tsx";
import { TextButton } from "../TextLink.tsx";
import { Tile, TileLink } from "../Tile.tsx";
import { typeLook, type TextStyle } from "../type.ts";
import { FACTS, FRAME, LISTS } from "./page-words.ts";
import styles from "./library-page.module.css";
import { EVERY_GROUND, Kept, nothing, shown, Stage, touched, type Sample } from "./sample.tsx";
import { ACTS, DAYS, LONG_LINE, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";

const here = "#library";
const TONES: readonly BadgeTone[] = ["neutral", "done", "attention", "warning", "error"];
const TEXT: readonly TextStyle[] = ["display", "page", "section", "card", "body", "secondary", "caption", "figure"];
const ICONS_OF = [ACTION_ICONS.house, ACTION_ICONS.listChecks, ACTION_ICONS.squareKanban, ACTION_ICONS.user] as const;

const tabs = (
  <Kept<string> start={FRAME.tabNames[0]}>
    {(tab, keep) => (
      <Tabs label={FRAME.tabs}>
        {FRAME.tabNames.map((name) => (
          <TabButton
            key={name}
            current={tab === name}
            onClick={() => {
              keep(name);
            }}
          >
            {name}
          </TabButton>
        ))}
      </Tabs>
    )}
  </Kept>
);

const book = (
  <Button variant="primary" size="control">
    {ACTS.book}
  </Button>
);

const crumbs = (
  <Breadcrumbs label={FRAME.where} crumbs={[{ label: FRAME.clients, to: here }, { label: PEOPLE.rohan }]} />
);

const navItems = FRAME.items.map((item, at) => (
  <NavItem
    key={item.name}
    to={here}
    icon={ICONS_OF[at] ?? ACTION_ICONS.user}
    name={item.name}
    current={at === 1}
    count={item.count}
    urgent={"urgent" in item}
  />
));

const nav = (folded: boolean) => (
  <Stage tall>
    <SideNav
      open
      folded={folded}
      label={folded ? STATES.folded : FRAME.nav}
      head={<Caps>{FRAME.nav}</Caps>}
      foot={
        <>
          <NavButton icon={ACTION_ICONS.panelLeft} name={FRAME.fold} onClick={nothing} />
          <NavAccount label={FRAME.account} initials="KB" name={PEOPLE.karan} detail={FRAME.signedIn}>
            {(close) => <PopoverItem onClick={close}>{FRAME.signOut}</PopoverItem>}
          </NavAccount>
        </>
      }
    >
      <NavGroup label={FRAME.groups[0]}>{navItems.slice(0, 2)}</NavGroup>
      <NavGroup label={FRAME.groups[1]}>
        {navItems.slice(2)}
        <NavSubItems label={FRAME.groups[1]}>
          {FRAME.people.map((name, at) => (
            <NavSubItem key={name} to={here} name={name} current={at === 1} />
          ))}
        </NavSubItems>
      </NavGroup>
    </SideNav>
  </Stage>
);

const settingsMenu = (
  <SubNav
    label={FRAME.settings}
    groups={FRAME.settingsGroups.map((group, at) => ({
      name: group.name,
      items: group.items.map((name, nth) => ({ name, to: here, current: at + nth === 0 })),
    }))}
  />
);

const changes = (
  <ChangeBar count={FACTS.changes}>
    <Button variant="secondary" size="small">
      {ACTS.cancel}
    </Button>
    <Button variant="primary" size="small">
      {ACTS.save}
    </Button>
  </ChangeBar>
);

const texts = (
  <>
    {TEXT.map((style) => (
      <p key={style} className={typeLook(style, styles.head)}>
        {`${style}: ${FRAME.brand} 2,450`}
      </p>
    ))}
  </>
);

/** The menu's own parts stand on its navy. */
const ON_INK = ["ink"] as const;

const twoTiles = (
  <>
    <StatTile label={FRAME.tiles[0].label} value={14} />
    <StatTile label={FRAME.tiles[1].label} value={3} />
  </>
);

export const page: readonly Sample[] = [
  ...shown("PageHeader", [
    [
      "Every part of it",
      () => <PageHeader title={PEOPLE.rohan} meta={FRAME.meta} crumbs={crumbs} actions={book} tabs={tabs} />,
    ],
    ["A title alone", () => <PageHeader title={LISTS.payments} />],
    ["With a mark", () => <PageHeader title={PEOPLE.rohan} mark={<Initials name={PEOPLE.rohan} />} />],
    [STATES.long, () => <PageHeader title={LONG_NAME} smallTitle="long" />],
  ]),
  ...shown("Breadcrumbs", [[STATES.rest, () => crumbs]]),
  ...shown("SectionHead", [
    [STATES.rest, () => <SectionHead title={LISTS.visits} />],
    ["With an action", () => <SectionHead title={LISTS.visits} end={<TextButton>{ACTS.all}</TextButton>} />],
    ["Over a list", () => <SectionHead level={3} size="list" ruled={false} title={LISTS.visits} />],
  ]),
  ...shown("Panel", [
    [
      STATES.rest,
      () => (
        <Panel titleId="library-panel" title={FRAME.hair} count={3} actions={<TextButton>{ACTS.change}</TextButton>}>
          <p>{FRAME.hairLine}</p>
        </Panel>
      ),
    ],
    [
      STATES.lines,
      () => (
        <Panel titleId="library-panel-long" title={LONG_LINE}>
          <p>{FRAME.hairLine}</p>
        </Panel>
      ),
    ],
  ]),
  ...shown("Apart", [
    [
      STATES.rest,
      () => (
        <Apart id="library-apart" title={FRAME.older} count={12} line={FRAME.olderLine}>
          <p>{FRAME.hairLine}</p>
        </Apart>
      ),
    ],
  ]),
  ...shown("Tabs", [[STATES.chosen, () => tabs]]),
  ...shown("TabButton", [
    ...touched(() => <TabButton current={false}>{FRAME.tabNames[1]}</TabButton>),
    [STATES.chosen, () => <TabButton current>{FRAME.tabNames[1]}</TabButton>],
  ]),
  ...shown("TabBar", [
    [
      STATES.chosen,
      () => (
        <Stage>
          <TabBar label={FRAME.nav}>
            {FRAME.items.map((item, at) => (
              <TabBarItem
                key={item.name}
                to={here}
                icon={ICONS_OF[at] ?? ACTION_ICONS.user}
                name={item.name}
                current={at === 1}
                count={item.count}
                urgent={"urgent" in item}
              />
            ))}
          </TabBar>
        </Stage>
      ),
    ],
  ]),
  ...shown(
    "TabBarItem",
    [
      [
        STATES.rest,
        () => <TabBarItem to={here} icon={ACTION_ICONS.house} name={FRAME.items[0].name} current={false} />,
      ],
    ],
    ["page", "ink"],
  ),
  ...shown("ActionBar", [
    [
      STATES.rest,
      () => (
        <ActionBar>
          <Button variant="primary" size="action">
            {ACTS.next}
          </Button>
        </ActionBar>
      ),
    ],
    [
      STATES.off,
      () => (
        <ActionBar helper={SAID.waits}>
          {(helperId) => (
            <Button disabled variant="primary" size="action" aria-describedby={helperId}>
              {ACTS.next}
            </Button>
          )}
        </ActionBar>
      ),
    ],
  ]),
  ...shown("SideNav", [
    [STATES.open, () => nav(false)],
    [STATES.folded, () => nav(true)],
  ]),
  ...shown(
    "NavGroup",
    [[STATES.rest, () => <NavGroup label={FRAME.groups[0]}>{navItems.slice(0, 2)}</NavGroup>]],
    ON_INK,
  ),
  ...shown(
    "NavItem",
    [
      ...touched(() => <NavItem to={here} icon={ACTION_ICONS.house} name={FRAME.items[0].name} current={false} />),
      [
        STATES.chosen,
        () => <NavItem current to={here} icon={ACTION_ICONS.house} name={FRAME.items[0].name} count={4} />,
      ],
    ],
    ON_INK,
  ),
  ...shown(
    "NavSubItems",
    [
      [
        STATES.rest,
        () => (
          <NavSubItems label={FRAME.groups[1]}>
            <NavSubItem to={here} name={FRAME.people[0]} current={false} />
          </NavSubItems>
        ),
      ],
    ],
    ON_INK,
  ),
  ...shown(
    "NavSubItem",
    [
      [STATES.rest, () => <NavSubItem to={here} name={FRAME.people[0]} current={false} />],
      [STATES.chosen, () => <NavSubItem current to={here} name={FRAME.people[0]} />],
    ],
    ON_INK,
  ),
  ...shown(
    "NavButton",
    touched(() => <NavButton icon={ACTION_ICONS.panelLeft} name={FRAME.fold} onClick={nothing} />),
    ON_INK,
  ),
  ...shown(
    "NavAccount",
    [
      [
        STATES.rest,
        () => (
          <NavAccount label={FRAME.account} initials="KB" name={PEOPLE.karan} detail={FRAME.signedIn}>
            {(close) => <PopoverItem onClick={close}>{FRAME.signOut}</PopoverItem>}
          </NavAccount>
        ),
      ],
    ],
    ON_INK,
  ),
  ...shown("SettingsLayout", [
    [
      STATES.rest,
      () => (
        <SettingsLayout menu={settingsMenu}>
          <Panel titleId="library-settings" title={FRAME.settingsGroups[0].items[0]}>
            <p>{FRAME.hairLine}</p>
          </Panel>
        </SettingsLayout>
      ),
    ],
  ]),
  ...shown("SubNav", [[STATES.chosen, () => settingsMenu]]),
  ...shown("ChangeBar", [[STATES.rest, () => changes]]),
  ...shown("Disclosure", [
    ...touched(() => <Disclosure summary={FRAME.hair}>{FRAME.hairLine}</Disclosure>),
    [
      STATES.open,
      () => (
        <Disclosure open summary={FRAME.hair}>
          {FRAME.hairLine}
        </Disclosure>
      ),
    ],
    [
      "Ruled",
      () => (
        <Disclosure look="ruled" summary={FRAME.older}>
          {FRAME.olderLine}
        </Disclosure>
      ),
    ],
  ]),
  ...shown("DisclosureSign", [[STATES.rest, () => <DisclosureSign />]]),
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
    touched(() => <Tile>{DAYS.service}</Tile>),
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
  ...shown("Stack", [
    [STATES.rest, () => <Stack gap="12">{texts}</Stack>],
    [
      "In Hindi",
      () => (
        <Stack gap="12">
          <p lang="hi" className={typeLook("body", styles.head)}>
            {FRAME.hindi}
          </p>
        </Stack>
      ),
    ],
  ]),
  ...shown("Columns", [[STATES.rest, () => <Columns>{twoTiles}</Columns>]]),
  ...shown(
    "Split",
    (["side", "wide", "even"] as const).map((look) => [`Look: ${look}`, () => <Split look={look}>{twoTiles}</Split>]),
  ),
  ...shown("Mark", [[STATES.rest, () => <Mark className={styles.mark} />]], EVERY_GROUND),
  ...shown("Wordmark", [[STATES.rest, () => <Wordmark className={styles.mark} />]], EVERY_GROUND),
  ...shown("Lockup", [[STATES.rest, () => <Lockup label={FRAME.brand} />]], EVERY_GROUND),
];
