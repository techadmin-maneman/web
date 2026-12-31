// What each IndexedDB store holds (./db.ts): one record type per store, so a read says what it gets.

import type { FitForm, HistoryForm } from "@maneman/web-kit/hair-profile";
import type {
  Angle,
  CheckIn,
  Checklists,
  EventBody,
  FinishAsk,
  Job,
  JobSummary,
  Me,
  OutcomeRequest,
  Phase,
  VisitToFix,
} from "../api.ts";
import type { ServicedForm } from "../steps/ServicedPatch.tsx";
import type { Queued } from "./replay.ts";

/** A day's list of jobs, by its date. */
export interface KeptDay {
  readonly date: string;
  readonly jobs: readonly JobSummary[];
  /** Whether the list stood when kept: false while its visits might still be given out the evening before. */
  readonly settled?: boolean;
}

/** What a check-in measured: the distance, the radius, and when the no-show wait ends. No later call gives it back. */
export interface KeptArrival {
  readonly job_id: string;
  /** None where the phone holds only the call from the door: a check-in still on its way, or made on another phone. */
  readonly arrival?: CheckIn;
  /** When the technician tapped Call at the door, which a no-show needs; a record kept before it was asked has none. */
  readonly called_at?: number;
  /** When the door's photograph was taken, which its close repeats once the photograph has gone up from the phone. */
  readonly photographed_at?: number;
}

/** When the technician took the outcome, which the close-out's duration runs to, and what was chosen, which it repeats. */
export interface KeptClosure {
  readonly job_id: string;
  readonly at: number;
  /** Null for a no-show; absent on a closure kept before the close-out repeated it. */
  readonly outcome?: OutcomeRequest | null;
}

/** The job's start as the card showed it at check-in, which every later step is sent with. */
export interface KeptStart {
  readonly job_id: string;
  readonly starts_at: string;
}

/** One photograph waiting on the phone, held until the API confirms its upload: one of a set, or of the door. */
export type Frame = SetFrame | DoorFrame;

/** One of a photograph set's five angles, before or after. */
export interface SetFrame extends FrameParts {
  readonly angle: Angle;
  readonly phase: Phase;
  /** The photograph a visit closes as "Can't be serviced" with, which goes with that close and is none of a set's. */
  readonly of_patch?: true;
}

/** The photograph of the door a no-show is sent with, uploaded just before it (../store/outbox.ts). */
export interface DoorFrame extends FrameParts {
  readonly angle: "door";
  readonly phase: "door";
}

/** Whether a frame is one of a set's angles, and not the door's. */
export const isSetFrame = (frame: Frame): frame is SetFrame => frame.phase !== "door";

/** Whether a frame is of a patch that can't be serviced: the close it goes with is work to send, never the frame alone. */
export const isOfPatch = (frame: Frame): boolean => isSetFrame(frame) && frame.of_patch === true;

/** The door's photograph of a visit, one a visit. */
export const doorFrameOf = (jobId: string): string => `${jobId}:door`;

interface FrameParts {
  readonly id: string;
  readonly job_id: string;
  readonly frame: Blob;
  /** Its thumbnail, for the client app's rows; missing from a frame kept before the phone made them. */
  readonly small?: Blob;
  /**
   * The take the API answered once the photograph was up: the door's, or a set's from an earlier build, whose thumbnail
   * alone is still to go.
   */
  readonly take?: string;
  /** True once the API refused the file itself. The angle is taken again, which replaces this frame. */
  readonly refused?: true;
  readonly kept_at: number;
}

/** What is kept of a visit the API has refused: when, what and where. */
export type LetGo = Pick<JobSummary, "id" | "starts_at" | "type" | "one_visit" | "sector">;

/** A visit's consumables as last given at the step and as they last landed (./counts.ts). */
export interface VisitCounts {
  readonly given?: CountsGiven;
  readonly sent?: CountsSent;
  /** What the visit expected as counts were last given, by code: one expected since has not been asked about. */
  readonly expected?: readonly string[];
}

