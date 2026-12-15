// The booking form inside WhatsApp as WhatsApp takes one, Meta's "Flow JSON", made from our words in a language
// (src/config/whatsapp-forms.ts; docs/decisions/0376-booking-inside-whatsapp.md). Every button sends our endpoint what
// is filled in so far, and the endpoint answers with the next screen (src/domain/whatsapp/booking-form.ts).

import { FORM_WORDS, type BookingScreen } from "../../src/config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../src/config/whatsapp-menu.ts";
import {
  ASK_NAME,
  button,
  FORM_VERSION,
  LONGEST_NAME,
  NAME,
  nameWhereAsked,
  screenOf,
  sends,
  text,
  type Part,
  type ScreenOf,
} from "./form-parts.ts";

/** The longest each part of an address may be, as the booking takes it. */
const LONGEST = { name: LONGEST_NAME, flat: 40, building: 120, locality: 80, landmark: 120 } as const;

const choices = (example: readonly Part[]): Part => ({
  type: "array",
  items: {
    type: "object",
    properties: {
      id: { type: "string" },
      title: { type: "string" },
      description: { type: "string" },
      enabled: { type: "boolean" },
    },
  },
  __example__: example,
});

const screen: ScreenOf<BookingScreen> = screenOf;

/** A line of the last screen: what it is, small, and what it says; `shown` names the data that shows it, or it always is. */
const line = (caption: string, body: string, shown?: string): Part[] => {
  const visible = shown === undefined ? {} : { visible: shown };
  return [
    { type: "TextCaption", text: caption, ...visible },
    { type: "TextBody", text: body, ...visible },
  ];
};

/** What is picked on the visit's screen, as the others read it. */
const PICKED = { plan: "${screen.VISIT.form.plan}", date: "${screen.VISIT.form.date}" };

/** What every press after the first screen sends of the ones before it. */
const AREA = { pincode: "${screen.AREA.form.pincode}" };
const VISIT = { ...AREA, ...PICKED, time: "${screen.VISIT.form.time}" };
const ADDRESS = ["name", "flat", "building", "locality", "landmark"] as const;
const addressOn = (from: string): Part => Object.fromEntries(ADDRESS.map((field) => [field, `\${${from}.${field}}`]));

type Words = (typeof FORM_WORDS)[ChatLanguage];

const areaScreen = ({ area }: Words): Part =>
  screen("AREA", area.title, { data: { name: NAME } }, [
    { type: "TextHeading", text: area.heading },
    {
      type: "TextInput",
      name: "pincode",
      label: area.pincode,
      "input-type": "number",
      "min-chars": 6,
      "max-chars": 6,
      required: true,
    },
    // Someone back from the next screen has picked a visit there already.
    button(area.check, sends("area", { pincode: "${form.pincode}", name: "${data.name}", ...PICKED })),
  ]);

const offScreen = ({ area, off, address }: Words): Part =>
  screen(
    "OFF",
    area.title,
    {
      terminal: true,
      data: { heading: text(off.headingUnnamed), name: NAME, ask_name: ASK_NAME },
    },
    [
      { type: "TextHeading", text: "${data.heading}" },
      { type: "TextBody", text: off.body },
      nameWhereAsked(address.name),
      button(off.join, sends("waitlist", { ...AREA, name: "${data.name}", typed: "${form.typed}" })),
    ],
  );

const CHOSEN = { ...AREA, name: "${data.name}", plan: "${form.plan}", date: "${form.date}" };

const visitScreen = ({ visit, next }: Words): Part =>
  screen(
    "VISIT",
    visit.title,
    {
      data: {
        name: NAME,
        plans: choices([{ id: "consultation", title: visit.consultation }]),
        plan: text("consultation"),
        min_date: text("2026-12-09"),
        max_date: text("2026-12-22"),
        closed_dates: { type: "array", items: { type: "string" }, __example__: ["2026-12-13"] },
        times: choices([{ id: "11:30", title: "11:30 am" }]),
      },
    },
    [
      {
        type: "RadioButtonsGroup",
        name: "plan",
        label: visit.legend,
        "data-source": "${data.plans}",
        "init-value": "${data.plan}",
        required: true,
        "on-select-action": sends("plan", CHOSEN),
      },
      {
        type: "CalendarPicker",
        name: "date",
        label: visit.date,
        "min-date": "${data.min_date}",
        "max-date": "${data.max_date}",
        "unavailable-dates": "${data.closed_dates}",
        required: true,
        "on-select-action": sends("date", CHOSEN),
      },
      { type: "Dropdown", name: "time", label: visit.time, "data-source": "${data.times}", required: true },
      // Someone back from the next screen may have typed their name there already.
      button(next, sends("visit", { ...CHOSEN, time: "${form.time}", typed: "${screen.ADDRESS.form.name}" })),
    ],
  );

