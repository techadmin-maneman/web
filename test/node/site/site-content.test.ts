// The site's content file and the publish gate that guards production.

import { LEGAL_VERSIONS } from "../../../src/config/legal-versions.ts";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { GUARANTEE } from "@maneman/web-kit/guarantee";
import { describe, expect, it } from "vitest";
import { booking as appBooking, change as appChange } from "../../../apps/app/src/content.ts";
import { DESIGN_PLACEHOLDERS, type PlaceholderBlockName } from "../../../site/src/content/design-placeholders.ts";
import { guides } from "../../../site/src/content/guides.ts";
import * as hairSystems from "../../../site/src/content/hair-systems.ts";
import { referral } from "../../../site/src/content/referral.ts";
import * as site from "../../../site/src/content/site.ts";
import { siteEnvironment } from "../../../site/src/lib/environment.ts";
import { colourOf } from "../../../packages/brand/colours.ts";
import { HOUSE_CARD, HOUSE_CARD_PAGE, HOUSE_CARD_VERSION } from "../../../site/src/lib/invite.ts";
import { LINK_CARD, LINK_CARD_LOGO_WIDTH, LINK_CARD_VERSION } from "../../../site/src/lib/link-card.ts";
import { publishProblems } from "../../../site/src/lib/publish-gate.ts";
import { headersFile, robotsFile } from "../../../site/src/lib/static-files.ts";
import { fill, withLinks } from "../../../site/src/lib/text.ts";
import { PRESETS } from "../../../src/config/presets.ts";
import { COPY_LONG_EDGE_PX, MAX_COPY_BYTES } from "../../../src/config/tryon.ts";
import { DELETION_DECIDED_WITHIN_DAYS } from "../../../src/policy/account-deletion.ts";
import { FREE_CHANGE_NOTICE_HOURS } from "../../../src/policy/moving-a-visit.ts";
import { NO_SHOW_WAIT_MIN } from "../../../src/policy/no-show.ts";
import { CIN } from "../../../src/policy/suppliers.ts";
import { plain } from "../front-ends/plain-text.ts";

const BLOCKS: Record<PlaceholderBlockName, { publish: boolean }> = {
  whatsapp: site.whatsapp,
  heroFootage: site.heroFootage,
  norwoodPhotos: site.norwoodPhotos,
  teaserPair: site.teaserPair,
  stepPhotos: site.stepPhotos,
  founderNote: site.founderNote,
  privacy: site.legalPages.privacy,
  terms: site.legalPages.terms,
};
const APPROVED = Object.fromEntries(
  Object.entries(site.notices).map(([name, notice]) => [name, { ...notice, approved: true }]),
);
const LEGAL_APPROVED = { privacy: { approved: true }, terms: { approved: true } };

/** Every word of a legal page, as one text: its opening, each clause with its run-in heading, and its table. */
function textOf(page: site.LegalPage): string {
  const words = (block: site.LegalBlock): string[] =>
    "paragraph" in block
      ? [block.paragraph]
      : "lines" in block
        ? [...block.lines]
        : [block.lead ?? "", block.text, ...(block.items ?? []).flatMap(words)];
  const annex = page.annex === undefined ? [] : [page.annex.heading, ...page.annex.rows.flat(), page.annex.note];
  return plain(
    [...page.intro, ...page.sections.flatMap((section) => section.blocks.flatMap(words)), ...annex].join(" "),
  );
}

/** A legal page whose text is real, as counsel would hand it over. */
function realPage(page: site.LegalPage): site.LegalPage {
  return { ...page, publish: true, sections: [{ heading: "Real", blocks: [{ paragraph: "Real text." }] }] };
}

