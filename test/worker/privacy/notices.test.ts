import { describe, expect, it } from "vitest";
import {
  AD_SHARING_GATE_NOTICES,
  BOOKING_NOTICES,
  CONSULTATION_NOTICES,
  CURRENT_NOTICE,
  NAMING_NOTICES,
  NOTICES,
  REMINDER_NOTICE,
  NOTICE_SECTIONS,
  findNotice,
  switchNotice,
} from "../../../src/config/notices.ts";
import { WHATSAPP_FORM_NOTICES } from "../../../src/config/notices-in-whatsapp.ts";
import { sha256Hex } from "../../../src/lib/hash.ts";
import { KEEPING_NOTICES } from "../../../src/policy/kept-try-ons.ts";

/**
 * A consent row names the notice version the person saw, so a published text
 * must never change. To change wording, add a new version; never edit these.
 */
const PUBLISHED: Readonly<Record<string, string>> = {
  "booking-v1": "bab5f35d9d89e47079ccfbb4870c09083d4f3ea8916dd89fec644381bfb9eb45",
  "photo-v1": "d56c9dbe62b567e03e09036a14c5654d5345be17ec00bf78adc54a34758cb631",
  "gate-v1": "4f07c8a8313d5a1b58d2a9f98471078c9040f90a321606c5082ad5a723d25f5c",
};

