// A change of a kind of call as it is sent: the page takes the kind as it then stands, and one refused as the kind moved
// on, or that nobody answered, is told from the kind read again.

import type { Failure } from "@maneman/web-kit/refusal";
import { whoami } from "../lib/access.ts";
import { asUnconfirmed, mayBeIn } from "../lib/may-be-in.ts";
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

/** The refusals that say the kind may not be as it was read. */
const READ_AGAIN: ReadonlySet<string> = new Set(["superseded", "not_changeable", "not_permitted", "in_use"]);

/** Whether what the library has now may be why: a file the kind uses was retired, or is longer than it was. */
const isOfFiles = ({ code, fields }: Failure): boolean => code === "invalid_request" && fields?.[0] === "library";

/**
 * The kinds sent a change whose answer was lost, and the read after it too: asked again under the same key, the first
 * answer would be given for what somebody may have undone since, so the kind is read before the next is sent.
 */
const unsure = new Set<string>();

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
  if (unsure.has(read.id)) {
    const since = await kindsApi.kind(read.id);
    if (!since.ok) return { ok: false, failure: { code: "unconfirmed" }, now: null, first: null };
    unsure.delete(read.id);
    kindsApi.letGo(read.id);
    if (await isIn(since.body.kind, "unconfirmed")) {
      onKind(since.body.kind);
      return { ok: true };
    }
  }
  const answer = await write();
  if (answer.ok) {
    kindsApi.letGo(read.id);
    onKind(answer.body.kind);
    return { ok: true };
  }
  const refused = { ok: false, failure: asUnconfirmed(answer), now: null, first: null } as const;
  if (!READ_AGAIN.has(answer.code) && !mayBeIn(answer.code) && !isOfFiles(answer)) return refused;
  const again = await kindsApi.kind(read.id);
  if (!again.ok) {
    if (mayBeIn(answer.code)) unsure.add(read.id);
    return refused;
  }
  const { kind: now } = again.body;
  onKind(now);
  if (await isIn(now, answer.code)) {
    kindsApi.letGo(read.id);
    return { ok: true };
  }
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

/** Reads the kind again where a press was refused; why nobody here may change it now, or null where they may. */
export async function goneSince(id: string, onKind: (kind: Kind) => void): Promise<string | null> {
  const now = await kindsApi.kind(id);
  if (!now.ok) return null;
  const { retired, mine, team } = now.body.kind;
  onKind(now.body.kind);
  if (retired !== null) return copy.first.retired(whoDid(retired));
  return mine ? null : copy.first.team(copy.teams[team]);
}
