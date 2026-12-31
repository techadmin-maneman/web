// The offline outbox. Every action the technician takes is written here first,
// with a client-generated event ID, and sent when the phone has signal. Nothing
// a technician does is lost because a basement had none.
//
// The ordering rules are in ./replay.ts, and what each refusal means for the round
// in ./verdict.ts; this file is the store and the sending.

import type { Moved } from "@maneman/web-kit/api";
import { reportClientError } from "@maneman/web-kit/client-errors";
import {
  api,
  pathFor,
  type Angle,
  type CheckIn,
  type EventBody,
  type EventKind,
  type JobState,
  type Phase,
} from "../api.ts";
import { addUnless, firstIn, get, put, remove, sameHands, STEP_INDEX, update } from "./db.ts";
import {
  forgetClosed,
  forgetMarks,
  forgetStartAtCheckIn,
  keepArrival,
  keepJob,
  keepWhatLanded,
  keepStartAtCheckIn,
  keptStartAtCheckIn,
} from "./jobs.ts";
import { fileOf, uploadFrame } from "./frame-upload.ts";
import { isOfPatch, isSetFrame, type DoorFrame, type Frame } from "./records.ts";
import {
  account,
  closesUnserviced,
  MOST_TRIES,
  nextToSend,
  nextTryAt,
  STUCK_AFTER_MS,
  waitBeforeTry,
  type EventState,
  type JobAccount,
  type Queued,
} from "./replay.ts";
import { inTurn, nextRoundIn, noNextRound, NO_SIGNAL_WAIT_MS, stoppedOnceSent } from "./next-round.ts";
import { allOfTheirs, isNoOnes, settled, stillFor } from "./settled.ts";
import { uuidv7 } from "./uuidv7.ts";
import { sendFinishAsks } from "./finish-asks.ts";
import { classify, classifyUpload, type Verdict } from "./verdict.ts";

export type { EventKind, Frame, JobAccount, Queued };
export { account, checkInRefusedAsEarly, putRightOn, refusedAsEarly } from "./replay.ts";

/** The note of a write the API kept failing at its end until it stopped: sent again from the Waiting screen. */
export const STUCK = "stuck";

/** A stopped write sent again: nothing stopped it, and its tries are counted afresh. */
const AFRESH = { state: "waiting", note: null, fields: [], request_id: null, attempts: 0, next_at: null } as const;

/** Why a replay stopped short, so the screen can say it plainly. */
type Stopped = "offline" | "signed-out" | null;

type Refusal = Extract<Verdict, { readonly kind: "refused" }>;

interface Replayed extends Readonly<Record<"sent" | "superseded" | "refused", number>> {
  readonly stopped: Stopped;
  /** Whether it stopped as "offline" for a photograph that would not go up: the other visits' writes were tried. */
  readonly notUp?: boolean;
}

const listeners = new Set<() => void>();

/** Screens re-read the outbox whenever it changes: a queue, a send, a supersede. */
export function onChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed(): void {
  for (const listener of listeners) listener();
}

export const events = (): Promise<Queued[]> => allOfTheirs("outbox");

/** The plain account of what has not yet reached us, one line per job. */
export async function held(): Promise<JobAccount[]> {
  return account(await events());
}

/** One of a job's steps in a state, by the outbox's index. */
const stepIn = (jobId: string, kind: EventKind, state: EventState): IDBValidKey => [jobId, kind, state];

/**
 * Queues one write. The screen calls this and moves on: the job is recorded on
 * the phone whether or not there is signal.
 *
 * A step already waiting is not queued a second time: a second tap on a gloved
 * screen, or the screen opened twice, sends it once. A word to the client takes
 * the place of one still waiting: the last one pressed is the one to say. `startsAt` is the job's
 * start as the card said when the technician acted, which the API checks
 * against the one it holds; once they have checked in, the start the card said
 * then.
 */