/** Every file name mentioned anywhere in the content. */
function filesIn(value: unknown): string[] {
  if (typeof value === "string") return /\.(jpg|mp4)$/.test(value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(filesIn);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(filesIn);
  return [];
}

/** Where a file named in the content is, as site/src/lib/images.ts finds it, or null. */
function assetPath(file: string): string | null {
  for (const folder of ["site/src/assets", "design/assets"]) {
    if (existsSync(`${folder}/${file}`)) return `${folder}/${file}`;
  }
  return null;
}

describe("content", () => {
  // A narrow line breaks between words, never inside a value: "60 minutes", "25 October 2026", "Rs. 2,000", "+91 …".
  // The notices are the backend's records, never edited once published: /notices keeps their values whole as it draws.
  // So do the legal pages, counsel's words as counsel wrote them (LegalPage.astro), and the footer, whose numbers are
  // web-kit's, written with plain spaces for every other use.
  it("keeps each value on one line: a figure with its unit, a date's parts, and Rs. or +91 with its figure", () => {
    const {
      notices: _notices,
      noticeSections: _sections,
      legalPages: _legalPages,
      // Read by search engines and chats, not drawn: plain spaces (Site.astro).
      pageDescriptions: _pageDescriptions,
      whatsapp: _whatsapp,
      call: _call,
      ...own
    } = site;
    const { whatsapp: _number, privacy: _privacy, terms: _terms, ...blocks } = BLOCKS;
    const copy = [{ ...own, ...blocks }, referral, guides, hairSystems].map((page) => JSON.stringify(page)).join("");
    const months = "January|February|March|April|May|June|July|August|September|October|November|December";
    const units = "minutes?|hours?|days?|weeks?|months?|years?|am|pm|km|mm|lakh";
    // Each with the words before it, so a failure says where.
    const parted = new RegExp(
      `.{0,30}(?:\\d (?:${units})\\b|\\b\\d{1,2} (?:${months})\\b|(?:${months}) \\d{4}|(?:Rs\\.|\\+91) \\d)`,
      "g",
    );
    expect(copy.match(parted) ?? []).toEqual([]);
  });

  // The build keeps a published number whole (scripts/lib/site-words.ts): it is still a number to call.
  it("links a number to call, written plain or kept whole", () => {
    for (const number of ["+91 90345 72990", "+91\u00a090345\u00a072990"]) {
      expect(withLinks(`Call ${number}.`)).toEqual([
        { text: "Call " },
        { text: number, href: "tel:+919034572990" },
        { text: "." },
      ]);
    }
  });

  it("refers only to images and footage that exist in site/src/assets or design/assets", () => {
    const files = filesIn([site, hairSystems]);
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) expect(assetPath(file), file).not.toBeNull();
  });

  // Every phone downloaded the 2.3 MB film.
  it("gives phones a film under 800 KB, on the home page and each city's", () => {
    const cities = Object.values(site.cityMedia).flatMap((media) => (media === undefined ? [] : [media.hero]));
    for (const footage of [site.heroFootage, ...cities]) {
      const path = assetPath(footage.phoneVideo);
      expect(path).not.toBeNull();
      expect(statSync(path ?? "").size).toBeLessThan(800 * 1024);
    }
  });

  it("offers the backend’s six looks in its order, each split at its first dot", () => {
    expect(site.looks.map((look) => look.id)).toEqual(PRESETS.map((preset) => preset.id));
    expect(site.looks[0]).toMatchObject({ name: "Side part", detail: "" });
    expect(site.looks[2]).toMatchObject({ name: "Textured crop", detail: "Low fade" });
  });

  // The try-on asked for its photo on a screen of its own, five rows long; now one line links to the full notice.
  it("gives the photo and the gate one line each, linking to the try-on notice on /notices", () => {
    expect(site.notices.photo.line).toEqual({
      says: "By using this photo, you agree to our try-on notice.",
      link: "try-on notice",
      href: "/notices#try-on",
    });
    expect(site.notices.gate.line?.says).toBe("By sending it, you agree to our try-on notice.");
    expect(site.noticeSections["try-on"].rows.map((row) => row.label)).toEqual([
      "Used for",
      "Kept for",
      "Training",
      "Shared with",
      "Marketing",
      "Calls and messages",
      "To withdraw",
    ]);
  });

  // The look goes to WhatsApp, and is shown on the page that proved the number once ready (ADR 0214), so every build
  // shows the notices that say so, which counsel approved and which still keep a client's try-on (ADR 0084).
  it("says on every page of the try-on that the look goes to WhatsApp and is shown here once ready", () => {
    expect([site.notices.photo.version, site.notices.gate.version]).toEqual(["photo-v9", "gate-v9"]);
    expect([site.notices.photo.approved, site.notices.gate.approved]).toEqual([true, true]);
    expect(site.tryOnSendsCopy).toBe(true);
    const terms = textOf(site.legalPages.terms);
    expect(terms).toContain("We will send the simulation to that WhatsApp number, and show it on the Platform");
    expect(terms).toContain(
      "we keep a small copy of your photograph in your Mane Man Account as your “before” photograph",
    );
    expect(terms).not.toMatch(/show it to you again|optional|AILabTools/);
    expect(site.tryOnTeaser.body).toContain("sent privately to your WhatsApp");
    const words = JSON.stringify({ tryOn: site.tryOn, notices: [site.notices.photo, site.notices.gate] });
    expect(words).not.toMatch(/next screen|Download|Drag the handle|hair system/i);
  });

  it("makes the small copy the size the API keeps, as the technician’s camera makes a visit photograph", () => {
    const encoder = readFileSync("packages/web-kit/small-jpeg.ts", "utf8");
    expect(MAX_COPY_BYTES).toBe(250 * 1024);
    expect(encoder).toContain("SMALL_JPEG_BYTES = 250 * 1024");
    expect(encoder).toContain(`SMALL_JPEG_LONG_EDGE = ${String(COPY_LONG_EDGE_PX)}`);
  });

  it("holds every placeholder value the gate knows in each unpublished block, so the gate list stays accurate", () => {
    for (const [name, values] of Object.entries(DESIGN_PLACEHOLDERS) as [PlaceholderBlockName, readonly string[]][]) {
      if (BLOCKS[name].publish) continue;
      const text = JSON.stringify(BLOCKS[name]);
      for (const value of values) expect(text, `${name}: ${value}`).toContain(JSON.stringify(value).slice(1, -1));
    }
  });

  // The site's own lengths, whatever the console books (ADR 0346): a first fit 90 minutes, a service visit 60.
  it("says a consultation is 60 minutes, a first fit 90 and a service visit 60", () => {
    const published = JSON.stringify({ ...site, ...BLOCKS }) + JSON.stringify(referral);
    expect(published).not.toMatch(/forty minutes|about an hour|one hour|ninety minutes · at your table/i);
    expect(plain(site.discretionBand.text)).toMatch(/^90 minutes at your own table/);
    expect(site.howItWorks.steps.map((step) => plain(step.meta))).toEqual([
      "60 minutes · free",
      "90 minutes · at your home",
      "60 minutes · at your home",
    ]);
    expect(plain(site.faq.items[2]?.a ?? "")).toMatch(/About 60 minutes, at your home\.$/);
    expect(plain(site.closing.title)).toBe("The demo takes 60 minutes and costs nothing.");
    expect(plain(referral.consultation.body)).toBe("60 minutes, and free. Or have your fit in the same visit.");
    expect(referral.howItWorks.steps.map((step) => plain(step.lead))).toEqual([
      "60 minutes. Completely confidential.",
      "90 minutes. Real-time transformation. Be the Main Man, again!",
      "No trips to the salon. We come to you.",
    ]);
    expect(plain(site.norwood.restored)).toBe("From these to this in 90 minutes.");
  });

  // ADR 0387: "hair patch", where ADR 0103 had "hair system"; and its "100% real human hair".
  it("says hair patch, never hair system, and calls the hair 100% real human hair", () => {
    const pages = JSON.stringify([site, referral, guides, hairSystems]);
    expect(pages).not.toMatch(/hair system/i);
    // Nowhere is it Remy hair (ADR 0373).
    expect(pages).not.toMatch(/\bremy\b/i);
    expect(site.whatItIs.body).toContain("100% real human hair");
    expect(site.range.intro).toContain("100% real human hair");
    expect(site.whatItIs.body).toMatch(/bonded to the skin\. It is not a wig\.$/);
  });

  // The guide of 6 October 2026 compares them side by side, with no price; how long each lasts is its figure (ADR 0215).
  it("compares the four hair systems on every row", () => {
    for (const row of site.range.rows) expect(row.cells, row.label).toHaveLength(4);
    expect(JSON.stringify(site.range)).not.toMatch(/Rs\.|₹/);
    expect(site.range.rows.find((row) => row.label === "Lasts")?.cells.map(plain)).toEqual([
      "8 months",
      "6 months",
      "6 months",
      "4 months",
    ]);
  });

  // The product guide marks the multi-layer base "Test before promising" and measures no life of its own: the site
  // promises no life in months for any base we fit.
  // The range table gives the guide's own figures (ADR 0215), and so does each hair system's page (ADR 0373); nowhere
  // else says one.
  it("promises no life in months for a base we fit, outside the range table and the hair systems' pages", () => {
    const materials = guides.find((guide) => guide.slug === "hair-patch-materials");
    const fitted = materials?.sections.filter((section) => section.heading !== "What we do not fit, and why");
    expect(fitted).toHaveLength(5);
    const said = JSON.stringify({ fitted, faq: site.faq });
    expect(said).not.toMatch(/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b[^.]*\bmonths?\b/i);
  });

  // The pages say Delhi NCR, and the landing said Gurgaon. The wording is still open (open point 14); until then
  // every page says the same. Search results name the city ops serve.
  it("names one service area on every page, and the city served in search results", () => {
    const pages = JSON.stringify(site) + JSON.stringify(referral);
    expect(pages).not.toContain("Gurgaon only");
    expect(site.pageTitles.home).toContain("in Gurgaon");
    expect(site.pageDescriptions.home).toContain("Gurgaon (Gurugram)");
    expect(referral.waitlist.body).toBe("Delhi NCR only, for now.");
    expect(referral.preview.description).toMatch(/^Home-fitted hair patches across Delhi NCR\./);
  });

  // The company's number, office and Grievance Officer, on every page's foot (ADR 0386), are those its legal pages name.
  it("names the company at the foot as its legal pages do", () => {
    const { name, cin, office, officer, email } = site.registered;
    expect(cin.replace(/^CIN /, "")).toMatch(CIN);
    const plainly = (words: string) => words.replaceAll(",", "");
    const terms = plainly(textOf(site.legalPages.terms));
    expect(terms).toContain(name);
    expect(terms).toContain(plainly(office.replace(/^Registered office: /, "")));
    expect(terms).toContain(`Name: ${plainly(officer)}`);
    expect(terms).toContain(`Email Address: ${email}`);
    const privacy = textOf(site.legalPages.privacy);
    expect(privacy).toContain(`Name: ${plainly(officer)}`);
    expect(privacy).toContain(`Email: ${email}`);
  });

  // Production keeps a result fourteen days (ADR 0039), as the terms say.
  it("keeps the try-on’s result for as long as the terms say", () => {
    expect(textOf(site.legalPages.terms)).toContain("The simulation itself will be kept for 14 (fourteen) days.");
    expect(plain(site.tryOn.sent.privacy)).toBe("We delete it after 14 days.");
    expect(plain(site.tryOn.upload.trust)).toContain("Deleted after 14 days.");
  });

  it("publishes only blocks whose material is real: the business number, the privacy notice and the terms", () => {
    const published = Object.entries(BLOCKS)
      .filter(([, block]) => block.publish)
      .map(([name]) => name);
    expect(published).toEqual([
      "whatsapp",
      "heroFootage",
      "norwoodPhotos",
      "teaserPair",
      "stepPhotos",
      "founderNote",
      "privacy",
      "terms",
    ]);
  });
});

