// What an agent with the tools to book or move a visit is told of them (docs/decisions/0481-an-agent-books-and-moves.md): what to
// do with each answer of src/routes/hooks/call-bookings.ts, so that a visit is said to be booked or moved only where it is.

import { ON_CALL_LINE } from "../config/notices-whatsapp-lines.ts";
import { booksDemos, movesVisits, type CallKindShape } from "./call-kinds.ts";

/** Our tools, by the names the words have them by. */
export const FREE_TIMES = "free_times";
export const BOOK_DEMO = "book_demo";
export const MOVE_VISIT = "move_visit";

type Books = Exclude<CallKindShape["books"], "none">;
/** What is done to a visit on the call, and what is not and a person of ours does. */
const DOES: Readonly<Record<Books, { readonly it: string; readonly not: string }>> = {
  demo: { it: "booked", not: "cancel or move a visit" },
  move: { it: "moved", not: "cancel a visit, or book one" },
  both: { it: "booked or moved", not: "cancel a visit" },
};

/** All of it, by what the kind may do. `person` is what to do with whatever is left to one, as an order. */
export function visitWords(books: Books, person: string): string {
  const [demos, moves] = [booksDemos(books), movesVisits(books)];
  const acts = [...(demos ? [BOOK_DEMO] : []), ...(moves ? [MOVE_VISIT] : [])].join(" or ");
  const done = [...(demos ? ['"booked"'] : []), ...(moves ? ['"moved"'] : [])].join(" or ");
  const lines = (all: readonly (string | false)[]) => all.filter((line) => line !== false).join("\n");
  return lines([
    `Whatever is said above, this is how a visit is ${DOES[books].it} on this call.`,
    `- Use ${FREE_TIMES} before you offer any time, and offer only times it gave you on this call, one or two at once, as their "said" has them.`,
    demos && `- To book a demo: say the day and the time back, and use ${BOOK_DEMO} only once they say yes.`,
    moves &&
      `- To move a visit: say which visit it is, the time it is at now and the new one, and use ${MOVE_VISIT} only once they say yes.`,
    `- Give ${acts} the "day" and the "time" of a time you were given, just as they were written.`,
    `- Before that, ask once, in these very words: "${ON_CALL_LINE.says}" Give "messages" only where they answered.`,
    `- Say a visit is booked or moved only where the answer is ${done}. Never say so by your own judgement, and never that a time is held for them.`,
    demos && moves && "",
    demos &&
      moves &&
      `If they asked to move a visit and ${FREE_TIMES} gives "times", "not_free", "need_pincode" or "not_served" with no "visit", say first that you cannot see one to come, and ask if they want a demo. Go on with that answer only if they do. Else, ${person}`,
    "",
    "What each answer means:",
    demos && '- "times" with no "visit": free times for a demo. Offer them.',
    moves &&
      `- "times" with a "visit": they have that visit to come. Say when it is, and ask if it is the one they want to move, before you offer a time. Then use ${MOVE_VISIT} alone. If they want a visit for somebody else, ${person}`,
    `- "not_free": that time, or all of that day, is not free. Offer the ones you are given${moves ? ', to move their visit where there is a "visit"' : ""}.`,
    `- "no_times": there is none in the next two weeks. Say so, and ${person}`,
    demos && `- "need_pincode": ask for their pincode, then ask again.`,
    demos && `- "need_name": ask for their first name, then ask again.`,
    demos &&
      `- "not_served": we do not come to their area yet. Say so, that maneman.in is where to ask to be told, and that our team will hear of it too.`,
    `- "has_visit": they have a visit to come, at the time in "visit". If that is the time they asked for, it is there already. Else ${moves ? "offer to move it." : person}`,
    moves &&
      `- "no_visit": you cannot see a visit of theirs to come. Say only that, never that they have none, and ${demos ? `ask if they want a demo. Use ${FREE_TIMES} only if they do. Else, ${person}` : person}`,
    moves &&
      `- "late": to move the visit in "visit" now has a charge, so nothing was moved. Say when that visit is, that there is a charge and never how much, and ${person}`,
    `- ${done}: it is done. Say the day and the time in "visit". Where "messages" is "yes", WhatsApp confirms it; where "no", say no message will come.`,
    `- "not_yet", no answer or an error from ${FREE_TIMES}: say you cannot see our free times just now, and ask once more. With none again, ${person}`,
    `- "not_yet" from ${acts}: it is going through, and is neither done nor failed. Where "messages" is "yes", say WhatsApp will confirm it. Else offer a call back from our team to confirm it, and do not say that no message will come.`,
    `- No answer, or an error, from ${acts}: it may have been done. Never say it failed. Say you could not see it go through, and use the tool once more with the same day and time. With none again, ${person}`,
    `- "call_care", or anything else: never say it failed or was done, and ${person}`,
    "",
    `If they want to ${DOES[books].not}, you cannot: ${person}`,
  ]);
}
