// A movement recorded by hand (./StockForm.tsx) whose answer never came. Its key is kept, so the same press is not
// written twice. In a form opened since, where the stock shows one like it, the check says so, and the same is a second
// one. Where it shows none the key stays: it never landed, or is still being written. A count is of what is there now,
// so another form's is always a new one.

import type { Stock } from "../api.ts";
import { whoami } from "../lib/access.ts";
import type { Row, Write } from "./movement-write.ts";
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
  readonly row: Row | null;
  /** Whether another, unlike it in what no row shows, went from this page since: a row may be either's. */
  isOneOfSeveral: boolean;
}

/** A movement in the stock like one whose answer was lost. */
interface Like {
  readonly at: string;
  /** Whether it is that one for sure: all that was typed is the same. */
  readonly isIt: boolean;
}

const LOST = new Map<string, Lost>();

const nameOf = ({ url, fields }: Write): string => `${url} ${JSON.stringify(fields)}`;

/** The same movement as one sent from another form, whose answer was lost. */
function lostElsewhere(write: Write, form: Form): Lost | null {
  const lost = LOST.get(nameOf(write));
  return lost === undefined || lost.form === form ? null : lost;
}

const isLike = (one: Row, other: Row): boolean =>
  one.consumable_code === other.consumable_code &&
  one.place_id === other.place_id &&
  one.quantity === other.quantity &&
  one.reason === other.reason &&
  one.note === other.note &&
  one.to === other.to;

/** Whether another lost one is like this in all that its row shows. */
const isLikeAnother = (name: string, row: Row | null): boolean =>
  row !== null && [...LOST.values()].some((each) => each.name !== name && each.row !== null && isLike(each.row, row));

/** Where a transfer's row went: on its way still, or into a kit at once; null once it has been received. */
function destinationOf(stock: Stock, row: Movement): string | null {
  const onItsWay = stock.in_transit.find(
    (each) =>
      each.sent_at === row.at &&
      each.consumable_code === row.consumable_code &&
      each.from === row.place_id &&
      each.quantity === -row.quantity,
  );
  const arrived = stock.movements.find(
    (each) => each.at === row.at && each.consumable_code === row.consumable_code && each.quantity === -row.quantity,
  );
  return onItsWay?.to ?? arrived?.place_id ?? null;
}

/** The movement in the stock that this one, lost from another form, became or may have; null where there is none. */
export function alreadyIn(stock: Stock, write: Write, form: Form): Like | null {
  const lost = lostElsewhere(write, form);
  const { row } = write;
  if (lost === null || row === null) return null;
  const isTold = (each: Movement) => row.to === null || destinationOf(stock, each) !== null;
  const mayBe = stock.movements.filter(
    (each) =>
      !lost.before.has(each.at) &&
      each.by.toLowerCase() === lost.by.toLowerCase() &&
      // Where it went is not known once it has been received: it may be this one.
      isLike({ ...each, isOfALot: false, to: isTold(each) ? destinationOf(stock, each) : row.to }, row),
  );
  const like = mayBe.find(isTold) ?? mayBe[0];
  if (like === undefined) return null;
  return { at: like.at, isIt: isTold(like) && !row.isOfALot && !lost.isOneOfSeveral };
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
  if (me.ok)
    LOST.set(name, {
      name,
      form,
      by: me.body.signed_in_as,
      before,
      row: write.row,
      isOneOfSeveral: isLikeAnother(name, write.row),
    });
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
  for (const lost of LOST.values()) {
    const isAnother = lost.name !== nameOf(write) && lost.row !== null && write.row !== null;
    if (isAnother && isLike(lost.row, write.row)) lost.isOneOfSeveral = true;
  }
  if (!answer.ok && answer.code === "unconfirmed") void keep(stock, write, form);
  else LOST.delete(nameOf(write));
  return answer;
}
