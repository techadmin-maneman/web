// The console's frame round whichever page is open (ADR 0226): the navigation on the ink, by kind of work, the person
// signed in at its foot; a bar across the top with where the page sits, the search and the city; and the page's head,
// its title, figures, actions and tabs. On a phone a tab bar at the foot stands in for the navigation, and the page's
// head carries the search and the person signed in.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { Breadcrumbs, type Crumb } from "@maneman/ui/Breadcrumbs";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Badge } from "@maneman/ui/Badge";
import { IconButton } from "@maneman/ui/IconButton";
import { IconMark, Initials } from "@maneman/ui/Initials";
import { PageHeader, PageTitle } from "@maneman/ui/PageHeader";
import { Link, usePath, wasRedirected } from "@maneman/ui/router";
import { SkipLink } from "@maneman/ui/SkipLink";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { shell, STOCK_VIEW_NAMES } from "../content.ts";
import { useMayCall, whoami } from "../lib/access.ts";
import { markOf } from "../lib/called.ts";
import { useIsBelowWide, useIsPhone } from "../lib/media.ts";
import { useLapsed } from "../lib/session.ts";
import {
  mayFollow,
  mayOpen,
  MORE_PATH,
  NAV_NAMES,
  navOf,
  SECTION_NAMES,
  sectionOf,
  SETTINGS_GROUP_NAMES,
  SETTINGS_GROUPS_PATH,
  settingsPageOf,
  SETTINGS_PAGE_NAMES,
  STOCK_VIEWS,
  stockPath,
  type MayCall,
  type Page,
  type Route,
  type SettingsTab,
} from "../route.ts";
import { Account } from "./Account.tsx";
import { SosBanner } from "./SosBanner.tsx";
import { MessageBanner } from "./MessageBanner.tsx";
import { CityChips, CityPicker } from "./City.tsx";
import { Mine } from "./Mine.tsx";
import { Navigation, NAV_ID } from "./Navigation.tsx";
import { PhoneTabs } from "./PhoneTabs.tsx";
import { HeaderSearch, PhoneSearch } from "./Search.tsx";
import { PageHead, type RecordHead } from "./PageHead.tsx";
import { GroupTabs } from "./SectionGroups.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./shell.module.css";

/**
 * A link within the console: the shared one, which leaves a click asking for a new tab to the browser, in the shared
 * link's look unless the caller gives its own. One to a page the person may not open is its words alone, never a way
 * to "You don't have access".
 */
export function OpsLink(props: ComponentProps<typeof Link>) {
  const mayCall = useMayCall();
  if (!mayFollow(mayCall, props.to)) return <span className={props.className}>{props.children}</span>;
  return <Link {...props} className={props.className ?? textLinkLook()} />;
}

/** The same, drawn as a button: a link to nowhere, for the eye alone, where the person may not open its page. */
export function OpsButtonLink({ to, ...props }: ComponentProps<typeof ButtonLink> & { readonly to: string }) {
  const mayCall = useMayCall();
  return mayFollow(mayCall, to) ? <ButtonLink {...props} to={to} /> : <ButtonLink {...props} />;
}

/** Said once, over whichever screen is open, when Access stops letting the console's calls through. */
function Lapsed() {
  return (
    <div className={styles.lapsed} role="alert">
      <p className={typeLook("body", styles.lapsedLine)}>{shell.lapsed}</p>
      <Button
        icon={ACTION_ICONS.refreshCw}
        variant="primary"
        size="small"
        onClick={() => {
          window.location.reload();
        }}
      >
        {shell.reload}
      </Button>
    </div>
  );
}

/** Whether the person is one Access lets in whom the Staff list, once enforced, does not. */
export function useNotListed(): boolean {
  const [loaded] = useLoad(whoami);
  if (loaded.state !== "loaded") return false;
  const { enforced, listed } = loaded.value.staff;
  return enforced && !listed;
}

/** Said over every screen to a person Access lets in whom the Staff list, once enforced, does not. */
function NotListed() {
  if (!useNotListed()) return null;
  return (
    <div className={styles.lapsed} role="status">
      <p className={typeLook("body", styles.lapsedLine)}>{shell.notListed}</p>
    </div>
  );
}

/**
 * The navigation's place in a narrow window: off the page until Menu opens it, and away again as a page opens or
 * Escape is pressed. In a wide one it stands beside the page and the button is not drawn.
 */
function useMenu(): { open: boolean; toggle: () => void } {
  const path = usePath();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
  }, [path]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  return {
    open,
    toggle: () => {
      setOpen((now) => !now);
    },
  };
}

/**
 * Moves the focus to the heading when another page opens, so the keyboard starts at the new page and a screen reader
 * names it. The first page of a load leaves the focus where the browser put it, as does a redirect, which shows the
 * page already open under its own address, and a page that has put the focus somewhere of its own keeps it there. A page
 * read again in place, as `round` counts, is drawn anew too: the heading takes a focus that went with it, and never one
 * that is elsewhere in the frame, as in the search.
 */
