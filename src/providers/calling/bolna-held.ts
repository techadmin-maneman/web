// What an agent of ours has at Bolna, held against what we sent it: its settings, and what its calls are read for
// (./bolna-questions.ts).

import { z } from "zod";
import type { ReadByKind } from "../../policy/call-agents.ts";
import type { Answered, Edited, ResultChange } from "./agents.ts";
import { CATEGORIES, questionsOf, READ_AFTER_EVERY_CALL, READS_WITH, RESULT_KEY } from "./bolna-questions.ts";

export const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** "base_url ... default: https://api.openai.com/v1": what an agent of ours may be given back with. */
const ITS_DEFAULTS: readonly unknown[] = ["https://api.openai.com/v1"];
/** Whether a setting that is there says nothing, as one may be given back with each of its own empty. */
export const isEmpty = (value: unknown): boolean =>
  isObject(value)
    ? Object.values(value).every(isEmpty)
    : value === undefined || value === null || value === "" || ITS_DEFAULTS.includes(value);

/** The names of all that is set in a setting, or an address's host: a value may be somebody's key or token. */
export function withoutValues(value: unknown): string {
  if (typeof value === "string") return URL.canParse(value) ? new URL(value).host : "";
  const names = (held: unknown, path: string): string[] =>
    isObject(held)
      ? Object.entries(held).flatMap(([name, each]) => names(each, path === "" ? name : `${path}.${name}`))
      : [path];
  return names(value, "").join(", ");
}

/**
 * What `held` says otherwise than `sent`. What it has beside that is Bolna's own, such as a default (`addedTo` has what
 * is not), and a setting it does not give back is not known to be changed: `notGiven` gathers those. One that says
 * nothing in ours says nothing there either.
 */
export function differences(sent: unknown, held: unknown, part = "", notGiven: string[] = []): Edited[] {
  if (held === undefined) {
    if (sent !== null) notGiven.push(part);
    return [];
  }
  if (Array.isArray(sent) && Array.isArray(held) && sent.length !== held.length)
    return [{ part, now: withoutValues(held) }];
  if (isObject(sent) && isObject(held))
    return Object.entries(sent).flatMap(([key, value]) =>
      differences(value, held[key], part === "" ? key : `${part}.${key}`, notGiven),
    );
  if (sent === held) return [];
  // One of ours given back as a text may have our token in it.
  if (isObject(held) || isObject(sent)) return [{ part, now: withoutValues(held) }];
  return [{ part, now: typeof held === "string" ? held : JSON.stringify(held) }];
}

export const HeldResults = z.object({
  categories: z.array(
    z.looseObject({
      id: z.string().min(1),
      name: z.string(),
      model: z.string().nullish(),
      dispositions: z.array(z.looseObject({ id: z.string().min(1), name: z.string() })),
    }),
  ),
});

export const at = (id: string): string => encodeURIComponent(id);

type Tell = (step: string, request: readonly [string, string, unknown?]) => Promise<Answered<null>>;
/** How each category of ours is read. */
const HOW = { model: READS_WITH, ...READ_AFTER_EVERY_CALL };

/** What brings the questions an agent's calls are read for from those `held` to a kind's own. */
export function changesFrom(
  held: z.infer<typeof HeldResults>["categories"],
  id: string,
  version: ReadByKind,
  { tell, notGiven }: { readonly tell: Tell; readonly notGiven: string[] },
): ResultChange[] {
  // The call summary is Bolna's own, in a category of its own: only ours are looked at.
  const names: readonly string[] = Object.values(CATEGORIES);
  const categories = held.filter(({ name }) => names.includes(name));
  const wanted = new Map(questionsOf(version).map((each) => [`${each.category}/${each.name}`, each]));
  const kept = new Set<string>();
  const changes: ResultChange[] = [];
  for (const { id: categoryId, name: category, dispositions, ...read } of categories) {
    const path = `/extraction-categories/${at(categoryId)}`;
    if (differences(HOW, read, category, notGiven).length > 0)
      changes.push({ name: category, after: false, run: () => tell("result_rules", ["PATCH", path, HOW]) });
    for (const each of dispositions) {
      const name = `${category}/${each.name}`;
      const want = wanted.get(name);
      const one = `/dispositions/${at(each.id)}`;
      // A second of one that stays goes at once: whatever call is open is read by the first.
      if (want === undefined || kept.has(name)) {
        const after = want === undefined;
        changes.push({ name, after, run: () => tell("result_drop", ["DELETE", one]) });
        continue;
      }
      kept.add(name);
      const { category: _, ...asked } = want;
      if (differences(asked, each, name, notGiven).length > 0)
        changes.push({
          name,
          after: false,
          run: () => tell("result_change", ["PUT", one, { agent_id: id, ...asked }]),
        });
    }
  }
  for (const [name, want] of wanted) {
    if (kept.has(name)) continue;
    const body = { agent_id: id, ...want, model: READS_WITH };
    changes.push({ name, after: false, run: () => tell("result_add", ["POST", "/dispositions/", body]) });
  }
  // The one that hears a wish not to be called goes first, as a run may stop after any.
  const ofResult = ({ name }: ResultChange) => Number(name.startsWith(CATEGORIES.result));
  return changes.toSorted((one, other) => ofResult(other) - ofResult(one));
}

/**
 * Whether an agent's calls are read for a wish not to be called as we ask it, by all it has its calls read for; null
 * where that is not known, as `notGiven` has a part Bolna did not give back. Answers come back by name, so where it asks
 * more than one question by that name, each must be ours: nothing says whose answer is kept.
 */
export function isStopHeard(kind: string, given: unknown, notGiven: string[]): boolean | null {
  const held = HeldResults.safeParse(given);
  if (!held.success) return null;
  const categories = held.data.categories.filter(({ name }) => name === CATEGORIES.result);
  const questions = categories.flatMap(({ dispositions }) => dispositions.filter(({ name }) => name === RESULT_KEY));
  if (questions.length === 0) return false;
  const [wanted] = questionsOf({ kind, finds: [], scorecard: [], never: [] });
  if (wanted === undefined) return null;
  const { category: _, ...asked } = wanted;
  const changed = [
    ...categories.flatMap((category) => differences(HOW, category, "", notGiven)),
    ...questions.flatMap((question) => differences(asked, question, "", notGiven)),
  ];
  if (changed.length > 0) return false;
  return notGiven.length > 0 ? null : true;
}
