// The console's say over attribution (ADR 0288): Campaign links listed with what each brought, and a society
// activation's link made with its costs and offer; How they found us on a client's page, what they told ops kept and
// their sharing stopped; and a lead taken on a call under the channel picked. Every name and number here is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampaignLinksScreen } from "../../apps/ops/src/campaign-links/CampaignLinksScreen.tsx";
import { CallLead, CallTakenLine } from "../../apps/ops/src/clients/CallLead.tsx";
import { FoundUs } from "../../apps/ops/src/clients/FoundUs.tsx";
import { LeadStages } from "../../apps/ops/src/clients/LeadStages.tsx";
import { leadStages as leadCopy } from "../../apps/ops/src/content/lead-stages.ts";
import { campaignLinks as linksCopy } from "../../apps/ops/src/content/campaign-links.ts";
import { foundUs as copy } from "../../apps/ops/src/content/found-us.ts";
import { spend as spendCopy } from "../../apps/ops/src/content/spend.ts";
import { SpendScreen } from "../../apps/ops/src/spend/SpendScreen.tsx";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { plain } from "../node/front-ends/plain-text.ts";
import { SAID } from "../../packages/ui/words.ts";
import { yearInIndia } from "../../packages/web-kit/dates.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const PERSON = "11111111-1111-4111-8111-111111111111";
const LINK = "33333333-3333-4333-8333-333333333333";
const CODE = "44444444-4444-4444-8444-444444444444";

const GREEN_VALLEY = {
  id: LINK,
  kind: "society",
  slug: "green-valley-towers",
  code: "GV2345",
  name: "Green Valley Towers",
  utm_source: "society",
  utm_medium: "offline",
  utm_campaign: "green-valley-towers-20260926",
  landing: "book",
  city: "Gurgaon",
  pincode: "122002",
  held_date: "2026-09-26",
  discount_code: null,
  short_link: "https://maneman.in/s/green-valley-towers",
  created_by: "growth@maneman.in",
  created_at: "2026-09-21T06:30:00.000Z",
  retired_at: null,
  spent: 500_000,
  touches: 12,
  people: 3,
  deletable: false,
};

const LINKS = {
  links: [GREEN_VALLEY],
  discount_codes: [{ id: CODE, code: "SOC20", kind: "percent", value: 20, expires_on: null }],
  sources: ["google", "meta", "youtube", "whatsapp", "newsletter", "partner"],
  mediums: ["cpc", "paid_social", "social", "email", "offline"],
  cities: ["Gurgaon"],
  people: { referred: 2, neither: 4, everyone: 9 },
};

const FOUND = {
  attributed_channel: "society",
  last_touch_channel: "google_ads",
  first_touch: {
    at: "2026-09-19T06:30:00.000Z",
    via: "site",
    channel: "society",
    utm_source: "society",
    utm_medium: "offline",
    utm_campaign: "green-valley-towers-20260926",
    landing_path: "/book",
    referrer: null,
    link_name: "Green Valley Towers",
  },
  last_touch: {
    at: "2026-09-20T06:30:00.000Z",
    via: "site",
    channel: "google_ads",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "gurgaon-search",
    landing_path: "/",
    referrer: null,
    link_name: null,
  },
  touches: 2,
  tag: null,
  heard_from: null,
  heard_from_other: null,
  heard_from_at: null,
  sharing_stopped_at: null,
  became_lead_at: "2026-09-19T06:30:00.000Z",
  first_reply_at: "2026-09-19T06:41:00.000Z",
  qualified_at: "2026-09-20T07:00:00.000Z",
  attended_at: null,
  fitted_at: null,
  lost_reason: null,
  lost_reason_label: null,
  lost_objection: null,
  lost_at: null,
  number_wrong_at: null,
};

let page: HTMLElement;
let actions: HTMLElement;
let root: Root;
let answers: Map<string, () => Response>;
let sent: { path: string; body: unknown }[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  answers = new Map();
  sent = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: { method?: string; body?: unknown }) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      const method = init?.method ?? "GET";
      if (method === "POST") sent.push({ path, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      const reply = answers.get(`${method} ${path}`);
      const refused = () => Response.json({ error: { code: "unavailable", request_id: "request-1" } }, { status: 503 });
      return Promise.resolve((reply ?? refused)());
    }),
  );
  page = document.createElement("div");
  actions = document.createElement("div");
  document.body.append(actions, page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  actions.remove();
  vi.unstubAllGlobals();
});

