// A movement recorded by hand (./StockForm.tsx) whose answer never came. Its key is kept, so the same press is not
// written twice. In a form opened since, one the stock shows by then landed: the check says so, and the same movement is a
// second one. One it does not show keeps its key, as it never landed or is still being written. A count is of what is
// there now, so another form's is always a new one.

import type { Stock } from "../api.ts";
import { whoami } from "../lib/access.ts";
import type { Write } from "./movement-write.ts";
import { stockApi } from "./stock-api.ts";

type Movement = Stock["movements"][number];

/** The form a movement was sent from, by itself alone. */
export type Form = object;

interface Lost {
  readonly name: string;
  /** The last form that sent it, whose own press again is the same movement. */
  form: Form;
  readonly by: string;
  /** When each movement the stock showed as it was first lost was written: none of them is this one. */
  readonly before: ReadonlySet<string>;
}

const LOST = new Map<string, Lost>();

const nameOf = ({ url, fields }: Write): string => `${url} ${JSON.stringify(fields)}`;

/** The same movement as one sent from another form, whose answer was lost. */
function lostElsewhere(write: Write, form: Form): Lost | null {
  const lost = LOST.get(nameOf(write));
  return lost === undefined || lost.form === form ? null : lost;
}

/** The movement in the stock that this one, lost from another form, became; null where there is none. */
export function alreadyIn(stock: Stock, write: Write, form: Form): Movement | null {
  const lost = lostElsewhere(write, form);
  const { row } = write;
  if (lost === null || row === null) return null;
  const isIts = (each: Movement) =>
    !lost.before.has(each.at) &&
    each.by.toLowerCase() === lost.by.toLowerCase() &&
    each.consumable_code === row.consumable_code &&
    each.place_id === row.place_id &&
    each.quantity === row.quantity &&
    each.reason === row.reason;
  return stock.movements.find(isIts) ?? null;
}

/** Keeps one whose answer was lost; lost again under the same key, it is still the first that is looked for. */
async function keep(stock: Stock, write: Write, form: Form): Promise<void> {
  const name = nameOf(write);
  const kept = LOST.get(name);
  if (kept !== undefined) {
    kept.form = form;
    return;
  }
  const before = new Set(stock.movements.map(({ at }) => at));
  const me = await whoami();
  if (me.ok) LOST.set(name, { name, form, by: me.body.signed_in_as, before });
}

/** Sends a movement: a new one where the same, lost from another form, landed, or is a count. */
export async function sendMovement(
  stock: Stock,
  write: Write,
  form: Form,
): Promise<Awaited<ReturnType<Write["send"]>>> {
  const isAnew = write.row === null ? lostElsewhere(write, form) !== null : alreadyIn(stock, write, form) !== null;
  if (isAnew) {
    LOST.delete(nameOf(write));
    stockApi.letGo(write.url, write.fields);
  }
  const answer = await write.send();
  if (!answer.ok && answer.code === "unconfirmed") void keep(stock, write, form);
  else LOST.delete(nameOf(write));
  return answer;
}
