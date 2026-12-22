// Booking inside WhatsApp (src/domain/whatsapp/booking-form.ts; docs/decisions/0376-booking-inside-whatsapp.md): each
// button of the form, from the pincode to the visit booked. NOW is Monday 21 September 2026, noon in India. Every name
// and number here is made up.

import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FORM_EXPIRED, FORM_WORDS } from "../../../src/config/whatsapp-forms.ts";
import { BOOKING_RULES } from "../../../src/policy/start-times.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { aConsent, aGenericFirstFit, aLead, anAddress, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { captureLogs, fakeQueue, markDatabase, NOW } from "../helpers.ts";
import { pincode } from "../site/consultations-fixtures.ts";
import { fakeChat, MOBILE, newLock, press, says, tokenFor, type FormOptions, type Lock } from "./form-fixtures.ts";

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
/** The building step answered "It's not listed": the address kept as typed. */
const NOT_LISTED = { ...ADDRESS, place: "typed", session: "2b7f0c1e-4c1a-4b8e-9a51-0d6f3e2a9c11" };

const pressed = (step: string, data: object, options: FormOptions = {}) => press(lock, { step, ...data }, options);
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const NOTHING = ["people", "consents", "slot_holds", "leads", "outbound_messages", "appointments", "waitlist_entries"];
const expectNothingWritten = async () => {
  for (const table of NOTHING) expect(await rows(`SELECT 1 FROM ${table}`)).toEqual([]);
};
const DONE = { screen: "SUCCESS", data: { extension_message_response: { params: { mm_form: "booking" } } } };
const takeEveryTechnician = () => env.DB.prepare("UPDATE technicians SET active = 0").run();
const setting = (name: string, value: object) =>
  env.DB.prepare("INSERT INTO ops_settings (name, value, set_by, set_at) VALUES (?1, ?2, 'ops', ?3)")
    .bind(name, JSON.stringify(value), "2026-09-01T00:00:00.000Z")
    .run();
const FULL_DAY = [{ id: "none", title: "Fully booked", enabled: false }];
const FULL_FORTNIGHT = "Fully booked for the next two weeks. Message us in this chat for the next opening.";
/** The times a day is offered at, for what is picked. */
const timesFor = async (plan: string, date = "2026-09-23") =>
  ((await pressed("date", { ...CHOSEN, plan, date })).data.times as { id: string }[]).map(({ id }) => id);