/** The element in a head with room for its actions, as the frame draws it. */
async function show(element: React.ReactElement) {
  const head = {
    setSub: () => undefined,
    setOver: () => undefined,
    setRecord: () => undefined,
    setHeading: () => undefined,
    setRecordHead: () => undefined,
    actions,
    aside: null,
  };
  act(() => {
    root.render(createElement(PageHead.Provider, { value: head }, element));
  });
  await answered();
}

/** The last by that name: a question's answer over the button of the same words that asked it. */
const button = (name: string) =>
  [...document.body.querySelectorAll("button")]
    .filter((each) => each.textContent.trim() === name || each.getAttribute("aria-label") === name)
    .at(-1);

async function click(name: string) {
  await act(async () => {
    button(name)?.click();
    await answered();
  });
}

/** The box a label names, anywhere on the page or in an open drawer. */
function box(label: string): HTMLInputElement | HTMLSelectElement {
  const named = [...document.body.querySelectorAll("label")].find((each) => each.textContent.trim().startsWith(label));
  const found = named === undefined ? null : document.getElementById(named.htmlFor);
  if (!(found instanceof HTMLInputElement || found instanceof HTMLSelectElement)) throw new Error(`no box: ${label}`);
  return found;
}

function fill(label: string, value: string) {
  const target = box(label);
  const prototype = target instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(target, value);
    target.dispatchEvent(new Event(target instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

describe("Campaign links", () => {
  it("lists each link with what it brought, and makes a society's with its costs and offer", async () => {
    answers.set("GET /api/campaign-links", () => Response.json(LINKS));
    answers.set("POST /api/campaign-links", () => Response.json(GREEN_VALLEY, { status: 201 }));
    await show(createElement(CampaignLinksScreen));

    expect(page.textContent).toContain("Green Valley Towers");
    // The address as it is read out, its "https://" left off; the link itself keeps it.
    expect(page.textContent).toContain("maneman.in/s/green-valley-towers");
    expect(plain(page.textContent)).toContain("Rs. 5,000");

    await click(linksCopy.newSociety);
    fill(linksCopy.society.name, "Palm Grove");
    fill(linksCopy.society.pincode, "122002");
    fill(linksCopy.society.stall, "2000");
    fill(linksCopy.society.staffHours, "3");
    fill(linksCopy.society.staffRate, "500");
    fill(linksCopy.discount, CODE);
    fill(linksCopy.landing, "home");
    await click(linksCopy.make);

    expect(sent).toEqual([
      {
        path: "/api/campaign-links",
        body: {
          kind: "society",
          name: "Palm Grove",
          pincode: "122002",
          held_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
          costs: [
            { line: "stall", amount: 200_000 },
            { line: "staff", amount: 150_000, note: "3 h × Rs. 500" },
          ],
          discount_code_id: CODE,
          landing: "home",
        },
      },
    ]);
  });
});

describe("An offer link's landing", () => {
  it("offers an Areas page only to a link with a city, and sends the page chosen", async () => {
    answers.set("GET /api/campaign-links", () => Response.json(LINKS));
    answers.set("POST /api/campaign-links", () => Response.json(GREEN_VALLEY, { status: 201 }));
    await show(createElement(CampaignLinksScreen));

    await click(linksCopy.newOffer);
    const choices = () => [...(box(linksCopy.landing) as HTMLSelectElement).options].map((each) => each.value);
    expect(choices()).toEqual(["book", "home", "try", "range", "essential", "active", "natural", "celebrity"]);
    fill(linksCopy.offer.name, "Diwali");
    fill(linksCopy.offer.campaign, "gurgaon-diwali");
    fill(linksCopy.offer.city, "Gurgaon");
    expect(choices()).toContain("areas");
    fill(linksCopy.landing, "areas");
    await click(linksCopy.make);

    expect(sent).toEqual([
      {
        path: "/api/campaign-links",
        body: expect.objectContaining({ kind: "offer", city: "Gurgaon", landing: "areas" }) as unknown,
      },
    ]);
  });

  it("says an Areas page refused under Lands on", async () => {
    answers.set("GET /api/campaign-links", () => Response.json(LINKS));
    answers.set("POST /api/campaign-links", () =>
      Response.json({ error: { code: "invalid_request", fields: ["landing"], request_id: "r-1" } }, { status: 400 }),
    );
    await show(createElement(CampaignLinksScreen));

    await click(linksCopy.newOffer);
    fill(linksCopy.offer.name, "Diwali");
    fill(linksCopy.offer.campaign, "gurgaon-diwali");
    fill(linksCopy.offer.city, "Gurgaon");
    fill(linksCopy.landing, "areas");
    await click(linksCopy.make);

    const described = box(linksCopy.landing).getAttribute("aria-describedby") ?? "";
    const said = described.split(" ").map((id) => document.getElementById(id)?.textContent ?? "");
    expect(said).toContain(linksCopy.errors.landing);
  });
});

describe("A society's costs", () => {
  it("send no link, the box marked, while one holds more than whole digits or staff is half typed", async () => {
    answers.set("GET /api/campaign-links", () => Response.json(LINKS));
    await show(createElement(CampaignLinksScreen));
    await click(linksCopy.newSociety);
    fill(linksCopy.society.name, "Palm Grove");
    fill(linksCopy.society.pincode, "122002");

    fill(linksCopy.society.stall, "2,000");
    await click(linksCopy.make);
    expect(box(linksCopy.society.stall).getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain(linksCopy.missing.figures.stall);

    fill(linksCopy.society.stall, "2000");
    fill(linksCopy.society.staffHours, "3");
    await click(linksCopy.make);
    expect(box(linksCopy.society.staffRate).getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain(linksCopy.missing.staff);

    expect(sent).toEqual([]);

    fill(linksCopy.society.staffRate, "500");
    expect(document.body.textContent).not.toContain(linksCopy.missing.staff);
    answers.set("POST /api/campaign-links", () =>
      Response.json({ error: { code: "internal_error", fields: [], request_id: "r-1" } }, { status: 500 }),
    );
    await click(linksCopy.make);
    expect(sent).toHaveLength(1);
  });
});

describe("Copying a campaign link", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("says so, and gives the link itself, chosen, when the browser keeps the clipboard", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    answers.set("GET /api/campaign-links", () => Response.json(LINKS));
    await show(createElement(CampaignLinksScreen));
    // The link is copied from its record, which its name opens.
    await click(linksCopy.open("Green Valley Towers"));

    await click(linksCopy.copying.copy);
    expect(writeText).toHaveBeenCalledWith(GREEN_VALLEY.short_link);
    expect(document.body.textContent).toContain(linksCopy.copying.copied);

    writeText.mockRejectedValue(new DOMException("Refused", "NotAllowedError"));
    await click(linksCopy.copying.copied);
    expect(window.getSelection()?.toString()).toBe(GREEN_VALLEY.short_link);
  });
});

/** The job sheet's lost reasons, as the client's record lists them. */
const REASONS = [
  { code: "price", label: "The price" },
  { code: "not_ready", label: "Not ready yet" },
];

describe("A client's lead", () => {
  it("gives each stage's day, or not yet, and keeps a lead lost with why and their words", async () => {
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json(FOUND));
    answers.set(`POST /api/clients/${PERSON}/lost`, () => new Response(null, { status: 204 }));
    await show(createElement(LeadStages, { clientId: PERSON, name: "Rohit Malhotra", reasons: REASONS }));

    expect(page.textContent).toContain(leadCopy.rows.firstReply);
    expect(page.textContent).toContain("19 Sep");
    expect(page.textContent).toContain(leadCopy.notYet);
    expect(page.textContent).not.toContain(leadCopy.rows.objection);

    await click(`Change ${leadCopy.rows.lost}`);
    fill(leadCopy.rows.lost, "not_ready");
    await click("Save");
    expect(sent.at(-1)).toEqual({ path: `/api/clients/${PERSON}/lost`, body: { lost_reason: "not_ready" } });
  });

  it("keeps the year of the day they were fitted, in the same year too", async () => {
    answers.set(`GET /api/clients/${PERSON}/attribution`, () =>
      Response.json({ ...FOUND, fitted_at: `${String(yearInIndia(Date.now()))}-06-15T06:30:00.000Z` }),
    );
    await show(createElement(LeadStages, { clientId: PERSON, name: "Rohit Malhotra", reasons: REASONS }));
    expect(page.textContent).toContain(`15 Jun ${String(yearInIndia(Date.now()))}`);
  });

  it("names a reason ops have taken off the list in its own words, never its code", async () => {
    const lost = {
      ...FOUND,
      lost_reason: "chose_another_option",
      lost_reason_label: "Chose another option",
      lost_at: FOUND.became_lead_at,
    };
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json(lost));
    await show(createElement(LeadStages, { clientId: PERSON, name: "Rohit Malhotra", reasons: REASONS }));
    expect(page.textContent).toContain("Chose another option");
    expect(page.textContent).not.toContain("chose_another_option");
  });

  it("marks an objection not given as a gap, never a blank", async () => {
    const lost = { ...FOUND, lost_reason: "price", lost_at: FOUND.became_lead_at };
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json(lost));
    await show(createElement(LeadStages, { clientId: PERSON, name: "Rohit Malhotra", reasons: REASONS }));
    expect(page.textContent).toContain(`${leadCopy.rows.objection}—`);
  });

  it("takes a lead lost back, and keeps their objection when the reason changes", async () => {
    const lost = {
      ...FOUND,
      lost_reason: "price",
      lost_objection: "Waiting for a bonus",
      lost_at: FOUND.became_lead_at,
    };
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json(lost));
    answers.set(`POST /api/clients/${PERSON}/lost`, () => new Response(null, { status: 204 }));
    await show(createElement(LeadStages, { clientId: PERSON, name: "Rohit Malhotra", reasons: REASONS }));
    expect(page.textContent).toContain("Waiting for a bonus");
    expect(page.textContent).toContain(leadCopy.rows.lostOn);
    expect(page.textContent).toContain("The price");

    await click(`Change ${leadCopy.rows.lost}`);
    fill(leadCopy.rows.lost, "not_ready");
    await click("Save");
    expect(sent.at(-1)).toEqual({
      path: `/api/clients/${PERSON}/lost`,
      body: { lost_reason: "not_ready", lost_objection: "Waiting for a bonus" },
    });

    await click(`Change ${leadCopy.rows.lost}`);
    fill(leadCopy.rows.lost, "");
    await click("Save");
    expect(sent.at(-1)).toEqual({ path: `/api/clients/${PERSON}/lost`, body: { lost_reason: null } });
  });
});

