// The console's pages, by path. Links change the path without a reload, and the Worker answers every path with the
// console, so a page can be opened directly. SECTIONS is the one list of the pages of work, NAV the navigation's
// entries over them, and SETTINGS_PAGES the one list of Settings' pages: the navigation draws them, routeOf reads
// them, and each page is titled from them.

import { clients, settingsGroupNames, settingsPageNames, shell, supplierTabNames, technicians } from "./content.ts";
import { RULE_GROUPS, OTHER_GROUP, type RuleGroupId } from "./settings/rule-groups.ts";
import type { OpsSettingName } from "@rules/policy/ops-settings.ts";
import { SETTING_AREAS } from "@rules/policy/areas.ts";

/** The router the apps share (packages/ui/router.tsx): the console's pages take it from here. */
export { followsHere, go, redirect, usePath } from "@maneman/ui/router";

interface SectionShape {
  readonly page: string;
  readonly path: string;
  /** The call its page opens with, as src/policy/console-routes.ts names it: shown to those whose calls to it go ahead. */
  readonly reads: string;
}

/** Every page of work, in the navigation's order, Today first. */
export const SECTIONS = [
  { page: "today", path: "/today", reads: "GET /api/tasks" },
  { page: "tasks", path: "/tasks", reads: "GET /api/tasks" },
  { page: "dispatch", path: "/dispatch", reads: "GET /api/dispatch" },
  { page: "messages", path: "/messages", reads: "GET /api/conversations" },
  { page: "care-team", path: "/care-team", reads: "GET /api/care-team" },
  { page: "leads", path: "/leads", reads: "POST /api/leads/find" },
  { page: "clients", path: "/clients", reads: "POST /api/clients/find" },
  { page: "technicians", path: "/technicians", reads: "GET /api/technicians" },
  { page: "stock", path: "/stock", reads: "GET /api/stock" },
  { page: "tools", path: "/tools", reads: "GET /api/tools" },
  { page: "counts", path: "/counts", reads: "GET /api/count-tasks" },
  { page: "purchasing", path: "/purchasing", reads: "GET /api/purchase-orders" },
  { page: "supply-plan", path: "/supply-plan", reads: "GET /api/supply-plan" },
  { page: "quality", path: "/quality", reads: "GET /api/quality/failures" },
  { page: "usage", path: "/usage", reads: "GET /api/stock/usage" },
  { page: "items", path: "/items", reads: "GET /api/consumables" },
  { page: "kit-templates", path: "/kit-templates", reads: "GET /api/kit-templates" },
  { page: "suppliers", path: "/suppliers", reads: "GET /api/suppliers" },
  { page: "grievances", path: "/grievances", reads: "GET /api/grievances" },
  { page: "number-changes", path: "/number-changes", reads: "GET /api/number-changes" },
  { page: "deletion-requests", path: "/deletion-requests", reads: "GET /api/deletion-requests" },
  { page: "ledger", path: "/ledger", reads: "GET /api/payments/ledger" },
  { page: "payments", path: "/payments", reads: "GET /api/no-shows" },
  { page: "technician-pay", path: "/technician-pay", reads: "GET /api/technician-pay" },
  { page: "partner-commission", path: "/partner-commission", reads: "GET /api/partner-statements" },
  { page: "referrals", path: "/referrals", reads: "GET /api/referrals/held" },
  { page: "waitlist", path: "/waitlist", reads: "GET /api/waitlist" },
  { page: "marketing", path: "/marketing", reads: "GET /api/growth/marketing" },
  { page: "funnel", path: "/funnel", reads: "GET /api/growth/acquisition" },
  { page: "spend", path: "/spend", reads: "GET /api/spend" },
  { page: "campaign-links", path: "/campaign-links", reads: "GET /api/campaign-links" },
  { page: "cohorts", path: "/cohorts", reads: "GET /api/cohorts" },
  { page: "care-numbers", path: "/care-numbers", reads: "GET /api/care-numbers" },
  { page: "activity", path: "/activity", reads: "GET /api/activity" },
  { page: "driving", path: "/driving", reads: "GET /api/reports/driving" },
] as const satisfies readonly SectionShape[];

export type Section = (typeof SECTIONS)[number];
export type Page = Section["page"];
export type SectionPath = Section["path"];

