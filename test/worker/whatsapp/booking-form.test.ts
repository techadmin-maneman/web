// Booking inside WhatsApp (src/domain/whatsapp/booking-form.ts; docs/decisions/0376-booking-inside-whatsapp.md): each
// button of the form, from the pincode to the visit booked. NOW is Monday 21 September 2026, noon in India. Every name
// and number here is made up.

import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BOOKING_RULES } from "../../../src/policy/start-times.ts";
import { aGenericFirstFit, aTechnician } from "../fixtures/index.ts";
import { captureLogs, fakeQueue, markDatabase, NOW } from "../helpers.ts";
import { pincode } from "../site/consultations-fixtures.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { fakeChat, MOBILE, newLock, press, type FormOptions, type Lock } from "./form-fixtures.ts";

let lock: Lock;

beforeAll(async () => {
  lock = await newLock();
});

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await aTechnician({ id: "t1" });
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  await pincode("121001", "Faridabad", "Faridabad", false);
});

const AREA = { pincode: "122018", name: "Karan Bhatia" };
const CHOSEN = { ...AREA, plan: "consultation", date: "2026-09-23" };
const VISIT = { ...CHOSEN, time: "11:30" };
const ADDRESS = {
  ...VISIT,
  flat: "B-1204",
  building: "Palm Grove Heights",
  locality: "Sector 65",
  landmark: "Opposite the park",
};

const pressed = (step: string, data: object, options: FormOptions = {}) => press(lock, { step, ...data }, options);
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const NOTHING = ["people", "consents", "slot_holds", "leads", "outbound_messages", "appointments", "waitlist_entries"];
const expectNothingWritten = async () => {
  for (const table of NOTHING) expect(await rows(`SELECT 1 FROM ${table}`)).toEqual([]);
};
const DONE = { screen: "SUCCESS", data: { extension_message_response: { params: { mm_form: "booking" } } } };
const takeEveryTechnician = () => env.DB.prepare("UPDATE technicians SET active = 0").run();

describe("the form's pincode", () => {
  it("opens the visit's screen on the first day with a time", async () => {
    const { screen, data } = await pressed("area", AREA);
    expect(screen).toBe("VISIT");
    expect(data).toMatchObject({
      name: "Karan Bhatia",
      plans: [
        { id: "consultation", title: "Consultation · 60 minutes" },
        { id: "one_visit", title: "Consultation and fit" },
      ],
      plan: "consultation",
      min_date: "2026-09-21",
      date: "2026-09-21",
      max_date: "2026-10-04",
      closed_dates: [],
    });
    // Today, from the lead time on.
    expect(data.times).toContainEqual({ id: "15:30", title: "3:30 pm" });
    expect(data.times).not.toContainEqual(expect.objectContaining({ id: "11:30" }));
    expect(data).not.toHaveProperty("error_message");
    await expectNothingWritten();
  });

  it("says each time, and what may be booked, in Hindi to someone who chose it", async () => {
    const { data } = await pressed("area", AREA, { language: "hi" });
    expect(data.plans).toMatchObject([{ title: "कंसल्टेशन · 60 मिनट" }, { title: "कंसल्टेशन और फ़िट" }]);
    expect(data.times).toContainEqual({ id: "15:30", title: "दोपहर 3:30" });
  });

  it.each([["12201"], ["012018"], ["abcdef"], [""], [undefined]])(
    "is asked for again where it is %j",
    async (typed) => {
      const { screen, data } = await pressed("area", { ...AREA, pincode: typed });
      expect(screen).toBe("AREA");
      expect(data).toEqual({ name: "Karan Bhatia", error_message: "That isn’t a 6-digit Indian pincode." });
    },
  );

  it("is read where WhatsApp sends it as a number", async () => {
    expect((await pressed("area", { ...AREA, pincode: 122018 })).screen).toBe("VISIT");
  });

  it("says that nothing is left in the fortnight, and tells ops", async () => {
    await takeEveryTechnician();
    const raised: string[] = [];
    const alertOnce = ({ key }: { key: string }) => Promise.resolve(void raised.push(key));
    const { screen, data } = await pressed("area", AREA, { deps: { alertOnce } });
    expect(screen).toBe("AREA");
    expect(data.error_message).toBe("Fully booked for the next two weeks.");
    expect(raised).toEqual([expect.stringMatching(/^fully_booked:/)]);
  });

  it.each([
    ["we do not come to", "121001", "We’re not in Faridabad yet", "हम अभी फ़रीदाबाद में नहीं हैं"],
    ["we hold nothing of", "400001", "We’re not there yet", "हम अभी वहां नहीं हैं"],
  ])("offers the list at one %s", async (_case, pin, english, hindi) => {
    const { screen, data } = await pressed("area", { ...AREA, pincode: pin });
    expect(screen).toBe("OFF");
    expect(data).toEqual({ heading: english, name: "Karan Bhatia", ask_name: false });
    expect((await pressed("area", { ...AREA, pincode: pin }, { language: "hi" })).data.heading).toBe(hindi);
  });

  it("offers the list where a served one is paused", async () => {
    await env.DB.prepare("UPDATE serviceable_pincodes SET paused_until = '2026-10-01' WHERE pincode = '122018'").run();
    expect((await pressed("area", AREA)).screen).toBe("OFF");
  });

  it("asks for a name, at one we do not come to, where WhatsApp's is none", async () => {
    expect((await pressed("area", { pincode: "121001", name: "" })).data.ask_name).toBe(true);
    expect((await pressed("area", { pincode: "121001", name: "~*King*~ 007" })).data.ask_name).toBe(true);
  });
});

