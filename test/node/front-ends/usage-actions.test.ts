// The named actions Care and Growth pick from in PostHog (src/config/usage-actions.ts): each event the site, the app and
// the API send has one, none names an event nobody sends, each plain name is its own and reads as words, and each
// page's action matches the addresses PostHog is told of that page alone (docs/posthog/DESIGN.md).

import { describe, expect, it } from "vitest";
import type { AppUsageEvent } from "../../../apps/app/src/lib/usage.ts";
import type { SiteUsageEvent } from "../../../site/src/lib/usage.ts";
import { USAGE_PROJECTS } from "../../../packages/web-kit/usage-ids.ts";
import {
  USAGE_ACTIONS,
  USAGE_PROJECT_SETTINGS,
  usageActionNameOf,
  usageActionSteps,
  type UsageAction,
} from "../../../src/config/usage-actions.ts";
import { SERVER_USAGE_EVENTS, type ServerUsageEvent } from "../../../src/config/usage-events.ts";

/** Every event each sends, by name: a new one fails to compile here until it is listed. */
const SITE: Readonly<Record<SiteUsageEvent["name"], true>> = {
  try_on_started: true,
  try_on_gate_shown: true,
  try_on_claimed: true,
  try_on_failed: true,
  generate_lead: true,
  waitlist_submitted: true,
  booking_confirmed: true,
  booking_step: true,
  whatsapp_click: true,
  call_click: true,
  hero_film_watched: true,
};

const APP: Readonly<Record<AppUsageEvent["name"], true>> = {
  visit_rescheduled: true,
  visit_cancelled: true,
  fit_quote_opened: true,
  fit_approved: true,
  payment_started: true,
  payment_made: true,
  payment_failed: true,
  invite_shared: true,
  issue_reported: true,
  alert_opened: true,
  before_after_opened: true,
  privacy_choice_changed: true,
};

const SERVER: Readonly<Record<ServerUsageEvent, true>> = Object.fromEntries(
  SERVER_USAGE_EVENTS.map((event) => [event, true]),
) as Record<ServerUsageEvent, true>;

const SENT: Readonly<Record<UsageAction["where"], readonly string[]>> = {
  site: Object.keys(SITE),
  app: Object.keys(APP),
  server: Object.keys(SERVER),
};

const eventsOf = (where: UsageAction["where"]) =>
  USAGE_ACTIONS.flatMap((action) => (action.where === where && "events" in action ? action.events : []));

/** The address regex of the named page action. */
function addressOf(name: string): RegExp {
  const action = USAGE_ACTIONS.find((each) => each.name === name);
  const [step] = action === undefined ? [] : usageActionSteps(action);
  return new RegExp(step?.url ?? "^never$");
}

describe("the named actions", () => {
  it.each(["site", "app", "server"] as const)("give each event the %s sends an action", (where) => {
    expect(SENT[where].filter((event) => !eventsOf(where).includes(event))).toEqual([]);
  });

  it.each(["site", "app", "server"] as const)("name no event the %s never sends", (where) => {
    expect(eventsOf(where).filter((event) => !SENT[where].includes(event))).toEqual([]);
  });

  it("have plain names, each its own, in words", () => {
    const names = USAGE_ACTIONS.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => name.includes("_") || !/^[A-Z]/.test(name))).toEqual([]);
  });

  it("match each page by the address PostHog is told of it, and no other", () => {
    expect(addressOf("Opened the home page").test("https://maneman.in/")).toBe(true);
    expect(addressOf("Opened the home page").test("https://www.maneman.in/?utm_source=meta")).toBe(true);
    expect(addressOf("Opened the home page").test("https://maneman.in/book")).toBe(false);
    expect(addressOf("Opened the home page").test("https://app.maneman.in/")).toBe(false);
    // An invite's code never reaches PostHog: its address is /r/ (packages/web-kit/usage-address.ts).
    expect(addressOf("Opened an invite link").test("https://maneman.in/r/")).toBe(true);
    expect(addressOf("Started booking").test("https://maneman.in/book?utm_source=google")).toBe(true);
    expect(addressOf("Started booking").test("https://maneman.in/r/")).toBe(true);
    expect(addressOf("Started booking").test("https://maneman.in/booking-guide")).toBe(false);
    expect(addressOf("Opened the app").test("https://app.maneman.in/photos")).toBe(true);
    expect(addressOf("Opened the app").test("https://maneman.in/")).toBe(false);
    // A visit's ID never reaches PostHog either: its address is /visits/:id.
    expect(addressOf("Opened a visit").test("https://app.maneman.in/visits/:id")).toBe(true);
    expect(addressOf("Opened a visit").test("https://app.maneman.in/visits/issues")).toBe(false);
  });

  it("give PostHog each event's step with the properties it is told apart by", () => {
    const paid = USAGE_ACTIONS.find(({ name }) => name === "Paid by link");
    expect(paid === undefined ? [] : usageActionSteps(paid)).toEqual([
      { event: "first_fit_paid", properties: [{ key: "by_link", value: true, operator: "exact", type: "event" }] },
      { event: "service_paid", properties: [{ key: "by_link", value: true, operator: "exact", type: "event" }] },
    ]);
  });
});

describe("an event PostHog recorded", () => {
  const page = (url: string) => ({ event: "$pageview", url, properties: {} });

  it.each([
    ["a page by its address", page("https://maneman.in/areas/gurgaon?utm_source=x"), "Opened a city page"],
    ["nothing for another site's page", page("https://example.com/areas/gurgaon"), null],
    [
      "an event by what it carries",
      { event: "booking_step", url: null, properties: { step: "form", served: false } },
      "Area not served",
    ],
    [
      "the action that asks most of it",
      { event: "service_paid", url: null, properties: { by_link: true } },
      "Paid by link",
    ],
    ["one any action takes", { event: "service_paid", url: null, properties: {} }, "Service paid"],
    ["an invite by its own page", page("https://maneman.in/r/?utm_source=x"), "Opened an invite link"],
    ["a booking page", page("https://maneman.in/book"), "Started booking"],
    ["a visit by its own page", page("https://app.maneman.in/visits/:id"), "Opened a visit"],
    ["the hair patches by their own page", page("https://app.maneman.in/hair-patches"), "Compared hair patches"],
    ["the hair patches by the page they had", page("https://app.maneman.in/hair-systems"), "Compared hair patches"],
    ["photos by their own page", page("https://app.maneman.in/photos"), "Opened photos"],
    ["rewards by their own page", page("https://app.maneman.in/rewards"), "Opened rewards"],
    ["any other page of the app", page("https://app.maneman.in/settings"), "Opened the app"],
    [
      "nothing for an event no action names",
      { event: "booking_step", url: null, properties: { step: "elsewhere" } },
      null,
    ],
  ])("is named as %s", (_, event, name) => {
    expect(usageActionNameOf(event)).toBe(name);
  });
});

describe("the project's settings", () => {
  // The site and the app each pick the tabs they record (usage-ids.ts); PostHog sampling those again would record a
  // quarter of the sessions, not half.
  it("record every tab the site or the app picked, so the sample is taken once", () => {
    expect(USAGE_PROJECT_SETTINGS.session_recording_sample_rate).toBe("1.00");
    expect(USAGE_PROJECTS.production.recordingRate).toBe(0.5);
  });

  // PostHog reads a page's domain from headers the forwarder leaves behind, so a list of domains records nobody.
  it("hold recording to no list of domains", () => {
    expect(USAGE_PROJECT_SETTINGS.recording_domains).toBeNull();
  });
});
