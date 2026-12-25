// What an agent of ours has at Bolna, held against what we sent it: its settings, and what its calls are read for
// (./bolna-questions.ts).

import { z } from "zod";
import type { ReadFor } from "../../policy/call-agents.ts";
import type { Answered, Edited, ResultChange } from "./agents.ts";
import { CATEGORIES, questionsOf, READ_AFTER_EVERY_CALL, READS_WITH, RESULT_KEY } from "./bolna-questions.ts";

export const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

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
 * is not), and a setting it does not give back is not known to be changed: `notGiven` gathers those.
 */
export function differences(sent: unknown, held: unknown, part = "", notGiven: string[] = []): Edited[] {
  if (held === undefined) {
    notGiven.push(part);
    return [];
  }
  if (Array.isArray(sent) && Array.isArray(held) && sent.length !== held.length)
    return [{ part, now: withoutValues(held) }];
  if (isObject(sent) && isObject(held))
    return Object.entries(sent).flatMap(([key, value]) =>
      differences(value, held[key], part === "" ? key : `${part}.${key}`, notGiven),
    );
  if (sent === held) return [];
  if (isObject(held)) return [{ part, now: withoutValues(held) }];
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
  version: ReadFor,
  tell: Tell,
): ResultChange[] {
  // The call summary is Bolna's own, in a category of its own: only ours are looked at.
  const names: readonly string[] = Object.values(CATEGORIES);
  const categories = held.filter(({ name }) => names.includes(name));
  const wanted = new Map(questionsOf(version).map((each) => [`${each.category}/${each.name}`, each]));
  const kept = new Set<string>();
  const changes: ResultChange[] = [];
  for (const { id: categoryId, name: category, dispositions, ...read } of categories) {
    const path = `/extraction-categories/${at(categoryId)}`;
    if (differences(HOW, read).length > 0)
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
      if (differences(asked, each).length > 0)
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
 * where that can't be read.
 */
export function isStopHeard(given: unknown): boolean | null {
  const held = HeldResults.safeParse(given);
  if (!held.success) return null;
  const [wanted] = questionsOf({ finds: [], scorecard: [], never: [] });
  const category = held.data.categories.find(({ name }) => name === CATEGORIES.result);
  const question = category?.dispositions.find(({ name }) => name === RESULT_KEY);
  if (wanted === undefined || category === undefined || question === undefined) return false;
  const { category: _, ...asked } = wanted;
  return differences(HOW, category).length === 0 && differences(asked, question).length === 0;
}
