// The console's list of clients (Clients): everyone in the caller's cities who has been fitted (./fitted.ts), the rest
// being in Leads (../leads/lead-list.ts), a page at a time, the soonest next visit first, then those with none, the newest of them first; narrowed to one of its views, to a city, and to how they found
// us, their package, their Care person, when their last visit was and when they joined; with each one's
// stage (./client-stage.ts), package and what they have paid, and, on the first page, how many each view holds.
// Finding one by name or number is src/routes/ops/clients.ts.

import { stageSql, type ClientStage, type StageDays } from "./client-stage.ts";
import { servedSql } from "./fitted.ts";
import { isHeldSql } from "./not-a-client.ts";
import { nextServiceSql, ownPatchesOf, wearsTheirOwnSql, type ListedOwnPatch } from "./own-patch-list.ts";
import { broughtWithinReachSql, clientCityOf, withinReach } from "./places.ts";
import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { addDays, indiaInstant } from "../../lib/india-time.ts";
import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";

/** How many clients a page lists. */
export const CLIENTS_PER_PAGE = 50;

/**
 * What the list may be narrowed to: those with a visit to come, those with none to come, and those a task waits on,
 * whose IDs the caller gives from the board (src/routes/ops/clients.ts).
 */
export const CLIENT_VIEWS = ["booked", "nothing_booked", "needs"] as const;
type ClientView = (typeof CLIENT_VIEWS)[number];

/** The visits of the client `alias` names that are not yet closed, as a subquery's FROM and WHERE. */
const UPCOMING_OF = (alias: string) => `FROM appointments a
  WHERE a.person_id = ${alias}.id AND a.deleted_at IS NULL AND a.window_start IS NOT NULL AND a.window_end IS NOT NULL
    AND ${statusIn("a.status", VISIT_LIVE)}`;

/** When the client's next visit not yet closed starts, and whether one has begun, as two columns. */
export const NEXT_VISIT_COLUMNS = (alias: string) => `(SELECT MIN(a.window_start) ${UPCOMING_OF(alias)}) AS next_visit,
  EXISTS (SELECT 1 ${UPCOMING_OF(alias)} AND a.status = 'in_progress') AS under_way`;

export interface ListedClient {
  readonly id: string;
  readonly name: string;
  readonly mobile: string;
  readonly stage: ClientStage;
  /** The city of their address, else where they last booked or asked to be told; null where none is known. */
  readonly city: string | null;
  /** When their next visit not yet closed starts; null for none. */
  readonly nextVisit: string | null;
  /** Whether a visit of theirs has begun and is not yet closed. */
  readonly underWay: boolean;
  /** The package they are on, by name: the one they booked a first fit or replacement of, or ops put them on. */
  readonly packageName: string | null;
  /** What they have paid, less what was refunded, in paise: their page's Paid to date. */
  readonly paid: number;
  /** Their own hair patch, where the list is narrowed to those who wear one; null otherwise. */
  readonly ownPatch: ListedOwnPatch | null;
}

/** How many of the caller's clients, in the city asked for, each view holds. */
type ClientCounts = { readonly all: number } & Readonly<Record<ClientView, number>>;

/** When their last visit was done, as the list may be narrowed: how many days ago, in India. */
export const LAST_VISITS = ["within_30", "within_90", "over_90"] as const;

/** What else the list is narrowed to, every one of them together; everything left out narrows nothing. */
interface ClientNarrowing {
  /** The channel that brought them; "direct" for one we do not know. */
  readonly source?: ChannelCode | undefined;
  /** A package by its code. */
  readonly package?: string | undefined;
  /** Their Care person, by e-mail. */
  readonly carePerson?: string | undefined;
  readonly lastVisit?: (typeof LAST_VISITS)[number] | undefined;
  /** India's days they were first on record, each included. */
  readonly joinedFrom?: string | undefined;
  readonly joinedTo?: string | undefined;
  /** A campaign link they came through at least once, by its ID: a visit to the site, or a chat, from it. */
  readonly link?: string | undefined;
  /** Only those who wear another brand's hair patch. */
  readonly ownPatch?: boolean | undefined;
}

interface ClientListing {
  readonly narrowed: ClientNarrowing;
  /** Everyone, left out. */
  readonly view?: ClientView | undefined;
  /** The clients a task waits on, which the view "needs" lists and the first page counts; none, left out. */
  readonly needs?: readonly string[] | undefined;
  readonly city?: string | undefined;
  /** From 0. */
  readonly page: number;
  /** The caller's cities as JSON, or null for everywhere (reachBinding). */
  readonly reach: string | null;
  readonly days: StageDays;
}

/** One of the narrowing's, read from the JSON `narrowed` binds; NULL for one left out. */
const asked = (narrowed: string, what: string): string => `json_extract(${narrowed}, '$.${what}')`;

const LAST_DONE = `(SELECT MAX(done.window_start) FROM appointments done WHERE done.person_id = client.id
  AND done.deleted_at IS NULL AND done.status = 'completed')`;

