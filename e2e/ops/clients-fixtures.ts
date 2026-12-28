// What the console's client page tests share (clients*.e2e.ts): the calls the page makes for one client, the page
// opened with the API answering them, and the parts of the page each test reads.

import type { Locator, Page } from "@playwright/test";
import * as opsCopy from "../../apps/ops/src/content.ts";
import {
  answer,
  CLIENT,
  CONSENTS,
  inkPhoto,
  jpeg,
  json,
  NO_HAIR_PROFILE,
  PHOTOS,
  PIECES,
  RECORD,
  type Answers,
  type Call,
  type OpsReply,
} from "./fixtures.ts";

export const RECORD_PATH = `/api/clients/${CLIENT.id}` as const;

export const READ_RECORD = `GET ${RECORD_PATH}` as const satisfies Call;

export const READ_TIMELINE = `GET ${RECORD_PATH}/timeline` as const satisfies Call;

export const READ_TRANSCRIPT = `GET ${RECORD_PATH}/calls/{call_id}/transcript` as const satisfies Call;

export const READ_PIECES = `GET ${RECORD_PATH}/pieces` as const satisfies Call;

export const READ_PHOTOS = `GET ${RECORD_PATH}/photos` as const satisfies Call;

export const VIEW_PHOTOS = `POST ${RECORD_PATH}/photos/view` as const satisfies Call;

export const READ_CONSENTS = `GET ${RECORD_PATH}/consents` as const satisfies Call;

export const READ_HAIR_PROFILE = `GET ${RECORD_PATH}/hair-profile` as const satisfies Call;

export const READ_STOCK_MATCH = `GET ${RECORD_PATH}/stock-match` as const satisfies Call;

/** A client with no hair profile yet, so nothing to match to stock. */
export const NO_STOCK_MATCH = {
  kind: "no_profile" as const,
  missing: [],
  code: null,
  name: null,
  city: null,
  held: [],
  in_transit: 0,
} satisfies OpsReply<"/api/clients/{id}/stock-match">;

export const READ_CUSTOM_ORDERS = `GET ${RECORD_PATH}/custom-orders` as const satisfies Call;

/** A client with no custom orders, and one supplier to raise one with. */
export const NO_CUSTOM_ORDERS = {
  orders: [],
  suppliers: [{ id: "sup-1", name: "Lumina Hair Co", currency: "USD" }],
  profile_ready: true,
  first_fit_paid_at: null,
} satisfies OpsReply<"/api/clients/{id}/custom-orders">;

export const FIND = "POST /api/clients/find" as const satisfies Call;

export const NAME = { name: CLIENT.name, exact: true };

/** The client as a search lists them, with where they stand and their next visit. */
export const FOUND = {
  ...CLIENT,
  stage: "active" as const,
  not_a_client: false,
  in_clients: true,
  next_visit: "2027-09-25T05:00:00.000Z",
  under_way: false,
  second_number: null,
  city: "Gurgaon",
  same_address: false,
};

/** The list of every client, empty: the API's own holds whoever other tests made, some by the name a test looks for. */
export const NOBODY_LISTED = {
  clients: [],
  counts: { all: 0, booked: 0, nothing_booked: 0, needs: 0 },
  next_cursor: null,
  cities: [],
  packages: [],
  care_people: [],
  links: [],
} satisfies OpsReply<"/api/clients">;

/** The opening the API logs, at India's 10:42 by its own clock, and one before it. */
export const VIEW = {
  logged_at: "2027-09-22T05:12:00.000Z",
  before: [{ by: "ops@maneman.in", at: "2027-09-19T04:40:00.000Z" }],
} satisfies OpsReply<"/api/clients/{id}/photos/view", "post">;

/** The client's routes, with every photograph a block of ink; `over` replaces any of them. */
export async function clientRoutes(page: Page, over: Answers = {}): Promise<void> {
  await answer(page, {
    [READ_RECORD]: json(RECORD),
    [READ_TIMELINE]: json({ lines: [] }),
    [READ_PIECES]: json(PIECES),
    [READ_PHOTOS]: json(PHOTOS),
    [VIEW_PHOTOS]: json(VIEW),
    [READ_CONSENTS]: json(CONSENTS),
    [READ_HAIR_PROFILE]: json(NO_HAIR_PROFILE),
    [READ_STOCK_MATCH]: json(NO_STOCK_MATCH),
    [READ_CUSTOM_ORDERS]: json(NO_CUSTOM_ORDERS),
    "GET /api/clients/{id}/notes": json({ notes: [] }),
    "GET /api/clients/{id}/alerts": json({ alerts: [] }),
    "GET /api/clients/{id}/usage": json({ measured: true, cohorts: [], actions: [], person_url: null }),
    "GET /api/conversations": json({ conversations: [], next_cursor: null, counts: { open: 0, mine: 0, waiting: 0 } }),
    "GET /api/clients/{id}/photos/{photo_id}": jpeg(await inkPhoto()),
    ...over,
  });
}

export async function openClient(page: Page, path: string, over: Answers = {}): Promise<void> {
  await clientRoutes(page, over);
  await page.goto(path);
}

/** A tab's name, by what its address calls it. */
export const tabName = (tab: (typeof opsCopy.clients.tabs)[number]["tab"]): string =>
  opsCopy.clients.tabs.find((each) => each.tab === tab)?.label ?? "";

/** One of the client's tabs, apart from the navigation's section of the same name: its name, and how many it holds. */
export const clientTab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: CLIENT.name })
    .getByRole("link")
    .filter({ hasText: new RegExp(`^${name}( ?\\d+)?$`) });

/** Who invited the client, in the head. */
export const invitedBy = (page: Page) =>
  page
    .getByRole("term")
    .filter({ hasText: /^Invited by$/ })
    .locator("+ dd");

/** A row of the Visits tab's one table, by the day it names. */
export const visitRow = (page: Page, day: string) =>
  page
    .getByRole("region", { name: tabName("visits"), exact: true })
    .getByRole("row")
    .filter({ hasText: day });

/** A figure at the right of the client's page, by its name. */
export const glanceFigure = (page: Page, label: string) =>
  page
    .getByRole("region", { name: opsCopy.clients.glance.title })
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("+ dd");

/** What waits on Tasks for the client, under the head. */
export const openTasks = (page: Page) => page.getByRole("list", { name: opsCopy.clients.openTasks.title });

/** How far what stands at a fact row's end is from the middle of the row's name and value, in px. */
export const offItsWords = (at: Locator) =>
  at.evaluate((end) => {
    const [name, value] = [...(end.closest("[data-roomed]")?.children ?? [])].map((part) =>
      part.getBoundingClientRect(),
    );
    if (name === undefined || value === undefined) throw new Error("it stands in no row");
    const own = end.getBoundingClientRect();
    return Math.abs((own.top + own.bottom) / 2 - (name.top + value.bottom) / 2);
  });
