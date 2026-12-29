// The library page's parts of a page: its heads, panels, tabs, menus and foot bar (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { GLYPHS } from "@maneman/brand/icons";
import { useEffect, useRef, type ReactNode } from "react";
import { ActionBar, HELPER } from "../ActionBar.tsx";
import { Breadcrumbs } from "../Breadcrumbs.tsx";
import { Button } from "../Button.tsx";
import { classes } from "../classes.ts";
import { BackButton, CancelButton } from "../CancelButton.tsx";
import { Disclosure, DisclosureSign } from "../Disclosure.tsx";
import { Icon } from "../Icon.tsx";
import { IconButton } from "../IconButton.tsx";
import { Initials } from "../Initials.tsx";
import { Split, Stack } from "../Layout.tsx";
import { Lockup, Mark, Wordmark } from "../Mark.tsx";
import { PageHeader } from "../PageHeader.tsx";
import { Panel } from "../Panel.tsx";
import { PopoverItem } from "../Popover.tsx";
import { NavAccount, NavButton, NavGroup, NavItem, NavSubItem, NavSubItems } from "../SideNav.tsx";
import { Link } from "../router.tsx";
import { ScreenHead } from "../ScreenHead.tsx";
import { TabBar, TabBarItem } from "../TabBar.tsx";
import { TAB, TabCount, TabList, TabPanel, Tabs } from "../Tabs.tsx";
import { typeLook, type TextStyle } from "../type.ts";
import { ICONS_OF, nav, navItems } from "./menu.tsx";
import { FRAME, LISTS } from "./page-words.ts";
import { paymentsTable, WithView } from "./tables.tsx";
import styles from "./library-page.module.css";
import {
  EVERY_GROUND,
  focused,
  Kept,
  named,
  nothing,
  over,
  pressed,
  reached,
  shown,
  Stage,
  touched,
  type Sample,
  underForm,
} from "./sample.tsx";
import { ACTS, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";

const here = "#library";
const TEXT: readonly TextStyle[] = ["display", "page", "section", "card", "body", "secondary", "caption", "figure"];

/** Links, the current one given; `counts` as a client's visits and what waits to be sent, and one on its way. */
const linkTabs = (current: string, names: readonly string[], counts: readonly (number | null)[] = []) => (
  <Tabs label={FRAME.tabs}>
    {names.map((name, at) => (
      <Link key={name} className={TAB} to={here} current={name === current}>
        {name}
        {counts[at] !== undefined && <TabCount count={counts[at]} waits={at === 1} />}
      </Link>
    ))}
  </Tabs>
);

const tabs = (
  <Kept<string> start={FRAME.tabNames[0]}>
    {(tab, keep) => (
      <>
        <TabList
          name="library-views"
          label={FRAME.tabs}
          tabs={FRAME.tabNames.map((name) => [name, name])}
          value={tab}
          onChange={keep}
        />
        <TabPanel name="library-views" tab={tab}>
          {tab}
        </TabPanel>
      </>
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

const texts = (
  <>
    {TEXT.map((style) => (
      <p key={style} className={typeLook(style, styles.head)}>
        {`${style}: ${FRAME.brand} 2,450`}
      </p>
    ))}
  </>
);

/** A phone's bar, its second tab the one open. */
const tabBar = (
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
);

/** The menu's own parts stand on its navy. */
const ON_INK = ["ink"] as const;

const twoPanels = (look: string) => (
  <>
    <Panel titleId={`library-split-${look}`} title={LISTS.payments}>
      <WithView>{paymentsTable}</WithView>
    </Panel>
    <Panel titleId={`library-split-${look}-hair`} title={FRAME.hair}>
      <p className={styles.roomed}>{FRAME.hairLine}</p>
    </Panel>
  </>
);

const bell = <IconButton d={GLYPHS.bell} label={ACTS.alerts} />;

/** In what scrolls, its title gone from sight. */
function ScrolledAway() {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (at.current !== null) at.current.scrollTop = at.current.scrollHeight;
  }, []);
  return (
    <div ref={at} className={classes(styles.scrolls, styles.screen)}>
      <ScreenHead size="page" title={LONG_NAME} back={nothing} end={bell} />
      <div className={styles.tall} />
    </div>
  );
}

const save = <Button variant="primary">{ACTS.save}</Button>;

const onScreen = (head: ReactNode) => () => <div className={styles.screen}>{head}</div>;

const headerFold = () => <Disclosure look="link" summary={FRAME.hair} />;

export const page: readonly Sample[] = [
  ...shown("ScreenHead", [
    ["A tab’s", onScreen(<ScreenHead size="tab" title={LISTS.payments} line={FRAME.hairLine} end={bell} />)],
    [
      "A page’s",
      onScreen(<ScreenHead size="page" title={LISTS.payments} line={FRAME.hairLine} back={nothing} end={bell} />),
    ],
    [STATES.long, onScreen(<ScreenHead size="page" title={LONG_NAME} back={nothing} end={bell} />)],
    ["Scrolled away", () => <ScrolledAway />],
  ]),
  ...shown("PageHeader", [
    [
      "Every part of it",
      () => (
        <PageHeader
          title={PEOPLE.rohan}
          under={FRAME.meta}
          actions={book}
          tabs={linkTabs(FRAME.tabNames[0], FRAME.tabNames)}
        />
      ),
    ],
    ["A title alone", () => <PageHeader title={LISTS.payments} />],
    ["With a mark", () => <PageHeader title={PEOPLE.rohan} mark={<Initials name={PEOPLE.rohan} />} />],
    [STATES.long, () => <PageHeader title={LONG_NAME} />],
  ]),
  ...shown("Breadcrumbs", [[STATES.rest, () => crumbs], over(() => crumbs), reached(() => crumbs)]),
  ...shown("Tabs", [
    over(() => linkTabs(FRAME.tabNames[0], FRAME.tabNames.slice(1))),
    pressed(() => linkTabs(FRAME.tabNames[0], FRAME.tabNames.slice(1))),
    reached(() => linkTabs(FRAME.tabNames[0], FRAME.tabNames.slice(1))),
    [STATES.long, () => linkTabs(PEOPLE.many[2], [LONG_NAME, ...PEOPLE.many])],
  ]),
  ...shown("TabCount", [
    [STATES.rest, () => linkTabs(FRAME.tabNames[0], FRAME.tabNames, [7, 128, 0])],
    [STATES.waiting, () => linkTabs(FRAME.tabNames[0], FRAME.tabNames, [null, null])],
  ]),
  ...shown("TabList", [[STATES.chosen, () => tabs]]),
  ...shown("TabPanel", [
    [
      STATES.chosen,
      () => (
        <TabPanel name="library-panel" tab={FRAME.tabNames[0]}>
          {FRAME.tabNames[0]}
        </TabPanel>
      ),
    ],
  ]),
  ...shown("TabBar", [[STATES.chosen, () => tabBar]]),
  ...shown("TabBarItem", [pressed(() => tabBar), reached(() => tabBar)]),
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
          <Button disabled variant="primary" size="action" aria-describedby={HELPER}>
            {ACTS.next}
          </Button>
        </ActionBar>
      ),
    ],
  ]),
  ...shown(
    "UnderForm",
    [
      ["Under a form", underForm(<ActionBar cancel={<CancelButton onClick={nothing} />}>{save}</ActionBar>)],
      ["Under a form, alone", underForm(<ActionBar>{save}</ActionBar>)],
      [
        "Under a form, all four",
        underForm(
          <ActionBar
            cancel={<BackButton onClick={nothing} />}
            danger={
              <Button words variant="secondary" tone="danger">
                {ACTS.remove}
              </Button>
            }
            second={
              <Button words variant="secondary">
                {ACTS.change}
              </Button>
            }
          >
            <Button variant="primary">{ACTS.yes}</Button>
          </ActionBar>,
        ),
      ],
    ],
    ["card"],
  ),
  ...shown("SideNav", [
    [STATES.open, () => nav(false)],
    [STATES.folded, () => nav(true)],
  ]),
  ...shown(
    "NavGroup",
    [[STATES.rest, () => <NavGroup label={FRAME.groups[0]}>{navItems(FRAME.items[1].name).slice(0, 2)}</NavGroup>]],
    ON_INK,
  ),
  ...shown(
    "NavItem",
    [
      ...touched(() => <NavItem to={here} icon={ACTION_ICONS.house} name={FRAME.items[0].name} current={false} />),
      [STATES.chosen, () => <NavItem current to={here} icon={ICONS_OF[1]} name={FRAME.items[1].name} count={4} />],
    ],
    ON_INK,
  ),
  ...shown(
    "NavSubItems",
    [
      [
        STATES.rest,
        () => (
          <NavSubItems label={FRAME.items[2].name}>
            {FRAME.people.map((name, at) => (
              <NavSubItem key={name} to={here} name={name} current={at === 1} />
            ))}
          </NavSubItems>
        ),
      ],
    ],
    ON_INK,
  ),
  ...shown(
    "NavSubItem",
    [
      ...touched(() => <NavSubItem to={here} name={FRAME.people[0]} current={false} />),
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
    focused(() => (
      <NavAccount label={`${FRAME.account}, ${PEOPLE.karan}`} initials="KB" name={PEOPLE.karan} detail={FRAME.signedIn}>
        {(close) => <PopoverItem onClick={close}>{FRAME.signOut}</PopoverItem>}
      </NavAccount>
    )),
    ON_INK,
  ),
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
    ...named(STATES.open, [
      over(() => (
        <Disclosure open summary={FRAME.hair}>
          {FRAME.hairLine}
        </Disclosure>
      )),
      pressed(() => (
        <Disclosure open summary={FRAME.hair}>
          {FRAME.hairLine}
        </Disclosure>
      )),
    ]),
    [
      "On the site",
      () => (
        <Disclosure look="site" summary={FRAME.hair}>
          {FRAME.hairLine}
        </Disclosure>
      ),
    ],
    ...named("On the site", [
      over(() => (
        <Disclosure look="site" summary={FRAME.hair}>
          {FRAME.hairLine}
        </Disclosure>
      )),
    ]),
    [
      "Ruled",
      () => (
        <Disclosure look="ruled" summary={FRAME.older}>
          {FRAME.olderLine}
        </Disclosure>
      ),
    ],
    ...named("In a header", [[STATES.rest, headerFold], over(headerFold), reached(headerFold)]),
    ...named(
      "An icon in a header",
      focused(() => <Disclosure look="icon" summary={<Icon d={GLYPHS.menu} size="lg" />} label={FRAME.unfold} />),
    ),
  ]),
  ...shown("DisclosureSign", [[STATES.rest, () => <DisclosureSign />]]),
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
  ...shown(
    "Split",
    (["side", "wide", "even"] as const).map((look) => [
      `Look: ${look}`,
      () => <Split look={look}>{twoPanels(look)}</Split>,
    ]),
  ),
  ...shown("Mark", [[STATES.rest, () => <Mark className={styles.mark} />]], EVERY_GROUND),
  ...shown("Wordmark", [[STATES.rest, () => <Wordmark className={styles.mark} />]], EVERY_GROUND),
  ...shown("Lockup", [[STATES.rest, () => <Lockup label={FRAME.brand} />]], EVERY_GROUND),
];
