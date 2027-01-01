// What is added to a report once it is filed, an update, a reopening or a photograph (./IssueActions.tsx), which the API
// takes with no key of its own: one whose answer was lost is looked for in the log before anything more is sent, so none
// is filed twice and none is taken for another. One is under way at a time, whichever page of the report began it.

import { isRefused } from "@maneman/ui/useLoad";
import { api, pressedBy, sessionNow, type Issue } from "../api.ts";
import { became, type Became } from "../lib/became.ts";

/** The client's words, or a photograph as it is sent. */
type Added = string | Blob;
type Answer = { readonly ok: true } | { readonly ok: false; readonly status: number; readonly code: string };

interface Kept {
  /** How many of each its acts have made there: of the photographs, and of the lines in the same words. */
  readonly known: Map<string, number>;
  /** The report as an act last read it, which the page's own read may not have reached. */
  log: Issue | null;
  /** The one sent that had no answer and is not in the log, with how many like it there were: it may still land. */
  lost: { readonly added: Added; readonly before: number } | null;
  /** The act on its way, which the next waits for. */
  underWay: Promise<void> | null;
}
/** By who is in, and by report, so a page opened again still knows. */
const reports = new Map<string, Kept>();

function keptOf(reference: string): Kept {
  const key = `${String(sessionNow())} ${reference}`;
  const kept = reports.get(key) ?? { known: new Map<string, number>(), log: null, lost: null, underWay: null };
  reports.set(key, kept);
  return kept;
}

/** The act on its way for this report, begun by a page of it since left, or by the form that filed it. */
export const underWay = (reference: string): Promise<void> | null => keptOf(reference).underWay;

/** Runs what is done to a report after what is on its way for it, for as long as they who pressed are in. */
export async function inTurn(reference: string, work: () => Promise<void>): Promise<void> {
  const isTheirs = pressedBy();
  const kept = keptOf(reference);
  const earlier = kept.underWay;
  const mine = (async () => {
    await earlier;
    if (isTheirs()) await work();
  })();
  const ended = mine.catch(() => undefined);
  kept.underWay = ended;
  try {
    await mine;
  } finally {
    if (kept.underWay === ended) kept.underWay = null;
  }
}

const kindOf = (added: Added) => (typeof added === "string" ? `words: ${added}` : "photographs");

const countIn = (issue: Issue, added: Added): number =>
  typeof added === "string"
    ? issue.events.filter((event) => event.kind === "you" && event.text === added).length
    : issue.photos;

async function isSame(one: Added, other: Added): Promise<boolean> {
  if (typeof one === "string" || typeof other === "string") return one === other;
  if (one.size !== other.size) return false;
  const [a, b] = await Promise.all([one.arrayBuffer(), other.arrayBuffer()]);
  const bytes = new Uint8Array(b);
  return new Uint8Array(a).every((byte, at) => byte === bytes[at]);
}

/** The report as the log has it now; null where nobody answers. */
async function read(reference: string): Promise<Issue | null> {
  const kept = keptOf(reference);
  const log = await api.problems();
  const now = log.ok ? (log.body.issues.find((issue) => issue.reference === reference) ?? null) : null;
  kept.log = now ?? kept.log;
  return now;
}

/** What became of it, and why where the API refused it. */
export interface Acted {
  readonly came: Became;
  readonly code: string | null;
}

/** Sends with `became`, keeping the API's answer. */
async function acted(send: () => Promise<Answer>, stands: () => Promise<boolean | null>) {
  let answer: Answer | null = null;
  const came = await became(async () => (answer = await send()), stands);
  const last = answer as Answer | null;
  const isAnswered = last !== null && (last.ok || isRefused(last.status));
  return { came, code: last?.ok === false ? last.code : null, isAnswered };
}

/** `shown`: the report as the page has it, which may be older than what this page has done to it since. */
export async function addOnce(
  { shown, reference }: { readonly shown: Issue; readonly reference: string },
  added: Added,
  send: () => Promise<Answer>,
): Promise<Acted> {
  const isTheirs = pressedBy();
  const kept = keptOf(reference);
  const kind = kindOf(added);
  const thereNow = () =>
    Math.max(countIn(shown, added), kept.log === null ? 0 : countIn(kept.log, added), kept.known.get(kind) ?? 0);
  const { lost } = kept;
  if (lost !== null) {
    const now = await read(reference);
    if (!isTheirs()) return { came: "left", code: null };
    if (now === null) return { came: "unknown", code: null };
    kept.lost = null;
    if (countIn(now, lost.added) > lost.before && (await isSame(lost.added, added)))
      return { came: "done", code: null };
  }
  const before = thereNow();
  const { came, code, isAnswered } = await acted(send, async () => {
    const now = await read(reference);
    return now === null ? null : countIn(now, added) > before;
  });
  if (came === "done") kept.known.set(kind, before + 1);
  else if (!isAnswered && came !== "left") kept.lost = { added, before };
  return { came, code };
}

/**
 * A photograph sent with the report as it was filed (./file-report.ts), `earlier` of them before it: one taken is there,
 * and one with no answer may still land, so the next act reads the log first.
 */
export function sentWithIt(reference: string, photo: Blob, earlier: number, answer: Answer): void {
  const kept = keptOf(reference);
  const kind = kindOf(photo);
  if (answer.ok) kept.known.set(kind, (kept.known.get(kind) ?? 0) + 1);
  // There for certain only where the log holds more than all those before it, which may have landed too.
  else if (!isRefused(answer.status)) kept.lost = { added: photo, before: earlier };
}

/** The client's word that it is sorted, which is safe to send twice. */
export const sortOnce = (reference: string): Promise<Acted> =>
  acted(
    () => api.problemSorted(reference),
    async () => {
      const now = await read(reference);
      return now === null ? null : now.state === "resolved";
    },
  );
