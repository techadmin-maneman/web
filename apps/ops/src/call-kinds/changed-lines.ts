// What a version of a kind of call changed, a part at a time, as its approval marks it: a text's changed paragraphs
// alone, so a long brief is not read again for a line, and of the rest what went and what is new, one to a line.

import { workedWhen, type KindChange } from "@rules/policy/call-kinds.ts";
import { callKinds as copy } from "../content/call-kinds.ts";
import { filesOf } from "./kind-files.ts";
import type { KindFile, Shape } from "./kinds-api.ts";
import { marksOf, type Mark } from "./marks.ts";

export type Part = KindChange["part"];
type TextPart = "opening_en" | "opening_hi" | "brief";
export const isText = (part: Part): part is TextPart =>
  part === "opening_en" || part === "opening_hi" || part === "brief";

/** A text as its page reads it, the first name by its name; and as it is kept, from what is typed. */
export const readable = (text: string): string => text.replaceAll("{{1}}", "{first name}");
export const keptText = (typed: string): string => typed.replaceAll("{first name}", "{{1}}").trim();

/** What an answer may be, in words: its type, or the choices of a list. */
export const saysType = (find: Shape["finds"][number]): string =>
  find.type === "one_of" ? find.options.join(", ") : copy.types[find.type];

/** Each paragraph with something new or gone in it, whole. */
function changedParagraphs(before: string, now: string): Mark[][] {
  const paragraphs: Mark[][] = [[]];
  for (const { how, words } of marksOf(before, now)) {
    for (const [at, piece] of words.split(/\n{2,}/).entries()) {
      if (at > 0) paragraphs.push([]);
      if (piece !== "") paragraphs.at(-1)?.push({ how, words: piece });
    }
  }
  return paragraphs.filter((marks) => marks.some(({ how }) => how !== "same"));
}

type Listed = readonly (readonly [key: string, words: string])[];
/** What a part but a text holds, each line under what it is known by from one version to the next. */
function linesOf(part: Exclude<Part, TextPart>, shape: Shape, files: readonly KindFile[]): Listed {
  switch (part) {
    case "finds":
      return shape.finds.map((find) => [find.key, `${find.name}: ${saysType(find)}`]);
    case "scorecard":
      return shape.scorecard.map(({ key, question, yes_when }) => [key, `${question} ${yes_when}`]);
    case "never":
      return shape.never.map((rule) => [rule, rule]);
    case "told":
      return shape.told.map((detail) => [detail, copy.details[detail]]);
    case "library":
      return filesOf(shape, files).map(({ id, name }) => [id, name]);
    case "low_below":
      return [[part, copy.lowBelow(shape.low_below)]];
    case "worked":
      return [[part, workedWhen(shape) ?? copy.notChosen]];
    case "books":
      return [[part, copy.books[shape.books]]];
    case "model":
      return [[part, shape.model === null ? copy.notChosen : copy.models[shape.model]]];
    case "voice":
      return [[part, shape.voice === null ? copy.notChosen : copy.voices[shape.voice]]];
    case "team":
      return [[part, copy.teams[shape.team]]];
  }
}

/** Two versions held side by side, with the library's items to name what each uses; `before` null for no other. */
export interface Compared {
  readonly before: Shape | null;
  readonly now: Shape;
  readonly files: readonly KindFile[];
}

/** Each line of a part that went, changed or is new; every line as it stands where there is none `before`. */
function changedLines(part: Exclude<Part, TextPart>, { before, now, files }: Compared): Mark[][] {
  const lines = linesOf(part, now, files);
  if (before === null) return lines.map(([, words]) => [{ how: "same", words }]);
  const was = new Map(linesOf(part, before, files));
  const kept = new Set(lines.map(([key]) => key));
  return [
    ...lines.flatMap(([key, words]): Mark[][] => {
      const old = was.get(key);
      if (old === words) return [];
      const fresh: Mark = { how: "new", words };
      return [old === undefined ? [fresh] : [{ how: "gone", words: old }, fresh]];
    }),
    ...[...was].filter(([key]) => !kept.has(key)).map(([, words]): Mark[] => [{ how: "gone", words }]),
  ];
}

/**
 * A part's lines as its approval has them, each a run of marks: what differs from `before`, or the whole of it where
 * nothing was approved yet, or where no line of it differs, as when only its order changed. None for a text not written.
 */
export function linesToRead(part: Part, compared: Compared): Mark[][] {
  const { before, now } = compared;
  if (before !== null) {
    const lines = isText(part)
      ? changedParagraphs(readable(before[part]), readable(now[part]))
      : changedLines(part, compared);
    return lines.length > 0 ? lines : linesToRead(part, { ...compared, before: null });
  }
  if (!isText(part)) return changedLines(part, compared);
  const text = readable(now[part]);
  return text === "" ? [] : text.split(/\n{2,}/).map((words) => [{ how: "same", words }]);
}