describe("the form's visit", () => {
  it("shows a day's own times once it is picked", async () => {
    const { screen, data } = await pressed("date", { ...CHOSEN, date: "2026-09-24" });
    expect(screen).toBe("VISIT");
    expect(data).toMatchObject({ plan: "consultation", date: "2026-09-24" });
    expect(data.times).toContainEqual({ id: "11:30", title: "11:30 am" });
    expect(data).not.toHaveProperty("error_message");
  });

  it("shows the one visit's own days and times once it is picked, which are never in the evening", async () => {
    const { data } = await pressed("plan", { ...CHOSEN, plan: "one_visit" });
    expect(data).toMatchObject({ plan: "one_visit", date: "2026-09-23" });
    const consultation = (await pressed("plan", CHOSEN)).data.times as { id: string }[];
    const oneVisit = data.times as { id: string }[];
    expect(oneVisit.length).toBeLessThan(consultation.length);
  });

  it.each([
    [false, "Paid through a Razorpay link once you’re fitted. Decide against it and you pay nothing."],
    [true, "Pay in the app before your fit. Decide against it and pay nothing."],
  ])("says how the one visit is paid for (in the app: %j)", async (payBeforeFit, description) => {
    const { data } = await pressed("plan", CHOSEN, { settings: { payBeforeFit } });
    expect(data.plans).toContainEqual({ id: "one_visit", title: "Consultation and fit", description });
  });

  it("offers the consultation alone where no one can fit", async () => {
    await env.DB.prepare("UPDATE technicians SET fits_trained = 0").run();
    const { data } = await pressed("plan", { ...CHOSEN, plan: "one_visit" });
    expect(data).toMatchObject({
      plans: [{ id: "consultation" }],
      plan: "consultation",
      error_message: "Fully booked for the next two weeks.",
    });
  });

  it("says a day picked has closed since, and shows one that is open", async () => {
    const { data } = await pressed("date", { ...CHOSEN, date: "2026-12-25" });
    expect(data).toMatchObject({ date: "2026-09-21", error_message: "That day’s no longer open. Pick another." });
  });

  it("goes on to the address, with the name filled in", async () => {
    expect(await pressed("visit", VISIT)).toEqual({ screen: "ADDRESS", data: { name: "Karan Bhatia" } });
  });

  it.each([
    ["a time that is taken", { time: "11:37" }, "That time isn’t available. Pick another."],
    ["no time", { time: "" }, "That time isn’t available. Pick another."],
    ["the line that says a day is full", { time: "none" }, "That time isn’t available. Pick another."],
    ["a day that has closed", { date: "2026-12-25" }, "That day’s no longer open. Pick another."],
  ])("stays where it is given %s", async (_case, change, error) => {
    const { screen, data } = await pressed("visit", { ...VISIT, ...change });
    expect(screen).toBe("VISIT");
    expect(data.error_message).toBe(error);
    expect(data.times).not.toEqual([]);
  });

  it("shows a day with no time left as full, where the whole fortnight has gone since", async () => {
    await takeEveryTechnician();
    const { screen, data } = await pressed("visit", VISIT);
    expect(screen).toBe("VISIT");
    expect(data.times).toEqual([{ id: "none", title: "Fully booked", enabled: false }]);
  });
});

