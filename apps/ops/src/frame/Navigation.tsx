// The console's navigation (../route.ts, NAV and NAV_GROUPS): an entry for each job the person may open something in,
// with how many tasks wait in it, by kind of work under each kind's name, Settings in the last; the person signed in
// at its foot, and the way to fold it to its icons, kept in this browser. On a phone the tab bar stands in for it
// (./PhoneTabs.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import { Mark, Wordmark } from "@maneman/ui/Mark";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { FOLDS, NavButton, NavGroup, NavItem, NavSubItem, NavSubItems, SideNav } from "@maneman/ui/SideNav";
import { strong, typeLook } from "@maneman/ui/type";
import { useState } from "react";
import { shell } from "../content.ts";
import type { MessageAlerts } from "../api.ts";
import { useMayCall } from "../lib/access.ts";
import { useMessageAlerts } from "../lib/message-alerts.tsx";
import { useTaskBoard } from "../lib/waiting.ts";
import {
  firstSetting,
  mayOpen,
  mayOpenSetting,
  NAV_GROUP_NAMES,
  NAV_GROUPS,
  settingsPageOf,
  settingsPath,
  SETTINGS_GROUP_NAMES,
  SETTINGS_GROUPS,
  SETTINGS_PAGES,
  type NavKey,
  type Route,
  type SectionPath,
  type SettingsTab,
} from "../route.ts";
import { waitingIn, type Waiting } from "../tasks/decided.ts";
import { FootAccount } from "./Account.tsx";
import { navLines, type NavLine } from "./SectionGroups.tsx";
import styles from "./navigation.module.css";
import { apiNow } from "@maneman/web-kit/clock";

/** The navigation's id, which the narrow window's Menu button names. */
export const NAV_ID = "console-nav";

/** The navigation's icon for each entry, which the phone's tab bar and More draw too: Lucide's, as the actions are. */
export const NAV_ICONS: Readonly<Record<NavKey, string>> = {
  today: ACTION_ICONS.house,
  tasks: ACTION_ICONS.listChecks,
  dispatch: ACTION_ICONS.squareKanban,
  leads: ACTION_ICONS.userSearch,
  clients: ACTION_ICONS.user,
  messages: ACTION_ICONS.messageCircle,
  technicians: ACTION_ICONS.users,
  inventory: ACTION_ICONS.package,
  requests: ACTION_ICONS.inbox,
  calls: ACTION_ICONS.phone,
  money: ACTION_ICONS.indianRupee,
  growth: ACTION_ICONS.trendingUp,
  reports: ACTION_ICONS.chartColumn,
};

const NOTHING_WAITING: ReadonlyMap<SectionPath, Waiting> = new Map();
const FOLDED = "mm-ops-nav-folded";

function keptFolded(): boolean {
  try {
    return localStorage.getItem(FOLDED) === "true";
  } catch {
    return false;
  }
}

function keepFolded(folded: boolean): void {
  try {
    localStorage.setItem(FOLDED, String(folded));
  } catch {
    // Folded for this page alone.
  }
}

/** Whether the navigation is folded to its icons, and the way to fold it or open it out. */
function useFolded(): [boolean, () => void] {
  const [folded, setFolded] = useState(keptFolded);
  const toggle = () => {
    keepFolded(!folded);
    setFolded(!folded);
  };
  return [folded, toggle];
}

/** An entry's name read out with what waits in it: "Tasks, 8 waiting, some overdue". */
export function waitingLabel(name: string, waiting: Waiting): string {
  if (waiting.of === "chats") return shell.chatsWaiting(name, waiting.count, waiting.overdue);
  return shell.waiting(name, waiting.count, waiting.overdue);
}

/** The counts with Messages' own: every chat waiting on us, not the overdue ones alone, which are tasks. */
function withChats(waiting: ReadonlyMap<SectionPath, Waiting>, chats: MessageAlerts | null) {
  const counts = new Map(waiting);
  counts.delete("/messages");
  if (chats !== null && chats.waiting > 0)
    counts.set("/messages", { count: chats.waiting, overdue: chats.urgent, of: "chats" });
  return counts;
}

