// The booking form inside WhatsApp, as WhatsApp is given it (scripts/lib/booking-form.ts): inside Meta's limits ("Flow
// JSON", "Components"), reading only what it has, and sending only what our endpoint reads.

import { describe, expect, it } from "vitest";
import { bookingForm } from "../../../scripts/lib/booking-form.ts";
import { BOOKING_SCREENS, FORM_WORDS } from "../../../src/config/whatsapp-forms.ts";
import { Asked } from "../../../src/domain/whatsapp/booking-form.ts";
import { planChoices, timeChoices } from "../../../src/policy/booking-form.ts";
import { PLANS } from "../../../src/policy/one-visit.ts";

type Part = Readonly<Record<string, unknown>>;
interface Screen {
  readonly id: string;
  readonly title: string;
  readonly terminal?: boolean;
  readonly data: Readonly<Record<string, { readonly type: string; readonly __example__: unknown }>>;
  readonly layout: { readonly children: readonly Part[] };
}
interface Form {
  readonly version: string;
  readonly routing_model: Readonly<Record<string, readonly string[]>>;
  readonly screens: readonly Screen[];
}

const LANGUAGES = ["en", "hi"] as const;
const formIn = (language: (typeof LANGUAGES)[number]) => bookingForm(language) as unknown as Form;

/** The most characters each part's words may have. */
const LIMITS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  TextHeading: { text: 80 },
  TextBody: { text: 4096 },
  TextCaption: { text: 409 },
  TextInput: { label: 20, "helper-text": 80 },
  RadioButtonsGroup: { label: 30 },
  CalendarPicker: { label: 40 },
  Dropdown: { label: 20 },
  Footer: { label: 35 },
};

const partsOf = (form: Form) =>
  form.screens.flatMap((screen) => screen.layout.children.map((part) => ({ screen, part })));

/** What a press sends: every action of a part. */
const actionsOf = (part: Part) =>
  ["on-click-action", "on-select-action"].flatMap((name) =>
    part[name] === undefined ? [] : [part[name] as { name: string; payload: Record<string, string> }],
  );

/** Each "${…}" written in a part, in whatever it sends too. */
const readsOf = (part: Part): string[] =>
  [...JSON.stringify(part).matchAll(/\$\{([^}]+)\}/g)].map(([, path = ""]) => path);

const fieldsOn = (form: Form, id: string): unknown[] =>
  form.screens.find((screen) => screen.id === id)?.layout.children.flatMap((part) => part.name ?? []) ?? [];

describe.each(LANGUAGES)("the booking form WhatsApp is given (%s)", (language) => {
  const form = formIn(language);

  it("is every screen, each with a title WhatsApp has room for", () => {
    expect(form.screens.map((screen) => screen.id)).toEqual([...BOOKING_SCREENS]);
    for (const { title } of form.screens) expect(title.length).toBeLessThanOrEqual(30);
  });

  it("keeps every part's words within WhatsApp's limits", () => {
    for (const { part } of partsOf(form)) {
      const limits = LIMITS[part.type as string];
      expect(limits).toBeDefined();
      for (const [name, most] of Object.entries(limits ?? {})) {
        const words = part[name];
        if (typeof words !== "string" || words.startsWith("${")) continue;
        expect(words.trim()).not.toBe("");
        expect({ words, long: words.length > most }).toEqual({ words, long: false });
      }
    }
  });

  it("is given words within them too", () => {
    const { check, off } = FORM_WORDS[language];
    for (const label of [check.book, check.bookOneVisit]) expect(label.length).toBeLessThanOrEqual(35);
    // The longest area we hold a name for is about 40 characters.
    expect(off.heading.length).toBeLessThanOrEqual(40);
    for (const paysInApp of [true, false]) {
      for (const { title, description = "" } of planChoices(PLANS, language, paysInApp)) {
        expect(title.length).toBeLessThanOrEqual(30);
        expect(description.length).toBeLessThanOrEqual(300);
      }
    }
    for (const { title } of [null, [], ["12:30"]].flatMap((times) => timeChoices(times, language))) {
      expect(title.length).toBeLessThanOrEqual(30);
    }
  });

  it("reads only what it has: what a screen is given, and the fields filled in by then", () => {
    for (const { screen, part } of partsOf(form)) {
      for (const path of readsOf(part)) {
        const [from = "", ...rest] = path.split(".");
        if (from === "data") expect(Object.keys(screen.data)).toContain(rest[0]);
        else if (from === "form") expect(fieldsOn(form, screen.id)).toContain(rest[0]);
        else {
          expect([from, rest[1]]).toEqual(["screen", "form"]);
          expect(fieldsOn(form, rest[0] ?? "")).toContain(rest[2]);
        }
      }
    }
  });

  it("gives an example of all a screen is given, of its kind", () => {
    for (const { data } of form.screens) {
      for (const { type, __example__: example } of Object.values(data)) {
        expect(Array.isArray(example) ? "array" : typeof example).toBe(type);
      }
    }
  });

  it("sends only presses our endpoint reads, each with all it needs", () => {
    const sent = partsOf(form).flatMap(({ part }) => actionsOf(part));
    expect(sent.map((action) => action.payload.step)).toEqual([
      "area",
      "waitlist",
      "plan",
      "date",
      "visit",
      "address",
      "book",
    ]);
    const filled: Record<string, string> = {
      pincode: "122018",
      plan: "consultation",
      date: "2026-12-10",
      time: "11:30",
    };
    for (const { name, payload } of sent) {
      expect(name).toBe("data_exchange");
      const given = Object.entries(payload).map(([key, value]) => [key, key === "step" ? value : (filled[key] ?? "x")]);
      const read = Asked.parse(Object.fromEntries(given));
      expect(Object.keys(read).sort()).toEqual(Object.keys(payload).sort());
    }
  });

  it("goes forward only, and ends on a button", () => {
    const order = ["AREA", "OFF", "VISIT", "ADDRESS", "CHECK"];
    expect(Object.keys(form.routing_model).sort()).toEqual([...order].sort());
    for (const [from, onward] of Object.entries(form.routing_model)) {
      for (const to of onward) expect(order.indexOf(to)).toBeGreaterThan(order.indexOf(from));
      const screen = form.screens.find(({ id }) => id === from);
      expect(screen?.terminal ?? false).toBe(onward.length === 0);
    }
    for (const { layout } of form.screens) {
      expect(layout.children.filter((part) => part.type === "Footer")).toHaveLength(1);
      expect(layout.children.at(-1)?.type).toBe("Footer");
    }
  });
});

it("is the same form in both languages, but for its words", () => {
  const shape = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(shape);
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, shape(each)]));
    }
    return typeof value === "string" && !value.startsWith("${") ? "words" : value;
  };
  expect(shape(formIn("hi"))).toEqual(shape(formIn("en")));
});
