import { keptWhole } from "@maneman/web-kit/kept-whole";
// The console's frame: its navigation by department, its header and the person signed in.

/** Stock's views, as its page's tabs and the header name them. */
export const STOCK_VIEW_NAMES = {
  "to-send": "To send",
  "on-hand": "On hand",
  expiring: "Expiring",
  movements: "Movements",
  labels: "Labels",
  places: "Places",
} as const;

/** A supplier's page, its tabs' names (../route.ts SUPPLIER_TABS). */
export const supplierTabNames = { items: "Items", orders: "Orders", claims: "Claims" } as const;

/** The five departments, as the navigation heads its sections and the Staff page names a grant. */
export const DEPARTMENT_NAMES = {
  operations: "Operations",
  customer_care: "Customer Care",
  finance: "Finance",
  growth: "Growth",
  admin: "Admin",
} as const;

export const shell = {
  /** The priority messages waiting on us, over every page (docs/decisions/0388-every-message-in-the-chat.md). */
  messages: {
    /** "Priority message waiting since 11:02 am"; "3 priority messages waiting, the first since 24 Nov, 10:02 pm" */
    title: (count: number, since: string) =>
      keptWhole(
        count === 1
          ? `Priority message waiting since ${since}`
          : `${String(count)} priority messages waiting, the first since ${since}`,
      ),
    /** "Nikhil Rao · asked for a person", or the number where we don't know it */
    line: (who: string, why: string) => keptWhole(`${who} · ${why}`),
    why: {
      asked_for_person: "asked for a person",
      problem: "reported a problem",
      visit_today: "visit today",
      visit_tomorrow: "visit tomorrow",
    },
    openChat: "Open chat",
    /** This device's alerts for every message waiting on us. */
    alerts: {
      off: "Alerts are off on this device.",
      turnOn: "Turn on alerts",
      on: "Alerts are on here.",
      blocked: "This browser blocks the console’s alerts. Allow them in its settings.",
      failed: "Alerts couldn’t be turned on. Try again.",
    },
  },

  /** A technician's SOS, on every screen until someone marks it handled (docs/decisions/0248-safety.md). */
  sos: {
    /** "SOS from Imran Qureshi, 9:41 am" */
    title: (technician: string, time: string) => keptWhole(`SOS from ${technician}, ${time}`),
    /** "Rohit Malhotra's visit, 11:30 am"; "Visit at 11:30 am" for a client since erased */
    visit: (client: string | null, time: string) =>
      keptWhole(client === null ? `Visit at ${time}` : `${client}’s visit, ${time}`),
    noVisit: "Not on a visit",
    /** "Where they were at 9:41 am": the last position heard, which may not be where they are now. */
    map: (time: string) => keptWhole(`Where they were at ${time}`),
    noMap: "No location from their phone",
    safe: (time: string) => keptWhole(`Said they’re safe, ${time}`),
    call: "Call them now.",
    handled: "Mark handled",
  },
  /** Whatever the console did by itself, or a token for the console did: never its ID or its label. */
  serviceToken: "System",
  /** The sidebar's own title: the console's name. */
  title: "Mane Man Ops",
  /** Set beside the drawn wordmark, as the product it is. */
  product: "Ops",
  /** The header's way to the navigation, in a window too narrow to keep it beside the page. */
  menu: "Menu",
  closeMenu: "Close menu",
  departments: DEPARTMENT_NAMES,
  /** Each page's name, as its title and its tab say it. */
  sections: {
    today: "Today",
    tasks: "Tasks",
    dispatch: "Dispatch",
    clients: "Clients",
    leads: "Leads",
    // The chats page within Messages; the entry stays "Messages".
    messages: "Chats",
    "care-team": "Care team",
    technicians: "Technicians",
    stock: "Stock",
    tools: "Tools",
    counts: "Counts",
    purchasing: "Purchasing",
    "supply-plan": "Supply plan",
    quality: "Quality",
    usage: "Usage",
    items: "Items",
    "kit-templates": "Kit templates",
    suppliers: "Suppliers",
    grievances: "Concerns",
    "number-changes": "Number changes",
    "deletion-requests": "Deletion requests",
    ledger: "Payments",
    payments: "Charges",
    "technician-pay": "Technician pay",
    "partner-commission": "Partner commission",
    marketing: "Marketing",
    funnel: "Funnel",
    referrals: "Referrals",
    waitlist: "Waitlist",
    spend: "Spend",
    "campaign-links": "Campaign links",
    cohorts: "Cohorts",
    "care-numbers": "Care numbers",
    activity: "Activity",
    driving: "Driving",
  },
  /** The navigation's entries. */
  nav: {
    today: "Today",
    tasks: "Tasks",
    dispatch: "Dispatch",
    leads: "Leads",
    clients: "Clients",
    messages: "Messages",
    technicians: "Technicians",
    inventory: "Inventory",
    requests: "Requests",
    money: "Money",
    growth: "Growth",
    reports: "Reports",
  },
  /** The navigation's groups, in its order (../route.ts, NAV_GROUPS). */
  navGroups: {
    work: "Work",
    people: "People",
    business: "Running the business",
    admin: DEPARTMENT_NAMES.admin,
  },
  /** The phone's last tab, and the page it opens: the rest of the navigation, and the city. */
  more: "More",
  settings: "Settings",
  fold: "Collapse",
  unfold: "Expand",
  search: "Search",
  /** The key that takes the keyboard to the header's search, from anywhere but a box. */
  searchKey: "/",
  crumbs: "Breadcrumb",
  /** What the header's search finds (../frame/Search.tsx): clients, leads, technicians, then pages. */
  palette: {
    label: "Page, technician or client",
    none: "Nothing matches.",
    clients: "Clients",
    leads: "Leads",
    /** Over whoever Care marked not a client, who is in neither list. */
    neither: "Not a client",
    technicians: "Technicians",
    pages: "Pages",
    setting: (page: string) => keptWhole(`Settings · ${page}`),
  },
  /**
   * The city every page is narrowed to, chosen in the header, read out with the city it shows; on a phone, the chips
   * under Today's and Dispatch's titles, named alike.
   */
  city: {
    name: "City",
    label: (city: string) => keptWhole(`City: ${city}`),
  },
  /** A section's name in the navigation, read out with the count of tasks waiting in it. */
  waiting: (section: string, count: number, overdue: boolean) =>
    keptWhole(overdue ? `${section}, ${String(count)} waiting, some overdue` : `${section}, ${String(count)} waiting`),
  /** Messages' badge read out: the chats waiting on us, some of them a priority or past their reply time. */
  chatsWaiting: (section: string, count: number, urgent: boolean) =>
    keptWhole(urgent ? `${section}, ${String(count)} waiting, some urgent` : `${section}, ${String(count)} waiting`),
  /** Stock's badge read out: the places low on something. */
  lowPlaces: (section: string, count: number) =>
    keptWhole(`${section}, ${String(count)} ${count === 1 ? "place" : "places"} low`),
  /** The first thing the keyboard reaches, which jumps past the navigation. */
  skip: "Skip to content",
  /** A page opened by its address that the person's access does not reach. */
  closed: "You don’t have access to this page. Ask an admin for a role.",
  /** The browser tab's title: "Blackout days · Settings · Mane Man Ops". */
  documentTitle: (parts: readonly string[]) => [...parts, "Mane Man Ops"].join(" · "),
  /** The header's list of the tasks given to the person signed in, with how many are new to them. */
  mine: {
    button: "Mine",
    label: (unseen: number) => keptWhole(unseen === 0 ? "My tasks" : `My tasks, ${String(unseen)} new`),
    none: "Nothing is yours.",
    item: (kind: string, subject: string) => keptWhole(`${kind} · ${subject}`),
  },
  /** Who is signed in, the theme, and the way out: Access's own session, which is the only one the console has. */
  account: {
    /** The account's button on a phone, read out from the initials it shows: "OP, your account" (WCAG 2.5.3). */
    label: (initials: string) => keptWhole(`${initials}, your account`),
    /** The navigation's foot, read out with the name it shows. */
    named: (name: string) => keptWhole(`Account, ${name}`),
    /** More's last group, on a phone: the person signed in, the theme, the device's alerts, and the way out. */
    you: "You",
    signOut: "Sign out",
    theme: "Theme",
    themes: { system: "System", light: "Light", dark: "Dark" },
    /** Beneath the theme, for someone whose phones ring for the messages waiting on us. */
    alerts: { label: "Message alerts on this device", on: "On", off: "Off" },
  },
  /**
   * Cloudflare Access ends a session after the time the team sets,
   * and from then on every call is sent to its login page instead of reaching
   * us. Reloading the page is what takes ops there.
   */
  lapsed: "Your session has expired. Reload to sign in.",
  reload: "Reload",
  /** A person Access lets in whom the enforced Staff list does not name. */
  notListed: "You’re not on the Staff list. Ask an admin to add you.",
} as const;
