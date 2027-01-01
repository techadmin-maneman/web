// A report sent to Care, then its photographs (./RaiseScreen.tsx), for as long as the page is theirs who pressed Send.

import { isRefused } from "@maneman/ui/useLoad";
import { api, pressedBy, sessionNow, type ProblemAbout } from "../api.ts";
import { booking, issues } from "../content.ts";
import { usage } from "../lib/usage.ts";
import { inTurn, sentWithIt } from "./sent-once.ts";

export interface Report {
  readonly about: ProblemAbout;
  readonly visit: string | null;
  readonly text: string;
}

/** The key of every report that has had no answer, by who sent it and what it says. */
const unanswered = new Map<string, string>();

/** Each goes under its own key however often it is sent, so one whose answer was lost is never filed twice. */
function keyFor(report: string): string {
  const key = unanswered.get(report) ?? crypto.randomUUID();
  unanswered.set(report, key);
  return key;
}

/** Filed, and how many of its photographs are not known to be there; or why not; or the page is no longer theirs. */
type Sent =
  | { readonly is: "filed"; readonly reference: string; readonly photosLost: number }
  | { readonly is: "not filed"; readonly words: string; readonly isNoVisit: boolean }
  | { readonly is: "left" };

/** What a report that was not filed is told. */
function whyNot(answer: { readonly status: number; readonly fields: readonly string[] }, visit: string | null): Sent {
  const { status, fields } = answer;
  // The first is still being filed (409): like no answer at all, it may be there.
  const words = isRefused(status) && status !== 409 ? issues.raise.failed : booking.notChecked;
  const isNoVisit = visit !== null && (status === 404 || (status === 400 && fields.includes("visit_id")));
  return { is: "not filed", words: status === 429 ? issues.raise.limited : words, isNoVisit };
}

export async function fileReport({ about, visit, text }: Report, photos: readonly Blob[]): Promise<Sent> {
  const isTheirs = pressedBy();
  const report = JSON.stringify([sessionNow(), about, visit, text]);
  if (!isTheirs()) return { is: "left" };
  const answer = await api.reportProblem({ about, visit_id: visit, text }, keyFor(report));
  if (!isTheirs()) return { is: "left" };
  if (!answer.ok) return whyNot(answer, visit);
  // The same words sent after this are another report, under a key of their own.
  unanswered.delete(report);
  usage({ name: "issue_reported" });
  const { reference } = answer.body;
  let photosLost = 0;
  await inTurn(reference, async () => {
    for (const [earlier, photo] of photos.entries()) {
      const taken = await api.problemPhoto(reference, photo);
      if (!isTheirs()) return;
      sentWithIt(reference, photo, earlier, taken);
      if (!taken.ok) photosLost += 1;
    }
  });
  return isTheirs() ? { is: "filed", reference, photosLost } : { is: "left" };
}

/** What is said of photographs with no answer, to one who has left the page that would show them. */
export async function saidOfPhotos(reference: string, sent: number): Promise<string | null> {
  const isTheirs = pressedBy();
  const log = await api.problems();
  if (!isTheirs()) return null;
  if (!log.ok) return booking.notChecked;
  const held = log.body.issues.find((issue) => issue.reference === reference)?.photos ?? 0;
  return held < sent ? issues.raise.photoFailed : null;
}