describe("consent notices", () => {
  it.each(Object.entries(PUBLISHED))("%s is unchanged since it was published", async (version, hash) => {
    const notice = findNotice(version);
    expect(notice).toBeDefined();
    expect(await sha256Hex(JSON.stringify(notice?.text))).toBe(hash);
  });

  it("has unique versions, and a current version for every purpose that exists", () => {
    const versions = NOTICES.map((notice) => notice.version);
    expect(new Set(versions).size).toBe(versions.length);
    for (const [purpose, version] of Object.entries(CURRENT_NOTICE)) {
      expect(findNotice(version)?.purpose).toBe(purpose);
    }
  });

  // ADR 0104: the look goes to WhatsApp only, so the try-on shows only notices that say so, and they still keep a
  // client's try-on (ADR 0084). No published version says it: the published v1 promised the result on screen.
  it("shows the try-on's notices that send the look to WhatsApp, which keep a client's try-on", () => {
    const photo = findNotice(CURRENT_NOTICE.tryon_photo);
    const gate = findNotice(CURRENT_NOTICE.result_delivery);
    expect([photo?.version, gate?.version]).toEqual(["photo-v9", "gate-v9"]);
    expect(photo?.text.join(" ")).toContain("we send to the WhatsApp number you give and show here once it’s ready");
    expect(gate?.text.join(" ")).toContain("show here once it’s ready");
    expect(gate?.text.join(" ")).not.toContain("next screen");
    expect(KEEPING_NOTICES).toContain(CURRENT_NOTICE.tryon_photo);
    expect(Object.keys(PUBLISHED)).not.toContain(CURRENT_NOTICE.tryon_photo);
  });

  // V3 said the photograph reached nobody outside Mane Man and was kept thirty days; only YouCam's own copy is now.
  // Since v7 the photo and the gate are one line each, linking to the try-on's section of /notices (ADR 0219).
  it("names who the try-on's photograph reaches, says it goes within the hour, and what stays for 14 days", () => {
    const photo = findNotice(CURRENT_NOTICE.tryon_photo)?.text ?? [];
    const gate = findNotice(CURRENT_NOTICE.result_delivery)?.text ?? [];
    expect(photo).toContain(
      "Shared with: YouCam (Perfect Corp), which makes the look and keeps its copy of your photo for 30 days; WhatsApp, which delivers it; and Meta and Google, as below.",
    );
    expect(photo.find((line) => line.startsWith("Kept for: "))).toMatch(/^Kept for: An hour, then deleted/);
    expect(gate.join(" ")).toContain("The small copy stays with your look for 14 days at most.");
    // The photo and the gate record the section /notices shows.
    expect(gate.slice(1)).toEqual(NOTICE_SECTIONS["try-on"].rows.map((row) => `${row.label}: ${row.says}`));
    expect(photo.slice(1)).toEqual(gate.slice(1));
    expect(photo.find((line) => line.startsWith("Kept for: "))).not.toMatch(/thirty days/);
    expect([...photo, ...gate].join(" ")).not.toMatch(/Nobody outside Mane Man/);
  });

  // The try-on's section changed with gate-v8, which counsel approved on 3 Dec 2026: every consent given before it
  // keeps the words it was shown, and only gate-v8 tells of the look shared with Meta and Google (ADR 0362).
  it("keeps gate-v7's and photo-v7's words as shown, and records gate-v8's and photo-v8's as counsel approved them", () => {
    const v7Rows = [
      "Used for: Making your look, which we send to the WhatsApp number you give and show here once it’s ready. If you book a visit, a small copy of your photo is kept in your Mane Man account as your before photo.",
      "Kept for: An hour, then deleted automatically. The small copy stays with your look for 14 days at most. If you book a visit in that time, we keep it until you ask us to delete it, and the look until the photos of your first fit are taken.",
      "Training: Never used to train any model.",
      "Shared with: YouCam (Perfect Corp), which makes the look and keeps its copy of your photo for 30 days, and WhatsApp, which delivers it.",
      "Marketing: None. No password and no account either.",
      "To withdraw: Message us and it is deleted the same day.",
    ];
    expect(findNotice("gate-v7")?.text).toEqual(["By sending it, you agree to our try-on notice.", ...v7Rows]);
    expect(findNotice("photo-v7")?.text).toEqual(["By using this photo, you agree to our try-on notice.", ...v7Rows]);
    expect(findNotice("gate-v8")?.text).toEqual([
      "By sending it, you agree to our try-on notice.",
      ...v7Rows.slice(0, 3),
      "Shared with: YouCam (Perfect Corp), which makes the look and keeps its copy of your photo for 30 days; WhatsApp, which delivers it; and Meta and Google, as below.",
      "Marketing: Once your look reaches your WhatsApp, we tell Meta and Google, with your number hashed, so we can show you our ads. Your photo and your look are never shared with them. If you decline our cookies, your browser’s details are not sent. No password and no account.",
      "To withdraw: Message us and your photo is deleted the same day, and nothing more of yours goes to Meta or Google.",
    ]);
    expect(findNotice("gate-v8")?.line).toEqual(findNotice("gate-v7")?.line);
    expect(findNotice("photo-v8")?.text).toEqual([
      "By using this photo, you agree to our try-on notice.",
      ...(findNotice("gate-v8")?.text.slice(1) ?? []),
    ]);
    expect(findNotice("photo-v8")?.line).toEqual(findNotice("photo-v7")?.line);
    // The try-on form inside WhatsApp recorded the same rows.
    for (const version of ["whatsapp-look-v1", "whatsapp-photo-hi-v1", "whatsapp-look-hi-v1"])
      expect(findNotice(version)?.text.slice(1), version).toEqual(findNotice("gate-v8")?.text.slice(1));
  });

  // Whoever only tried a look on is called as any lead is (ADR 0413), so the notice says so; those before it keep theirs.
  it("tells in gate-v9 and photo-v9 that we may call or message them, and how to stop it, and changes nothing else", () => {
    const told =
      "Calls and messages: We may call or message you about your look and a visit. Tell us to stop, or reply STOP, and we will.";
    const before = findNotice("gate-v8")?.text ?? [];
    expect(findNotice("gate-v9")?.text).toEqual([...before.slice(0, -1), told, before.at(-1)]);
    expect(findNotice("gate-v9")?.line).toEqual(findNotice("gate-v8")?.line);
    expect(findNotice("photo-v9")?.text.slice(1)).toEqual(findNotice("gate-v9")?.text.slice(1));
    expect(findNotice("photo-v9")?.line).toEqual(findNotice("photo-v8")?.line);
    expect(AD_SHARING_GATE_NOTICES).toEqual([
      ...["gate-v8", "whatsapp-look-v1", "whatsapp-look-hi-v1"],
      ...["gate-v9", "whatsapp-look-v2", "whatsapp-look-hi-v2"],
    ]);
  });

  // Our form inside WhatsApp has the photo's line alone, so it is the agreement to the look being sent as well.
  it("records the try-on form's line, in each language, with the section it links to", () => {
    const photo = findNotice("photo-v9");
    expect(WHATSAPP_FORM_NOTICES.en.look.photo).toBe(CURRENT_NOTICE.tryon_photo);
    expect(findNotice("whatsapp-look-v2")).toMatchObject({ purpose: "result_delivery", text: photo?.text });
    for (const [version, purpose] of [
      [WHATSAPP_FORM_NOTICES.hi.look.photo, "tryon_photo"],
      [WHATSAPP_FORM_NOTICES.hi.look.gate, "result_delivery"],
    ] as const) {
      expect(findNotice(version)).toMatchObject({
        purpose,
        text: ["यह फ़ोटो इस्तेमाल करके आप हमारे ट्राई-ऑन नोटिस से सहमत होते हैं।", ...(photo?.text.slice(1) ?? [])],
      });
    }
    for (const { look } of Object.values(WHATSAPP_FORM_NOTICES)) {
      expect(KEEPING_NOTICES).toContain(look.photo);
      expect(AD_SHARING_GATE_NOTICES).toContain(look.gate);
    }
  });

  // ADR 0455: the photos section's first row says what the photos are for. A yes given before keeps what it was shown.
  it("keeps photos-referral-cards-v3's words as shown, and changes the one row in v4", () => {
    const before = findNotice("photos-referral-cards-v3");
    const now = findNotice("photos-referral-cards-v4");
    const line = "Your before and after goes on the card your friends see, with your first name.";
    const kept = [
      "Referral cards: Your before and after, on the card a friend sees when you send your invite. Anyone you send it to can see your photos, and can forward the card.",
      "Switching off: Switch cards off in Profile at any time: new opens then show our example card. Cards already delivered stay in people’s chats.",
      "Your name: Your first name appears on your invite.",
    ];
    expect(before?.text).toEqual([
      line,
      "Visit photos: Five angles at every visit, for your record. Only you and your technician see them.",
      ...kept,
    ]);
    expect(now?.text).toEqual([line, "Visit photos: Five angles at every visit, for your record.", ...kept]);
    expect(now?.line).toEqual(before?.line);
    expect(CURRENT_NOTICE.photos_referral_cards).toBe("photos-referral-cards-v4");
  });

  it("records a consent given by booking on its own purpose's notice, and names a referrer on each card notice that says so", () => {
    for (const notices of Object.values(BOOKING_NOTICES)) {
      for (const [purpose, version] of Object.entries(notices)) expect(findNotice(version)?.purpose).toBe(purpose);
    }
    // A consent given on an earlier notice still names its referrer, and the one-line notice names them by its row.
    expect(NAMING_NOTICES).toEqual([
      "photos-referral-cards-v2",
      "photos-referral-cards-booking-v1",
      BOOKING_NOTICES.alone.photos_referral_cards,
      BOOKING_NOTICES.both.photos_referral_cards,
      "photos-referral-cards-v3",
      CURRENT_NOTICE.photos_referral_cards,
    ]);
  });

  it("says the photographs for the client's record are taken for their visit record, wherever it is asked", () => {
    expect(findNotice(CURRENT_NOTICE.photos_own_record)?.text).toEqual(["Photographs taken for your visit record"]);
    for (const notices of Object.values(BOOKING_NOTICES)) {
      expect(findNotice(notices.photos_own_record)?.text[0]).toContain("photographs taken for your visit record");
    }
  });

  it("records the booking sheet's reminder on its own line, and every other switch on the purpose's current notice", () => {
    expect(findNotice(REMINDER_NOTICE)).toMatchObject({
      version: "whatsapp-visits-booking-v2",
      purpose: "whatsapp_visits",
      line: { says: "Send me visit updates on WhatsApp", link: null, section: "whatsapp" },
    });
    expect(findNotice(REMINDER_NOTICE)?.text[0]).toBe("Send me visit updates on WhatsApp");
    expect(switchNotice("whatsapp_visits", "app_booking")).toBe(REMINDER_NOTICE);
    expect(switchNotice("whatsapp_visits", "app_profile")).toBe(CURRENT_NOTICE.whatsapp_visits);
    expect(switchNotice("whatsapp_visits", null)).toBe(CURRENT_NOTICE.whatsapp_visits);
    expect(switchNotice("photos_referral_cards", "app_share_sheet")).toBe(CURRENT_NOTICE.photos_referral_cards);
  });

  it("names the booking form's line on /book for the site, with the words the invite's page shows", () => {
    const site = findNotice(CONSULTATION_NOTICES.site_booking);
    const landing = findNotice(CONSULTATION_NOTICES.referral_landing);
    expect(site?.version).toBe("site-consultation-v2");
    expect(landing?.version).toBe("referral-consultation-v2");
    expect(site?.purpose).toBe(landing?.purpose);
    expect(site?.text).toEqual(landing?.text);
    expect(site?.line?.says).toBe("Send my booking confirmation and updates via WhatsApp.");
  });

  it("carries the design's booking wording", () => {
    expect(findNotice(CURRENT_NOTICE.contact)?.text).toEqual([
      "I agree to be contacted about this visit. I have read how my details are used.",
    ]);
  });
});