/**
 * The navigation's entries, each over the pages of one job: an entry of several opens on the first the person may
 * open, and heads each of its pages with the others as tabs.
 */
export const NAV = [
  { entry: "today", pages: ["today"] },
  { entry: "tasks", pages: ["tasks"] },
  { entry: "dispatch", pages: ["dispatch"] },
  { entry: "messages", pages: ["messages", "care-team"] },
  { entry: "leads", pages: ["leads"] },
  { entry: "clients", pages: ["clients"] },
  { entry: "technicians", pages: ["technicians"] },
  {
    entry: "inventory",
    pages: [
      "stock",
      "tools",
      "counts",
      "purchasing",
      "supply-plan",
      "quality",
      "usage",
      "items",
      "kit-templates",
      "suppliers",
    ],
  },
  { entry: "requests", pages: ["grievances", "number-changes", "deletion-requests"] },
  { entry: "money", pages: ["ledger", "payments", "technician-pay", "partner-commission"] },
  { entry: "growth", pages: ["marketing", "funnel", "referrals", "waitlist", "spend", "campaign-links", "cohorts"] },
  { entry: "reports", pages: ["care-numbers", "activity", "driving"] },
] as const satisfies readonly { entry: string; pages: readonly Page[] }[];

export type NavEntry = (typeof NAV)[number];
export type NavKey = NavEntry["entry"];

/**
 * The navigation's entries by kind of work, each group under its name (ADR 0225); Settings, at the foot of the last,
 * is drawn by the navigation itself. A phone's tab bar holds the first group's, and More the rest.
 */
export const NAV_GROUPS = [
  { group: "work", entries: ["today", "tasks", "dispatch", "messages"] },
  { group: "people", entries: ["leads", "clients", "technicians"] },
  { group: "business", entries: ["inventory", "requests", "money", "growth", "reports"] },
  { group: "admin", entries: [] },
] as const satisfies readonly { group: string; entries: readonly NavKey[] }[];

export type NavGroupKey = (typeof NAV_GROUPS)[number]["group"];

/** The entries a phone's tab bar holds, before More. */
export const TAB_ENTRIES: readonly NavKey[] = NAV_GROUPS[0].entries;

/** The navigation's entry a page is under. */
export function navOf(page: Page): NavEntry {
  const entry = NAV.find((each) => (each.pages as readonly Page[]).includes(page));
  if (entry === undefined) throw new Error(`no entry holds the page ${page}`);
  return entry;
}

/**
 * Settings' pages, by group, each with the call it opens with. A page of policies draws the rule groups it names
 * (./settings/rule-groups.ts); the rest are screens of their own.
 */
export const SETTINGS_PAGES = [
  { tab: "cities", group: "business", reads: "GET /api/cities" },
  { tab: "areas", group: "business", reads: "GET /api/service-area" },
  { tab: "targets", group: "business", reads: "GET /api/targets" },
  { tab: "window-times", group: "scheduling", reads: "GET /api/slot-times" },
  { tab: "closed-days", group: "scheduling", reads: "GET /api/blackouts" },
  { tab: "booking", group: "scheduling", reads: "GET /api/settings", rules: ["booking"] },
  { tab: "moves", group: "visits", reads: "GET /api/settings", rules: ["moves"] },
  { tab: "field", group: "visits", reads: "GET /api/settings", rules: ["field"] },
  { tab: "reminders", group: "visits", reads: "GET /api/settings", rules: ["reminders"] },
  { tab: "job-sheet", group: "visits", reads: "GET /api/job-sheet" },
  { tab: "packages", group: "prices", reads: "GET /api/packages" },
  { tab: "services", group: "prices", reads: "GET /api/services" },
  { tab: "discount-codes", group: "prices", reads: "GET /api/discount-codes" },
  { tab: "referrals", group: "growth", reads: "GET /api/settings", rules: ["referrals"] },
  { tab: "partners", group: "growth", reads: "GET /api/referral-channels" },
  { tab: "try-on", group: "growth", reads: "GET /api/settings", rules: ["tryon"] },
  { tab: "leads", group: "growth", reads: "GET /api/settings", rules: ["leads"] },
  { tab: "cohorts", group: "growth", reads: "GET /api/settings", rules: ["cohorts"] },
  { tab: "marketing", group: "growth", reads: "GET /api/settings", rules: ["marketing"] },
  { tab: "words", group: "growth", reads: "GET /api/words" },
  { tab: "care-team", group: "care", reads: "GET /api/care-team" },
  { tab: "care-hours", group: "care", reads: "GET /api/settings", rules: ["care"] },
  { tab: "remedies", group: "care", reads: "GET /api/remedies" },
  { tab: "quick-replies", group: "care", reads: "GET /api/quick-replies" },
  { tab: "flows", group: "care", reads: "GET /api/flows" },
  { tab: "kinds-of-call", group: "calls", reads: "GET /api/call-kinds" },
  { tab: "library", group: "calls", reads: "GET /api/library" },
  { tab: "stock", group: "inventory", reads: "GET /api/settings", rules: ["stock"] },
  { tab: "purchasing", group: "inventory", reads: "GET /api/settings", rules: ["purchasing"] },
  { tab: "supply-plan", group: "inventory", reads: "GET /api/settings", rules: ["supply_plan"] },
  { tab: "staff", group: "team", reads: "GET /api/staff" },
  { tab: "roles", group: "team", reads: "GET /api/roles" },
  { tab: "pay-grades", group: "team", reads: "GET /api/technician-pay" },
  { tab: "console", group: "system", reads: "GET /api/settings", rules: ["console", OTHER_GROUP] },
  { tab: "limits", group: "system", reads: "GET /api/settings", rules: ["limits"] },
  { tab: "reports", group: "system", reads: "GET /api/settings", rules: ["reports"] },
] as const satisfies readonly {
  tab: string;
  group: string;
  reads: string;
  rules?: readonly RuleGroupId[];
}[];