/** Counts the technician gave, until the outbox has them. */
export interface CountsGiven {
  /** The press that gave them, so only these are let go. */
  readonly press: string;
  readonly body: EventBody<"consumables">;
  /** The visit's start as its card said. */
  readonly starts_at: string;
  /** When ops sent the step back, as the card said; null for a step not sent back. */
  readonly again: string | null;
  /** What the card then expected, by code. */
  readonly expected: readonly string[];
}

interface CountsSent {
  readonly body: EventBody<"consumables">;
  /** When the phone heard they had landed, or the technician deleted them, by the API's clock. */
  readonly at: number;
  /** Their step's place in the outbox. */
  readonly seq: number;
  /** To be sent again whatever they are: deleted from the phone, so the API may not have them, or more is expected. */
  readonly unsure?: true;
  /** Deleted once the API had refused their items: one no longer offered may be one it does not know. */
  readonly refused?: true;
  /** Answered as recorded before: when is not known. */
  readonly replayed?: true;
}

/** The device store's records, each under its own key. */
export type DeviceRecord =
  | { readonly key: "device"; readonly id: string; readonly enrolled_at: number | null }
  /** Who is signed in: a technician's own name and initials, and nothing of a client's. */
  | { readonly key: "me"; readonly me: Me }
  /** How far the phone's clock is from the API's, so an offline open dates the day by the API's (./device.ts). */
  | { readonly key: "clock"; readonly offset: number }
  /** Only ever "granted": a refusal is asked again on the next start (./persist.ts). */
  | { readonly key: "keeping"; readonly keeping: "granted" }
  /** A switched-off technician's unsent work, kept for them; the seven days run from `at` (./set-aside.ts). */
  | { readonly key: "set_aside"; readonly technician_id: string; readonly at: number }
  /** A hair profile half filled in, as typed, so closing the app loses none of it; gone once sent (../steps/Profile.tsx). */
  | {
      readonly key: "profile_draft";
      readonly job_id: string;
      /** The visit's start, for when the phone lets the draft go (./jobs.ts); left out by a build that did not keep it. */
      readonly starts_at?: string;
      /** The page it was left on: one of the first two, or one an earlier build had, which opens on the first. */
      readonly page: "ask" | "measure_and_match" | "measure" | "match" | "history" | "fit";
      readonly fit: FitForm;
      readonly history: HistoryForm;
      /** Their birth year as typed at a demo; left out while its box is as the card had it. */
      readonly birth_year?: string | undefined;
      /** Their own hair patch as said so far, at a service of it (../steps/ServicedPatch.tsx). */
      readonly patch?: ServicedForm | undefined;
      /** The version it was begun from, null for none; left out by a build that did not keep it. */
      readonly based_on?: string | null;
    }
  /** The guided tasks passed, so the app opens on the task it was on; gone once sent (../steps/Checklist.tsx). */
  | { readonly key: "checklist_draft"; readonly job_id: string; readonly done: readonly string[] }
  /** A consultation's pick on Options, by the product's tier, until its close is sent (../steps/Outcome.tsx). */
  | { readonly key: "options_draft"; readonly job_id: string; readonly picked: string | null }
  /** The visits with steps ops sent back, as the day's list last said, for Today with no signal (./jobs.ts). */
  | { readonly key: "to_fix"; readonly visits: readonly VisitToFix[] }
  /** The refused visits with work still waiting to be sent, to say which each is, and nothing of its client (./jobs.ts). */
  | { readonly key: "let_go"; readonly visits: readonly LetGo[] }
  /** How the technician suggested finishing each visit left partly done, still to reach ops (./finish-asks.ts). */
  | { readonly key: "finish_asks"; readonly asks: Readonly<Record<string, FinishAsk>> }
  /** Each visit's consumables, for the step to open on: codes and numbers, and nothing of its client (./counts.ts). */
  | { readonly key: "counts"; readonly visits: Readonly<Record<string, VisitCounts>> }
  /** Every kind of visit's checklist as ops last set it, for Guides with no signal (../guides/checklists.ts). */
  | { readonly key: "checklists"; readonly checklists: Checklists };

export interface Records {
  readonly device: DeviceRecord;
  readonly days: KeptDay;
  readonly cards: Job;
  readonly arrivals: KeptArrival;
  readonly closures: KeptClosure;
  readonly starts: KeptStart;
  readonly outbox: Queued;
  readonly frames: Frame;
}