describe("A wrong number noted", () => {
  const { rightNumber: words, rows } = leadCopy;
  const NOTED = "2026-10-04T06:30:00.000Z";
  const PATH = `/api/clients/${PERSON}/number-wrong/take-off`;
  const shown = (extra: object) => {
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json({ ...FOUND, ...extra }));
    return show(createElement(LeadStages, { clientId: PERSON, name: "Rohit Malhotra", reasons: REASONS }));
  };

  it("reads with its day, and is taken off once asked", async () => {
    await shown({ number_wrong_at: NOTED });
    expect(page.textContent).toContain(rows.wrongNumber);
    expect(page.textContent).toContain("4 Oct");
    await click(words.label("Rohit Malhotra"));
    expect(sent).toEqual([]);
    answers.set(`POST ${PATH}`, () => new Response(null, { status: 204 }));
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json(FOUND));
    await click(words.confirm);
    expect(sent).toEqual([{ path: PATH, body: { noted_at: NOTED } }]);
    expect(page.textContent).not.toContain(rows.wrongNumber);
    expect(button(words.confirm)).toBeUndefined();
  });

  it("says why it was refused in its question, and sends again only the note it asked about", async () => {
    await shown({ number_wrong_at: NOTED });
    await click(words.label("Rohit Malhotra"));
    // Noted again by another as this was sent.
    answers.set(`GET /api/clients/${PERSON}/attribution`, () =>
      Response.json({ ...FOUND, number_wrong_at: "2026-10-09T06:30:00.000Z" }),
    );
    await click(words.confirm);
    expect(document.body.textContent).toContain(leadCopy.errors.unknown);
    expect(page.textContent).toContain("9 Oct");
    await click(words.confirm);
    expect(sent.map(({ body }) => body)).toEqual([{ noted_at: NOTED }, { noted_at: NOTED }]);
  });

  it("is said nowhere where there is none", async () => {
    await shown({});
    expect(page.textContent).not.toContain(rows.wrongNumber);
    expect(button(words.label("Rohit Malhotra"))).toBeUndefined();
  });
});