function useFocusOnArrival(
  heading: RefObject<HTMLHeadingElement | null>,
  page: RefObject<HTMLElement | null>,
  round: number,
): void {
  const path = usePath();
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const arrived = shown.current !== null && shown.current !== path && !wasRedirected();
    shown.current = path;
    if (arrived && page.current?.contains(document.activeElement) !== true) heading.current?.focus();
  }, [heading, page, path]);
  useEffect(() => {
    if (round > 0) focusIfLost(heading.current);
  }, [heading, round]);
}

/**
 * An entry of several pages, in the trail: a way back to the first of them the person may open. Not above the page that
 * bears the entry's own name, as Messages does, which would say its name twice and lead to itself.
 */
function entryCrumb(route: Exclude<Route, { readonly page: "more" | "settings" }>, mayCall: MayCall): Crumb[] {
  const entry = navOf(route.page);
  if (entry.pages.length < 2 || entry.entry === route.page) return [];
  const first = (entry.pages as readonly Page[]).find((page) => mayOpen(mayCall, page)) ?? route.page;
  return [{ label: NAV_NAMES[entry.entry], to: sectionOf(first).path }];
}

/**
 * What stands above the page where it sits: its entry above a page of several, its section above a record, Settings'
 * group above its page. The page's own name follows, alone where nothing stands above it.
 */
function crumbsOf(route: Route, record: string | undefined, mayCall: MayCall): Crumb[] {
  if (route.page === "more") return [];
  if (route.page === "settings") {
    if (route.tab === null) return [];
    return [{ label: shell.settings }, { label: SETTINGS_GROUP_NAMES[settingsPageOf(route.tab).group] }];
  }
  const section = sectionOf(route.page);
  if (record !== undefined) return [{ label: SECTION_NAMES[route.page], to: section.path }];
  // A view of Stock's beyond To send stands under Stock, as the redesign's "Inventory / Stock / Expiring".
  if (route.page === "stock" && route.view !== STOCK_VIEWS[0]) {
    return [...entryCrumb(route, mayCall), { label: SECTION_NAMES.stock, to: stockPath(STOCK_VIEWS[0]) }];
  }
  return entryCrumb(route, mayCall);
}

/** The trail's last step: a view of Stock's beyond To send by its own name, else the page's title. */
const lastCrumbOf = (route: Route, title: string): string =>
  route.page === "stock" && route.view !== STOCK_VIEWS[0] ? STOCK_VIEW_NAMES[route.view] : title;

/** The page's title: a record's own name, Settings' page, or the page's. */
function pageTitleOf(route: Route, record: string | undefined): string {
  if (record !== undefined) return record;
  if (route.page === "more") return shell.more;
  if (route.page === "settings") return route.tab === null ? shell.settings : SETTINGS_PAGE_NAMES[route.tab];
  return SECTION_NAMES[route.page];
}

/**
 * The route the navigation marks and the trail starts from: a person's page stands under Leads while they are a lead,
 * and under Clients after. Which, the page says once it has read them; until then it stands where it was opened from,
 * so that a lead opened from Leads moves nothing.
 */
function useStandsUnder(route: Route, head: RecordHead | undefined): Route {
  const mayCall = useMayCall();
  const last = useRef(route.page);
  const isPerson = route.page === "clients" && route.clientId !== null;
  const under = head?.under ?? (last.current === "leads" ? "leads" : "clients");
  const standing: Route = isPerson && under === "leads" && mayOpen(mayCall, "leads") ? { page: "leads" } : route;
  useEffect(() => {
    last.current = standing.page;
  }, [standing.page]);
  return standing;
}

/** What the open page has told its head (./PageHead.tsx): its figures, the day above it, its heading or record. */
function useHeadTold() {
  const [sub, setSub] = useState<ReactNode>();
  const [over, setOver] = useState<string | undefined>();
  const [heading, setHeading] = useState<string | undefined>();
  const [record, setRecord] = useState<string | undefined>();
  const [recordHead, setRecordHead] = useState<RecordHead | undefined>();
  return { sub, over, heading, record, recordHead, told: { setSub, setOver, setHeading, setRecord, setRecordHead } };
}

/** A title's size on a small phone, so its longest word stands on one line; words in a name's place are small too. */
function smallTitleOf(record: string): "long" | "small" | "smaller" | undefined {
  const longest = Math.max(...record.split(/\s+/).map((word) => word.length));
  if (longest > 14) return "smaller";
  if (longest > 12 || markOf(record) === "") return "small";
  return longest > 9 ? "long" : undefined;
}

/** A record's initials before its name, its badges beside it and its facts beneath, where its page gives them. */
function recordParts(record: string | undefined, head: RecordHead | undefined) {
  if (record === undefined || head === undefined) return {};
  return {
    mark: head.icon === undefined ? <Initials name={markOf(record)} /> : <IconMark d={head.icon} />,
    smallTitle: smallTitleOf(record),
    beside: head.badges.map((badge) => (
      <Badge key={badge.words} tone={badge.tone}>
        {badge.words}
      </Badge>
    )),
    under: head.facts.map((fact) => <span key={fact}>{fact}</span>),
  };
}

