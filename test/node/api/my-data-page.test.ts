// The readable copy of a client's data export (src/domain/privacy/my-data-page.ts): labelled, in India's time, and safe to
// open whatever a client or ops typed.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { colourOf } from "../../../packages/brand/colours.ts";
import { ATTRIBUTION_PARTS } from "../../../src/config/my-data-attribution.ts";
import { NOTICE_SECTIONS } from "../../../src/config/notice-sections.ts";
import { myDataPage, PAGE_COLOURS } from "../../../src/domain/privacy/my-data-page.ts";

const EXPORTED = new Date("2026-10-04T12:00:00.000Z");

/** The page's text, tags taken out, as a person reads it. */
const read = (page: string) =>
  page
    .replace(/<style>[\s\S]*<\/style>/, "")
    .replace(/<\/(dt|h1|h2|p)>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ");

// A downloaded page carries no stylesheet of ours, so its colours are written out and held to the tokens here.
it("is drawn in the brand's colours", () => {
  const tokens = readFileSync("packages/brand/tokens.css", "utf8");
  for (const [name, value] of Object.entries(PAGE_COLOURS)) expect(value, name).toBe(colourOf(name, tokens));
});

// Which page was shown on their screen is said beside the page it is about.
it("says whether a page was on screen straight after the page", () => {
  const fields = Object.keys(ATTRIBUTION_PARTS.touches.fields);
  expect(fields[fields.indexOf("landing_path") + 1]).toBe("on_screen");
});

describe("the readable copy of a client's data", () => {
  const held = {
    person: {
      name: "Rohit Malhotra",
      mobile: "+919810000001",
      email: null,
      contactable: 1,
      created_at: "2026-09-21T06:30:00.000Z",
    },
    consents: [
      {
        purpose: "whatsapp_visits",
        granted: 1,
        notice_version: "whatsapp-visits-booking-v1",
        source: "app_booking",
        created_at: "2026-09-21T06:30:00.000Z",
      },
    ],
    visits: [{ type: "first_fit", window_start: "2026-10-02T04:30:00.000Z", status: "completed", technician: "Imran" }],
    bookings_started: [{ amount: 3_540_000, consents_shown: '["photos_own_record","photos_referral_cards"]' }],
    consultation_requests: [{ requested_date: "2026-10-02", requested_window: "morning" }],
    grievances: [{ text: "<script>alert('hi')</script> & more", state: "open" }],
    discount_codes: [{ code: "WELCOME", amount_off: 50_000, given_by: "ops", removed_by: "client" }],
    care_person: [{ care_person: "care_team", since: "2026-09-21T06:30:00.000Z" }],
    custom_orders: [{ number: "CO-1", product: "mane_man_active", product_name: "Mane Man Active" }],
  };

  it("heads the page with when it was downloaded, in India's time", () => {
    expect(read(myDataPage(held, EXPORTED))).toContain("Downloaded 4 Oct 2026, 5:30 pm, India time.");
  });

  it("gives each field under its label, every time in India's and money in rupees", () => {
    const page = read(myDataPage(held, EXPORTED));
    expect(page).toContain("Your details");
    expect(page).toContain("Name\n Rohit Malhotra");
    expect(page).toContain("With us since\n 21 Sep 2026, 12 pm");
    expect(page).toContain("We may contact you\n Yes");
    expect(page).toContain("Visit\n First fit");
    expect(page).toContain("From\n 2 Oct 2026, 10 am");
    expect(page).toContain("Amount\n Rs. 35,400");
    expect(page).toContain("Day\n 2 Oct 2026");
  });

  it("says when a code confirmed their number, beside the lead that kept it", () => {
    const leads = [
      { source: "form", created_at: "2026-09-21T06:30:00.000Z", number_proved_at: "2026-09-21T06:31:00.000Z" },
    ];
    expect(read(myDataPage({ ...held, leads }, EXPORTED))).toContain(
      "Number confirmed by code\n 21 Sep 2026, 12:01 pm",
    );
  });

  it("names each consent by its purpose and the words its notice showed", () => {
    const page = read(myDataPage(held, EXPORTED));
    expect(page).toContain("For\n WhatsApp about your visits");
    expect(page).toContain("What you were shown\n Remind me on WhatsApp the day before");
    expect(page).toContain("Where\n App booking");
    expect(page).toContain(
      "Agreed by booking\n Photographs taken for your visit record, Photographs on referral cards",
    );
  });

  it("says who did something as the client would put it, never by our own codes", () => {
    const page = read(myDataPage(held, EXPORTED));
    expect(page).toContain("Entered by\n Our team");
    expect(page).toContain("Taken off by\n You");
    expect(page).toContain("Who\n Mane Man Care");
  });

  it("words a fit's sign-off in its own part, each check a yes or no, leaving other parts' codes as they are", () => {
    const page = read(
      myDataPage(
        {
          ...held,
          fit_sign_offs: [
            {
              visit: "2026-10-02T04:30:00.000Z",
              state: "signed",
              hairline: 1,
              blend: 1,
              secure: 0,
              flag_text: "The left edge lifts",
              signed_at: "2026-10-02T06:00:00.000Z",
            },
          ],
          remedies: [{ visits: 1, reason: "fit_issue", state: "declined", given_at: "2026-10-03T06:00:00.000Z" }],
        },
        EXPORTED,
      ),
    );
    expect(page).toContain("Sign-off\n Signed off");
    expect(page).toContain("The hairline sits where we agreed\n Yes");
    expect(page).toContain("It feels secure and comfortable\n No");
    expect(page).toContain("Where it stands\n Declined");
    expect(page).not.toContain("Not signed");
    expect(page).not.toContain('{"hairline"');
  });

  // photo-v8 records the try-on section's words as gate-v8 shows them (ADR 0362), and a claim records both as consents
  // too: given each time, they read as four notices.
  it("gives a try-on's notice section once on the page, a part a line, and every later notice its line alone", () => {
    const claimed = { granted: 1, source: "try_on", created_at: "2026-09-21T06:30:00.000Z" };
    const consents = [
      ...held.consents,
      { ...claimed, purpose: "result_delivery", notice_version: "gate-v8" },
      { ...claimed, purpose: "tryon_photo", notice_version: "photo-v8" },
    ];
    const tryOn = { state: "ready", photo_consent_version: "photo-v8", gate_notice: "gate-v8", ad_consent: "granted" };
    const html = myDataPage({ ...held, consents, try_ons: [tryOn] }, EXPORTED);
    const page = read(html);
    const [first, second] = NOTICE_SECTIONS["try-on"].rows;
    const section = `${first.label}: ${first.says}`;
    expect(page.split(section)).toHaveLength(2);
    expect(page).toContain(`${section}\n${second.label}: ${second.says}\n`);
    expect(html).toMatch(/dd \{[^}]*white-space: pre-line;/);
    expect(page.indexOf(section)).toBeLessThan(page.indexOf("Your try-ons"));
    expect(page).toContain("What you were shown\n By using this photo, you agree to our try-on notice. ");
    expect(page).toContain(
      "What you were shown on sending\n By sending it, you agree to our try-on notice. " +
        "Your answer about cookies, on sending\n Accepted",
    );
  });

  it("gives a hair patch's length before its width, on the profile and on one made for them", () => {
    const size = { base_width_in: 6, base_length_in: 8 };
    for (const part of [{ hair_profile: size }, { custom_orders: [size] }]) {
      const page = read(myDataPage({ ...held, custom_orders: [], ...part }, EXPORTED));
      expect(page).toContain("Base length, inches\n 8 Base width, inches\n 6");
    }
  });

  it("names a hair system by its name, leaving its code to the file", () => {
    const page = read(myDataPage(held, EXPORTED));
    expect(page).toContain("Hair patch\n Mane Man Active");
    expect(page).not.toContain("mane_man_active");
    expect(page).not.toContain("Mane man active");
  });

  it("says how a reminder or follow-up ended and what became of each message, never by our own codes", () => {
    const at = "2026-09-21T06:30:00.000Z";
    const ends = ["done", "nothing_sent", "care_task", "left", "superseded"];
    const results = ["queued", "sent", "skipped", "failed", "not_sent"];
    const page = read(
      myDataPage(
        {
          flow_runs: ends.map((outcome) => ({ name: "After a fit", started_at: at, ended_at: at, outcome })),
          flow_steps: results.map((result) => {
            return { name: "After a fit", kind: "message", message: "first_check_in", result, at };
          }),
        },
        EXPORTED,
      ),
    );
    const said = (label: string) => [...page.matchAll(new RegExp(`${label}\\n ([^\\n]*?) (?=\\n|About|When|$)`, "g"))];
    expect(said("How it ended").map(([, words]) => words)).toEqual([
      "Finished",
      "Finished",
      "Passed to Mane Man Care",
      "Stopped",
      "Replaced by a newer one",
    ]);
    expect(said("Status").map(([, words]) => words)).toEqual([
      "On its way",
      "Sent",
      "Not sent",
      "Not delivered",
      "Not sent",
    ]);
    expect(page).toContain("Message\n First check in");
    expect(page).not.toContain("What it did");
  });

  it("says what became of a message in the same words among the messages as beside its reminder", () => {
    const states = ["queued", "sent", "skipped", "failed"];
    const messages = states.map((state) => ({ kind: "first_check_in", state }));
    const steps = states.map((result) => ({ name: "After a fit", kind: "message", message: "first_check_in", result }));
    const said = (held: Record<string, unknown>) =>
      [...read(myDataPage(held, EXPORTED)).matchAll(/Status\n (.*?) (?=Message|About|\n)/g)].map(([, words]) => words);
    expect(said({ messages })).toEqual(["On its way", "Sent", "Not sent", "Not delivered"]);
    expect(said({ messages })).toEqual(said({ flow_steps: steps }));
  });

  it("leaves an empty field out, and says when a part holds nothing", () => {
    const page = read(myDataPage(held, EXPORTED));
    expect(page).not.toContain("E-mail");
    expect(page).toContain("Changes of number\n Nothing held.");
  });

  it("writes what anyone typed as text, never as markup", () => {
    const page = myDataPage(held, EXPORTED);
    expect(page).not.toContain("<script>");
    expect(page).toContain("&lt;script&gt;alert(&#39;hi&#39;)&lt;/script&gt; &amp; more");
  });
});
