// The words the first load draws, and no others: the sign-in, the SOS, what stopped, and the names of a visit's screens.
// Whatever is drawn before the signed-in part (../SignedIn.tsx) reads them from here; everywhere else reads
// ../content.ts, which passes them on. That file is most of the app's words, and one import of it from the first load
// would bring them all in front of the sign-in (docs/decisions/0462-one-sheet-one-drawer-one-menu.md).

import { counted } from "@maneman/web-kit/figures";
import { localised } from "../lang/words.ts";

export const signIn = localised({
  title: "Sign in",
  prefix: "+91",
  mobileLabel: "Mobile number",
  mobilePlaceholder: "98110 00000",
  mobileError: "Enter 10 digits",
  codeLabel: "Code",
  submit: "Sign in",
  // The Prototype draws one screen and no errors.
  errors: {
    mismatch: "That code didn’t match.",
    code_expired: "That code no longer works.",
    invalid_request: "Check the number and the code.",
    rate_limited: "Too many codes today. Call ops.",
    sign_in_stopped: "Ops have stopped your sign-in. Call them.",
    busy: "Couldn’t send a code. Try again soon.",
    turnstile_failed: "We couldn’t confirm you’re a person. Try again.",
    offline: "No signal. Try again.",
    unknown: "That didn’t go through. Try again.",
  },
  attemptsLeft: (left: number) => `That code didn’t match. ${String(left)} ${left === 1 ? "try" : "tries"} left.`,
  sendCode: "Get code",
  // The brief: a disabled button always shows one helper line.
  numberHelper: "Type your number to continue",
  codeHelper: "Type the code to continue",
  /** "Code sent to +91 98110 00000", beneath the title once the code is out. */
  codeSent: (number: string) => `Code sent to ${number}`,
  // The Prototype draws no way back from a code sent to the wrong number, or one that never came.
  changeNumber: "Change number",
  resend: "Send a new code",
  /** "Resend in 0:24" */
  resendIn: (seconds: number) =>
    `Resend in ${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`,
  notRegistered: "Number not registered?",
  callOps: "Call ops.",
} as const);

/** The way to ops from anywhere the app says to ask them (./components/ReachOps.tsx). */
export const ops = localised({
  call: "Call ops",
  whatsApp: "WhatsApp ops",
  /** Under a title that names ops already, as the Contact sheet's: "Call", "WhatsApp". */
  callShort: "Call",
  whatsAppShort: "WhatsApp",
} as const);

/** The Safety sheet, from the shield in a visit's header (docs/prompts/tech-redesign.md, "Safety"). */
export const safety = localised({
  open: "Safety",
  title: "Safety",
  sharing: "Ops can see your location until you close this visit.",
  sos: "Hold for SOS",
  sosSub: "Alerts ops and shares your location",
  /** Beneath SOS while it is held: under reduced motion, the only sign it is going. */
  keepHolding: "Keep holding",
  sending: "Sending your SOS…",
  hold: "Press and hold for 3 seconds. Let go to cancel.",
  /** "SOS sent 9:41 am" */
  sent: (time: string) => `SOS sent ${time}`,
  sentBody: "Ops will call you now. Your location is shared.",
  safe: "I’m safe",
  safeSaid: "Ops know you’re safe.",
  safeFailed: "That didn’t reach ops. Call them.",
  call112: "Call 112",
  close: "Close",
  /** "Not sent, 4:12 pm": when the SOS that did not go was raised, with its day where that was an earlier one. */
  notSent: (time: string) => `Not sent, ${time}`,
  failed: "SOS didn’t go through. Call ops or 112 now.",
} as const);

/** When the phone's own store stops answering, which loading the app again mends. */
export const unsaved = localised({
  line: "Your work isn’t saving.",
} as const);

/** Above every screen with no signal, where nothing more can be promised. */
export const noSignal = localised({ line: "No signal" } as const);

/** A screen that failed to draw, which React would otherwise leave blank. */
export const broken = localised({
  // Neither file draws a screen that failed.
  message: "Couldn’t open this screen.",
  reload: "Reload",
} as const);

/** A failed call's reference, to quote to ops. */
export const reference = localised({ label: "Ref", copy: "Copy", copied: "Copied" } as const);

/** The visit engine's screens and plan (docs/decisions/0244-the-visit-engine.md). */
export const visit = localised({
  screens: {
    before_photos: "Before photos",
    service: "Service",
    fitting: "Fitting",
    scalp: "Scalp and hairline",
    hair_profile: "Hair profile",
    hair_system: "Hair patch",
    consumables: "Consumables",
    after_photos: "After photos",
    sign_off: "Client sign-off",
    outcome: "Outcome",
  },
  /** "Rohit M. · service visit", beneath a step's name. */
  whoAndWhat: (who: string, kind: string) => `${who} · ${kind}`,
  step: (at: number, total: number) => `Step ${String(at)} of ${String(total)}`,
  allSteps: "All steps",
  next: (title: string) => `Next: ${title.toLowerCase()}`,
  close: "Close visit",
  /** A step ops sent back with nothing after it to do: it sends the step, and closes nothing. */
  sendFix: "Send",
  /** A guided task (./visit/tasks.ts): one a screen. */
  task: (at: number, total: number) => `Task ${String(at)} of ${String(total)}`,
  nextTask: "Next task",
  watchFor: "Watch for",
  plan: {
    /** The plan's list, as a screen reader hears it; the head names the client and the visit. */
    title: "Visit plan",
    /** "Started 9:38 am", under the client and the visit. */
    started: (time: string) => `Started ${time}`,
    done: (done: number, total: number) => `${String(done)} of ${String(total)} done`,
    finishBy: (time: string) => `Finish by ${time}`,
    /** A step's line once done; before, what it is (../guides), or its tasks counted. */
    stepDone: "Done",
    tasks: (count: number) => counted(count, "task", "tasks"),
    needsFix: "Needs a fix",
    /** Over a step ops sent back, as the prototype words it: "Ops couldn’t accept consumables", then their reason. */
    couldNotAccept: (step: string) => `Ops couldn’t accept ${step}`,
    /** Opens the step under way. */
    continue: "Continue",
  },
  /** Above a step ops sent back: what they said to fix, as they wrote it. */
  sentBack: (reason: string) => `Ops sent this back: ${reason}`,
  /** The same at the head of the step, as the prototype words it: that ops refused it, their reason, and the way on. */
  refused: "Ops couldn’t accept this step",
  /** Over one the API kept failing at its end, which ops never saw. */
  unsent: "Couldn’t send this step",
} as const);

export const session = localised({
  // Neither file draws a revoked device.
  revoked: "This phone was signed out. Call ops.",
  // No board draws a technician ops switched off.
  switchedOff: "Your account is switched off. Call ops.",
  workKept: "Account switched off. Call ops. Unsent work kept 7 days.",
  checking: "Loading…",
  /** From the tap on Sign out until the phone is cleared. */
  signingOut: "Signing out…",
  /** The first thing a keyboard reaches. */
  skip: "Skip to content",
} as const);

/** Each language by its own name, never said in the other (./lang/Language.tsx). */
export const languageNames = { en: "English", hi: "हिन्दी" } as const;
