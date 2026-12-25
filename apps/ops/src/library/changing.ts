// A change of a library item as it is sent: one refused as the item moved on is told from the item read again, and sent
// again by itself where what moved is nothing it was made over.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Failure } from "@maneman/web-kit/refusal";
import { library as copy } from "../content/library.ts";
import { asUnconfirmed } from "../lib/may-be-in.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { libraryApi, type Answered, type Item } from "./library-api.ts";

export const whoDid = (by: string): string => staffName(whoWords(by));

export type CameFirst =
  | { readonly what: "retired"; readonly by: string }
  | { readonly what: "replaced"; readonly by: string; readonly at: string }
  /** It was given the role Prices, which the reader may not see. */
  | { readonly what: "prices" }
  /** It was a price file, and is one no more: what was meant for few eyes would be read by many. */
  | { readonly what: "opened" }
  /** The name or the role this would change is not as it was read; who did it is not told. */
  | { readonly what: "changed" };

export type Sent =
  | { readonly ok: true; readonly item: Item }
  | {
      readonly ok: false;
      readonly failure: Failure;
      /** The item read again; null where it was not, or did not come. */
      readonly now: Item | null;
      readonly first: CameFirst | null;
    };

interface Change {
  readonly write: (revision: string) => Promise<Answered>;
  /** Whether the item read again has the change already: it is done then, not refused. */
  readonly isIn?: (now: Item) => boolean;
  /** What of the item it changes, where that is not its file. */
  readonly sets?: "name" | "role";
}

const inUse = (item: Item) => item.versions.find((version) => version.in_use);

/** What somebody did to the item between its being read and now; null for nothing the change was made over. */
function cameFirst(read: Item, now: Item, sets?: "name" | "role"): CameFirst | null {
  if (now.retired !== null && read.retired === null) return { what: "retired", by: now.retired.by };
  if (now.hidden) return { what: "prices" };
  if (read.role === "prices" && now.role !== "prices") return { what: "opened" };
  const current = inUse(now);
  if (current !== undefined && current.version !== inUse(read)?.version) {
    return { what: "replaced", by: current.set.by ?? "", at: current.set.at };
  }
  return sets !== undefined && now[sets] !== read[sets] ? { what: "changed" } : null;
}

/** The refusals that say the item may not be as it was read. */
const READ_AGAIN: ReadonlySet<string> = new Set(["superseded", "not_changeable", "not_permitted", "in_use"]);

export async function sendOver(read: Item, { write, isIn, sets }: Change): Promise<Sent> {
  const answer = await write(read.revision);
  if (answer.ok) return { ok: true, item: answer.body.item };
  const refused = { ok: false, failure: asUnconfirmed(answer), now: null, first: null } as const;
  if (!READ_AGAIN.has(answer.code)) return refused;
  const again = await libraryApi.item(read.id);
  if (!again.ok) return refused;
  const { item: now } = again.body;
  if (isIn?.(now) === true) return { ok: true, item: now };
  const first = cameFirst(read, now, sets);
  if (first !== null || answer.code !== "superseded") return { ...refused, now, first };
  const second = await write(now.revision);
  return second.ok ? { ok: true, item: second.body.item } : { ...refused, failure: asUnconfirmed(second), now };
}

/** What somebody did first, in a line; `then` is said after another's file, which is there to be read. */
export function saysFirst(first: CameFirst, today: string, then: string = copy.first.readIt): string {
  switch (first.what) {
    case "retired":
      return copy.first.retired(whoDid(first.by));
    case "replaced":
      return `${keptWhole(copy.first.replaced(whoDid(first.by), first.at, today))} ${then}`;
    case "prices":
    case "opened":
    case "changed":
      return copy.first[first.what];
  }
}