export type SettingsPage = (typeof SETTINGS_PAGES)[number];
export type SettingsTab = SettingsPage["tab"];
/** A page of policies, which draws its rule groups. */
type RulesTab = Extract<SettingsPage, { rules: unknown }>["tab"];
/** A page that is a screen of its own. */
export type ScreenTab = Exclude<SettingsTab, RulesTab>;
export type SettingsGroup = SettingsPage["group"];

/** Settings' groups, in their menu's order. */
export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  ...new Set(SETTINGS_PAGES.map((each) => each.group)),
] as SettingsGroup[];

export const settingsPageOf = (tab: SettingsTab): SettingsPage => {
  const page = SETTINGS_PAGES.find((each) => each.tab === tab);
  if (page === undefined) throw new Error(`Settings has no page ${tab}`);
  return page;
};

/** A section that is one page, with nothing beneath it. */
export type PlainPage = Exclude<Page, "clients" | "technicians" | "stock" | "suppliers">;

/**
 * The tabs of a person's page, in their order. It opens on the Timeline (docs/decisions/0422-one-profile-one-timeline.md).
 * Follow-up is a lead's alone (docs/decisions/0413-leads-for-growth.md).
 */
export const CLIENT_TABS = [
  "timeline",
  "follow-up",
  "visits",
  "pieces",
  "payments",
  "messages",
  "referrals",
  "consents",
  "photos",
  "history",
] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];
const OPENING_TAB: ClientTab = "timeline";

/** A technician's page, a tab at a time, in its order. It opens on their week. */
export const TECHNICIAN_TABS = ["week", "hours", "leave", "phones", "kit"] as const;
export type TechnicianTab = (typeof TECHNICIAN_TABS)[number];

/** A supplier's page, a tab at a time, in its order. It opens on its items. */
export const SUPPLIER_TABS = ["items", "orders", "claims"] as const;
export type SupplierTab = (typeof SUPPLIER_TABS)[number];

/** Stock's views, each a tab of Inventory's own beside its other pages: On hand at /stock, each other at its name. */
export const STOCK_VIEWS = ["on-hand", "expiring", "movements", "labels", "places"] as const;
export type StockView = (typeof STOCK_VIEWS)[number];

/**
 * A page, as its path names it. Three sections and Settings have pages beneath them:
 *
 *   /clients/:id/:tab       a client's page, a tab at a time
 *   /technicians/:id/:tab   a technician's page: their week, hours, leave, phones and kit
 *   /suppliers/:id/:tab     a supplier's page: its items, orders and claims
 *   /settings               on a phone, Settings' groups; at a desk, its first page
 *   /settings/:tab          one of Settings' pages
 *   /settings/flows/:id     a flow's page, its id a word of ours, "after", never a uuid
 *   /settings/kinds-of-call/:id  a kind of call's page, its id a word of ours, or "kind_" and a uuid
 *   /more                   on a phone, the navigation the tab bar has no room for
 *
 * Anything else, "/" included, is where the console opens: Today, or the first page the person may open.
 */