/** The entries, with what waits in each, as the person may open them; read again each minute a page is open. */
export function useNavLines(route: Route): NavLine[] {
  const mayCall = useMayCall();
  const board = useTaskBoard(mayCall !== null && mayOpen(mayCall, "tasks"));
  const chats = useMessageAlerts().inCity;
  const waiting = withChats(board === null ? NOTHING_WAITING : waitingIn(board, new Date(apiNow())), chats);
  const page = route.page === "settings" || route.page === "more" ? null : route.page;
  return navLines(mayCall, page, waiting);
}

/** Settings' groups beneath it while one of its pages is open, each opening on its first page the person may open. */
function SettingsGroups({ tab }: { readonly tab: SettingsTab | null }) {
  const mayCall = useMayCall();
  const open = tab === null ? null : settingsPageOf(tab).group;
  return (
    <NavSubItems label={shell.settings}>
      {SETTINGS_GROUPS.map((group) => {
        const first = SETTINGS_PAGES.find((page) => page.group === group && mayOpenSetting(mayCall, page.tab));
        return first === undefined ? null : (
          <NavSubItem
            key={group}
            to={settingsPath(first.tab)}
            name={SETTINGS_GROUP_NAMES[group]}
            current={group === open}
          />
        );
      })}
    </NavSubItems>
  );
}

function Entry({ line }: { readonly line: NavLine }) {
  return (
    <NavItem
      to={line.to}
      icon={NAV_ICONS[line.entry]}
      name={line.name}
      current={line.current}
      count={line.waiting?.count}
      urgent={line.waiting?.overdue === true}
      label={line.waiting === undefined ? undefined : waitingLabel(line.name, line.waiting)}
    >
      {line.current && line.pages.length > 0 && (
        <NavSubItems label={line.name}>
          {line.pages.map((each) => (
            <NavSubItem key={each.page} to={each.to} name={each.name} current={each.current} />
          ))}
        </NavSubItems>
      )}
    </NavItem>
  );
}

export function Navigation({ route, open, className }: { route: Route; open: boolean; className?: string }) {
  const mayCall = useMayCall();
  const [folded, fold] = useFolded();
  const lines = useNavLines(route);
  const setting = firstSetting(mayCall);
  return (
    <SideNav
      id={NAV_ID}
      className={className}
      label={shell.title}
      folded={folded}
      open={open}
      head={
        <>
          <Mark className={styles.mark} />
          {/* Read out as the console's name; the drawing and its product beside it are what is seen. */}
          <span className={classes(FOLDS, styles.brand)}>
            <Wordmark className={styles.wordmark} />
            <VisuallyHidden>{shell.title}</VisuallyHidden>
            <span className={typeLook("secondary", classes(strong, styles.product))} aria-hidden="true">
              {shell.product}
            </span>
          </span>
        </>
      }
      foot={
        <>
          <NavButton
            icon={ACTION_ICONS.panelLeft}
            name={folded ? shell.unfold : shell.fold}
            expanded={!folded}
            controls={NAV_ID}
            onClick={fold}
          />
          <FootAccount />
        </>
      }
    >
      {NAV_GROUPS.map(({ group, entries }) => {
        const shown = lines.filter((line) => (entries as readonly NavKey[]).includes(line.entry));
        const settings = group === "admin" && setting !== null;
        if (shown.length === 0 && !settings) return null;
        return (
          <NavGroup key={group} label={NAV_GROUP_NAMES[group]}>
            {shown.map((line) => (
              <Entry key={line.entry} line={line} />
            ))}
            {settings && (
              <NavItem
                to={settingsPath(setting)}
                icon={ACTION_ICONS.slidersHorizontal}
                name={shell.settings}
                current={route.page === "settings"}
              >
                {route.page === "settings" && <SettingsGroups tab={route.tab} />}
              </NavItem>
            )}
          </NavGroup>
        );
      })}
    </SideNav>
  );
}