describe("the second copy round", () => {
  const pages = JSON.stringify(site) + JSON.stringify(referral);

  // The FAQ concedes a hand through the hair can tell, so nothing may claim it cannot.
  it("calls the hair 100% real human hair in the hero, and claims nowhere that it is undetectable", () => {
    expect(site.hero.sequence).toContain("100% real human hair.");
    expect(pages).not.toMatch(/undetectable/i);
    expect(site.pageDescriptions.home).toContain("100% real human hair");
    expect(referral.arrival.title).toBe("A hair patch, fitted at home. The demo is free.");
  });

  // The brand's tagline, written as the brand writes it, ends the hero's turning line (ADR 0279).
  it("ends the hero's line on the tagline as the brand writes it, and writes it no other way", () => {
    expect(site.hero.sequence.at(-1)).toBe("Be the Main Man, again!");
    expect(pages).not.toMatch(/Main Man again/);
  });

  // /book and its search snippet opened "He measures your scalp", with nobody for "He" to be.
  it("names who comes on /book and in the try-on before anything is said of them", () => {
    expect(plain(site.booking.intro[0] ?? "")).toMatch(/^In just 60 minutes, a specialist measures/);
    expect(site.pageDescriptions.book).toMatch(
      /^A free demo at home in Gurgaon, 60 minutes long\. A technician measures/,
    );
    expect(JSON.stringify(site.tryOn)).not.toMatch(/\bHe\b/);
  });

  // Only the gate says where the look goes.
  it("leaves where the look goes to the gate", () => {
    const screens = JSON.stringify(site.tryOn);
    expect(screens).not.toMatch(/never shown|privately|for your privacy/i);
    expect(JSON.stringify(site.tryOn.gate)).toContain("WhatsApp");
  });

  // No empty "Preview" box stands in for a look's picture.
  it("draws the looks' pictures only once all six have one, and labels no empty box", () => {
    expect(site.tryOn.looks).not.toHaveProperty("preview");
    expect(site.lookPictures()).toEqual(site.looks.map((look) => `look-${look.id}.jpg`));
    const six = site.looks.map((look) => ({ picture: `${look.id}.jpg` }));
    expect(site.lookPictures(six)).toEqual(site.looks.map((look) => `${look.id}.jpg`));
    expect(site.lookPictures([...six.slice(1), { picture: undefined }])).toBeNull();
  });

  it("says how long the consultation takes, and the one visit without a length ops may change", () => {
    expect(referral.consultation.plan.options.map((option) => plain(option.label))).toEqual([
      "Demo · 60 minutes",
      "Demo and fit",
      "Service my own hair patch",
    ]);
    expect(referral.booked.ready.oneVisit).toBe(
      "Demo and fit at home. Paid through a Razorpay link once you’re fitted.",
    );
  });

  // The site promised a refit or a refund within 14 days; the app's pay step, that the technician stops. The FAQ says
  // first that a client who decides against it before the fit pays nothing, as the one visit's flow has it.
  it("gives the guarantee in one sentence on the home page, in the FAQ and at the app’s pay step", () => {
    const answer = site.faq.items.find((item) => item.q === "What if I don’t like it?")?.a ?? "";
    expect(site.guarantee.text).toBe(GUARANTEE);
    expect(answer.startsWith("Say so before it’s fitted and you pay nothing. Once it’s fitted: ")).toBe(true);
    expect(answer.toLowerCase().endsWith(GUARANTEE.toLowerCase())).toBe(true);
    expect(appBooking.pay.guarantee).toBe(GUARANTEE);
  });

  // No flow books a telephone consultation, so How it works does not offer one.
  it("promises no phone call in How it works", () => {
    expect(JSON.stringify(site.howItWorks)).not.toMatch(/telephon|phone|call/i);
    expect(site.howItWorks.steps.map((step) => step.number)).toEqual(["01", "02", "03"]);
    expect(site.stepPhotos.images).toHaveLength(site.howItWorks.steps.length);
  });

  // "for just" sneered. The table gives a transplant's and medication's typical costs, never ours (ADR 0213).
  it("compares without a sneer, and gives no price of ours", () => {
    expect(site.comparison.intro).toBe("How a hair patch compares.");
    expect(JSON.stringify(site.comparison)).not.toMatch(/\bjust\b/);
    expect(site.comparison.rows[0]?.cells.map((cell) => plain(String(cell)))).toEqual([
      "Rs. 1.2–3 lakh, very often repeated",
      "Rs. 20,000–50,000 a year, for life",
      "Quoted free, before anything is fitted",
    ]);
    expect(JSON.stringify(site.comparison.rows.map((row) => row.cells[2]))).not.toMatch(/Rs\.|₹/);
  });
});

