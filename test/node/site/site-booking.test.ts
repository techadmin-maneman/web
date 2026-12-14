// The booking form's helpers.

import { describe, expect, it } from "vitest";
import { stepOf } from "../../../site/src/islands/invite/step.ts";
import {
  addressToSend,
  emptyAddress,
  missingParts,
  partsToMark,
  REQUIRED_API_FIELDS,
} from "../../../site/src/lib/address.ts";
import { clientAppOrigin, signInLink } from "../../../site/src/lib/app-link.ts";
import { ENABLED_SURFACES } from "../../../src/config/environments.ts";
import { attributionFrom, carriesCampaign } from "../../../site/src/lib/attribution.ts";
import { dayStrip, stripMonths } from "../../../site/src/lib/dates.ts";
import { keyPerRequest } from "../../../site/src/lib/idempotency.ts";
import { anyOpen, chosenSlot, dayOpen, type OpenDays } from "../../../site/src/lib/open-windows.ts";

// A key that changed on every press protected nothing.
describe("idempotency keys", () => {
  it("are the same for the same request pressed again, and new once anything in it changes", () => {
    const keyFor = keyPerRequest();
    const first = keyFor({ name: "Test Friend", window: "morning" });
    expect(keyFor({ name: "Test Friend", window: "morning" })).toBe(first);
    const moved = keyFor({ name: "Test Friend", window: "evening" });
    expect(moved).not.toBe(first);
    expect(keyFor({ name: "Test Friend", window: "morning" })).not.toBe(moved);
    expect(keyPerRequest()({ name: "Test Friend", window: "morning" })).not.toBe(first);
  });
});

describe("attribution", () => {
  it("keeps the campaign tags, the landing path and another site as the referrer", () => {
    const url = new URL("https://maneman.in/book?utm_source=google&utm_medium=cpc&gclid=abc&name=Arjun&x=1");
    expect(attributionFrom(url, "https://www.google.com/search?q=hair+system", "")).toEqual({
      landing_path: "/book",
      utm_source: "google",
      utm_medium: "cpc",
      gclid: "abc",
      referrer: "https://www.google.com/search",
    });
  });

  // A payment link's token is the client's own (docs/decisions/0300-payment-links-on-whatsapp.md).
  it("keeps a payment link's landing as /pay, never its token", () => {
    const url = new URL("https://maneman.in/pay/AbCdEfGhIjKlMnOpQrSt_-");
    expect(attributionFrom(url, "", "")).toEqual({ landing_path: "/pay" });
  });

  it("keeps Google's iOS click IDs, our codes, and Meta's cookies as the browser holds them", () => {
    const url = new URL("https://maneman.in/book?gbraid=g1&wbraid=w1&utm_term=hair&soc=K7M2QP&ref=ASHA42&offer=$$");
    const cookies = "_ga=GA1.1; _fbp=fb.1.1795156200000.123456789; _fbc=fb.1.1795156200000.IwAR2x";
    expect(attributionFrom(url, "", cookies)).toEqual({
      landing_path: "/book",
      gbraid: "g1",
      wbraid: "w1",
      utm_term: "hair",
      soc: "K7M2QP",
      ref: "ASHA42",
      fbp: "fb.1.1795156200000.123456789",
      fbc: "fb.1.1795156200000.IwAR2x",
    });
  });

  it("drops the site’s own pages as referrers, and anything not a campaign tag", () => {
    const url = new URL("https://maneman.in/?mobile=9810000000");
    expect(attributionFrom(url, "https://maneman.in/try", "")).toEqual({ landing_path: "/" });
  });

  // ADR 0399: Instagram's and Facebook's browser writes the ad's own tags onto every page opened after the landing.
  it("reads no tag on a page opened from another of ours, but any code of ours it carries", () => {
    const url = new URL("https://maneman.in/book?utm_source=meta&utm_medium=paid&utm_term=1202&gclid=g1&ref=ASHA42");
    expect(attributionFrom(url, "https://maneman.in/areas/gurgaon", "")).toEqual({
      landing_path: "/book",
      ref: "ASHA42",
    });
  });

  it("reads a plus in a tag as the space it stands for, and a macro the platform left unfilled as nothing", () => {
    const tags = "utm_source=meta&utm_content=static%2Bv1&utm_term={keyword}&utm_campaign={{campaign.name}}";
    expect(attributionFrom(new URL(`https://maneman.in/?${tags}`), "", "")).toEqual({
      landing_path: "/",
      utm_source: "meta",
      utm_content: "static v1",
    });
  });

  it("takes a society's code from a try-on link's s, as the society's own link gives it", () => {
    const url = new URL("https://maneman.in/try?s=K7M2QP&utm_source=society&utm_medium=offline&utm_campaign=K7M2QP");
    expect(attributionFrom(url, "", "")).toMatchObject({ soc: "K7M2QP", utm_source: "society", landing_path: "/try" });
    expect(attributionFrom(new URL("https://maneman.in/try?soc=AB1234&s=K7M2QP"), "", "").soc).toBe("AB1234");
    expect(attributionFrom(new URL("https://maneman.in/try?s=x"), "", "").soc).toBeUndefined();
  });

  it("caps each value at the API’s limits", () => {
    const url = new URL(`https://maneman.in/?utm_source=${"a".repeat(300)}`);
    expect(attributionFrom(url, "", "").utm_source).toHaveLength(200);
  });

  it("says a landing with a tag, a click ID or a code is a campaign's, and a plain one is not", () => {
    expect(carriesCampaign({ landing_path: "/", referrer: "https://www.google.com/" })).toBe(false);
    expect(carriesCampaign({ landing_path: "/", wbraid: "w1" })).toBe(true);
    expect(carriesCampaign({ landing_path: "/book", soc: "K7M2QP" })).toBe(true);
  });

  it("says Meta's click ID alone is no campaign's, as Meta adds it to any link tapped in its apps", () => {
    expect(carriesCampaign({ landing_path: "/book", fbclid: "IwAR2x" })).toBe(false);
  });
});