export type Route =
  | { readonly page: PlainPage }
  | { readonly page: "more" }
  | { readonly page: "settings"; readonly tab: SettingsTab | null; readonly flowId?: string; readonly kindId?: string }
  | { readonly page: "clients"; readonly clientId: string | null; readonly tab: ClientTab }
  | { readonly page: "technicians"; readonly technicianId: string | null; readonly tab: TechnicianTab }
  | { readonly page: "suppliers"; readonly supplierId: string | null; readonly tab: SupplierTab }
  | { readonly page: "stock"; readonly view: StockView };

const TODAY: Route = { page: "today" };
export const MORE_PATH = "/more";
/** Settings itself: its groups on a phone; a desk, whose navigation lists them, opens its first page in its place. */
export const SETTINGS_GROUPS_PATH = "/settings";
/** A path's tab, one of `tabs`, as a pattern's group; the tabs are words, so none needs escaping. */
const oneOf = (tabs: readonly string[]): string => `(${tabs.join("|")})`;
const ID = "([0-9a-f-]{36})";
const CLIENT_PATH = new RegExp(`^/clients(?:/${ID}(?:/${oneOf(CLIENT_TABS)})?)?$`);
const SETTINGS_TAB = oneOf(SETTINGS_PAGES.map((each) => each.tab));
const SETTINGS_PATH = new RegExp(
  `^/settings(?:/${SETTINGS_TAB}|/flows/([a-z][a-z0-9_-]{0,63})|/kinds-of-call/([a-z][a-z0-9_-]{0,63}))?$`,
);
const TECHNICIAN_PATH = new RegExp(`^/technicians(?:/${ID}(?:/${oneOf(TECHNICIAN_TABS)})?)?$`);
const SUPPLIER_PATH = new RegExp(`^/suppliers(?:/${ID}(?:/${oneOf(SUPPLIER_TABS)})?)?$`);
const STOCK_PATH = new RegExp(`^/stock(?:/${oneOf(STOCK_VIEWS.slice(1))})?$`);

/**
 * Pages that moved, so a link or bookmark to one still lands: what was set up in each department, now in Settings; the
 * waitlist, once a tab of Areas; and the no-shows, now under Charges.
 */
const MOVED: Readonly<Record<string, string>> = {
  "/prices": "/settings/services",
  "/settings/prices": "/settings/services",
  "/settings/hair-systems": "/settings/packages",
  "/discount-codes": "/settings/discount-codes",
  "/staff": "/settings/staff",
  "/cities": "/settings/cities",
  "/targets": "/settings/targets",
  "/words": "/settings/words",
  "/care-settings": "/settings/care-team",
  "/settings/blackouts": "/settings/closed-days",
  "/settings/area": "/settings/areas",
  "/service-area": "/settings/areas",
  "/areas/served": "/settings/areas",
  "/areas": "/waitlist",
  "/no-shows": "/payments",
  "/settings/consumables": "/items",
  "/settings/suppliers": "/suppliers",
};

/** Where a page that has moved is now; null for a path that has not moved. */
function movedTo(path: string): string | null {
  if (!Object.hasOwn(MOVED, path)) return null;
  return MOVED[path] ?? null;
}

/** The tab a client's path names; Visits without one. */
const clientTabOf = (named: string | undefined): ClientTab => CLIENT_TABS.find((tab) => tab === named) ?? OPENING_TAB;

const settingsTabOf = (named: string | undefined): SettingsTab | null =>
  SETTINGS_PAGES.find((each) => each.tab === named)?.tab ?? null;

const technicianTabOf = (named: string | undefined): TechnicianTab =>
  TECHNICIAN_TABS.find((tab) => tab === named) ?? TECHNICIAN_TABS[0];

const supplierTabOf = (named: string | undefined): SupplierTab =>
  SUPPLIER_TABS.find((tab) => tab === named) ?? SUPPLIER_TABS[0];

const stockViewOf = (named: string | undefined): StockView => STOCK_VIEWS.find((view) => view === named) ?? "on-hand";