describe("How they found us", () => {
  it("shows the channel and touches, keeps what they told ops, and stops their sharing", async () => {
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json(FOUND));
    answers.set(`POST /api/clients/${PERSON}/heard-from`, () => new Response(null, { status: 204 }));
    answers.set(`POST /api/clients/${PERSON}/stop-sharing`, () => new Response(null, { status: 204 }));
    await show(createElement(FoundUs, { clientId: PERSON, name: "Rohit Malhotra" }));

    expect(page.textContent).toContain("Society activations");
    expect(page.textContent).toContain(copy.link("Green Valley Towers"));
    expect(page.textContent).toContain("gurgaon-search");

    await click(`Change ${copy.rows.heardFrom}`);
    fill(copy.rows.heardFrom, "youtube");
    await click("Save");
    expect(sent.at(-1)).toEqual({ path: `/api/clients/${PERSON}/heard-from`, body: { heard_from: "youtube" } });

    await click(copy.stopping.label("Rohit Malhotra"));
    await click(copy.stopping.confirm);
    expect(sent.at(-1)).toEqual({ path: `/api/clients/${PERSON}/stop-sharing`, body: null });
  });

  it("offers the tag only to who may make one, over what was recorded", async () => {
    const tag = {
      link_id: LINK,
      link_name: "Palm Court",
      channel: "society",
      by: "asha@maneman.in",
      at: "2026-09-21T06:30:00.000Z",
      reached_at: "2026-09-19T06:30:00.000Z",
    };
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json({ ...FOUND, tag }));
    answers.set(`GET /api/clients/${PERSON}/link-tag/links`, () =>
      Response.json({
        links: [
          {
            id: LINK,
            name: "Palm Court",
            kind: "society",
            code: "PC2345",
            city: null,
            created_at: "2026-09-01T06:30:00.000Z",
            retired_at: "2026-09-10T06:30:00.000Z",
          },
        ],
      }),
    );
    await show(createElement(FoundUs, { clientId: PERSON, name: "Rohit Malhotra" }));
    const recorded = copy.touch("Society activations", copy.link("Green Valley Towers"), "19 Sep");
    expect(page.textContent).toContain(copy.touch("Society activations", copy.link("Palm Court"), "19 Sep"));
    expect(page.textContent).toContain(copy.tagging.by("asha@maneman.in", "21 Sep"));
    expect(page.textContent).toContain(copy.tagging.was(recorded));

    await click(copy.tagging.again);
    expect(document.body.textContent).toContain(linksCopy.states.retired);
    // The link they are on already is nothing to save.
    expect(button(copy.tagging.save)?.disabled ?? button(copy.tagging.save)?.ariaDisabled).toBeTruthy();
  });

  /** The row of how they heard of us, as it reads before Change. */
  const heardRow = async (over: object) => {
    answers.set(`GET /api/clients/${PERSON}/attribution`, () => Response.json({ ...FOUND, ...over }));
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    await show(createElement(FoundUs, { clientId: PERSON, name: "Rohit Malhotra" }));
    const label = [...page.querySelectorAll("span")].find((each) => each.textContent === copy.rows.heardFrom);
    return label?.parentElement?.textContent ?? "";
  };

  it("keeps how they heard of us as it was while they are tagged to a link of another channel", async () => {
    const tag = {
      link_id: LINK,
      link_name: "September letter",
      channel: "email",
      by: "asha@maneman.in",
      at: "2026-09-21T06:30:00.000Z",
      reached_at: "2026-09-19T06:30:00.000Z",
    };
    const called = { ...FOUND.first_touch, via: "call", channel: "referral", link_name: null, utm_campaign: null };
    const row = await heardRow({ attributed_channel: "referral", first_touch: called, tag });
    expect(row).toContain("Friend or family");
    expect(row).not.toContain(copy.byChannel("Friend or family"));
    expect(await heardRow({ attributed_channel: "organic_search", tag })).toContain(copy.byChannel("Google"));
  });

  it("fills how they heard of us from their channel until ops ask, and never over an answer kept", async () => {
    expect(await heardRow({})).toContain(copy.byChannel("Society event"));
    expect(await heardRow({ attributed_channel: "meta_ads" })).toContain(copy.byChannel("Instagram or Facebook"));
    for (const attributed_channel of ["direct", "whatsapp", null]) {
      expect(await heardRow({ attributed_channel })).toContain(copy.notAsked);
    }
    const kept = await heardRow({ heard_from: "friend", heard_from_at: "2026-09-21T06:30:00.000Z" });
    expect(kept).toContain("Friend or family");
    expect(kept).not.toContain("not asked");
  });

  it("reads as their answer where they gave it on the call that brought them", async () => {
    const called = { ...FOUND.first_touch, via: "call", link_name: null };
    const told = await heardRow({ first_touch: called });
    expect(told).toContain("Society event");
    expect(told).not.toContain("not asked");
    for (const [channel, said] of [
      ["direct", "Already knew us"],
      ["organic_social", "Social media"],
    ] as const) {
      const row = await heardRow({ first_touch: { ...called, channel }, attributed_channel: channel });
      expect(row).toContain(said);
      expect(row).not.toContain(copy.notAsked);
    }
    // A call no one put under a channel says nothing of it.
    expect(await heardRow({ first_touch: { ...called, channel: "phone" }, attributed_channel: "phone" })).toContain(
      copy.notAsked,
    );
    // A friend's invite settled their channel after the call, so nobody has asked them that.
    expect(await heardRow({ first_touch: called, attributed_channel: "referral" })).toContain(
      copy.byChannel("Friend or family"),
    );
  });

  it("closes where Save is pressed on the one their channel gives, and sends nothing", async () => {
    await heardRow({ attributed_channel: "meta_ads" });
    await click(`Change ${copy.rows.heardFrom}`);
    const before = sent.length;
    await click("Save");
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(sent).toHaveLength(before);
  });

  it("keeps what they said on the call where Save is pressed on it, and sends nothing", async () => {
    const called = { ...FOUND.first_touch, via: "call", link_name: null, channel: "direct" };
    await heardRow({ first_touch: called, attributed_channel: "direct" });
    await click(`Change ${copy.rows.heardFrom}`);
    const before = sent.length;
    await click("Save");
    expect(page.textContent).not.toContain(copy.errors.heard_from);
    expect(page.textContent).toContain("Already knew us");
    expect(page.querySelector("select")).toBeNull();
    expect(sent).toHaveLength(before);
  });

  it("offers Not asked yet only while no answer is kept", async () => {
    const choices = () => [...(box(copy.rows.heardFrom) as HTMLSelectElement).options].map((each) => each.text);
    answers.set(`GET /api/clients/${PERSON}/attribution`, () =>
      Response.json({ ...FOUND, attributed_channel: "direct" }),
    );
    await show(createElement(FoundUs, { clientId: PERSON, name: "Rohit Malhotra" }));
    await click(`Change ${copy.rows.heardFrom}`);
    expect(choices()).toContain(copy.notAsked);

    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    answers.set(`GET /api/clients/${PERSON}/attribution`, () =>
      Response.json({ ...FOUND, heard_from: "google", heard_from_at: "2026-09-21T06:30:00.000Z" }),
    );
    await show(createElement(FoundUs, { clientId: PERSON, name: "Rohit Malhotra" }));
    await click(`Change ${copy.rows.heardFrom}`);
    expect(choices()).not.toContain(copy.notAsked);
  });
});

