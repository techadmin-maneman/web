// A technician ops switch off keeps the work their phone has not sent: the steps and photographs waiting stay for
// seven days, for them alone, and go once they are switched back on and sign in. Everything else goes at once, as at
// any sign-out: the day, the clients' cards and who they are. Any other end of a session wipes the phone whole.

import { reportClientError } from "@maneman/web-kit/client-errors";
import { DEVICE_REVOKED, TECHNICIAN_INACTIVE } from "../api.ts";
import { all, clear, clearing, deviceRecord, put, remove, sameHands, wipe } from "./db.ts";
import { keptMe } from "./device.ts";
import { dropCards, dropJobs } from "./jobs.ts";
import { unsentJobs } from "./outbox.ts";
import { isSigningOut, signedOut, signingOut } from "./signing-out.ts";

const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1000;

const setAside = () => deviceRecord("set_aside");

const stillKept = (aside: { readonly at: number }, now: number) => now - aside.at < KEPT_FOR_MS;

/** Who was signed in on the phone as its session ended, null for nobody, and when. */
interface Ended {
  readonly who?: string | null;
  readonly now?: number;
}

/**
 * What the phone keeps once its session has ended: the work set aside for a switched-off technician, for seven
 * days, or nothing at all. Answers whether work is set aside.
 */
export async function leaveSignedOut(
  code: string | null,
  { who = null, now = Date.now() }: Ended = {},
): Promise<boolean> {
  signingOut();
  try {
    if (code !== DEVICE_REVOKED && (await keepsWork(code, who, now))) {
      await dropAllButWork();
      return true;
    }
  } catch {
    // A store that will not answer keeps nothing: the phone is wiped whole below.
  }
  // A delete the browser refused is tried once more, and told to us if it fails again: clients' details may be left.
  if ((await wipe()) || (await wipe())) signedOut();
  else reportClientError({ kind: "error", message: "IndexedDB could not be wiped when its session ended" });
  return false;
}

/**
 * Whether there is work to keep: set aside already and within its seven days, or theirs, unsent, as they are switched
 * off. Their own mark, still here while they were signed in (setAsideNoMore), only says whose the phone is: their
 * sign-out wipes it, and switched off again they have seven days more.
 */
async function keepsWork(code: string | null, who: string | null, now: number): Promise<boolean> {
  const aside = await setAside();
  if (aside !== null && aside.technician_id !== who) return stillKept(aside, now);
  if (code !== TECHNICIAN_INACTIVE) return false;

  // A phone with no room to keep who they are still knows who was signed in.
  const technicianId = aside?.technician_id ?? who ?? (await keptMe())?.id;
  if (technicianId === undefined) return false;
  // Read as it is: by now nobody is signed in (./settled.ts).
  if ((await unsentJobs(all)).size === 0) return false;
  try {
    await put("device", { key: "set_aside", technician_id: technicianId, at: now });
    return true;
  } catch {
    // No room to mark it again: the mark it has stands.
    return aside !== null && stillKept(aside, now);
  }
}

async function dropAllButWork(): Promise<void> {
  clearing();
  await dropCards();
  await remove("device", "me");
}

/** What a technician leaves half done, under the device store's keys. */
const HALF_DONE = ["finish_asks", "counts", "profile_draft", "checklist_draft", "options_draft"] as const;

/** All another technician left. Who they were goes last, so one stopped part-way still finds it another's next time. */
async function dropWork(): Promise<void> {
  await clear("outbox");
  await clear("frames");
  await dropJobs();
  for (const key of HALF_DONE) await remove("device", key);
  await remove("device", "me");
  await remove("device", "set_aside");
}

/**
 * On a sign-in: what the phone holds goes on if it is theirs, and work set aside within its seven days; it is dropped
 * otherwise. Another technician's is here where ops switched them off, or where the phone would not be wiped; one that
 * says nobody's is theirs too, unless it outlived a sign-out. A session that ends meanwhile settles it instead. Answers
 * whether the phone itself says what is on it is theirs.
 */
export async function settleSetAside(technicianId: string, now: number = Date.now()): Promise<boolean> {
  const theirs = sameHands();
  const aside = await setAside();
  const left = aside?.technician_id ?? (await keptMe())?.id ?? null;
  if (!theirs()) throw new Error("the session ended before whose the work is was settled");
  const goesOn = left === technicianId && (aside === null || stillKept(aside, now));
  if (!goesOn && (left !== null || isSigningOut())) await dropWork();
  if (theirs()) signedOut();
  return goesOn;
}

/**
 * Work set aside goes on as any other's once the phone says who they are (./device.ts, keepMe), and not before: the
 * mark is all that says whose it is until then. One the phone will not let go of now goes the next time.
 */
export async function setAsideNoMore(theirs: () => boolean): Promise<void> {
  try {
    if ((await setAside()) !== null && theirs()) await remove("device", "set_aside");
  } catch {
    // Both say it is theirs.
  }
}