export async function queue<K extends EventKind>(
  kind: K,
  jobId: string,
  body: EventBody<K>,
  startsAt: string | null = null,
): Promise<Queued> {
  const theirs = sameHands();
  await settled();
  const waiting = stepIn(jobId, kind, "waiting");
  const already = await firstIn("outbox", STEP_INDEX, waiting);
  if (already !== null && kind !== "update") return already;

  const event = {
    id: uuidv7(),
    job_id: jobId,
    kind,
    path: pathFor(kind, jobId),
    body,
    queued_at: Date.now(),
    starts_at: await startSentWith({ kind, jobId, startsAt, theirs }),
    state: "waiting" as const,
    note: null,
    fields: [],
    moved: null,
    request_id: null,
    attempts: 0,
    next_at: null,
  };
  stillFor(theirs);
  const kept = await addUnless(STEP_INDEX, waiting, event, kind === "update");
  if (kept.added) {
    changed();
    return { ...event, seq: kept.key };
  }
  // Another screen queued the same step a moment before this one.
  return (await get("outbox", kept.key)) ?? { ...event, seq: kept.key };
}

/**
 * The start a step is sent with. A check-in keeps the card's; every later step of the job carries that same start,
 * so a move ops make once the technician has arrived is refused rather than taken in by a card read again since. A word
 * to the client is of the visit as it was drawn, whatever an early check-in left behind.
 */
async function startSentWith({
  kind,
  jobId,
  startsAt,
  theirs,
}: {
  kind: EventKind;
  jobId: string;
  startsAt: string | null;
  theirs: () => boolean;
}): Promise<string | null> {
  if (kind === "check_in") {
    stillFor(theirs);
    if (startsAt !== null) await keepStartAtCheckIn(jobId, startsAt);
    return startsAt;
  }
  return kind === "update" ? startsAt : ((await keptStartAtCheckIn(jobId)) ?? startsAt);
}

/**
 * A step the API refused, sent again as the technician corrected it. It keeps
 * its place in the queue, so the steps queued behind it follow it, and it goes
 * under a new event ID, since the API recorded nothing of the refused one. One
 * stuck got no answer, so it may be recorded: as it was, it keeps its event ID.
 */
export async function correct(seq: number, body: EventBody<EventKind>): Promise<void> {
  await update("outbox", seq, (refused) => {
    if (refused === null) return null;
    const asItWas = refused.note === STUCK && JSON.stringify(refused.body) === JSON.stringify(body);
    return { ...refused, ...AFRESH, id: asItWas ? refused.id : uuidv7(), body };
  });
  changed();
}

/**
 * A photograph frame and its thumbnail, held on the phone until the API
 * confirms their upload and never written to the phone's gallery (the design's
 * line on the Waiting screen).
 *
 * One frame per angle: the API keeps one photograph for each, so a second
 * frame for the same angle — a double tap — replaces the first rather than
 * standing in for the next angle.
 */
export async function keepFrame({
  jobId,
  small,
  ...taken
}: {
  jobId: string;
  angle: Angle;
  phase: Phase;
  frame: Blob;
  small?: Blob;
  of_patch?: true;
}): Promise<string> {
  const theirs = sameHands();
  const id = `${jobId}:${taken.phase}:${taken.angle}`;
  const kept: Frame = {
    id,
    job_id: jobId,
    ...taken,
    kept_at: Date.now(),
    ...(small === undefined ? {} : { small }),
  };
  await settled();
  stillFor(theirs);
  await put("frames", kept);
  changed();
  return id;
}

/** The photograph of the door a no-show will go with, one a job: a second replaces the first. */
export async function keepDoorFrame(jobId: string, frame: Blob): Promise<void> {
  const theirs = sameHands();
  const kept: DoorFrame = {
    id: `${jobId}:door`,
    job_id: jobId,
    angle: "door",
    phase: "door",
    frame,
    kept_at: Date.now(),
  };
  await settled();
  stillFor(theirs);
  await put("frames", kept);
  changed();
}

export async function dropFrame(id: string): Promise<void> {
  await remove("frames", id);
  changed();
}

/**
 * A refused close the technician went on without: what they did instead is not held behind it, and the phone no longer
 * says the visit closed.
 */
export async function dropClose({ seq, job_id }: Queued): Promise<void> {
  await remove("outbox", seq);
  await forgetClosed(job_id);
  changed();
}

export const frames = (): Promise<Frame[]> => allOfTheirs("frames");