describe("the legal pages", () => {
  const pages = [site.legalPages.privacy, site.legalPages.terms];
  const versions = new Map([
    [site.legalPages.privacy, LEGAL_VERSIONS.privacy],
    [site.legalPages.terms, LEGAL_VERSIONS.terms],
  ]);

  // Counsel's documents, each blank filled: the company is Mane Man Private Limited, and the try-on is YouCam's.
  it("name the company and its services, with no blank or bracket of the draft left", () => {
    for (const page of pages) {
      const text = textOf(page);
      expect(page.sections.length, page.title).toBeGreaterThan(10);
      for (const section of page.sections) expect(section.heading, page.title).not.toBe("");
      expect(text, page.title).toContain("Mane Man Private Limited");
      expect(text, page.title).not.toMatch(/Grooming Services|AlLabTools|AILabTools|\[●\]|\[|\]/);
      expect(page.version, page.title).toEqual({ number: versions.get(page), date: expect.any(String) as string });
    }
    expect(textOf(site.legalPages.privacy)).toContain("YouCam (Perfect Corp), for the virtual try-on");
  });

  it("say Customer Care may read a message's tone with automated tools, and be told of messages on their phones", () => {
    const privacy = textOf(site.legalPages.privacy);
    expect(privacy).toContain(
      "for which we may use automated tools, including artificial intelligence, to assess a message’s tone",
    );
    expect(privacy).toContain(
      "may be notified of the messages you send us, with a preview of their content, on the phones they use for their work",
    );
  });

  // PostHog measures the site and the app (docs/decisions/0365-posthog.md): named, what it is told, and how to stop.
  it("name PostHog, say what a recording hides, and how to stop it on the site and in the app", () => {
    const privacy = textOf(site.legalPages.privacy);
    expect(privacy).toContain("PostHog, for measuring how the Platform is used");
    expect(privacy).toContain("Everything you type is hidden");
    expect(privacy).toContain("your name and phone number, so that our team can find your visits when they help you");
    expect(privacy).toContain("never your address");
    expect(privacy).toContain("decline cookies on our cookie bar");
    expect(privacy).toContain("turn off “Help improve the app” in Profile, under Privacy and messages");
  });

  it("name the Grievance Officer, how to reach them, and how soon a complaint is answered", () => {
    for (const page of pages) {
      expect(textOf(page), page.title).toContain("Name: Adwate Kumar");
      expect(textOf(page), page.title).toContain("Designation: Co-founder and COO");
      expect(textOf(page), page.title).toContain("grievance@maneman.in");
    }
    const terms = textOf(site.legalPages.terms);
    expect(terms).toContain("Mobile: +91 90079 73247");
    expect(terms).toContain("acknowledge your complaint within 48 (forty-eight) hours");
    expect(terms).toContain("resolve it within 30 (thirty) days");
    expect(textOf(site.legalPages.privacy)).toContain(
      "Address: D-13 Ground Floor, CC Colony, Malka Ganj, Delhi 110007",
    );
  });

  // What the terms promise is what the app does: the free-change notice and the no-show wait are its own defaults.
  it("say what the app does: paid when booked, free changes until the notice, a 15-minute wait, refunds in 5 to 7 days", () => {
    const terms = textOf(site.legalPages.terms);
    expect(terms).toContain("at the time of making the booking, through the Platform or by a payment link");
    expect(terms).toContain("through UPI, credit cards, debit cards, net banking, or wallets, on the Platform");
    expect(terms).not.toContain("by UPI to Mane Man");
    expect(terms).not.toContain("Mane Man’s account");
    expect(terms).toContain("the Technician should never be paid any amount");
    expect(terms).toContain(`Until ${String(FREE_CHANGE_NOTICE_HOURS)} (twenty-four) hours before the time slot`);
    expect(Object.values(NO_SHOW_WAIT_MIN)).toEqual([15, 15, 15, 15]);
    expect(terms).toContain("within 15 minutes of the booking time");
    expect(site.legalPages.terms.annex?.rows.map((row) => row.map(plain))).toEqual([
      ["More than 24 hours", "0%"],
      ["24 hours or less", "Up to 100%"],
      [expect.stringContaining("15 minutes") as string, "Up to 100%"],
    ]);
    expect(terms).toContain("The Free Visit can be availed only once per individual.");
    expect(terms).toContain("confirmation of the booking via WhatsApp or SMS");
    expect(terms).toContain("5 (five) to 7 (seven) working days");
    expect(plain(appChange.cancel.refund("Rs. 1", "UPI"))).toContain("5 to 7 working days");
    expect(DELETION_DECIDED_WITHIN_DAYS).toBe(30);
    expect(textOf(site.legalPages.privacy)).toContain(
      "Mane Man may take up to 30 (thirty) working days to process your request",
    );
  });

  it("point the guarantee and the wear clause to the aftercare policy, and promotions to their own terms", () => {
    const terms = textOf(site.legalPages.terms);
    expect(terms.match(/https:\/\/maneman\.in\/aftercare/g)).toHaveLength(2);
    expect(terms).toContain("these Terms prevail over the terms of any promotional offer");
    expect(terms).toContain("https://maneman.in/offer-terms");
  });

  it("keep the hair patch dry for as long in the terms' guarantee as in the aftercare policy", () => {
    const hours = (page: site.LegalPage, said: RegExp) => said.exec(textOf(page))?.[1];
    const guarantee = hours(
      site.legalPages.terms,
      /sweating heavily within the first ([^)]*?) hours of adhesive bonding/,
    );
    expect(guarantee).toBe("48");
    expect(hours(site.legalPages.aftercare, /your scalp dry for ([^:]*?) hours after it is bonded/)).toBe(guarantee);
  });
});