const WITH_TABS: readonly Page[] = ["clients", "technicians", "stock", "suppliers"];
const isPlain = (page: Page): page is PlainPage => !WITH_TABS.includes(page);

/** The page a path names, or null for a path the console has no page at. */
function knownRoute(asked: string): Route | null {
  const path = movedTo(asked) ?? asked;
  const client = CLIENT_PATH.exec(path);
  if (client !== null) return { page: "clients", clientId: client[1] ?? null, tab: clientTabOf(client[2]) };
  const setting = SETTINGS_PATH.exec(path);
  if (setting?.[2] !== undefined) return { page: "settings", tab: "flows", flowId: setting[2] };
  if (setting?.[3] !== undefined) return { page: "settings", tab: "kinds-of-call", kindId: setting[3] };
  if (setting !== null) return { page: "settings", tab: settingsTabOf(setting[1]) };
  const technician = TECHNICIAN_PATH.exec(path);
  if (technician !== null) {
    return { page: "technicians", technicianId: technician[1] ?? null, tab: technicianTabOf(technician[2]) };
  }
  const supplier = SUPPLIER_PATH.exec(path);
  if (supplier !== null) return { page: "suppliers", supplierId: supplier[1] ?? null, tab: supplierTabOf(supplier[2]) };
  const stock = STOCK_PATH.exec(path);
  if (stock !== null) return { page: "stock", view: stockViewOf(stock[1]) };
  if (path === MORE_PATH) return { page: "more" };
  const section = SECTIONS.find((each) => each.path === path);
  if (section === undefined || !isPlain(section.page)) return null;
  return { page: section.page };
}

export const routeOf = (path: string): Route => knownRoute(path) ?? TODAY;

export const settingsPath = (tab: SettingsTab): string => `/settings/${tab}`;

/** A flow's page: its steps. */
export const flowPath = (flowId: string): string => `${settingsPath("flows")}/${flowId}`;

/** A kind of call's page: what it says, finds out and is told. */
export const kindPath = (kindId: string): string => `${settingsPath("kinds-of-call")}/${kindId}`;

/** Settings' page that holds a rule. */
export function rulePageOf(name: string): SettingsPage {
  const group = RULE_GROUPS.find((each) => (each.rules as readonly string[]).includes(name))?.id ?? OTHER_GROUP;
  const page = SETTINGS_PAGES.find((each) => "rules" in each && (each.rules as readonly string[]).includes(group));
  return page ?? settingsPageOf("console");
}

/** Settings' page that holds a rule, and the rule on it, which the page scrolls to once it has loaded. */
export const rulePath = (name: OpsSettingName): string => `${settingsPath(rulePageOf(name).tab)}#${name}`;

/** A client's page on the tab named, so a link lands on what it is about. */
export const clientPath = (clientId: string, tab: ClientTab): string => `/clients/${clientId}/${tab}`;

/** The page of a person, lead or client, on the tab it opens on, for a link about them and nothing more. */
export const personPath = (personId: string): string => clientPath(personId, OPENING_TAB);

/** Stock, on On hand or the view named. */
export const stockPath = (view: StockView): string => (view === "on-hand" ? "/stock" : `/stock/${view}`);

/** A technician's page, on its opening tab or the one named. */
export const technicianPath = (technicianId: string, tab: TechnicianTab = TECHNICIAN_TABS[0]): string =>
  tab === TECHNICIAN_TABS[0] ? `/technicians/${technicianId}` : `/technicians/${technicianId}/${tab}`;

/**
 * What a link to the dispatch board asks it to open on: the week from a day, a city, a search narrowing its rows,
 * and a visit whose drawer opens. Null, or an empty search, for this week, every city, every row and no drawer.
 */
interface DispatchAsked {
  readonly from: string | null;
  readonly city: string | null;
  readonly find: string;
  readonly visit: string | null;
  /** The day along the hours, or the week of cards; null where the address names neither. */
  readonly view: "day" | "week" | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The dispatch board opened as asked; whatever is left out is the board's own first view of it. */
export function dispatchPath(asked: Partial<DispatchAsked>): string {
  const query = new URLSearchParams();
  const parts = [
    ["from", asked.from],
    ["city", asked.city],
    ["find", asked.find],
    ["visit", asked.visit],
  ] as const;
  for (const [name, value] of parts) {
    if (value !== undefined && value !== null && value !== "") query.set(name, value);
  }
  const search = query.toString();
  return search === "" ? "/dispatch" : `/dispatch?${search}`;
}

/**
 * Activity narrowed as asked, by the API's own names for each filter: "/activity" for the whole log,
 * "/activity?person=…" for one client's whole record.
 */
export function activityPath(asked: Readonly<Record<string, string | undefined>>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(asked)) {
    if (value !== undefined && value !== "") query.set(name, value);
  }
  const search = query.toString();
  return search === "" ? "/activity" : `/activity?${search}`;
}

