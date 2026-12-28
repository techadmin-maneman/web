// Settings: everything the console is set up with, a page each, by group (route.ts, SETTINGS_PAGES). The groups stand
// beneath Settings in the navigation, as tabs where it is not drawn, and on a phone as the list Settings opens on; then
// the open group's pages as tabs, beside a search across every page and rule. A page of policies draws its rule groups;
// every other page is its own screen, loaded the first time it opens.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { Link } from "@maneman/ui/router";
import { SearchInput } from "@maneman/ui/SearchInput";
import { SettingsLayout } from "@maneman/ui/SettingsLayout";
import { Tabs, TAB } from "@maneman/ui/Tabs";
import { Suspense, useEffect, useState, type ComponentType } from "react";
import type { OpsSetting } from "./api.ts";
import { settings as copy } from "./content/settings.ts";
import { useMayCall } from "./lib/access.ts";
import { useIsPhone } from "./lib/media.ts";
import {
  flowPath,
  mayOpenSetting,
  rulePageOf,
  rulePath,
  settingsPageOf,
  settingsPath,
  SETTINGS_GROUP_NAMES,
  SETTINGS_GROUPS,
  SETTINGS_PAGE_NAMES,
  SETTINGS_PAGES,
  type MayCall,
  type ScreenTab,
  type SettingsGroup,
  type SettingsPage,
  type SettingsTab,
} from "./route.ts";
import { Rules } from "./settings/Rules.tsx";
import { settingsApi } from "./settings/settings-api.ts";
import { PanelLoading } from "@maneman/ui/States";
import styles from "./settings-hub.module.css";

const FlowScreen = lazyScreen(() => import("./flows/FlowScreen.tsx").then((module) => module.FlowScreen));

const KindScreen = lazyScreen(() => import("./call-kinds/KindScreen.tsx").then((module) => module.KindScreen));

/** Each page that is a screen of its own, loaded the first time it opens. */
const SCREENS: Readonly<Record<ScreenTab, ComponentType>> = {
  cities: lazyScreen(() => import("./cities/CitiesScreen.tsx").then((module) => module.CitiesScreen)),
  areas: lazyScreen(() => import("./areas/Served.tsx").then((module) => module.Served)),
  targets: lazyScreen(() => import("./targets/TargetsScreen.tsx").then((module) => module.TargetsScreen)),
  "window-times": lazyScreen(() => import("./settings/WindowTimes.tsx").then((module) => module.WindowTimes)),
  "closed-days": lazyScreen(() => import("./settings/Blackouts.tsx").then((module) => module.Blackouts)),
  "job-sheet": lazyScreen(() => import("./settings/JobSheet.tsx").then((module) => module.JobSheet)),
  packages: lazyScreen(() => import("./packages/PackagesScreen.tsx").then((module) => module.PackagesScreen)),
  services: lazyScreen(() => import("./prices/Services.tsx").then((module) => module.Services)),
  "discount-codes": lazyScreen(() =>
    import("./discount-codes/DiscountCodesScreen.tsx").then((module) => module.DiscountCodesScreen),
  ),
  partners: lazyScreen(() => import("./referrals/Partners.tsx").then((module) => module.Partners)),
  words: lazyScreen(() => import("./words/WordsScreen.tsx").then((module) => module.WordsScreen)),
  "care-team": lazyScreen(() => import("./care/MessagesScreen.tsx").then((module) => module.CareTeamScreen)),
  remedies: lazyScreen(() => import("./care/MessagesScreen.tsx").then((module) => module.RemediesScreen)),
  "quick-replies": lazyScreen(() => import("./care/MessagesScreen.tsx").then((module) => module.QuickRepliesScreen)),
  flows: lazyScreen(() => import("./flows/FlowsScreen.tsx").then((module) => module.FlowsScreen)),
  "kinds-of-call": lazyScreen(() => import("./call-kinds/KindsScreen.tsx").then((module) => module.KindsScreen)),
  library: lazyScreen(() => import("./library/LibraryScreen.tsx").then((module) => module.LibraryScreen)),
  "call-rules": lazyScreen(() => import("./call-rules/CallRules.tsx").then((module) => module.CallRules)),
  staff: lazyScreen(() => import("./staff/StaffScreen.tsx").then((module) => module.StaffScreen)),
  roles: lazyScreen(() => import("./roles/Roles.tsx").then((module) => module.Roles)),
  "pay-grades": lazyScreen(() =>
    import("./technician-pay/TechnicianPayScreen.tsx").then((module) => module.PayGradesScreen),
  ),
};