describe("the publish gate", () => {
  // ADR 0104: production can no longer show the approved v1 pair, which promised the look on screen; the try-on's new
  // notices, the city hero's line, the privacy policy, the terms, the aftercare policy and the offer terms are
  // approved, so nothing holds production's build.
  it("lets production build: every published block is real, and every notice and legal page approved", () => {
    expect(publishProblems()).toEqual([]);
    expect(publishProblems(undefined, APPROVED, undefined, LEGAL_APPROVED)).toEqual([]);
  });

  // The pages' wording for the apps is a draft until counsel signs it off.
  it("stops a legal page whose wording is not approved", () => {
    const legal = { ...LEGAL_APPROVED, terms: { approved: false } };
    expect(publishProblems(undefined, APPROVED, undefined, legal)).toEqual([
      "the terms page’s wording is not approved",
    ]);
  });

  it("stops a notice that is not approved", () => {
    const notices = { ...APPROVED, consultation: { ...site.notices.consultation, approved: false } };
    expect(publishProblems(undefined, notices, undefined, LEGAL_APPROVED)).toEqual([
      "the consultation notice (referral-consultation-v2) is not approved",
    ]);
  });

  it("stops a published block that still holds the design’s placeholder material", () => {
    const blocks = {
      ...BLOCKS,
      norwoodPhotos: { ...site.norwoodPhotos, images: [{ file: "nw-3.jpg", alt: "The design’s stage III" }] },
      privacy: realPage(site.legalPages.privacy),
      terms: realPage(site.legalPages.terms),
    };
    const problems = publishProblems(blocks, APPROVED, undefined, LEGAL_APPROVED);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^norwoodPhotos is published but still holds the design’s placeholder material: /);
    expect(problems[0]).toContain("nw-3.jpg");
  });

  it("lets a published block through once its material is replaced", () => {
    const blocks = {
      ...BLOCKS,
      norwoodPhotos: { ...site.norwoodPhotos, publish: true, images: [{ file: "stage-3.jpg", alt: "A real stage" }] },
      privacy: realPage(site.legalPages.privacy),
      terms: realPage(site.legalPages.terms),
    };
    expect(publishProblems(blocks, APPROVED, undefined, LEGAL_APPROVED)).toEqual([]);
  });

  it("ignores unpublished blocks: they do not render in production", () => {
    const blocks = {
      ...BLOCKS,
      privacy: realPage(site.legalPages.privacy),
      terms: realPage(site.legalPages.terms),
    };
    expect(publishProblems(blocks, APPROVED, undefined, LEGAL_APPROVED)).toEqual([]);
  });
});

