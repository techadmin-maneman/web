// The booking form inside WhatsApp as WhatsApp takes one, Meta's "Flow JSON", made from our words in a language
// (src/config/whatsapp-forms.ts; docs/decisions/0376-booking-inside-whatsapp.md). Every button sends our endpoint what
// is filled in so far, and the endpoint answers with the next screen (src/domain/whatsapp/booking-form.ts).

import { FORM_WORDS, type BookingScreen } from "../../src/config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../src/config/whatsapp-menu.ts";

const VERSION = "7.3";
const DATA_API_VERSION = "3.0";

/** The longest each part of an address may be, as the booking takes it. */
const LONGEST = { name: 60, flat: 40, building: 120, locality: 80, landmark: 120 } as const;

type Part = Readonly<Record<string, unknown>>;

/** What a screen is given, with an example of each, which Meta asks for. */
const text = (example: string): Part => ({ type: "string", __example__: example });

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

/** A press: the step, and what goes with it. */
const sends = (step: string, payload: Part): Part => ({ name: "data_exchange", payload: { step, ...payload } });

const button = (label: string, action: Part): Part => ({ type: "Footer", label, "on-click-action": action });

const screen = (id: BookingScreen, title: string, rest: Part, children: readonly Part[]): Part => ({
  id,
  title,
  ...rest,
  layout: { type: "SingleColumnLayout", children },
});

/** A line of the last screen: what it is, small, and what it says. */
const line = (caption: string, body: string): Part[] => [
  { type: "TextCaption", text: caption },
  { type: "TextBody", text: body },
];

/** What every press after the first screen sends of the ones before it. */
const AREA = { pincode: "${screen.AREA.form.pincode}" };
const VISIT = {
  ...AREA,
  plan: "${screen.VISIT.form.plan}",
  date: "${screen.VISIT.form.date}",
  time: "${screen.VISIT.form.time}",
};
const ADDRESS = ["name", "flat", "building", "locality", "landmark"] as const;
const addressOn = (from: string): Part => Object.fromEntries(ADDRESS.map((field) => [field, `\${${from}.${field}}`]));

type Words = (typeof FORM_WORDS)[ChatLanguage];

const NAME = text("Rohan Sharma");

const areaScreen = ({ area }: Words): Part =>
  screen("AREA", area.title, { data: { name: NAME } }, [
    { type: "TextHeading", text: area.heading },
    {
      type: "TextInput",
      name: "pincode",
      label: area.pincode,
      "input-type": "number",
      "min-chars": "6",
      "max-chars": "6",
      required: true,
    },
    button(area.check, sends("area", { pincode: "${form.pincode}", name: "${data.name}" })),
  ]);

const offScreen = ({ area, off, address }: Words): Part =>
  screen(
    "OFF",
    area.title,
    {
      terminal: true,
      data: { heading: text(off.headingUnnamed), name: NAME, ask_name: { type: "boolean", __example__: false } },
    },
    [
      { type: "TextHeading", text: "${data.heading}" },
      { type: "TextBody", text: off.body },
      {
        type: "TextInput",
        name: "typed",
        label: address.name,
        "max-chars": String(LONGEST.name),
        required: "${data.ask_name}",
        visible: "${data.ask_name}",
      },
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
        date: text("2026-12-10"),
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
        "init-value": "${data.date}",
        required: true,
        "on-select-action": sends("date", CHOSEN),
      },
      { type: "Dropdown", name: "time", label: visit.time, "data-source": "${data.times}", required: true },
      button(next, sends("visit", { ...CHOSEN, time: "${form.time}" })),
    ],
  );

const field = ({ address }: Words, name: keyof typeof LONGEST, rest: Part = {}): Part => ({
  type: "TextInput",
  name,
  label: address[name],
  "max-chars": String(LONGEST[name]),
  required: true,
  ...rest,
});

const addressScreen = (words: Words): Part =>
  screen("ADDRESS", words.address.title, { data: { name: NAME } }, [
    field(words, "name", { "init-value": "${data.name}" }),
    field(words, "flat"),
    field(words, "building", { "helper-text": words.address.buildingHelp }),
    field(words, "locality"),
    field(words, "landmark", { required: false, "helper-text": words.address.optional }),
    button(words.next, sends("address", { ...VISIT, ...addressOn("form") })),
  ]);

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
        book: text(check.book),
      },
    },
    [
      ...line(check.visit, "${data.visit}"),
      ...line(check.when, "${data.when}"),
      ...line(check.where, "${data.where}"),
      { type: "TextCaption", markdown: true, text: check.agree },
      button("${data.book}", sends("book", { ...VISIT, ...addressOn("screen.ADDRESS.form") })),
    ],
  );

/** The form in a language. */
export function bookingForm(language: ChatLanguage): Part {
  const words = FORM_WORDS[language];
  return {
    version: VERSION,
    data_api_version: DATA_API_VERSION,
    routing_model: { AREA: ["VISIT", "OFF"], OFF: [], VISIT: ["ADDRESS"], ADDRESS: ["CHECK"], CHECK: [] },
    screens: [areaScreen, offScreen, visitScreen, addressScreen, checkScreen].map((make) => make(words)),
  };
}