describe("the form's address", () => {
  it("goes on to all of it, to check", async () => {
    expect(await pressed("address", ADDRESS)).toEqual({
      screen: "CHECK",
      data: {
        visit: "Consultation · 60 minutes, free",
        when: "Wed 23 Sep, 11:30 am–12 noon",
        where: "B-1204, Palm Grove Heights, Sector 65, Gurgaon 122018",
        book: "Book the consultation",
      },
    });
    expect((await pressed("address", { ...ADDRESS, plan: "one_visit" })).data).toMatchObject({
      visit: "Consultation and fit",
      book: "Book the consultation and fit",
    });
  });

  it("is checked in Hindi by someone who chose it", async () => {
    expect((await pressed("address", ADDRESS, { language: "hi" })).data).toEqual({
      visit: "कंसल्टेशन · 60 मिनट, मुफ़्त",
      when: "बुध 23 सितंबर, सुबह 11:30 से दोपहर 12",
      where: "B-1204, Palm Grove Heights, Sector 65, गुड़गांव 122018",
      book: "कंसल्टेशन बुक करें",
    });
  });

  it("says how long the technician has to arrive, as ops set it", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('booking_rules', ?1, 'ops', ?2)",
    )
      .bind(JSON.stringify({ ...BOOKING_RULES, arrival: 60 }), "2026-09-01T00:00:00.000Z")
      .run();
    expect((await pressed("address", ADDRESS)).data.when).toBe("Wed 23 Sep, 11:30 am–12:30 pm");
  });

  it.each([
    ["no name", { name: " " }, "Enter your name."],
    ["a name that is not one", { name: "K4ran" }, "Use letters only."],
    ["no flat", { flat: "" }, "Enter your full address."],
    ["no building", { building: "  " }, "Enter your full address."],
    ["no sector", { locality: undefined }, "Enter your full address."],
  ])("is asked for again with %s", async (_case, change, error) => {
    const { screen, data } = await pressed("address", { ...ADDRESS, ...change });
    expect(screen).toBe("ADDRESS");
    expect(data.error_message).toBe(error);
  });

  it("needs no landmark", async () => {
    for (const landmark of ["", undefined, null]) {
      expect((await pressed("address", { ...ADDRESS, landmark })).screen).toBe("CHECK");
    }
  });
});