/** Every job with a write or a photograph that has not reached us: the phone keeps its card until they have. */
export async function unsentJobs(read = allOfTheirs): Promise<Set<string>> {
  const unsent = (await read("outbox")).filter((event) => event.state !== "early");
  const held = (await read("frames")).filter((frame) => !isOfPatch(frame));
  return new Set([...unsent, ...held].map((each) => each.job_id));
}

/** After the technician has read what changed: the job's stopped events go, and its queue can run again. */
export async function forget(jobId: string): Promise<void> {
  for (const event of await events()) {
    if (event.job_id === jobId) await remove("outbox", event.seq);
  }
  for (const frame of await frames()) {
    if (frame.job_id === jobId) await remove("frames", frame.id);
  }
  await forgetMarks(jobId);
  await forgetStartAtCheckIn(jobId);
  changed();
}

async function markAs({
  event,
  state,
  note,
  fields,
  moved = null,
  requestId = null,
}: {
  event: Queued;
  state: Exclude<EventState, "waiting">;
  note: string;
  fields: readonly string[];
  moved?: Moved | null;
  requestId?: string | null;
}): Promise<void> {
  await update("outbox", event.seq, (current) =>
    current === null ? null : { ...current, state, note, fields, moved, request_id: requestId },
  );
}

/** A job ops moved to another time is read again, so the phone holds the start it moved to and can say so. */
async function readAgainIfMoved(jobId: string, fields: readonly string[]): Promise<void> {
  if (!fields.includes("time")) return;
  const theirs = sameHands();
  const answer = await api.job(jobId);
  if (answer.ok && theirs()) await keepJob(answer.body).catch(() => undefined);
}

/**
 * A write the API refused: its job stops there for the technician to put right, and the refusal is reported, since
 * nothing else would tell anyone but them.
 */
async function giveUp(event: Queued, refusal: Refusal): Promise<void> {
  const { answer } = refusal;
  await markAs({
    event,
    state: "refused",
    note: refusal.note,
    fields: refusal.fields,
    moved: null,
    requestId: answer.requestId,
  });
  reportClientError({
    kind: "outbox_gave_up",
    message: `${event.kind} refused: ${answer.code}`,
    step: event.kind,
    code: answer.code,
    status: answer.status,
    ...(answer.requestId === null ? {} : { request_id: answer.requestId }),
  });
}

/** The job's step refused as early before this one, if any: one at a time is kept. */
async function dropEarlier(event: Queued): Promise<void> {
  const earlier = await firstIn("outbox", STEP_INDEX, stepIn(event.job_id, event.kind, "early"));
  if (earlier !== null) await remove("outbox", earlier.seq);
}

/**
 * A check-in before the earliest the job takes one, or a no-show before its wait ran out. Nothing is wrong with the
 * job: it is kept as early, so the card says so even after a reload, until the technician's next tap lands.
 */
async function keepEarly(event: Queued, code: string): Promise<void> {
  await dropEarlier(event);
  await markAs({ event, state: "early", note: code, fields: [] });
}

/**
 * A write the API failed at its end: it waits longer each time, its job with it, while the other jobs go on; after
 * MOST_TRIES, or a day on the phone, it stops as stuck, reported once, for the technician to send again.
 */
async function waitOrStick(event: Queued, answer: Refusal["answer"]): Promise<void> {
  const attempts = event.attempts + 1;
  const now = Date.now();
  if (attempts >= MOST_TRIES || now - event.queued_at >= STUCK_AFTER_MS) {
    await giveUp(event, { kind: "refused", note: STUCK, fields: [], answer });
    return;
  }
  const next = now + waitBeforeTry(attempts, Math.random());
  await update("outbox", event.seq, (current) => (current === null ? null : { ...current, attempts, next_at: next }));
}

/** A stuck job's write sent again at once, its tries counted afresh. */
export async function sendAgain(jobId: string): Promise<void> {
  for (const event of await events()) {
    if (event.job_id !== jobId || event.note !== STUCK) continue;
    await update("outbox", event.seq, (current) => (current === null ? null : { ...current, ...AFRESH }));
  }
  changed();
  await replay();
}

let running: Promise<Replayed> | null = null;

/** Whether the round under way has sent something it has not yet let go of. */
let notLetGo = false;