/** The query's value, where it is there and has the form asked for. */
function valueOf(query: URLSearchParams, name: string, form: RegExp): string | null {
  const value = query.get(name);
  return value !== null && form.test(value) ? value : null;
}

/** What the address's query asks the dispatch board for: "?from=2026-10-12&city=Gurgaon&find=Imran&visit=…". */
export function dispatchAsked(search: string): DispatchAsked {
  const query = new URLSearchParams(search);
  const city = query.get("city")?.trim() ?? "";
  return {
    from: valueOf(query, "from", ISO_DATE),
    city: city === "" ? null : city,
    find: query.get("find") ?? "",
    visit: valueOf(query, "visit", UUID),
    view: query.get("view") === "day" || query.get("view") === "week" ? (query.get("view") as "day" | "week") : null,
  };
}

/** The section a page belongs to. */
export function sectionOf(page: Page): Section {
  const section = SECTIONS.find((each) => each.page === page);
  if (section === undefined) throw new Error(`no section has the page ${page}`);
  return section;
}

/**
 * The calls that go ahead for the person signed in, as "GET /api/tasks" (GET /api/whoami's may_call); null until the
 * API has said, when every page is shown and the API still refuses what it must.
 */
export type MayCall = ReadonlySet<string> | null;

/** Whether the person may open a page of work: whether the call it opens with goes ahead for them. */
export const mayOpen = (mayCall: MayCall, page: Page): boolean =>
  mayCall === null || mayCall.has(sectionOf(page).reads);

/** In the calls whoami lets through, once the list is enforced: that roles decide, and each area reached at View. */
export const ROLES_DECIDE = "roles decide";
export const areaReached = (area: string): string => `reaches ${area}`;

/** The areas a page of rules reads: each of its rules' own (SETTING_AREAS). */
const rulesAreas = (page: SettingsPage): string[] =>
  "rules" in page
    ? RULE_GROUPS.filter((group) => (page.rules as readonly string[]).includes(group.id)).flatMap((group) =>
        group.rules.map((rule) => SETTING_AREAS[rule]),
      )
    : [];

/** Whether the person may open one of Settings' pages; under roles, a page of rules only where one of its areas is theirs. */
export function mayOpenSetting(mayCall: MayCall, tab: SettingsTab): boolean {
  if (mayCall === null) return true;
  const page = settingsPageOf(tab);
  if (!mayCall.has(page.reads)) return false;
  if (!mayCall.has(ROLES_DECIDE) || !("rules" in page)) return true;
  return rulesAreas(page).some((area) => mayCall.has(areaReached(area)));
}

/** The first of Settings' pages the person may open; null for one who may open none. */
export function firstSetting(mayCall: MayCall): SettingsTab | null {
  return SETTINGS_PAGES.find((each) => mayOpenSetting(mayCall, each.tab))?.tab ?? null;
}

/** Whether the person may open any of a route's pages. */
export function mayOpenRoute(mayCall: MayCall, route: Route): boolean {
  if (route.page === "more") return true;
  if (route.page === "settings") {
    return route.tab === null ? firstSetting(mayCall) !== null : mayOpenSetting(mayCall, route.tab);
  }
  return mayOpen(mayCall, route.page);
}

/** What is drawn at a path: the page it names; but at a desk, Settings' first the person may open for Settings itself. */
export function shownRoute(path: string, mayCall: MayCall, phone: boolean): Route {
  const route = routeOf(path);
  const groups = route.page === "settings" && route.tab === null;
  return groups && !phone ? { page: "settings", tab: firstSetting(mayCall) } : route;
}