describe("A lead from a call", () => {
  it("is saved under the channel Care picked", async () => {
    answers.set("POST /api/leads/call", () => Response.json({ person_id: PERSON, known: false }));
    const taken: unknown[] = [];
    await show(
      createElement(CallLead, {
        onTaken: (done) => {
          taken.push(done);
        },
      }),
    );

    await click(copy.call.open);
    fill(copy.call.name, "Vikram Rao");
    fill(copy.call.mobile, "9811113333");
    fill(copy.call.channel, "society");
    await click(copy.call.save);

    expect(sent).toEqual([
      { path: "/api/leads/call", body: { name: "Vikram Rao", mobile: "9811113333", channel: "society" } },
    ]);
    expect(taken).toEqual([{ personId: PERSON, known: false }]);
  });

  // The pincode is their city until they give an address (docs/decisions/0307-the-people-rulings.md).
  it("sends the pincode given, and waits for one it can read before it sends anything", async () => {
    answers.set("POST /api/leads/call", () => Response.json({ person_id: PERSON, known: false }));
    await show(createElement(CallLead, { onTaken: () => undefined }));

    await click(copy.call.open);
    fill(copy.call.name, "Vikram Rao");
    fill(copy.call.mobile, "9811113333");
    fill(copy.call.channel, "society");
    fill(copy.call.pincode, "0122");
    await click(copy.call.save);
    expect(sent).toEqual([]);
    expect(box(copy.call.pincode).getAttribute("aria-invalid")).toBe("true");
    fill(copy.call.pincode, "122018");
    await click(copy.call.save);

    expect(sent).toEqual([
      {
        path: "/api/leads/call",
        body: { name: "Vikram Rao", mobile: "9811113333", channel: "society", pincode: "122018" },
      },
    ]);
  });

  it("says on the page what it took, with the way to their record, until the next", async () => {
    await show(createElement(CallTakenLine, { taken: { personId: PERSON, known: true } }));

    expect(page.textContent).toContain(copy.call.known);
    const record = [...page.querySelectorAll("a")].find((each) => each.textContent === copy.call.open_client);
    expect(record?.getAttribute("href")).toBe(`/clients/${PERSON}/referrals`);
  });
});