/**
 * The next round: for when the earliest write waiting out a failure may go again, or soon where the last round stopped
 * for want of signal. After a round the phone's own store stopped it is never sooner than that, since what was sent may
 * still be here to send.
 */
async function wakeForNextTry(stopped: Stopped | "by-the-phone"): Promise<void> {
  noNextRound();
  const soon = Date.now() + NO_SIGNAL_WAIT_MS;
  const due = stopped === "offline" ? soon : nextTryAt(await events());
  if (due === null) return;
  nextRoundIn((stopped === "by-the-phone" ? Math.max(due, soon) : due) - Date.now(), replay);
}

/** A round the app starts by itself (../lib/useReplayTriggers.ts). */
export const replayInTurn = (): void => {
  inTurn(replay);
};

/**
 * Sends everything waiting, oldest first, one at a time so a job's own writes
 * arrive in order. A job that meets a `409` stops there and keeps what changed;
 * the other jobs go on.
 */
export function replay(): Promise<Replayed> {
  let stopped: Stopped | "by-the-phone" = "by-the-phone";
  running ??= run()
    .then((round) => {
      stopped = round.stopped;
      return round;
    })
    .finally(() => {
      running = null;
      if (stopped === "by-the-phone" && notLetGo) stoppedOnceSent();
      changed();
      // A store that would not be read starts the next round once it answers (../lib/useReplayTriggers.ts).
      void wakeForNextTry(stopped).catch(() => undefined);
      // A suggestion for finishing a visit, kept until its close had reached us (./finish-asks.ts).
      void sendFinishAsks(events).catch(() => undefined);
    });
  return running;
}

/**
 * A photograph set is not one call. Each frame still on the phone is PUT to a
 * link the API hands out, with its thumbnail, and only then does the set itself
 * go. The frames are dropped one by one as they land, so a replay interrupted
 * halfway goes on from the first still here. A frame the API refuses does not
 * hold back the others: they go up, so only the refused ones are taken again.
 */
async function uploadFrames(event: Queued, phase: Phase, theirs: () => boolean): Promise<Verdict | null> {
  const inTheOrderTaken = (await frames()).sort((a, b) => a.kept_at - b.kept_at);
  let firstRefusal: Refusal | null = null;
  for (const frame of inTheOrderTaken.filter(isSetFrame)) {
    if (frame.job_id !== event.job_id || frame.phase !== phase) continue;
    const verdict = await uploadFrame(frame);
    if (!theirs()) return { kind: "signed_out" };
    if (verdict === null) {
      await remove("frames", frame.id);
      changed();
      continue;
    }
    if (verdict.kind !== "refused") return verdict;
    firstRefusal ??= verdict;
  }
  return firstRefusal;
}

/** Where the job stands as a landed write answered: its own progress, or that of the step a check-in or no-show made. */
function stateIn(body: unknown): JobState | null {
  const answer = body as { progress?: Partial<JobState>; accepted?: { progress?: Partial<JobState> } | null } | null;
  const progress = answer?.progress ?? answer?.accepted?.progress;
  if (progress === undefined) return null;
  return { started_at: progress.started_at ?? null, outcome: progress.outcome ?? null };
}

/** Whether the API sent the client each word that has landed since the app opened, by the word's event. */
const wordsSent = new Map<string, boolean>();

/** Whether the word went to the client; undefined for one that has not landed. */
export const wordSent = (eventId: string): boolean | undefined => wordsSent.get(eventId);

/** What a landed write leaves on the phone: the arrival a check-in answered, where the job stands, and no early refusal. */
async function landed(event: Queued, body: unknown): Promise<void> {
  // A check-in answers pass or fail with the distance; the job screen shows it.
  if (event.kind === "check_in") await keepArrival(event.job_id, body as CheckIn);
  if (event.kind === "update") wordsSent.set(event.id, (body as { readonly sent?: unknown } | null)?.sent === true);
  await keepWhatLanded(event, stateIn(body), body);
  await remove("outbox", event.seq);
  await dropEarlier(event);
}

/**
 * Which of a visit's photographs a write goes with: a set's, or the one of a patch that can't be serviced, which is the
 * visit's after photograph (docs/decisions/0406-service-your-own-patch.md).
 */
