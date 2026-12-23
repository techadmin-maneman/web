// The columns a template's text is kept in, WhatsApp's own (./template-rows.ts) and the words ops gave (./wordings.ts),
// checked as they are read.

import { z } from "zod";
import type { ApprovedButton, TemplateForm } from "../../config/approved-templates.ts";

const Position = z.int().min(1);
const Label = z.string().min(1);
const Button = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("link"), label: Label, param: Position }),
  z.strictObject({ kind: z.literal("stop"), label: Label }),
  z.strictObject({ kind: z.literal("app"), label: Label }),
  z.strictObject({ kind: z.literal("review"), label: Label }),
  z.strictObject({ kind: z.literal("reply"), label: Label }),
]) satisfies z.ZodType<ApprovedButton>;

const json = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: "custom", message: "not JSON" });
    return z.NEVER;
  }
});

export const FORM_COLUMNS = {
  category: z.enum(["utility", "marketing"]),
  image_header: z.union([z.literal(0), z.literal(1)]),
  language: z.enum(["en", "hi"]),
  body: z.string().min(1),
  takes: json.pipe(z.array(Position)),
  buttons: json.pipe(z.array(Button)),
};
type FormRow = z.infer<z.ZodObject<typeof FORM_COLUMNS>>;

/** Whether a body's variables are {{1}} to {{count}}, each used: what a row whose text and params match keeps. */
export function numbersItsVariables({ body, takes }: Pick<FormRow, "body" | "takes">): boolean {
  const used = new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1])));
  return used.size === takes.length && [...used].every((position) => position >= 1 && position <= takes.length);
}

export const formOf = <Name extends string>(row: FormRow & { readonly name: Name }): TemplateForm & { name: Name } => ({
  name: row.name,
  language: row.language,
  category: row.category,
  body: row.body,
  takes: row.takes,
  imageHeader: row.image_header === 1,
  buttons: row.buttons,
});

/** Whether a text has the button that stops messages. */
export const hasStop = (buttons: readonly ApprovedButton[]): boolean => buttons.some(({ kind }) => kind === "stop");

/** What the schema found wrong with a row, after the column it is in where it is in one. */
export const issueOf = ({ issues: [issue] }: z.ZodError): string =>
  [issue?.path.join(".") ?? "", issue?.message ?? ""].filter((part) => part !== "").join(": ");