/**
 * On a phone, before Settings' title, the way back the bar's trail is at a desk: from a page to Settings' groups, and
 * from them to More.
 */
function SettingsBack({ tab }: { readonly tab: SettingsTab | null }) {
  const [to, label] = tab === null ? [MORE_PATH, shell.more] : [SETTINGS_GROUPS_PATH, shell.settings];
  return <IconButton to={to} d={ACTION_ICONS.chevronLeft} label={label} className={styles.back} />;
}

/** The bar over every page: the menu on a narrow window, where the page sits, the search, the city and Mine. */
function Bar({ menu, crumbs }: { menu: ReturnType<typeof useMenu>; crumbs: ReturnType<typeof crumbsOf> }) {
  // Short of a laptop the search is its button, as on a phone, so where the page sits keeps its line. On a phone the
  // bar is hidden and the search is the phone row's, so none is drawn here: one "/" opens one sheet.
  const phone = useIsPhone();
  const narrow = useIsBelowWide();
  return (
    <header className={styles.bar}>
      <Button
        variant="secondary"
        size="control"
        className={styles.menu}
        icon={menu.open ? ACTION_ICONS.x : ACTION_ICONS.menu}
        aria-expanded={menu.open}
        aria-controls={NAV_ID}
        onClick={menu.toggle}
      >
        {menu.open ? shell.closeMenu : shell.menu}
      </Button>
      <div className={styles.crumbs}>
        <Breadcrumbs label={shell.crumbs} crumbs={crumbs} />
      </div>
      {!phone && (narrow ? <PhoneSearch /> : <HeaderSearch className={styles.search} />)}
      <CityPicker className={styles.city} />
      <Mine />
    </header>
  );
}

interface Props {
  readonly route: Route;
  /** The dispatch board fills the frame beneath its head to its edges, where every other page is padded. */
  readonly flush?: boolean;
  /** Why the page was just read again, said above it (lib/refresh.ts). */
  readonly note?: string | null;
  /** How many times it has been, since it opened. */
  readonly round?: number;
  readonly children: ReactNode;
}

export function Shell({ route, flush = false, note = null, round = 0, children }: Props) {
  const lapsed = useLapsed();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const main = useRef<HTMLElement>(null);
  const { sub, over, heading, record, recordHead, told } = useHeadTold();
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [aside, setAside] = useState<HTMLElement | null>(null);
  const menu = useMenu();
  const phone = useIsPhone();
  useFocusOnArrival(headingRef, main, round);
  const standing = useStandsUnder(route, recordHead);
  const crumbs = crumbsOf(standing, record, useMayCall());
  const title = pageTitleOf(standing, record);
  return (
    <div className={styles.console}>
      <SkipLink
        onSkip={() => {
          main.current?.focus();
        }}
      >
        {shell.skip}
      </SkipLink>
      <Navigation route={standing} open={menu.open} className={styles.nav} />
      <div className={styles.body}>
        <Bar menu={menu} crumbs={[...crumbs, { label: lastCrumbOf(route, title) }]} />
        {lapsed && <Lapsed />}
        <SosBanner />
        <MessageBanner />
        <NotListed />
        <main id="content" ref={main} tabIndex={-1} className={flush ? styles.flushPage : styles.page}>
          {/* Two columns only where a record sets its facts beside its head (PageAside); otherwise neither is drawn. */}
          <div className={styles.frame}>
            <div className={styles.lead}>
              <PageHeader
                className={flush ? styles.flushHead : styles.head}
                title={heading ?? title}
                titleRef={headingRef}
                meta={sub}
                over={over}
                mark={phone && route.page === "settings" ? <SettingsBack tab={route.tab} /> : undefined}
                smallTitle="long"
                {...recordParts(record, recordHead)}
                actions={<div className={styles.actions} ref={setActions} />}
                tabs={
                  route.page === "settings" || route.page === "more" || record !== undefined ? undefined : (
                    <GroupTabs route={route} />
                  )
                }
              />
              {phone && (
                <div className={styles.phoneTools}>
                  <PhoneSearch edged />
                  <Account />
                </div>
              )}
              {/* Dispatch lists the cities over its own visits; elsewhere the city is on More. */}
              {phone && route.page === "today" && <CityChips className={styles.chips} />}
              <div aria-live="polite" className={styles.live}>
                {note !== null && (
                  <InlineMessage tone="note" className={styles.note}>
                    {note}
                  </InlineMessage>
                )}
              </div>
              <PageHead value={{ ...told, actions, aside }}>
                <PageTitle value={title}>{children}</PageTitle>
              </PageHead>
            </div>
            <div className={styles.aside} ref={setAside} />
          </div>
        </main>
        {phone && <PhoneTabs route={route} className={styles.tabs} />}
      </div>
    </div>
  );
}