/** Every rule, read once a search starts so a rule is found by its title and note; none before then. */
function useRules(wanted: boolean): readonly OpsSetting[] {
  const [rules, setRules] = useState<readonly OpsSetting[]>([]);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void settingsApi.settings().then(
      (answer) => {
        if (live && answer.ok) setRules(answer.body.settings);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  return rules;
}

const holds = (text: string, typed: string) => text.toLocaleLowerCase("en-IN").includes(typed);

/** A match a search finds: a page by its name, a rule by its title or note, or a flow's wait, with where it is. */
interface Match {
  readonly key: string;
  readonly name: string;
  readonly where: string;
  readonly to: string;
}

function matchesOf(pages: readonly SettingsPage[], rules: readonly OpsSetting[], typed: string): Match[] {
  return [
    ...pages
      .filter((page) => holds(SETTINGS_PAGE_NAMES[page.tab], typed))
      .map((page) => ({
        key: page.tab,
        name: SETTINGS_PAGE_NAMES[page.tab],
        where: copy.pageIn(SETTINGS_GROUP_NAMES[page.group]),
        to: settingsPath(page.tab),
      })),
    ...rules
      .filter((rule) => holds(rule.title, typed) || holds(rule.note, typed))
      .map((rule) => {
        const page = rulePageOf(rule.name);
        return {
          key: rule.name,
          name: rule.title,
          where: copy.ruleIn(SETTINGS_GROUP_NAMES[page.group], SETTINGS_PAGE_NAMES[page.tab]),
          to: rulePath(rule.name),
        };
      }),
    ...pages
      .filter((page) => page.tab === "flows")
      .flatMap((page) =>
        copy.inFlows
          .filter(({ name, also }) => holds(name, typed) || holds(also, typed))
          .map(({ name, flow, step }) => ({
            key: `${flow}#${step}`,
            name,
            where: copy.ruleIn(SETTINGS_GROUP_NAMES[page.group], SETTINGS_PAGE_NAMES[page.tab]),
            to: `${flowPath(flow)}#${step}`,
          })),
      ),
    ...pages
      .filter((page) => page.tab === "call-rules")
      .flatMap((page) =>
        Object.entries(copy.callRules)
          .filter(([, name]) => holds(name, typed))
          .map(([key, name]) => ({
            key,
            name,
            where: copy.ruleIn(SETTINGS_GROUP_NAMES[page.group], SETTINGS_PAGE_NAMES[page.tab]),
            to: settingsPath(page.tab),
          })),
      ),
  ];
}

/** What a search finds across every page the person may open, above the page, with the way to clear it. */
function Matches({ typed, onClear }: { typed: string; onClear: () => void }) {
  const mayCall = useMayCall();
  const pages = SETTINGS_PAGES.filter((page) => mayOpenSetting(mayCall, page.tab));
  const rules = useRules(pages.some((page) => "rules" in page));
  const found = matchesOf(
    pages,
    rules.filter((rule) => pages.some((page) => page.tab === rulePageOf(rule.name).tab)),
    typed,
  );
  return (
    <Panel
      titleId="settings-matches"
      title={copy.matches}
      actions={
        <Button icon={VERBS.close} variant="secondary" size="small" onClick={onClear}>
          {copy.clear}
        </Button>
      }
    >
      {found.length === 0 ? (
        <EmptyState look="panel" line={copy.noneFound} />
      ) : (
        <ListRows inPanel>
          {found.map((each) => (
            <ListRow key={each.key} title={each.name} meta={each.where} to={each.to} chevron />
          ))}
        </ListRows>
      )}
    </Panel>
  );
}

/** A group's pages the person may open, in order. */
const pagesOf = (mayCall: MayCall, group: SettingsGroup): readonly SettingsPage[] =>
  SETTINGS_PAGES.filter((page) => page.group === group && mayOpenSetting(mayCall, page.tab));

/** The open page's group's pages, a tab each. */
function PageTabs({ tab }: { tab: SettingsTab }) {
  const mayCall = useMayCall();
  const { group } = settingsPageOf(tab);
  return (
    <Tabs label={SETTINGS_GROUP_NAMES[group]}>
      {pagesOf(mayCall, group).map((page) => (
        <Link key={page.tab} className={TAB} to={settingsPath(page.tab)} current={page.tab === tab}>
          {SETTINGS_PAGE_NAMES[page.tab]}
        </Link>
      ))}
    </Tabs>
  );
}

/** A page's name as one of several on a line, never broken inside it. */
const wholeName = (name: string): string => name.replaceAll(" ", "\u00a0");

/**
 * What Settings opens on at a phone, as the mobile design draws it: its groups, a row each over the pages it holds,
 * opening on the first the person may open.
 */
function GroupList() {
  const mayCall = useMayCall();
  return (
    <ListRows label={copy.groups}>
      {SETTINGS_GROUPS.map((group) => {
        const pages = pagesOf(mayCall, group);
        const [first] = pages;
        return first === undefined ? null : (
          <ListRow
            key={group}
            title={SETTINGS_GROUP_NAMES[group]}
            meta={pages.map((page) => wholeName(SETTINGS_PAGE_NAMES[page.tab])).join(", ")}
            to={settingsPath(first.tab)}
            chevron
          />
        );
      })}
    </ListRows>
  );
}

/** Short of a desk, where the navigation is not drawn, Settings' groups, a tab each, opening each on its first page. */
function GroupTabs({ tab }: { tab: SettingsTab }) {
  const mayCall = useMayCall();
  const { group: open } = settingsPageOf(tab);
  return (
    <Tabs label={copy.groups} className={styles.groups}>
      {SETTINGS_GROUPS.map((group) => {
        const [first] = pagesOf(mayCall, group);
        return first === undefined ? null : (
          <Link key={group} className={TAB} to={settingsPath(first.tab)} current={group === open}>
            {SETTINGS_GROUP_NAMES[group]}
          </Link>
        );
      })}
    </Tabs>
  );
}

function Page({ tab }: { tab: SettingsTab }) {
  const page = settingsPageOf(tab);
  if ("rules" in page) return <Rules groups={page.rules} />;
  const Screen = SCREENS[page.tab];
  return <Screen />;
}

/** One of Settings' pages, or one flow's or kind of call's own, loaded from here so the console's first load names none. */
export function SettingsScreen(props: {
  readonly tab: SettingsTab | null;
  readonly flowId: string | undefined;
  readonly kindId: string | undefined;
  readonly isTries: boolean;
}) {
  const { tab, flowId, kindId, isTries } = props;
  if (kindId !== undefined) return <KindScreen key={kindId} kindId={kindId} isTries={isTries} />;
  return flowId === undefined ? <SettingsPages tab={tab} /> : <FlowScreen flowId={flowId} />;
}

/** Settings' page, or on a phone its groups where none is open. */
function SettingsPages({ tab }: { tab: SettingsTab | null }) {
  const [typed, setTyped] = useState("");
  const phone = useIsPhone();
  const query = typed.trim().toLocaleLowerCase("en-IN");
  return (
    <SettingsLayout>
      {tab !== null && !phone && <GroupTabs tab={tab} />}
      <div className={styles.bar}>
        {tab !== null && <PageTabs tab={tab} />}
        <SearchInput label={copy.find} value={typed} maxLength={80} onChange={setTyped} className={styles.find} />
      </div>
      {query !== "" && (
        <Matches
          typed={query}
          onClear={() => {
            setTyped("");
          }}
        />
      )}
      {tab === null ? (
        <GroupList />
      ) : (
        <Suspense fallback={<PanelLoading />}>
          <Page tab={tab} />
        </Suspense>
      )}
    </SettingsLayout>
  );
}