// The confirmation opens the app with the number typed filled in.
describe("the link into the client app", () => {
  const APP = "https://app-staging.maneman.in";

  it("puts the number typed after the #, as ten digits however it was typed", () => {
    expect(signInLink(APP, "98100 00000")).toBe(`${APP}/#mobile=9810000000`);
    expect(signInLink(APP, "+91 98100-00000")).toBe(`${APP}/#mobile=9810000000`);
  });

  it("opens the plain sign-in for anything that is not a mobile number", () => {
    expect(signInLink(APP, "12345")).toBe(APP);
  });

  // The header's Sign in reads it, so a build whose app is off, as production's until its release, draws none.
  it("is there only where the client app is switched on", () => {
    for (const environment of ["local", "staging", "production"] as const) {
      const on = ENABLED_SURFACES[environment].includes("client");
      expect(clientAppOrigin(environment) !== null, environment).toBe(on);
    }
  });
});

// The full address before a slot is confirmed, on the site too (ADR 0081).
describe("the address a consultation is at", () => {
  it("starts in the city of the pincode checked, and asks for the flat, the building or street and the area", () => {
    expect(missingParts(emptyAddress("Gurgaon"))).toEqual(["flat", "line1", "locality"]);
    expect(missingParts(emptyAddress(null))).toEqual(["flat", "line1", "locality", "city"]);
  });

  it("counts a part filled with spaces as left out", () => {
    const typed = { ...emptyAddress("Gurgaon"), flat: " ", line1: "  ", locality: "Sector 65", city: " " };
    expect(missingParts(typed)).toEqual(["flat", "line1", "city"]);
  });

  // A refusal naming an address part was said by the button, with nothing marked.
  it("marks the parts left out once the form is checked, and the parts the API refused by its names", () => {
    const typed = { ...emptyAddress("Gurgaon"), flat: "Flat 402" };
    expect(partsToMark(typed, false, [])).toEqual([]);
    expect(partsToMark(typed, true, [])).toEqual(["line1", "locality"]);
    expect(partsToMark(typed, false, ["address.flat", "mobile", "address.pincode"])).toEqual(["flat"]);
    expect(REQUIRED_API_FIELDS).toEqual(["address.flat", "address.line1", "address.locality", "address.city"]);
  });

  it("is sent trimmed, in the pincode checked, with a part left blank as none", () => {
    const typed = {
      ...emptyAddress("Gurgaon"),
      flat: " Flat 402 ",
      line1: "Palm Grove Society ",
      locality: "Sector 65",
      accessNotes: "  ",
    };
    expect(addressToSend(typed, "122018")).toEqual({
      building: null,
      place_id: null,
      session_token: typed.session,
      flat: "Flat 402",
      floor: null,
      tower: null,
      line1: "Palm Grove Society",
      line2: null,
      landmark: null,
      locality: "Sector 65",
      city: "Gurgaon",
      pincode: "122018",
      access_notes: null,
    });
  });

  it("takes the building chosen from the search as its first line, with its Place ID", () => {
    const chosen = {
      ...emptyAddress("Gurgaon"),
      building: "Palm Grove Society",
      placeId: "place-palm-grove",
      flat: "402",
      locality: "Sector 65",
    };
    expect(missingParts(chosen)).toEqual([]);
    expect(addressToSend(chosen, "122018")).toMatchObject({
      building: "Palm Grove Society",
      place_id: "place-palm-grove",
      line1: "Palm Grove Society",
    });
  });
});

