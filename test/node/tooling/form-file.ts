// What the tests of our forms inside WhatsApp, as WhatsApp is given them, share (whatsapp-booking-form.test.ts,
// whatsapp-look-form.test.ts, whatsapp-questions-form.test.ts): inside Meta's limits ("Flow JSON", "Components"), reading only what they have, and sending
// only what our endpoint reads.

import { expect, it } from "vitest";
import type { z } from "zod";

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
interface Action {
  readonly name: string;
  readonly payload: Readonly<Record<string, string>>;
}

/** A form's file, as it is read here. */
export const formOf = (file: Part): Form => file as unknown as Form;

/** The most characters each part's words may have. */
const LIMITS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  TextHeading: { text: 80 },
  TextSubheading: { text: 80 },
  TextBody: { text: 4096 },
  TextCaption: { text: 409 },
  TextInput: { label: 20, "helper-text": 80 },
  TextArea: { label: 20, "helper-text": 80 },
  RadioButtonsGroup: { label: 30 },
  CheckboxGroup: { label: 30 },
  CalendarPicker: { label: 40 },
  Dropdown: { label: 20 },
  PhotoPicker: { label: 80 },
  Footer: { label: 35 },
};

const partsOf = (form: Form) =>
  form.screens.flatMap((screen) => screen.layout.children.map((part) => ({ screen, part })));

/** What a press sends: every action of a part. */
const actionsOf = (part: Part): Action[] =>
  ["on-click-action", "on-select-action"].flatMap((name) => (part[name] === undefined ? [] : [part[name] as Action]));

/** Everything a press anywhere in the form sends. */
export const sentBy = (form: Form): Action[] => partsOf(form).flatMap(({ part }) => actionsOf(part));

/** Each "${…}" written in a part, in whatever it sends too. */
const readsOf = (part: Part): string[] =>
  [...JSON.stringify(part).matchAll(/\$\{([^}]+)\}/g)].map(([, path = ""]) => path);

const fieldsOn = (form: Form, id: string): unknown[] =>
  form.screens.find((screen) => screen.id === id)?.layout.children.flatMap((part) => part.name ?? []) ?? [];

/** The tests any form of ours passes; `screens` are its own, in the order they come. */
export function isOneWhatsAppTakes(form: Form, screens: readonly string[]): void {
  it("is every screen, each with a title WhatsApp has room for", () => {
    expect(form.screens.map((screen) => screen.id)).toEqual([...screens]);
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

  it("gives each field's shortest and longest as numbers", () => {
    for (const { part } of partsOf(form)) {
      for (const name of ["min-chars", "max-chars"]) {
        if (name in part) expect({ [name]: typeof part[name] }).toEqual({ [name]: "number" });
      }
    }
  });

  it("leaves no line's last word to wrap alone", () => {
    for (const { part } of partsOf(form)) {
      const words = typeof part.text === "string" ? part.text : "";
      expect(words).not.toMatch(/ \S+$/);
    }
  });

  it("reads only what it has: what a screen is given, and the form's own fields", () => {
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

  it("goes forward only, and ends on a button", () => {
    expect(Object.keys(form.routing_model).sort()).toEqual([...screens].sort());
    for (const [from, onward] of Object.entries(form.routing_model)) {
      for (const to of onward) expect(screens.indexOf(to)).toBeGreaterThan(screens.indexOf(from));
      const screen = form.screens.find(({ id }) => id === from);
      expect(screen?.terminal ?? false).toBe(onward.length === 0);
    }
    for (const { layout } of form.screens) {
      expect(layout.children.filter((part) => part.type === "Footer")).toHaveLength(1);
      expect(layout.children.at(-1)?.type).toBe("Footer");
    }
  });
}

/** The most a refusal may say: two lines of the bar WhatsApp says it in, which cuts off the rest. */
export const LONGEST_REFUSAL = 84;

/** The presses an endpoint reads, each with all it needs; `filled` is what stands in for each field, "x" where none. */
export function sendsWhatIsRead(
  form: Form,
  reads: z.ZodType,
  { steps, filled }: { readonly steps: readonly string[]; readonly filled: Readonly<Record<string, unknown>> },
): void {
  const sent = sentBy(form).filter(({ name }) => name === "data_exchange");
  expect(sent.map((action) => action.payload.step)).toEqual(steps);
  for (const { payload } of sent) {
    const given = Object.entries(payload).map(([key, value]) => [key, key === "step" ? value : (filled[key] ?? "x")]);
    const read = reads.parse(Object.fromEntries(given)) as object;
    expect(Object.keys(read).sort()).toEqual(Object.keys(payload).sort());
  }
}

/** A form but for its words, which is the same in every language. */
export function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, shapeOf(each)]));
  }
  return typeof value === "string" && !value.startsWith("${") ? "words" : value;
}