describe("the form's pincode", () => {
  it("opens the visit's screen, with no day picked yet", async () => {
    const { screen, data } = await pressed("area", AREA);
    expect(screen).toBe("VISIT");
    expect(data).toMatchObject({
      name: "Karan Bhatia",
      plans: [
        { id: "consultation", title: "Demo · 60 minutes" },
        { id: "one_visit", title: "Demo and fit" },
      ],
      plan: "consultation",
      min_date: "2026-09-21",
      max_date: "2026-10-04",
      closed_dates: [],
      times: [{ id: "none", title: "Pick a date", enabled: false }],
    });
    expect(data).not.toHaveProperty("error_message");
    await expectNothingWritten();
  });

  it("says each time, and what may be booked, in Hindi to someone who chose it", async () => {
    const { data } = await pressed("area", AREA, { language: "hi" });
    expect(data.plans).toMatchObject([{ title: "डेमो · 60 मिनट" }, { title: "डेमो और फ़िट" }]);
    expect(data.times).toEqual([{ id: "none", title: "तारीख चुनें", enabled: false }]);
    const picked = await pressed("date", CHOSEN, { language: "hi" });
    expect(picked.data.times).toContainEqual({ id: "15:30", title: "दोपहर 3:30" });
  });

  it.each([["12201"], ["012018"], ["922018"], ["abcdef"], [""], [undefined]])(
    "is asked for again where it is %j",
    async (typed) => {
      const { screen, data } = await pressed("area", { ...AREA, pincode: typed });
      expect(screen).toBe("AREA");
      expect(data).toEqual({ name: "Karan Bhatia", error_message: "That isn’t a 6-digit Indian pincode." });
    },
  );

  it("keeps the visit picked by someone who comes back to it", async () => {
    const { data } = await pressed("area", { ...AREA, plan: "one_visit", date: "2026-09-24" });
    expect(data.plan).toBe("one_visit");
    expect(data.times).toContainEqual({ id: "11:30", title: "11:30 am" });
    expect(data).not.toHaveProperty("error_message");
  });

  it("says so where the visit picked cannot be booked at the pincode they come back to change", async () => {
    expect((await pressed("area", { ...AREA, date: "2026-12-25" })).data).toMatchObject({
      times: FULL_DAY,
      error_message: "That day isn’t available. Pick another.",
    });
    await env.DB.prepare("UPDATE technicians SET fits_trained = 0").run();
    const picked = { plan: "one_visit", date: "2026-09-24" };
    expect((await pressed("area", { ...AREA, ...picked })).data).toMatchObject({
      plan: "consultation",
      error_message: "That’s fully booked for the next two weeks.",
    });
  });

  it.each([[""], [null], ["${screen.VISIT.form.date}"]])("picks no visit where none was picked (%j)", async (none) => {
    const { screen, data } = await pressed("area", { ...AREA, plan: none, date: none });
    expect(screen).toBe("VISIT");
    expect(data).toMatchObject({ plan: "consultation", times: [{ id: "none", title: "Pick a date" }] });
    expect(data).not.toHaveProperty("error_message");
  });

  it("is read where WhatsApp sends it as a number", async () => {
    expect((await pressed("area", { ...AREA, pincode: 122018 })).screen).toBe("VISIT");
  });

  it("says that nothing is left in the fortnight, and tells ops", async () => {
    await takeEveryTechnician();
    const raised: string[] = [];
    const alertOnce = ({ key }: { key: string }) => Promise.resolve(void raised.push(key));
    const { screen, data } = await pressed("area", AREA, { deps: { alertOnce } });
    expect(screen).toBe("AREA");
    expect(data.error_message).toBe(FULL_FORTNIGHT);
    expect(raised).toEqual([expect.stringMatching(/^fully_booked:/)]);
  });

  it("tells ops nothing of a pincode we do not come to, whatever is pressed for it", async () => {
    await takeEveryTechnician();
    const raised: string[] = [];
    const alertOnce = ({ key }: { key: string }) => Promise.resolve(void raised.push(key));
    for (const step of ["plan", "date", "visit"]) {
      await pressed(step, { ...VISIT, pincode: "121001" }, { deps: { alertOnce } });
    }
    expect(raised).toEqual([]);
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
    expect(data.plan).toBe("consultation");
    expect(data.times).toContainEqual({ id: "11:30", title: "11:30 am" });
    expect(data).not.toHaveProperty("error_message");
  });

  it("shows today's times from the lead time on", async () => {
    const times = await timesFor("consultation", "2026-09-21");
    expect(times).toContain("15:30");
    expect(times).not.toContain("11:30");
  });

  it("offers the one visit in the morning and the afternoon alone, as Book takes it", async () => {
    expect((await timesFor("consultation")).at(-1)).toBe("18:30");
    const oneVisit = await timesFor("one_visit");
    expect(oneVisit[0]).toBe("09:00");
    expect(oneVisit.at(-1)).toBe("15:30");
    const { screen, data } = await pressed("visit", { ...VISIT, plan: "one_visit", time: "16:30" });
    expect(screen).toBe("VISIT");
    expect(data.error_message).toBe("That time isn’t available. Pick another.");
  });

  it("books the first and the last time it offers, and none before the day's first window", async () => {
    await setting("working_hours", { opens: 8, closes: 20 });
    for (const [plan, date] of [
      ["consultation", "2026-09-23"],
      ["one_visit", "2026-09-24"],
    ] as const) {
      const times = await timesFor(plan, date);
      expect(times[0]).toBe("09:00");
      for (const [which, time] of [times[0], times.at(-1)].entries()) {
        const mobile = `+9198100001${plan === "one_visit" ? "1" : "0"}${String(which)}`;
        expect(await pressed("book", { ...ADDRESS, plan, date, time }, { mobile })).toMatchObject(DONE);
      }
    }
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(4);
  });

  it("leaves the times to the day they picked when they change what to book", async () => {
    expect(await pressed("plan", { ...CHOSEN, plan: "one_visit", date: "" })).toMatchObject({
      data: { plan: "one_visit", min_date: "2026-09-22", times: [{ id: "none", title: "Pick a date" }] },
    });
    // A fit is never booked for today.
    const { data } = await pressed("plan", { ...CHOSEN, plan: "one_visit", date: "2026-09-21" });
    expect(data).toMatchObject({ times: FULL_DAY, error_message: "That day isn’t available. Pick another." });
    const tomorrow = await pressed("plan", { ...CHOSEN, plan: "one_visit", date: "2026-09-22" });
    expect(tomorrow.data.times).toContainEqual({ id: "11:30", title: "11:30 am" });
    expect(tomorrow.data).not.toHaveProperty("error_message");
  });

  it.each([
    [false, "Paid through a Razorpay link once you’re fitted. Decide against it and you pay nothing."],
    [true, "Pay in the app before your fit. Decide against it and pay nothing."],
  ])("says how the one visit is paid for (in the app: %j)", async (payBeforeFit, description) => {
    const { data } = await pressed("plan", CHOSEN, { settings: { payBeforeFit } });
    expect(data.plans).toContainEqual({ id: "one_visit", title: "Demo and fit", description });
  });

  it("offers the consultation alone where no one can fit", async () => {
    await env.DB.prepare("UPDATE technicians SET fits_trained = 0").run();
    const { data } = await pressed("plan", { ...CHOSEN, plan: "one_visit" });
    expect(data).toMatchObject({
      plans: [{ id: "consultation" }],
      plan: "consultation",
      error_message: "That’s fully booked for the next two weeks.",
    });
  });

  it("says a day picked has closed since", async () => {
    const { data } = await pressed("date", { ...CHOSEN, date: "2026-12-25" });
    expect(data).toMatchObject({ times: FULL_DAY, error_message: "That day isn’t available. Pick another." });
  });

  it("goes on to the address, with the name filled in where we know one", async () => {
    expect(await pressed("visit", VISIT)).toEqual({ screen: "ADDRESS", data: { name: "Karan Bhatia" } });
    expect(await pressed("visit", { ...VISIT, name: "" })).toEqual({ screen: "ADDRESS", data: {} });
  });

  it.each([
    ["Karan Bhatia", "Karan Kumar Bhatia"],
    ["", "Amit Verma"],
  ])("keeps the name typed by someone who comes back to change the visit (WhatsApp's: %j)", async (name, typed) => {
    expect(await pressed("visit", { ...VISIT, name, typed })).toEqual({ screen: "ADDRESS", data: { name: typed } });
  });

  it.each([[""], [null], ["R2D2"]])("fills in WhatsApp's name where none was typed (%j)", async (typed) => {
    expect(await pressed("visit", { ...VISIT, typed })).toEqual({ screen: "ADDRESS", data: { name: "Karan Bhatia" } });
  });

  it.each([
    ["a time that is taken", { time: "11:37" }, "That time isn’t available. Pick another."],
    ["no time", { time: "" }, "That time isn’t available. Pick another."],
    ["the line that says a day is full", { time: "none" }, "That time isn’t available. Pick another."],
    ["a day that has closed", { date: "2026-12-25" }, "That day isn’t available. Pick another."],
    ["no day", { date: "" }, "That day isn’t available. Pick another."],
  ])("stays where it is given %s", async (_case, change, error) => {
    const { screen, data } = await pressed("visit", { ...VISIT, ...change });
    expect(screen).toBe("VISIT");
    expect(data.error_message).toBe(error);
    expect(data.times).not.toEqual([]);
  });

  it.each([
    ["visit", VISIT, FULL_DAY],
    ["date", CHOSEN, FULL_DAY],
    ["plan", { ...CHOSEN, date: "" }, [{ id: "none", title: "Pick a date", enabled: false }]],
  ])("says so where the whole fortnight has gone since (%s)", async (step, data, times) => {
    await takeEveryTechnician();
    const answer = await pressed(step, data);
    expect(answer.screen).toBe("VISIT");
    expect(answer.data).toMatchObject({ times, error_message: FULL_FORTNIGHT });
  });

  it.each([["plan"], ["date"], ["visit"]])("says so where we have stopped coming there since (%s)", async (step) => {
    await env.DB.prepare("UPDATE serviceable_pincodes SET served = 0").run();
    const { screen, data } = await pressed(step, VISIT);
    expect(screen).toBe("VISIT");
    expect(data.error_message).toBe("We don’t come to this pincode yet. Go back and try another.");
  });

  it("says so where the one visit has gone since, and leaves the consultation", async () => {
    await env.DB.prepare("UPDATE technicians SET fits_trained = 0").run();
    expect(await pressed("visit", { ...VISIT, plan: "one_visit" })).toMatchObject({
      screen: "VISIT",
      data: { plan: "consultation", error_message: "That’s fully booked for the next two weeks." },
    });
  });
});

