// The booking form inside WhatsApp, as WhatsApp is given it (scripts/lib/booking-form.ts).

import { describe, expect, it } from "vitest";
import { bookingForm } from "../../../scripts/lib/booking-form.ts";
import { BOOKING_SCREENS, FORM_WORDS } from "../../../src/config/whatsapp-forms.ts";
import { Asked } from "../../../src/domain/whatsapp/booking-form.ts";
import { withError } from "../../../src/domain/whatsapp/form-answer.ts";
import { planChoices, timeChoices, whenWords } from "../../../src/policy/booking-form.ts";
import { PLANS } from "../../../src/policy/one-visit.ts";
import { formOf, isOneWhatsAppTakes, LONGEST_REFUSAL, sendsWhatIsRead, sentBy, shapeOf } from "./form-file.ts";

describe.each(["en", "hi"] as const)("the booking form WhatsApp is given (%s)", (language) => {
  const form = formOf(bookingForm(language));
  isOneWhatsAppTakes(form, BOOKING_SCREENS);

  it("is given words within WhatsApp's limits too", () => {
    const { check, off } = FORM_WORDS[language];
    for (const label of [check.book, check.bookOneVisit, check.bookOwnPatch])
      expect(label.length).toBeLessThanOrEqual(35);
    // The longest area we hold a name for is about 40 characters.
    expect(off.heading.length).toBeLessThanOrEqual(40);
    for (const paysInApp of [true, false]) {
      for (const { title, description = "" } of planChoices(PLANS, language, {
        paysInApp,
        ownPatch: 120_000,
      })) {
        expect(title.length).toBeLessThanOrEqual(30);
        expect(description.length).toBeLessThanOrEqual(300);
      }
    }
    for (const { title } of [null, [], ["12:30"]].flatMap((times) => timeChoices(times, language))) {
      expect(title.length).toBeLessThanOrEqual(30);
    }
  });

  it("says why it refuses a press in as much as WhatsApp shows", () => {
    const { area, visit, address, check, notBooked, tooMany, failed } = FORM_WORDS[language];
    const when = whenWords({ date: "2026-12-30", time: "11:30" }, 60, language);
    const refusals = [
      ...[area.invalid, area.gone, visit.taken, visit.closed, visit.full, visit.pickedFull, check.taken],
      ...[address.noName, address.lettersOnly, address.missing, tooMany, failed],
      ...Object.values(notBooked).map((words) => words.replace("{when}", when)),
    ];
    for (const words of refusals)
      expect({ words, long: words.length > LONGEST_REFUSAL }).toEqual({ words, long: false });
  });

  it("sends only presses our endpoint reads, each with all it needs", () => {
    sendsWhatIsRead(form, Asked, {
      steps: ["area", "waitlist", "plan", "date", "visit", "address", "building", "book"],
      filled: {
        pincode: "122018",
        plan: "consultation",
        date: "2026-12-10",
        time: "11:30",
        session: "2b7f0c1e-4c1a-4b8e-9a51-0d6f3e2a9c11",
      },
    });
    expect(sentBy(form).every(({ name }) => name === "data_exchange")).toBe(true);
  });
});

it("keeps a refusal's last word with the one before", () => {
  const { data } = withError({ screen: "VISIT", data: {} }, FORM_WORDS.en.visit.taken);
  expect(data).toEqual({ error_message: "That time isn’t available. Pick another." });
});

it("is the same form in both languages, but for its words", () => {
  expect(shapeOf(bookingForm("hi"))).toEqual(shapeOf(bookingForm("en")));
});
