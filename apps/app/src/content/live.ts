import { keptWhole } from "@maneman/web-kit/kept-whole";
// The visit day on Home's card (design/client-redesign, the live card): where the visit stands, from the technician's
// word to the step under way, the hair system to approve and pay for, and the client's sign-off of a fit, in their own
// app only (docs/decisions/0254-client-signs-off-the-fit.md).

export const live = {
  today: "Today",
  /** Where no technician has the visit yet. */
  yourTechnician: "Your technician",
  /** "Service visit today". */
  visitToday: (what: string) => keptWhole(`${what} today`),
  setsOff: (technician: string) => keptWhole(`You’ll get a message here and on WhatsApp when ${technician} sets off.`),
  onTheWay: (technician: string) => keptWhole(`${technician} is on the way`),
  runningLate: (technician: string) => keptWhole(`${technician} is running late`),
  atTheGate: (technician: string) => keptWhole(`${technician} is at the gate`),
  atTheDoor: (technician: string) => keptWhole(`${technician} is at your door`),
  arrivingAround: (time: string) => keptWhole(`Arriving around ${time}`),
  /** The technician's word, as their app sent it: "On my way, 20 min". */
  word: {
    on_the_way: (minutes: number | null) =>
      keptWhole(minutes === null ? "On my way" : `On my way, ${String(minutes)} min`),
    running_late: (minutes: number | null) =>
      keptWhole(minutes === null ? "Running late" : `Running ${String(minutes)} min late`),
    at_the_gate: () => "At the gate",
  },
  /** While the technician is on the way: a note for them, or a word with us. */
  messageUs: "Message us",
  /** The message WhatsApp opens with. */
  aboutToday: (what: string) => keptWhole(`About my ${what.toLowerCase()} today: `),
  waits: (until: string) => keptWhole(`They wait until ${until}. If nobody answers, the visit is marked missed.`),
  inProgress: "Visit in progress",
  /** "Step 2 of 5: Hair system". */
  step: (index: number, of: number, name: string) => keptWhole(`Step ${String(index)} of ${String(of)}: ${name}`),
  steps: {
    before_photos: "Before photos",
    service: "Service",
    scalp: "Scalp and hairline",
    hair_profile: "Hair profile",
    hair_system: "Hair system",
    fitting: "Fitting",
    after_photos: "After photos",
    sign_off: "Your sign-off",
  },
  updates: (technician: string) => keptWhole(`Updates as ${technician} completes each step in their app.`),
  track: ["Confirmed", "On the way", "Arrived", "Visit", "Done"] as const,
  /** Ops asked to move the visit on its day. */
  moveAsked: "We need to move your visit",
  /** Closed by the technician as anything but done, or past its window after they arrived. */
  closing: "Wrapping up",
  /** The technician marked the client not home. */
  notHome: "Missed visit",
  notHomeLine:
    "We look at what happened and decide on the missed-visit charge. If we charge it and you were home, you can dispute it here.",
  /** Past its window with nobody arriving. */
  missed: "We’ll be in touch about this visit",
  done: "Visit done",
  doneLine: "Your photos are in.",
  seePhotos: "See photos and the visit",
  /**
   * The hair system the technician sent, for the client to approve and pay for in their own app before the fit
   * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
   */
  fitApproval: {
    title: "Your hair system",
    /** "Mane Man Natural, chosen with Imran". */
    line: (product: string, technician: string) => keptWhole(`${product}, chosen with ${technician}`),
    /** "Approve and pay Rs. 26,200". */
    pay: (amount: string) => keptWhole(`Approve and pay ${amount}`),
    /** Where a code leaves nothing to pay. */
    approve: "Approve",
    /** Where the hair system has no price that day. */
    unpriced: "Not available today.",
    refund: "Not fitted today? Full refund.",
    notThisOne: "Not this one",
    sent: (technician: string) => keptWhole(`Sent to ${technician}. Choose again together.`),
    paid: (technician: string) => keptWhole(`Paid. ${technician} starts your fit.`),
    /** Approved where a code left nothing to pay. */
    approved: (technician: string) => keptWhole(`Approved. ${technician} starts your fit.`),
    failed: "That didn’t go through. Try again.",
  },
  /** The client's sign-off of a fit. */
  signOff: {
    title: "Your sign-off",
    check: (technician: string) => keptWhole(`Check the fit before ${technician} leaves`),
    photos: "These are today’s after photos.",
    checks: {
      hairline: "The hairline sits where we agreed",
      blend: "The colour and the blend look right",
      secure: "It feels secure and comfortable",
    },
    happy: "I’m happy with the fit",
    notRight: "Something isn’t right",
    whatsWrong: "What isn’t right?",
    send: (technician: string) => keptWhole(`Send to ${technician}`),
    cancel: "Back",
    sent: (technician: string) => keptWhole(`Sent to ${technician}`),
    sentLine: (technician: string) =>
      keptWhole(
        `${technician} sees it on their phone now and puts it right before they go, then asks you to sign off again.`,
      ),
    signed: (time: string) => keptWhole(`Signed off by you, ${time}`),
    guarantee: (days: number) =>
      keptWhole(
        `Signing off doesn’t end your guarantee: if the fit isn’t right, tell us within ${String(days)} days of today and we refit it free or refund you in full.`,
      ),
    recorded: "Signing off records that you saw the fit before the technician left.",
    failed: "That didn’t go through. Try again.",
  },
} as const;