describe("site helpers", () => {
  it("fills content holes and leaves unknown ones", () => {
    expect(fill("not yet in {city}.", { city: "Mumbai" })).toBe("not yet in Mumbai.");
    expect(fill("{unknown}", {})).toBe("{unknown}");
  });

  it("keeps staging and local out of search engines, and only them", () => {
    expect(headersFile(false, "default-src 'self'")).toContain("X-Robots-Tag: noindex");
    expect(robotsFile(false)).toContain("Disallow: /");
    expect(headersFile(true, "default-src 'self'")).not.toContain("X-Robots-Tag");
    expect(robotsFile(true)).toContain("Allow: /");
  });

  it("refuses an unknown build environment", () => {
    expect(siteEnvironment("staging")).toBe("staging");
    expect(() => siteEnvironment(undefined)).toThrow(/MM_ENV must be one of local, staging, production/);
  });

  // REQ-S3-05: every word a visitor or a screen reader meets is in the content files.
  it("leaves no label, alternative text or site name written in a component", () => {
    const components = [
      "site/src/components",
      "site/src/components/home",
      "site/src/layouts",
      "site/src/islands",
      "site/src/islands/tryon",
      "site/src/islands/invite",
      "site/src/pages",
    ].flatMap((dir) =>
      readdirSync(dir)
        .filter((name) => /\.(astro|tsx)$/.test(name))
        .map((name) => `${dir}/${name}`),
    );
    for (const path of components) {
      const text = readFileSync(path, "utf8");
      expect(text, path).not.toMatch(/\b(aria-label|alt|title|placeholder)="[A-Za-z]/);
      expect(text, path).not.toMatch(/property="og:(site_name|image:alt)" content="[A-Za-z]/);
    }
  });

  it("keeps the hash-route redirects for links built on v2", () => {
    const home = readFileSync("site/src/pages/index.astro", "utf8");
    expect(home).toContain('location.hash === "#tryon"');
    expect(home).toContain('location.hash === "#book"');
  });

  // REQ-S8-03: chats cache a preview by its address, so the house card replaced at the same path needs a new version.
  it("gives the house card a new version whenever either of its files changes", () => {
    const CARDS: Record<number, string> = {
      1: "3becedf10d96f13d6bb0c144ed904f4d81b5ffb835523e5c9e7f43609a2d6302",
      // The referral card's gilt rule and lockup (scripts/build/make-house-card.ts).
      2: "d40596cbd613caf7083f6bee3ecf8f399b932fb3f4088ab4d8a91e485d89aa5a",
      // One field of the deep ink with the mark and wordmark at its centre, with no photographs to wait for.
      3: "8a2fb1e218698abce3ad056efd570369884a99df508da47f5379e05fc9280893",
      // The new logo (docs/decisions/0409-the-new-logo.md).
      4: "a8a54cd07640985a922868bcc658451fd011b8cc04fb03fd03836b9f1fa1f6af",
    };
    const file = createHash("sha256").update(readFileSync("site/public/images/invite-house.jpg")).digest("hex");
    expect(file, "invite-house.jpg changed: raise HOUSE_CARD_VERSION and record the new file here").toBe(
      CARDS[HOUSE_CARD_VERSION],
    );
    expect(HOUSE_CARD).toBe(`/images/invite-house.jpg?v=${String(HOUSE_CARD_VERSION)}`);
  });

  // The card is the invite page's largest paint on a phone; previews keep the JPEG every chat reads. The WebP is made
  // with the JPEG (scripts/build/make-house-card.ts), so a new card changes both, under one new version.
  it("draws the house card on the invite's page from its WebP, the lighter file, under the same version", () => {
    const PAGE_CARDS: Record<number, string> = {
      3: "5b915b7e5fa58f24838a53d61f926d00ef963ce4ae927f96973b821cdbe62bb7",
      4: "2f343a6f078bb2f89bab24d6e17bfb9e974a3e9c7233caeeb816b4b549c77071",
    };
    const file = createHash("sha256").update(readFileSync("site/public/images/invite-house.webp")).digest("hex");
    expect(file, "invite-house.webp changed: make both files again, raise HOUSE_CARD_VERSION and record them").toBe(
      PAGE_CARDS[HOUSE_CARD_VERSION],
    );
    expect(HOUSE_CARD_PAGE).toBe(`/images/invite-house.webp?v=${String(HOUSE_CARD_VERSION)}`);
    const webp = statSync("site/public/images/invite-house.webp").size;
    expect(webp).toBeLessThan(statSync("site/public/images/invite-house.jpg").size / 2);
  });

  // The card a shared page shows is drawn at build time (site/src/lib/brand-images.ts): the logo, so wide, on the ink.
  it("gives the card a shared page shows a new version whenever it is drawn another way", () => {
    const DRAWN: Record<number, string> = {
      2: "8ece004336f1868c694f56e20ce213ada823f7dd06d9065fff111e4a2a5c99ac",
    };
    const ink = colourOf("--ink", readFileSync("packages/brand/tokens.css", "utf8"));
    const card = createHash("sha256")
      .update(readFileSync("design/brand/logo-gilt.svg"))
      .update(`${String(LINK_CARD_LOGO_WIDTH)}${ink}`)
      .digest("hex");
    expect(card, "the card changed: raise LINK_CARD_VERSION and record it here").toBe(DRAWN[LINK_CARD_VERSION]);
    expect(LINK_CARD).toBe(`/og.png?v=${String(LINK_CARD_VERSION)}`);
  });
});