describe("A cost typed on Spend", () => {
  it("says at the campaign that the ad account has given that day's cost already", async () => {
    answers.set("GET /api/spend", () =>
      Response.json({
        entries: [],
        cities: ["Gurgaon"],
        channels: ["google_ads", "meta_ads"],
        first_day: "2025-09-01",
        today: "2026-09-21",
      }),
    );
    answers.set("POST /api/spend", () =>
      Response.json(
        { error: { code: "invalid_request", request_id: "request-1", fields: ["campaign"] } },
        { status: 400 },
      ),
    );
    await show(createElement(SpendScreen));
    await click(spendCopy.addOne);
    fill(spendCopy.campaign, "gurgaon-search");
    fill(spendCopy.amount, "1250");
    await click(spendCopy.add);

    expect(sent.at(-1)?.body).toMatchObject({ campaign: "gurgaon-search", amount: 125000 });
    const campaign = box(spendCopy.campaign);
    expect(campaign.getAttribute("aria-invalid")).toBe("true");
    const said = (campaign.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id));
    expect(said.map((each) => each?.textContent)).toContain(spendCopy.errors.campaign);
  });
});

describe("A spend import", () => {
  it.each([
    ["how many rows it took", 2, "2 rows imported."],
    ["how many the ad account had given already", 1, "1 row imported. 1 already in."],
  ])("says %s once the list is read again", async (_, added, said) => {
    answers.set("GET /api/spend", () =>
      Response.json({
        entries: [],
        cities: ["Gurgaon"],
        channels: ["google_ads", "meta_ads"],
        first_day: "2025-09-01",
        today: "2026-09-21",
      }),
    );
    answers.set("POST /api/spend/import", () => Response.json({ added }));
    await show(createElement(SpendScreen));
    await click(spendCopy.importOne);

    const file = box(spendCopy.import.file) as HTMLInputElement;
    const csv = [
      "Campaign report",
      "Day,Campaign,Cost",
      "2026-09-19,gurgaon-search,1250.00",
      "2026-09-20,brand,300.00",
    ];
    Object.defineProperty(file, "files", {
      configurable: true,
      value: [new File([csv.join(String.fromCharCode(10))], "campaigns.csv")],
    });
    await act(async () => {
      file.dispatchEvent(new Event("change", { bubbles: true }));
      await answered();
    });
    await click(spendCopy.import.submit);

    expect(sent.at(-1)?.path).toBe("/api/spend/import");
    expect(plain(document.body.textContent)).toContain(said);
  });

  it("says one entry was added, once it is sent with an amount", async () => {
    const when = { month: "2026-09", spent_date: "2026-09-21", entered_at: "2026-09-21T06:30:00.000Z" };
    const what = { city: null, channel: "google_ads", campaign: null, amount: 125_000, note: null, source: "manual" };
    const from = { link_id: null, cost_line: null, entered_by: "growth@maneman.test" };
    const entry = { id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e61", ...when, ...what, ...from };
    answers.set("GET /api/spend", () =>
      Response.json({
        entries: [],
        cities: ["Gurgaon"],
        channels: ["google_ads", "meta_ads"],
        first_day: "2025-09-01",
        today: "2026-09-21",
      }),
    );
    answers.set("POST /api/spend", () => Response.json(entry));
    await show(createElement(SpendScreen));
    await click(spendCopy.addOne);
    const before = sent.length;
    await click(spendCopy.add);
    expect(sent).toHaveLength(before);
    fill(spendCopy.amount, "1250");
    await click(spendCopy.add);
    expect(sent.at(-1)?.path).toBe("/api/spend");
    expect(document.querySelector("[data-messages]")?.textContent).toContain(SAID.added);
  });
});