describe("the form's address", () => {
  it("goes on to all of it, to check, kept as typed where the building is not listed", async () => {
    expect(await pressed("building", NOT_LISTED)).toEqual({
      screen: "CHECK",
      data: {
        visit: "Demo · 60 minutes, free",
        when: "Wed 23 Sep, 11:30 am–12 noon",
        where: "B-1204, Palm Grove Heights, Sector 65, Gurgaon 122018",
        book: "Book the demo",
        pays: false,
        to_pay: "",
        building: "Palm Grove Heights",
        locality: "Sector 65",
        place: "",
        session: "",
      },
    });
    expect((await pressed("building", { ...NOT_LISTED, plan: "one_visit" })).data).toMatchObject({
      visit: "Demo and fit",
      book: "Book the demo and fit",
    });
  });

  it("is checked in Hindi by someone who chose it", async () => {
    expect((await pressed("building", NOT_LISTED, { language: "hi" })).data).toEqual({
      visit: "डेमो · 60 मिनट, मुफ़्त",
      when: "बुध 23 सितंबर, सुबह 11:30 से दोपहर 12",
      where: "B-1204, Palm Grove Heights, Sector 65, गुड़गांव 122018",
      book: "डेमो बुक करें",
      pays: false,
      to_pay: "",
      building: "Palm Grove Heights",
      locality: "Sector 65",
      place: "",
      session: "",
    });
  });

  it("says how long the technician has to arrive, as ops set it", async () => {
    await setting("booking_rules", { ...BOOKING_RULES, arrival: 60 });
    expect((await pressed("building", NOT_LISTED)).data.when).toBe("Wed 23 Sep, 11:30 am–12:30 pm");
  });

  it.each([
    ["no name", { name: " " }, "Enter your name."],
    ["a name that is not one", { name: "K4ran" }, "Use letters only in your name."],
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
      expect((await pressed("address", { ...ADDRESS, landmark })).screen).toBe("BUILDING");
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
    // No code was asked for, so none is said to have proved the number.
    expect(await rows("SELECT number_proved_at FROM leads")).toEqual([{ number_proved_at: null }]);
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

  it("takes the call a lead was owed off the board as booked, by the client", async () => {
    const id = (await aPerson({ mobile_e164: MOBILE, name: "Karan Bhatia", contactable: 1 })).id ?? "";
    await aLead(id, { source: "form", created_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() });
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);

    expect(await rows("SELECT task_group, subject_id, how, closed_by FROM task_exits")).toEqual([
      { task_group: "lead_to_contact", subject_id: id, how: "visit_booked", closed_by: "client" },
    ]);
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

  it("books the same visit again where it has been cancelled since", async () => {
    await pressed("book", ADDRESS);
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await rows("SELECT status FROM appointments ORDER BY status")).toEqual([
      { status: "cancelled" },
      { status: "scheduled" },
    ]);
  });

  it("books it again once, where that is pressed twice at the same moment", async () => {
    await aTechnician({ id: "t2" });
    await pressed("book", ADDRESS);
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    await Promise.all([pressed("book", ADDRESS), pressed("book", ADDRESS)]);
    expect(await rows("SELECT 1 FROM appointments WHERE status = 'scheduled'")).toHaveLength(1);
    // And once more after a second cancel.
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await rows("SELECT 1 FROM appointments WHERE status = 'scheduled'")).toHaveLength(1);
  });

  it("says when the visit is now, where it has been moved since", async () => {
    await pressed("book", ADDRESS);
    await env.DB.prepare(
      "UPDATE appointments SET window_start = '2026-09-24T06:00:00.000Z', window_end = '2026-09-24T07:00:00.000Z'",
    ).run();
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("You’re already booked: Thu 24 Sep, 11:30 am–12 noon.");
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(1);
  });

  it("books once where it is pressed twice at the same moment", async () => {
    const both = await Promise.all([pressed("book", ADDRESS), pressed("book", ADDRESS)]);
    expect(both).toContainEqual(expect.objectContaining({ screen: "SUCCESS" }));
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(1);
    expect(await rows("SELECT 1 FROM outbound_messages")).toHaveLength(1);
  });

  it.each([
    ["en", "You’re already booked: Wed 23 Sep, 11:30 am–12 noon."],
    ["hi", "आपकी बुकिंग पहले से है: बुध 23 सितंबर, सुबह 11:30 से दोपहर 12।"],
  ] as const)("says which visit a number has already, and books no other (%s)", async (language, error) => {
    await pressed("book", ADDRESS, { language });
    const { screen, data } = await pressed("book", { ...ADDRESS, date: "2026-09-24" }, { language });
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe(error);
    expect(await rows("SELECT 1 FROM appointments")).toHaveLength(1);
    // In the chat too, as /book.
    expect(await rows("SELECT kind FROM outbound_messages ORDER BY rowid")).toEqual([
      { kind: "consultation_confirmation" },
      { kind: "consultation_exists" },
    ]);
  });

  it("says so to someone whose visit ops booked, who agreed to no messages", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE });
    await aVisit({ id: "v1", person_id: "p1", type: "consultation", window_start: "2026-09-24T05:30:00.000Z" });
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("You’re already booked: Thu 24 Sep, 11–11:30 am.");
    // The same press books once that visit is cancelled: what it was refused is not kept.
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = 'v1'").run();
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
  });

  it("sends a client past their consultation to the app", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE });
    await anAddress("p1");
    await aVisit({ person_id: "p1", type: "first_fit", status: "completed", window_start: "2026-09-01T05:30:00.000Z" });
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("This number has a Mane Man account, so its visits are booked in the app.");
    expect(await rows("SELECT kind FROM outbound_messages")).toEqual([{ kind: "book_in_app" }]);
    expect(await rows("SELECT 1 FROM slot_holds")).toEqual([]);
  });

  it("says why on WhatsApp once an hour, however often it is pressed", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE });
    await anAddress("p1");
    await aVisit({ person_id: "p1", type: "first_fit", status: "completed", window_start: "2026-09-01T05:30:00.000Z" });
    const queue = fakeQueue();
    const told = async (minutes: number) => {
      const now = new Date(NOW.getTime() + minutes * 60_000);
      const { data } = await pressed("book", ADDRESS, { now, bindings: { MESSAGE_QUEUE: queue } });
      expect(data.error_message).toBe("This number has a Mane Man account, so its visits are booked in the app.");
      expect(queue.sent).toHaveLength((await rows("SELECT 1 FROM outbound_messages")).length);
      return queue.sent.length;
    };
    expect([await told(0), await told(1), await told(59), await told(61)]).toEqual([1, 1, 1, 2]);
  });

  it("says we do not come to the address on their account", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE });
    await anAddress("p1", { city: "Faridabad", pincode: "121001" });
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe("We don’t come to the address on your account yet. Moved? Message us.");
    expect(await rows("SELECT 1 FROM slot_holds")).toEqual([]);
  });

  it("says a time taken since is gone, and books nothing", async () => {
    await takeEveryTechnician();
    const { screen, data } = await pressed("book", ADDRESS);
    expect(screen).toBe("CHECK");
    expect(data).toMatchObject({
      error_message: "That time isn’t available. Go back and pick another.",
      when: "Wed 23 Sep, 11:30 am–12 noon",
      book: "Book the demo",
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
    expect(data.error_message).toBe("We don’t come to this pincode yet. Go back and try another.");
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
    expect(data.error_message).toBe("That’s too many tries for today. Message us in this chat instead.");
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
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan B" });
    await aConsent("p1", { purpose: "whatsapp_visits" });
    await anAddress("p1", { line1: "House 12", pincode: "122018" });
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await rows("SELECT name FROM people")).toEqual([{ name: "Karan B" }]);
    expect(await rows("SELECT line1 FROM addresses")).toEqual([{ line1: "House 12" }]);
    expect(await rows("SELECT kind FROM outbound_messages ORDER BY kind")).toEqual([
      { kind: "address_on_account" },
      { kind: "consultation_confirmation" },
    ]);
  });

  it("takes the name they book under in place of the one their first message came with", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan", name_unproved: 1 });
    expect(await pressed("book", ADDRESS)).toMatchObject(DONE);
    expect(await rows("SELECT name, name_unproved FROM people")).toEqual([{ name: "Karan Bhatia", name_unproved: 0 }]);
  });

  it("is over where a press cannot be read", async () => {
    for (const data of [
      { step: "pay" },
      { ...ADDRESS, step: "book", plan: "everything" },
      { ...ADDRESS, step: "book", date: "2026-02-30" },
      { ...ADDRESS, step: "address", time: "none" },
      { ...AREA, step: "waitlist", pincode: "a link of theirs", typed: "" },
      { ...VISIT, step: "visit", pincode: "12201" },
      {},
    ]) {
      const { status, said } = await says(lock, { action: "data_exchange", flow_token: await tokenFor(), data });
      expect(status).toBe(427);
      expect(said).toEqual({ error_msg: FORM_EXPIRED });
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
    ["K4ran", "Use letters only in your name."],
  ])("asks again for a name typed as %j", async (typed, error) => {
    const { screen, data } = await pressed("waitlist", { ...OFF, name: "", typed });
    expect(screen).toBe("OFF");
    expect(data).toEqual({ heading: "We’re not in Faridabad yet", name: "", ask_name: true, error_message: error });
    await expectNothingWritten();
  });

  it("lists no one for a pincode we have come to since", async () => {
    await env.DB.prepare("UPDATE serviceable_pincodes SET served = 1 WHERE pincode = '121001'").run();
    const { screen, data } = await pressed("waitlist", OFF);
    expect(screen).toBe("OFF");
    expect(data.error_message).toBe("That didn’t go through. Try again.");
    await expectNothingWritten();
  });
});