/** That the client is one the narrowing keeps, where `narrowed` binds narrowingOf's JSON. */
const IS_KEPT = (narrowed: string): string => `(${asked(narrowed, "source")} IS NULL OR ${asked(narrowed, "source")} =
      COALESCE((SELECT ${clientChannelSql("found")} FROM person_attribution found WHERE found.person_id = client.id), 'direct'))
    AND (${asked(narrowed, "package")} IS NULL OR client.package = ${asked(narrowed, "package")})
    AND (${asked(narrowed, "care")} IS NULL OR EXISTS (SELECT 1 FROM care_owners care
      WHERE care.person_id = client.id AND care.email = ${asked(narrowed, "care")}))
    AND (${asked(narrowed, "since")} IS NULL OR ${LAST_DONE} >= ${asked(narrowed, "since")})
    AND (${asked(narrowed, "before")} IS NULL OR ${LAST_DONE} < ${asked(narrowed, "before")})
    AND (${asked(narrowed, "joined")} IS NULL OR client.created_at >= ${asked(narrowed, "joined")})
    AND (${asked(narrowed, "until")} IS NULL OR client.created_at < ${asked(narrowed, "until")})
    AND (${asked(narrowed, "link")} IS NULL OR EXISTS (SELECT 1 FROM touches came INDEXED BY touches_by_person
      WHERE came.person_id = client.id AND came.link_id = ${asked(narrowed, "link")}))
    AND (${asked(narrowed, "own")} IS NULL OR ${wearsTheirOwnSql("client.id")})`;

/** The narrowing as IS_KEPT reads it, its days as instants. */
function narrowingOf(narrowed: ClientNarrowing, today: string): string {
  const starts = (day: string) => indiaInstant(day, "00:00").toISOString();
  const { lastVisit, joinedFrom, joinedTo } = narrowed;
  const month = starts(addDays(today, -30));
  const quarter = starts(addDays(today, -90));
  return JSON.stringify({
    ...{ source: narrowed.source, package: narrowed.package, care: narrowed.carePerson, link: narrowed.link },
    ...(lastVisit === "within_30" ? { since: month } : {}),
    ...(lastVisit === "within_90" ? { since: quarter, before: month } : {}),
    ...(lastVisit === "over_90" ? { before: quarter } : {}),
    ...(narrowed.ownPatch === true ? { own: 1 } : {}),
    ...(joinedFrom === undefined ? {} : { joined: starts(joinedFrom) }),
    ...(joinedTo === undefined ? {} : { until: starts(addDays(joinedTo, 1)) }),
  });
}

/**
 * That the person `alias` names is a client: held, and fitted or serviced by us, so in Clients. Anyone else held is a lead (leadSql,
 * ./leads.ts), so nobody is in both lists; nor in either, once marked not a client.
 */
export const clientSql = (alias: string): string => `(${isHeldSql(alias)} AND ${servedSql(`${alias}.id`)})`;

/** What the person whose ID `person` is has paid, less what was refunded, in paise, in SQL: Paid to date. */
export const paidToDateSql = (person: string): string =>
  `((SELECT COALESCE(SUM(paid_in.amount), 0) FROM payments paid_in
       WHERE paid_in.person_id = ${person} AND paid_in.status != 'failed')
      - (SELECT COALESCE(SUM(paid_back.amount), 0) FROM refunds paid_back
         JOIN payments paid_in ON paid_in.id = paid_back.payment_id
         WHERE paid_in.person_id = ${person} AND paid_back.status != 'failed'))`;

/** The soonest next visit first, or next service due where the list is narrowed to their own patches; then the newest. */
const IN_TURN = (row: string): string => {
  const next = `COALESCE(${row}.next_visit, ${row}.service_due)`;
  return `${next} IS NULL, ${next}, ${row}.created_at DESC, ${row}.id`;
};

/** A page of the list, with each one's package and what they have paid, worked out for that page alone. */
const LISTED = `
  SELECT page.*,
    (SELECT f.name FROM people p JOIN services f ON f.kind = 'first_fit' AND f.tier = p.package
     WHERE p.id = page.id) AS package_name,
    ${paidToDateSql("page.id")} AS paid
  FROM (SELECT * FROM (
    SELECT client.id, client.name, client.mobile_e164, client.created_at, ${stageSql("client", "?7", "?8")} AS stage,
      ${NEXT_VISIT_COLUMNS("client")},
      ${clientCityOf("client")} AS city,
      iif(${asked("?9", "own")} IS NULL, NULL, ${nextServiceSql("client.id", "client.package", "client.service_every_days")}) AS service_due
    FROM people client
    WHERE ${clientSql("client")} AND ${withinReach("client", "client", "?1")}
      AND (?6 IS NULL OR client.id IN (SELECT value FROM json_each(?6)))
      AND ${IS_KEPT("?9")}
  ) listed
  WHERE (?2 IS NULL OR listed.city = ?2)
    AND (?3 IS NULL OR ?3 = 'needs'
      OR (?3 = 'booked' AND listed.next_visit IS NOT NULL)
      OR (?3 = 'nothing_booked' AND listed.next_visit IS NULL))
  ORDER BY ${IN_TURN("listed")}
  LIMIT ?4 OFFSET ?5) page
  ORDER BY ${IN_TURN("page")}`;