/** Whether a link leads to a page the person may open, its query and anchor aside. */
export const mayFollow = (mayCall: MayCall, to: string): boolean =>
  mayOpenRoute(mayCall, routeOf(to.split(/[?#]/)[0] ?? to));

/** Where the console opens: the first page in the navigation the person may open, Today for most. */
export function landingPath(mayCall: MayCall): SectionPath | null {
  const first = SECTIONS.find((section) => mayOpen(mayCall, section.page));
  return first === undefined ? null : first.path;
}

/** The rule a hash names, "#no_show_wait_min", where it is one of the rules a page of Settings draws. */
function ruleOf(hash: string): OpsSettingName | null {
  const name = hash.replace(/^#/, "");
  return RULE_GROUPS.some((group) => (group.rules as readonly string[]).includes(name))
    ? (name as OpsSettingName)
    : null;
}

/**
 * The path to show in place of the one asked for: a moved page's new one; Settings' page holding a rule an old link
 * names; Settings' first page the person may open for Settings itself, which a phone stays on; or where the console
 * opens for a path it has no page at, once the API has said what the person may open. Null to leave the path as it is.
 */
export function redirectOf(path: string, mayCall: MayCall, hash = "", phone = false): string | null {
  const moved = movedTo(path);
  if (moved !== null) return moved;
  if (path === SETTINGS_GROUPS_PATH) {
    const rule = ruleOf(hash);
    if (rule !== null) return rulePath(rule);
    if (mayCall === null) return null;
    const first = firstSetting(mayCall);
    if (first === null) return landingPath(mayCall);
    return phone ? null : settingsPath(first);
  }
  if (knownRoute(path) !== null || mayCall === null) return null;
  return landingPath(mayCall);
}

/** A supplier's page on the tab named; its items without one. */
export const supplierPath = (supplierId: string, tab: SupplierTab = SUPPLIER_TABS[0]): string =>
  `/suppliers/${supplierId}/${tab}`;

/** Each page's name, from content.ts; typed here, so one left unnamed fails the build. */
export const SECTION_NAMES: Readonly<Record<Page, string>> = shell.sections;
export const NAV_NAMES: Readonly<Record<NavKey, string>> = shell.nav;
export const NAV_GROUP_NAMES: Readonly<Record<NavGroupKey, string>> = shell.navGroups;
export const SETTINGS_PAGE_NAMES: Readonly<Record<SettingsTab, string>> = settingsPageNames;
export const SETTINGS_GROUP_NAMES: Readonly<Record<SettingsGroup, string>> = settingsGroupNames;
export const TECHNICIAN_TAB_NAMES: Readonly<Record<TechnicianTab, string>> = technicians.tabs;
const SUPPLIER_TAB_NAMES: Readonly<Record<SupplierTab, string>> = supplierTabNames;

/**
 * The browser tab's title: the tab within the section, if it has one, then the
 * section. Never a client's name, which would then sit in the browser's history.
 */
export function titleOf(route: Route): string {
  if (route.page === "more") return shell.documentTitle([shell.more]);
  if (route.page === "settings") {
    return shell.documentTitle(
      route.tab === null ? [shell.settings] : [SETTINGS_PAGE_NAMES[route.tab], shell.settings],
    );
  }
  const section = SECTION_NAMES[route.page];
  if (route.page === "clients" && route.clientId !== null) {
    const tab = clients.tabs.find((each) => each.tab === route.tab);
    return shell.documentTitle(tab === undefined ? [section] : [tab.label, section]);
  }
  if (route.page === "technicians" && route.technicianId !== null) {
    return shell.documentTitle([TECHNICIAN_TAB_NAMES[route.tab], section]);
  }
  if (route.page === "suppliers" && route.supplierId !== null) {
    return shell.documentTitle([SUPPLIER_TAB_NAMES[route.tab], section]);
  }
  return shell.documentTitle([section]);
}

/**
 * What keys the page, so each one opens at its top and a new client or technician loads afresh. A page's tabs share
 * one key: moving between them must not read the record again.
 */
export function keyOf(route: Route): string {
  if (route.page === "clients") return `clients/${route.clientId ?? ""}`;
  if (route.page === "technicians") return `technicians/${route.technicianId ?? ""}`;
  if (route.page === "suppliers") return `suppliers/${route.supplierId ?? ""}`;
  if (route.page === "settings") return `settings/${route.tab ?? ""}/${route.flowId ?? route.kindId ?? ""}`;
  return route.page;
}