// The strip read "Sat 3 … Fri 16" with no month, to the eye and to a screen reader.
describe("the date strip", () => {
  it("reads each day out in full, with its month", () => {
    const [first] = dayStrip("2026-10-03", 14);
    expect(first).toMatchObject({ weekday: "Sat", number: "3", month: "October", label: "Saturday 3 October" });
  });

  it("names the month above it, or both months where it crosses a month’s end", () => {
    expect(stripMonths(dayStrip("2026-10-03", 14))).toBe("October");
    const crossing = dayStrip("2026-10-24", 14);
    expect(crossing.map((day) => day.label).slice(7, 9)).toEqual(["Saturday 31 October", "Sunday 1 November"]);
    expect(stripMonths(crossing)).toBe("October – November");
  });
});

// Back left the page and lost the form; each step is now an entry in the history.
describe("the page’s steps in the browser’s history", () => {
  const answer = { pincode: "122018", served: true, area: "Sector 65", city: "Gurgaon" };

  it("reads back the step and the pincode’s answer the page wrote", () => {
    expect(stepOf({ step: "form", answer })).toEqual({ step: "form", answer });
    expect(stepOf({ step: "address", answer })).toEqual({ step: "address", answer });
    expect(stepOf({ step: "done", answer })).toEqual({ step: "done", answer });
  });

  it("reads anything else as where the page opens", () => {
    // /book's pincode is on its first page now (ADR 0363): an entry from before then opens there.
    const entries = [null, undefined, "form", { step: "form" }, { step: "elsewhere", answer }, { answer }];
    for (const state of [...entries, { step: "pincode", answer: null }]) {
      expect(stepOf(state)).toEqual({ step: "start", answer: null });
    }
  });
});