/** How many each view holds, by the same reach, city and narrowing as the list. */
const COUNTED = `
  SELECT COUNT(*) AS everyone,
    COALESCE(SUM(counted.booked), 0) AS booked,
    COALESCE(SUM(counted.booked = 0), 0) AS nothing_booked,
    COALESCE(SUM(counted.waited), 0) AS needs
  FROM (
    SELECT EXISTS (SELECT 1 ${UPCOMING_OF("client")}) AS booked,
      client.id IN (SELECT value FROM json_each(?3)) AS waited,
      ${clientCityOf("client")} AS city
    FROM people client
    WHERE ${clientSql("client")} AND ${withinReach("client", "client", "?1")} AND ${IS_KEPT("?4")}
  ) counted
  WHERE ?2 IS NULL OR counted.city = ?2`;

interface Row {
  id: string;
  name: string;
  mobile_e164: string;
  stage: ClientStage;
  next_visit: string | null;
  under_way: number;
  city: string | null;
  package_name: string | null;
  paid: number;
}

/** How many of the caller's clients in the city each view holds. */
async function countClients(db: D1Database, listing: ClientListing): Promise<ClientCounts> {
  const row = await db
    .prepare(COUNTED)
    .bind(
      listing.reach,
      listing.city ?? null,
      JSON.stringify(listing.needs ?? []),
      narrowingOf(listing.narrowed, listing.days.today),
    )
    .first<{ everyone: number } & Omit<ClientCounts, "all">>();
  return {
    all: row?.everyone ?? 0,
    booked: row?.booked ?? 0,
    nothing_booked: row?.nothing_booked ?? 0,
    needs: row?.needs ?? 0,
  };
}

/** One page of the list, whether another follows it, and on the first page how many each view holds; else null. */
export async function listClients(
  db: D1Database,
  listing: ClientListing,
): Promise<{ readonly clients: ListedClient[]; readonly more: boolean; readonly counts: ClientCounts | null }> {
  const [{ results }, counts] = await Promise.all([
    db
      .prepare(LISTED)
      .bind(
        listing.reach,
        listing.city ?? null,
        listing.view ?? null,
        CLIENTS_PER_PAGE + 1,
        listing.page * CLIENTS_PER_PAGE,
        listing.view === "needs" ? JSON.stringify(listing.needs ?? []) : null,
        listing.days.grace,
        listing.days.today,
        narrowingOf(listing.narrowed, listing.days.today),
      )
      .all<Row>(),
    listing.page === 0 ? countClients(db, listing) : null,
  ]);
  const page = results.slice(0, CLIENTS_PER_PAGE);
  const patches = await ownPatchesOf(db, listing.narrowed.ownPatch === true ? page.map(({ id }) => id) : []);
  return {
    clients: page.map((row) => ({
      id: row.id,
      name: row.name,
      mobile: row.mobile_e164,
      stage: row.stage,
      city: row.city,
      nextVisit: row.next_visit,
      underWay: row.under_way === 1,
      packageName: row.package_name,
      paid: row.paid,
      ownPatch: patches.get(row.id) ?? null,
    })),
    more: results.length > CLIENTS_PER_PAGE,
    counts,
  };
}

interface NarrowingChoices {
  readonly packages: { readonly code: string; readonly name: string }[];
  readonly carePeople: string[];
  readonly links: { readonly id: string; readonly name: string }[];
}

/**
 * What the list may be narrowed to of what is ours to change: the packages clients have, whoever is a client's Care
 * person, and the campaign links clients came through, only those that brought one in the cities bound at `reach`
 * (reachBinding), so a link elsewhere is not named to staff who reach none it brought. A package or a link only leads
 * have would narrow the list to nobody.
 */
export async function narrowingChoices(db: D1Database, reach: string | null): Promise<NarrowingChoices> {
  const [packages, people, links] = await db.batch<Record<string, string>>([
    db.prepare(`SELECT DISTINCT s.tier AS code, s.name FROM services s WHERE s.kind = 'first_fit'
      AND EXISTS (SELECT 1 FROM people p WHERE p.package = s.tier AND ${clientSql("p")}) ORDER BY s.name`),
    db.prepare("SELECT DISTINCT email FROM care_owners ORDER BY email"),
    db
      .prepare(
        `SELECT l.id, l.name FROM campaign_links l
         WHERE ${broughtWithinReachSql("l.id", "?1", clientSql)} ORDER BY l.name`,
      )
      .bind(reach),
  ]);
  return {
    packages: (packages?.results ?? []).map(({ code = "", name = "" }) => ({ code, name })),
    carePeople: (people?.results ?? []).flatMap(({ email }) => (email === undefined ? [] : [email])),
    links: (links?.results ?? []).map(({ id = "", name = "" }) => ({ id, name })),
  };
}