describe("Book, in the form", () => {
  it("books the visit for the number the form was sent to, and closes", async () => {
    const crm = fakeQueue();
    expect(await pressed("book", ADDRESS, { bindings: { CRM_QUEUE: crm } })).toMatchObject(DONE);

    expect(await rows("SELECT name, mobile_e164 FROM people")).toEqual([{ name: "Karan Bhatia", mobile_e164: MOBILE }]);
    expect(await rows("SELECT type, status, window_start FROM appointments")).toEqual([
      { type: "consultation", status: "scheduled", window_start: "2026-09-23T06:00:00.000Z" },
    ]);
    expect(await rows("SELECT booked_from FROM slot_holds")).toEqual([{ booked_from: "whatsapp" }]);
    expect(await rows("SELECT kind FROM outbound_messages")).toEqual([{ kind: "consultation_confirmation" }]);
    expect(await rows("SELECT flat, line1, locality, city, pincode, landmark FROM addresses")).toEqual([
      {
        flat: "B-1204",
        line1: "Palm Grove Heights",
        locality: "Sector 65",
        city: "Gurgaon",
        pincode: "122018",
        landmark: "Opposite the park",
      },
    ]);
    expect(crm.sent).toHaveLength(1);
  });

  it("records the lead as reached on WhatsApp", async () => {
    await pressed("book", ADDRESS);
    expect(await rows("SELECT via FROM touches")).toEqual([{ via: "whatsapp" }]);
  });

  it.each([
    ["en", "landing-line-v1"],
    ["hi", "booking-line-hi-v1"],
  ] as const)("records what was agreed to, in the words shown (%s)", async (language, notice) => {
    await pressed("book", ADDRESS, { language });
    expect(await rows("SELECT purpose, granted, source, notice_version, ip_hash FROM consents")).toEqual([
      { purpose: "whatsapp_visits", granted: 1, source: "whatsapp_booking", notice_version: notice, ip_hash: null },
    ]);
    expect(await rows("SELECT source, ip_hash FROM terms_acceptances")).toMatchObject([
      { source: "site_booking", ip_hash: null },
    ]);
  });

  it("books the one visit", async () => {
    expect(await pressed("book", { ...ADDRESS, plan: "one_visit" })).toMatchObject(DONE);
    expect(await rows("SELECT type FROM appointments")).toEqual([{ type: "first_fit" }]);
  });

  it("never reads a number from what is filled in", async () => {
    await pressed("book", { ...ADDRESS, mobile: "9810000009", mobile_e164: "+919810000009" });
    expect(await rows("SELECT mobile_e164 FROM people")).toEqual([{ mobile_e164: MOBILE }]);
  });

  it("books once, however often it is pressed", async () => {
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(1);
    expect(await rows("SELECT 1 FROM outbound_messages")).toHaveLength(1);
  });

  it("books once where it is pressed twice at the same moment", async () => {
    const both = await Promise.all([pressed("book", ADDRESS), pressed("book", ADDRESS)]);
    expect(both).toContainEqual(expect.objectContaining({ screen: "SUCCESS" }));
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(1);
    expect(await rows("SELECT 1 FROM outbound_messages")).toHaveLength(1);
  });

  it("says in the chat why a number that has a visit already books nothing", async () => {
    await pressed("book", ADDRESS);
    // The same time, another landmark: their own visit has it.
    expect(await pressed("book", { ...ADDRESS, landmark: "" })).toMatchObject(DONE);
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(1);
    expect(await rows("SELECT kind FROM outbound_messages ORDER BY rowid")).toEqual([
      { kind: "consultation_confirmation" },
      { kind: "consultation_exists" },
    ]);
  });

  it("says a time taken since is gone, and books nothing", async () => {
    await takeEveryTechnician();
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data).toMatchObject({
      error_message: "That time isn’t available. Go back and pick another.",
      when: "Wed 23 Sep, 11:30 am–12 noon",
      book: "Book the consultation",
    });
    await expectNothingWritten();
  });

  it("takes the same press again once its time is open", async () => {
    await takeEveryTechnician();
    await pressed("book", ADDRESS);
    await env.DB.prepare("UPDATE technicians SET active = 1").run();
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
  });

  it("books nothing where the pincode has stopped taking new people since", async () => {
    await env.DB.prepare("UPDATE serviceable_pincodes SET served = 0").run();
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("That time isn’t available. Go back and pick another.");
    await expectNothingWritten();
  });

  it("still asks for what is missing", async () => {
    const { screen, data } = await pressed("book", { ...ADDRESS, flat: "" });
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("Enter your full address.");
    await expectNothingWritten();
  });

  it("stops a number that has tried too often that day", async () => {
    const options = { settings: { leadMobileDailyLimit: 1 } };
    expect(await pressed("book", ADDRESS, options)).toMatchObject(DONE);
    const { screen, data } = await pressed("book", { ...ADDRESS, date: "2026-09-24" }, options);
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("That’s too many tries for today.");
  });

  it("says in the chat that ops will fix the time, where a visit is asked for rather than booked", async () => {
    const chat = fakeChat();
    await env.DB.prepare(
      `INSERT INTO conversations (id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
       VALUES ('c1', ?1, 'open', ?2, ?2, ?2, ?2)`,
    )
      .bind(MOBILE, NOW.toISOString())
      .run();
    const options = { settings: { selfServeConsultations: false }, deps: { messaging: chat.messaging } };
    expect(await pressed("book", ADDRESS, options)).toMatchObject(DONE);
    expect(chat.told).toEqual(["We’ll message you here to fix the time."]);
    expect(await rows("SELECT author, text FROM chat_messages")).toEqual([
      { author: "auto", text: "We’ll message you here to fix the time." },
    ]);
  });

  it("sends a person we hold to the address on their account, and keeps their name", async () => {
    await insertPerson("p1", MOBILE, "Karan B");
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await rows("SELECT name FROM people")).toEqual([{ name: "Karan B" }]);
  });

  it("starts the form again where a press cannot be read", async () => {
    for (const data of [
      { step: "pay" },
      { ...ADDRESS, step: "book", plan: "everything" },
      { ...ADDRESS, step: "book", date: "2026-02-30" },
      { ...ADDRESS, step: "address", time: "none" },
      {},
    ]) {
      const answer = await press(lock, data);
      expect(answer).toEqual({
        screen: "AREA",
        data: { name: "", error_message: "That didn’t go through. Try again." },
      });
    }
    await expectNothingWritten();
  });
});