// Every day and time was drawn open, so a taken one failed only after the whole form was filled in.
describe("the days and starts open", () => {
  const OPEN = { morning: true, afternoon: true, evening: true };
  const SHUT = { morning: false, afternoon: false, evening: false };
  const HOURS = {
    morning: { start: "09:00", end: "12:00" },
    afternoon: { start: "12:00", end: "16:00" },
    evening: { start: "16:00", end: "20:00" },
  };
  /** Starts at 9 am, 12:30 and 4:30 pm on a day, open where its window is. */
  const startsOf = (date: string, windows: typeof OPEN) => [
    { time: "09:00", starts_at: `${date}T03:30:00.000Z`, open: windows.morning },
    { time: "12:30", starts_at: `${date}T07:00:00.000Z`, open: windows.afternoon },
    { time: "16:30", starts_at: `${date}T11:00:00.000Z`, open: windows.evening },
  ];
  const dayOf = (date: string, windows: typeof OPEN) => ({
    date,
    windows,
    hours: HOURS,
    starts: startsOf(date, windows),
    price: null,
  });
  const days: OpenDays = [
    dayOf("2026-10-03", SHUT),
    dayOf("2026-10-04", { morning: false, afternoon: true, evening: true }),
    dayOf("2026-10-05", OPEN),
  ];
  const ALL = ["morning", "afternoon", "evening"] as const;
  const ONE_VISIT = ["morning", "afternoon"] as const;

  it("lets any day be picked until the answer comes, and none it does not list", () => {
    expect(dayOpen(null, "2026-10-03", ALL)).toBe(true);
    expect(anyOpen(null, ALL)).toBe(true);
    expect(dayOpen(days, "2026-10-04", ["morning"])).toBe(false);
    expect(dayOpen(days, "2026-10-04", ["evening"])).toBe(true);
    expect(dayOpen(days, "2026-10-20", ALL)).toBe(false);
  });

  // A window the API calls open has no start left once booking has refused its last one on this page.
  it("opens a window only where a start in it is open", () => {
    const shut = dayOf("2026-10-06", OPEN);
    const refused: OpenDays = [{ ...shut, starts: startsOf("2026-10-06", { ...OPEN, morning: false }) }];
    expect(dayOpen(refused, "2026-10-06", ["morning"])).toBe(false);
    expect(chosenSlot(refused, ALL, { date: "2026-10-06", window: "morning", start: null })).toEqual({
      date: "2026-10-06",
      window: "afternoon",
      start: "2026-10-06T07:00:00.000Z",
    });
  });

  it("closes a day with none of the plan’s windows open", () => {
    expect(dayOpen(days, "2026-10-03", ALL)).toBe(false);
    expect(dayOpen(days, "2026-10-04", ALL)).toBe(true);
    const eveningsOnly: OpenDays = [dayOf("2026-10-04", { morning: false, afternoon: false, evening: true })];
    expect(dayOpen(eveningsOnly, "2026-10-04", ONE_VISIT)).toBe(false);
    expect(anyOpen(eveningsOnly, ONE_VISIT)).toBe(false);
  });

  it("keeps the visitor’s pick while it is open, and starts it at its window's first open start", () => {
    const picked = { date: "2026-10-04", window: "evening", start: "2026-10-04T11:00:00.000Z" } as const;
    expect(chosenSlot(days, ALL, picked)).toEqual(picked);
    expect(chosenSlot(days, ALL, { ...picked, start: null })).toEqual(picked);
    expect(chosenSlot(null, ALL, { ...picked, start: null })).toEqual({ ...picked, start: null });
  });

  it("moves a full pick to the day’s first open window, else to the first day with one", () => {
    expect(chosenSlot(days, ALL, { date: "2026-10-04", window: "morning", start: null })).toEqual({
      date: "2026-10-04",
      window: "afternoon",
      start: "2026-10-04T07:00:00.000Z",
    });
    // The form's first pick, tomorrow morning, on a day booked full.
    expect(chosenSlot(days, ALL, { date: "2026-10-03", window: "morning", start: null })).toEqual({
      date: "2026-10-04",
      window: "afternoon",
      start: "2026-10-04T07:00:00.000Z",
    });
  });

  it("moves an evening pick to a window one visit can start in, before the answer and after it", () => {
    expect(chosenSlot(null, ONE_VISIT, { date: "2026-10-05", window: "evening", start: null })).toEqual({
      date: "2026-10-05",
      window: "morning",
      start: null,
    });
    expect(chosenSlot(days, ONE_VISIT, { date: "2026-10-04", window: "evening", start: null })).toEqual({
      date: "2026-10-04",
      window: "afternoon",
      start: "2026-10-04T07:00:00.000Z",
    });
  });

  it("leaves the pick's day, with no start, where nothing is open at all", () => {
    const full: OpenDays = [dayOf("2026-10-03", SHUT)];
    const picked = { date: "2026-10-03", window: "morning", start: "2026-10-03T03:30:00.000Z" } as const;
    expect(chosenSlot(full, ALL, picked)).toEqual({
      date: "2026-10-03",
      window: "morning",
      start: null,
    });
  });
});
