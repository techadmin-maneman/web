// What PostHog is told of an address (packages/web-kit/usage-address.ts): no fragment, no invite code, no visit's ID,
// no query but the campaign tags, and of another host only its origin. Every address an event carries is cleaned,
// the recording's own included, as an invite code reaching PostHog by any of them would name the friend who shared it.

import { describe, expect, it } from "vitest";
import { cleanUsageEvent, usageAddress } from "../../../packages/web-kit/usage-address.ts";

const SITE = "https://maneman.in";

describe("usageAddress", () => {
  it.each([
    ["https://maneman.in/r/AB12CD?utm_source=wa&name=Ravi#t", "https://maneman.in/r/?utm_source=wa"],
    ["https://maneman.in/stop#t0ken", "https://maneman.in/stop"],
    ["https://maneman.in/book?pincode=122002&gclid=x", "https://maneman.in/book?gclid=x"],
    ["https://app.maneman.in/visits/0190f000-0000-7000-8000-000000000001", "https://app.maneman.in/visits/:id"],
    ["https://app.maneman.in/visits/issues/MM-ISS-0042", "https://app.maneman.in/visits/issues/:id"],
    ["https://www.google.com/search?q=ravi+9810000000", "https://www.google.com"],
    ["/r/AB12CD", "/r/"],
    ["/r/AB12CD/", "/r/"],
    ["https://maneman.in/", "https://maneman.in/"],
    ["//evil.example/r/AB12CD", "https://evil.example"],
  ])("%s is told as %s", (given, told) => {
    expect(usageAddress(given, SITE)).toBe(told);
  });

  it("keeps a local server's paths as its own", () => {
    expect(usageAddress("http://127.0.0.1:4321/r/AB12CD#x", "http://127.0.0.1:4321")).toBe("http://127.0.0.1:4321/r/");
  });
});

describe("cleanUsageEvent", () => {
  it("cleans every address an event carries, the recording's included", () => {
    const event = {
      event: "$snapshot",
      properties: {
        $current_url: "https://maneman.in/r/AB12CD",
        $referrer: "https://maneman.in/r/AB12CD",
        $pathname: "/r/AB12CD",
        $set: { $current_url: "https://maneman.in/r/AB12CD?ref=AB12CD" },
        $set_once: { $initial_referrer: "https://maneman.in/r/AB12CD#x" },
        $snapshot_data: [{ type: 4, data: { href: "https://maneman.in/r/AB12CD" } }],
      },
    };
    expect(JSON.stringify(cleanUsageEvent(event, SITE))).not.toContain("AB12CD");
  });

  it("cleans what the event sets on the person, where PostHog keeps it beside the properties", () => {
    const event = {
      event: "$pageview",
      properties: {},
      $set: { $current_url: "https://maneman.in/r/AB12CD" },
      $set_once: { $initial_referrer: "https://maneman.in/r/AB12CD", $initial_pathname: "/r/AB12CD" },
    };
    expect(JSON.stringify(cleanUsageEvent(event, SITE))).not.toContain("AB12CD");
  });

  it("leaves out an invite's title, which names who sent it, and keeps every other page's", () => {
    const invite = {
      event: "$pageview",
      properties: { $current_url: "https://maneman.in/r/AB12CD", title: "Rohit sent you a Mane Man invite" },
    };
    expect(cleanUsageEvent(invite, SITE).properties).not.toHaveProperty("title");
    const book = {
      event: "$pageview",
      properties: { $current_url: "https://maneman.in/book", title: "Book a free consultation — Mane Man" },
    };
    expect(cleanUsageEvent(book, SITE).properties.title).toBe("Book a free consultation — Mane Man");
  });

  it("leaves out each place the pointer was over what is not recorded, and an entry of those alone", () => {
    const moved = (...positions: object[]) => ({ type: 3, data: { source: 1, positions } });
    const [hidden, drawn] = [
      { x: 180, y: 420, id: -1, timeOffset: 0 },
      { x: 20, y: 160, id: 41, timeOffset: 50 },
    ];
    const scrolled = { type: 3, data: { source: 3, id: 1, x: 0, y: 300 } };
    const event = {
      event: "$snapshot",
      properties: { $snapshot_data: [moved(hidden, drawn), moved(hidden), scrolled, moved(drawn)] },
    };
    expect(cleanUsageEvent(event, SITE).properties.$snapshot_data).toEqual([moved(drawn), scrolled, moved(drawn)]);
  });

  it("leaves out what was searched for, in the event, the session and the visitor", () => {
    const searched = { $search_engine: "bing", ph_keyword: "alopecia", $session_entry_ph_keyword: "alopecia" };
    const event = {
      properties: searched,
      $set_once: { $initial_ph_keyword: "alopecia", $initial_search_engine: "bing" },
    };
    expect(cleanUsageEvent(event, "https://maneman.in")).toEqual({
      properties: { $search_engine: "bing" },
      $set_once: { $initial_search_engine: "bing" },
    });
  });

  it("leaves what is not an address as it was", () => {
    const event = { event: "booking_step", properties: { step: "form", served: true, page: "book", count: 2 } };
    expect(cleanUsageEvent(event, SITE)).toEqual(event);
  });

  it("tells another host's page by its origin alone", () => {
    const event = { event: "$pageview", properties: { $referrer: "https://www.google.com/search?q=9810000000" } };
    expect(cleanUsageEvent(event, SITE).properties.$referrer).toBe("https://www.google.com");
  });
});