describe("Tell me when you are, in the form", () => {
  const OFF = { pincode: "121001", name: "Karan Bhatia", typed: "" };

  it.each([
    ["en", "whatsapp-waitlist-v1", "whatsapp-waitlist-alert-v1"],
    ["hi", "whatsapp-waitlist-hi-v1", "whatsapp-waitlist-alert-hi-v1"],
  ] as const)("lists the number, and records what was agreed to (%s)", async (language, contact, launches) => {
    expect(await pressed("waitlist", OFF, { language })).toMatchObject(DONE);
    expect(await rows("SELECT pincode, launch_alert FROM waitlist_entries")).toEqual([
      { pincode: "121001", launch_alert: 1 },
    ]);
    expect(await rows("SELECT name, mobile_e164 FROM people")).toEqual([{ name: "Karan Bhatia", mobile_e164: MOBILE }]);
    expect(await rows("SELECT purpose, source, notice_version FROM consents ORDER BY purpose")).toEqual([
      { purpose: "contact", source: "whatsapp_booking", notice_version: contact },
      { purpose: "whatsapp_launches", source: "whatsapp_booking", notice_version: launches },
    ]);
    expect(await rows("SELECT 1 FROM terms_acceptances")).toEqual([]);
    expect(await rows("SELECT via FROM touches")).toEqual([{ via: "whatsapp" }]);
  });

  it("lists the number once, however often it is pressed", async () => {
    await pressed("waitlist", OFF);
    expect(await pressed("waitlist", OFF)).toMatchObject(DONE);
    expect(await rows("SELECT 1 FROM waitlist_entries")).toHaveLength(1);
    expect(await rows("SELECT 1 FROM outbound_messages")).toHaveLength(1);
  });

  it("takes the name typed where WhatsApp's is none", async () => {
    expect(await pressed("waitlist", { ...OFF, name: "", typed: "Karan Bhatia" })).toMatchObject(DONE);
    expect(await rows("SELECT name FROM people")).toEqual([{ name: "Karan Bhatia" }]);
  });

  it.each([
    ["", "Enter your name."],
    [null, "Enter your name."],
    ["K4ran", "Use letters only."],
  ])("asks again for a name typed as %j", async (typed, error) => {
    const { screen, data } = await pressed("waitlist", { ...OFF, name: "", typed });
    expect(screen).toBe("OFF");
    expect(data).toEqual({ heading: "We’re not in Faridabad yet", name: "", ask_name: true, error_message: error });
    await expectNothingWritten();
  });
});