function phaseOf(event: Queued): Phase | null {
  if (event.kind === "before_photos") return "before";
  return event.kind === "after_photos" || closesUnserviced(event) ? "after" : null;
}

/**
 * The photograph of the door a no-show goes with, up first: the API answers it with its take, which the no-show then
 * names, kept with the frame so a round stopped after it sends only the no-show. One the API will not take is let go,
 * and the no-show goes without it: the close is what matters.
 */
async function withDoorPhoto(event: Queued, theirs: () => boolean): Promise<{ readonly body: unknown } | Verdict> {
  const door = (await frames()).find(
    (frame): frame is DoorFrame => frame.phase === "door" && frame.job_id === event.job_id,
  );
  // A no-show queued by a build before the note and the photograph has no body, which the close now always takes.
  const body = event.body === null || typeof event.body !== "object" ? {} : event.body;
  if (door === undefined) return { body };
  let take = door.take;
  if (take === undefined) {
    const link = await api.doorUploadLink(event.job_id);
    const sent = link.ok ? await api.uploadDoor(event.job_id, link.body.upload_url, await fileOf(door)) : link;
    if (!theirs()) return { kind: "signed_out" };
    if (!sent.ok) {
      const verdict = link.ok ? classifyUpload(sent) : classify(sent);
      if (verdict.kind !== "refused") return verdict;
      await remove("frames", door.id);
      return { body };
    }
    take = sent.body.take;
    await put("frames", { ...door, take } satisfies DoorFrame);
  }
  return { body: { ...body, door_photo: take } };
}

/**
 * Sends one event, a photograph set's photographs, or a no-show's photograph of the door, first. Null once it has landed.
 * Where they signed out meanwhile, what it was answered is not put back on a phone that has been cleared.
 */
async function send(event: Queued, theirs: () => boolean): Promise<Verdict | null> {
  const phase = phaseOf(event);
  if (phase !== null) {
    const trouble = await uploadFrames(event, phase, theirs);
    // A photograph the API would not take is the set's refusal, whatever its code for the file.
    if (trouble?.kind === "refused") return { ...trouble, note: "photo_rejected", fields: [] };
    if (trouble !== null) return trouble;
  }
  const sending = event.kind === "no_show" ? await withDoorPhoto(event, theirs) : { body: event.body };
  if ("kind" in sending) return sending;
  const answer = await api.send<unknown>(event.path, sending.body ?? undefined, {
    eventId: event.id,
    startsAt: event.starts_at ?? null,
  });
  if (!answer.ok) return classify(answer);
  if (!theirs()) return { kind: "signed_out" };
  await landed(event, answer.body);
  if (event.kind === "no_show") await remove("frames", `${event.job_id}:door`);
  return null;
}

async function run(): Promise<Replayed> {
  const round = { sent: 0, superseded: 0, refused: 0 };
  if (isNoOnes()) return { ...round, stopped: "signed-out" };
  /** The jobs with a photograph that would not go up: they wait for the next round. */
  const notUp = new Set<string>();
  for (;;) {
    notLetGo = false;
    const event = nextToSend((await events()).filter((each) => !notUp.has(each.job_id)));
    if (event === null) return { ...round, stopped: notUp.size > 0 ? "offline" : null, notUp: notUp.size > 0 };

    notLetGo = true;
    const theirs = sameHands();
    const verdict = await send(event, theirs);
    // The answer is to nothing on the phone now, and what it was about may have its place taken by another's.
    if (!theirs()) return run();
    if (verdict === null) round.sent += 1;
    else if (verdict.kind === "retry_later") return { ...round, stopped: "offline" };
    else if (verdict.kind === "not_up") notUp.add(event.job_id);
    else if (verdict.kind === "failed_there") await waitOrStick(event, verdict.answer);
    else if (verdict.kind === "signed_out") return { ...round, stopped: "signed-out" };
    else if (verdict.kind === "too_early") await keepEarly(event, verdict.code);
    else if (verdict.kind === "superseded") {
      await markAs({ event, state: "superseded", note: verdict.note, fields: verdict.fields, moved: verdict.moved });
      await readAgainIfMoved(event.job_id, verdict.fields);
      round.superseded += 1;
    } else {
      await giveUp(event, verdict);
      round.refused += 1;
    }
    changed();
  }
}
