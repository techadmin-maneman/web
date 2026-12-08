// The parts our forms inside WhatsApp are made of, as Meta's "Flow JSON" writes them (./booking-form.ts, ./look-form.ts).

import { formLine } from "@maneman/web-kit/kept-whole";

export type Part = Readonly<Record<string, unknown>>;

export const FORM_VERSION = { version: "7.3", data_api_version: "3.0" } as const;

/** What a screen is given, with an example of each, which Meta asks for. */
export const text = (example: string): Part => ({ type: "string", __example__: example });

/** A press: the step, and what goes with it. */
export const sends = (step: string, payload: Part): Part => ({ name: "data_exchange", payload: { step, ...payload } });

export const button = (label: string, action: Part): Part => ({ type: "Footer", label, "on-click-action": action });

const drawn = (part: Part): Part => (typeof part.text === "string" ? { ...part, text: formLine(part.text) } : part);

/** Draws one of a form's screens, each called by its ID. */
export type ScreenOf<Id extends string> = (id: Id, title: string, rest: Part, children: readonly Part[]) => Part;
export const screenOf: ScreenOf<string> = (id, title, rest, children) => ({
  id,
  title,
  ...rest,
  layout: { type: "SingleColumnLayout", children: children.map(drawn) },
});

/** The longest a name may be, as the booking and the try-on take it. */
export const LONGEST_NAME = 60;

/** Their name on WhatsApp, given to a screen, and whether it asks for one, since WhatsApp's is no name. */
export const NAME = text("Rohan Sharma");
export const ASK_NAME: Part = { type: "boolean", __example__: false };

/** The name's field, on a screen that shows it only where it asks. */
export const nameWhereAsked = (label: string): Part => ({
  type: "TextInput",
  name: "typed",
  label,
  "max-chars": LONGEST_NAME,
  required: "${data.ask_name}",
  visible: "${data.ask_name}",
});
