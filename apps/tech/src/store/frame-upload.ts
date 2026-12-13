// One photograph kept on the phone, sent up with its thumbnail. The outbox says which and when (./outbox.ts).

import { api } from "../api.ts";
import { get, put, sameHands } from "./db.ts";
import type { Frame, SetFrame } from "./records.ts";
import { classify, classifyUpload, type Refused, type Verdict } from "./verdict.ts";

/**
 * The file of a frame, read into memory. One the phone has lost, read afresh from the store and still not there, is
 * empty, which the API refuses, so it is taken again: sent unread, it would fail as no signal does, for ever.
 */
export async function fileOf(frame: Frame): Promise<Blob> {
  const bytes = await frame.frame
    .arrayBuffer()
    .catch(async () => (await get("frames", frame.id))?.frame.arrayBuffer())
    .catch(() => undefined);
  return new Blob(bytes === undefined ? [] : [bytes], { type: frame.frame.type });
}

/**
 * One frame, the photograph first: the API answers it with its take, and takes
 * the thumbnail only for that take, so it is never kept beside another.
 *
 * The frame is not kept again with its take: WebKit loses the files of a
 * record kept a second time (https://bugs.webkit.org/show_bug.cgi?id=235687).
 * A round stopped before the thumbnail sends the photograph again, which
 * replaces itself.
 */
export async function uploadFrame(frame: SetFrame): Promise<Verdict | null> {
  const theirs = sameHands();
  let link = await api.uploadLink(frame.job_id, frame.phase, frame.angle);
  if (!link.ok) return classify(link);
  let take = frame.take;
  if (take === undefined) {
    const file = await fileOf(frame);
    let sent = await api.upload(link.body.upload_url, file);
    if (!sent.ok && linkLapsed(sent)) {
      // A link lives a quarter of an hour: one that lapsed on the way is asked for again, never read as the job changing.
      link = await api.uploadLink(frame.job_id, frame.phase, frame.angle);
      if (!link.ok) return classify(link);
      sent = await api.upload(link.body.upload_url, file);
    }
    if (!sent.ok) {
      const verdict: Verdict = linkLapsed(sent) ? { kind: "not_up" } : classifyUpload(sent);
      if (verdict.kind === "refused" && theirs()) await markRefused(frame, file);
      return verdict;
    }
    // An API from before thumbnails names no take: the photograph goes alone.
    take = sent.body?.take;
  }
  return take === undefined ? null : uploadThumbnail(frame, link.body.small_upload_url, take);
}

/**
 * The thumbnail of a photograph that is up. It never holds up the job: one that does not go, or that the API refuses,
 * is let go, since the client app then shows the photograph itself.
 */
async function uploadThumbnail(frame: SetFrame, url: string, take: string): Promise<Verdict | null> {
  if (frame.small === undefined) return null;
  let sent = await api.uploadThumbnail(url, take, frame.small);
  if (!sent.ok && linkLapsed(sent)) {
    const link = await api.uploadLink(frame.job_id, frame.phase, frame.angle);
    sent = link.ok ? await api.uploadThumbnail(link.body.small_upload_url, take, frame.small) : link;
  }
  return !sent.ok && sent.status === 401 ? classify(sent) : null;
}

/** An upload link that ran out: the API knows no slot by it, and answers 404. */
const linkLapsed = (answer: Refused) => answer.status === 404;

/**
 * A photograph the API would not take is marked, so the capture screen asks for its angle again. It is kept as the
 * copy that was sent, never as the store's own file, which WebKit would lose.
 */
async function markRefused(frame: SetFrame, file: Blob): Promise<void> {
  const { id, job_id, angle, phase, kept_at } = frame;
  await put("frames", { id, job_id, angle, phase, kept_at, frame: file, refused: true } satisfies Frame);
}