const field = ({ address }: Words, name: keyof typeof LONGEST, rest: Part = {}): Part => ({
  type: "TextInput",
  name,
  label: address[name],
  "max-chars": LONGEST[name],
  required: true,
  ...rest,
});

const addressScreen = (words: Words): Part =>
  screen("ADDRESS", words.address.title, { data: { name: NAME } }, [
    field(words, "name", { "init-value": "${data.name}" }),
    field(words, "flat"),
    field(words, "building", { "helper-text": words.address.buildingHelp }),
    field(words, "locality"),
    field(words, "landmark", { required: false }),
    button(words.next, sends("address", { ...VISIT, ...addressOn("form") })),
  ]);

/** What the last screen is given to send of where the visit is: the building and area it names, Google's place and session. */
const WHERE = {
  building: "${data.building}",
  locality: "${data.locality}",
  place: "${data.place}",
  session: "${data.session}",
};

const buildingScreen = ({ building, next }: Words): Part =>
  screen(
    "BUILDING",
    building.title,
    {
      data: {
        buildings: choices([
          { id: "ChIJ-example", title: "Palm Grove Heights", description: "Sector 52, Gurugram, Haryana" },
          { id: "typed", title: building.notListed, description: building.asTyped },
        ]),
        session: text("2b7f0c1e-4c1a-4b8e-9a51-0d6f3e2a9c11"),
      },
    },
    [
      {
        type: "RadioButtonsGroup",
        name: "place",
        label: building.question,
        "data-source": "${data.buildings}",
        required: true,
      },
      { type: "TextCaption", text: building.attribution },
      button(
        next,
        sends("building", {
          ...VISIT,
          ...addressOn("screen.ADDRESS.form"),
          place: "${form.place}",
          session: "${data.session}",
        }),
      ),
    ],
  );

const checkScreen = ({ check }: Words): Part =>
  screen(
    "CHECK",
    check.title,
    {
      terminal: true,
      data: {
        visit: text(check.consultation),
        when: text("Thu 10 Dec, 11:30 am–12 noon"),
        where: text("B-1204, Palm Grove Heights, Sector 52, Gurgaon 122018"),
        pays: { type: "boolean", __example__: false },
        to_pay: text("Rs. 1,200"),
        book: text(check.book),
        building: text("Palm Grove Heights"),
        locality: text("Sector 52"),
        place: text("ChIJ-example"),
        session: text("2b7f0c1e-4c1a-4b8e-9a51-0d6f3e2a9c11"),
      },
    },
    [
      ...line(check.visit, "${data.visit}"),
      ...line(check.when, "${data.when}"),
      ...line(check.where, "${data.where}"),
      ...line(check.toPay, "${data.to_pay}", "${data.pays}"),
      { type: "TextCaption", markdown: true, text: check.agree },
      button("${data.book}", sends("book", { ...VISIT, ...addressOn("screen.ADDRESS.form"), ...WHERE })),
    ],
  );

/** The form in a language. */
export function bookingForm(language: ChatLanguage): Part {
  const words = FORM_WORDS[language];
  return {
    ...FORM_VERSION,
    routing_model: {
      AREA: ["VISIT", "OFF"],
      OFF: [],
      VISIT: ["ADDRESS"],
      ADDRESS: ["BUILDING", "CHECK"],
      BUILDING: ["CHECK"],
      CHECK: [],
    },
    screens: [areaScreen, offScreen, visitScreen, addressScreen, buildingScreen, checkScreen].map((make) =>
      make(words),
    ),
  };
}