// The one visit the form takes payment for (docs/decisions/0406-service-your-own-patch.md).
describe("a service of their own hair patch, in the form", () => {
  const OWN = { ...ADDRESS, plan: "own_patch" };
  const payments = () => createStubPayments();

  beforeEach(async () => {
    // Priced from the day the migration ran, which is after these tests' noon.
    await env.DB.prepare("UPDATE price_book SET valid_from = '2026-01-01' WHERE tier = 'own_patch'").run();
  });

  it("is the third choice, with what it costs and when that is paid", async () => {
    const { data } = await pressed("area", AREA);
    expect((data.plans as object[])[2]).toEqual({
      id: "own_patch",
      title: "Service my own hair patch",
      description: "60 minutes at home. Rs. 1,200, paid online when you book.",
    });
    expect(await timesFor("own_patch")).toContain("11:30");
    const hindi = await pressed("area", AREA, { language: "hi" });
    expect((hindi.data.plans as object[])[2]).toEqual({
      id: "own_patch",
      title: "मेरे अपने हेयर पैच की सर्विस",
      description: "घर पर 60 मिनट। Rs. 1,200, बुक करते समय ऑनलाइन पेमेंट।",
    });
  });

  it("is not offered while nothing is paid online", async () => {
    const { data } = await pressed("area", AREA, { settings: { selfServeBooking: false } });
    expect((data.plans as { id: string }[]).map(({ id }) => id)).toEqual(["consultation", "one_visit"]);
  });

  it("is checked with what there is to pay", async () => {
    expect((await pressed("building", { ...OWN, place: "typed", session: NOT_LISTED.session })).data).toMatchObject({
      visit: "Service, your own hair patch · 60 minutes",
      pays: true,
      to_pay: "Rs. 1,200",
      book: "Book and pay",
    });
  });

  it("holds the slot, sends the link to pay in the chat, and closes, once however often it is pressed", async () => {
    const deps = { payments: payments() };
    expect(await pressed("book", OWN, { deps })).toMatchObject(DONE);
    expect(await pressed("book", OWN, { deps })).toMatchObject(DONE);
    expect(await rows("SELECT type, tier, booked_from, confirmed_at FROM slot_holds")).toEqual([
      { type: "service", tier: "own_patch", booked_from: "whatsapp", confirmed_at: null },
    ]);
    expect(await rows("SELECT id FROM appointments")).toEqual([]);
    expect(await rows("SELECT kind FROM outbound_messages")).toEqual([{ kind: "payment_link" }]);
    expect(deps.payments.made.links).toHaveLength(1);
  });

  it("sends a client we fitted to the app", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan Bhatia" });
    await aVisit({ person_id: "p1", type: "first_fit", status: "completed", window_start: "2026-09-01T05:30:00.000Z" });
    const { data } = await pressed("book", OWN, { deps: { payments: payments() } });
    expect(data.error_message).toBe(FORM_WORDS.en.notBooked.book_in_app);
    expect(await rows("SELECT id FROM slot_holds")).toEqual([]);
  });

  it("says so where Razorpay made no link, and books nothing", async () => {
    const down = payments();
    down.createPaymentLink = () => Promise.reject(new Error("down"));
    const { screen, data } = await pressed("book", OWN, { deps: { payments: down } });
    expect(screen).toBe("CHECK");
    expect(data.error_message).toBe(FORM_WORDS.en.failed);
    expect(await rows("SELECT id FROM slot_holds WHERE state <> 'released'")).toEqual([]);
  });
});
