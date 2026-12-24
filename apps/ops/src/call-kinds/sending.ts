// A change of a kind of call as it is sent: the page takes the kind as it then stands, and one refused as the kind moved
// on, or that nobody answered, is told from the kind read again.

import type { Failure } from "@maneman/web-kit/refusal";
import { whoami } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { callKinds as copy } from "../content/call-kinds.ts";
import { cameFirst, changesIn, type CameFirst } from "./came-first.ts";
import { kindsApi, type Kind } from "./kinds-api.ts";

type Answered = Awaited<ReturnType<typeof kindsApi.kind>>;

export type Sent =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly failure: Failure;
      /** The kind read again; null where it was not asked for, or did not come. */
      readonly now: Kind | null;
      /** What somebody did to it first; null where nobody did, or it is not known. */
      readonly first: CameFirst | null;
    };

/** Answers a change may have been made behind: none came, or it failed after the write. */
const MAY_BE_IN: ReadonlySet<string> = new Set(["unconfirmed", "internal_error", "unknown"]);
export const mayBeIn = (code: string): boolean => MAY_BE_IN.has(code);
/** The answers that say the kind may not be as it was read. */
const READ_AGAIN = new Set(["superseded", "not_changeable", "not_permitted", "in_use", ...MAY_BE_IN]);

/** Whether what the library has now may be why: a file the kind uses was retired, or is longer than it was. */
const isOfFiles = ({ code, fields }: Failure): boolean => code === "invalid_request" && fields?.[0] === "library";

/**
 * Sends a change made over `read`. `isIn` tells whether the kind read again holds it already, as where the answer to it
 * was lost, which `code` tells from a refusal: it is done then.
 */
export async function sendOver(
  read: Kind,
  {
    write,
    isIn,
    onKind,
  }: {
    readonly write: () => Promise<Answered>;
    readonly isIn: (now: Kind, code: string) => boolean | Promise<boolean>;
    readonly onKind: (kind: Kind) => void;
  },
): Promise<Sent> {
  const answer = await write();
  if (answer.ok) {
    onKind(answer.body.kind);
    return { ok: true };
  }
  if (!READ_AGAIN.has(answer.code) && !isOfFiles(answer)) return { ok: false, failure: answer, now: null, first: null };
  const again = await kindsApi.kind(read.id);
  if (!again.ok) return { ok: false, failure: answer, now: null, first: null };
  const { kind: now } = again.body;
  onKind(now);
  if (await isIn(now, answer.code)) return { ok: true };
  return { ok: false, failure: answer, now, first: cameFirst(read, now) };
}

/** Whether it was the reader who did it, whose own answer was lost. */
export async function wasMine(did: { readonly by: string } | null | undefined): Promise<boolean> {
  if (did === null || did === undefined) return false;
  const me = await whoami();
  return me.ok && me.body.signed_in_as === did.by;
}

/** Who did it, by name; "Someone" where it is not told. */
export const whoDid = (did: { readonly by: string } | null): string =>
  did === null ? copy.first.someone : staffName(whoWords(did.by));

const partsIn = (first: CameFirst) => changesIn(first).map(({ part }) => part);

/** What somebody did first, in a line; `today` as the page has it. */
export function saysFirst(first: CameFirst, today: string): string {
  switch (first.what) {
    case "retired":
      return copy.first.retired(whoDid(first.by));
    case "approved":
      return first.changes.length === 0
        ? copy.first.approved(whoDid(first.by))
        : copy.first.approvedChanged(whoDid(first.by), partsIn(first), first.by.at, today);
    case "team":
      return copy.first.team(copy.teams[first.team]);
    case "discarded":
      return copy.first.discarded;
    case "changed":
      return copy.first.changed(whoDid(first.by), partsIn(first), first.by?.at ?? null, today);
  }
}

/** The same over the page, which has what they changed now: it is to be read before anything else is pressed. */
export function saysFirstOverPage(first: CameFirst, today: string): string {
  const words = saysFirst(first, today);
  const isUnread = first.what === "changed" || (first.what === "approved" && first.changes.length > 0);
  return isUnread ? `${words} ${copy.first.lookAgain}` : words;
}
