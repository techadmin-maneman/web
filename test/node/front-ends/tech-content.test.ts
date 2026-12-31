// The technician app's own rules, held to their sources: no money, no file
// input, and the design's words for the badges and the offline banner.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  badges,
  changed,
  closeOut,
  job,
  me,
  notHome,
  steps,
  tabs,
  noSignal,
  today,
  whatStopped,
} from "../../../apps/tech/src/content.ts";
import { jobLabel } from "../../../apps/tech/src/lib/kind.ts";
import type { HeldJob } from "../../../apps/tech/src/store/jobs.ts";
import { plain as plainSpaces } from "./plain-text.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-14T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const SOURCE = "apps/tech/src";
const DESIGN = readFileSync("design/phase2/Technician App.dc.html", "utf8");
/** The redesign's prototype, which the screens redrawn in the new look follow (docs/prompts/tech-redesign.md). */
const PROTOTYPE = readFileSync("design/tech-redesign/Technician App.prototype.html", "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, "/");
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const sources = files(SOURCE).filter((path) => path.endsWith(".ts") || path.endsWith(".tsx"));

describe("the technician app’s content", () => {
  it("says the design’s words for the offline banner", () => {
    expect(DESIGN).toContain(noSignal.line);
  });

  it("says the prototype’s words for Today, its tabs and signing out", () => {
    for (const words of [
      today.allDone,
      today.noMore,
      today.later,
      today.dayView,
      today.sync.synced,
      tabs.today,
      tabs.schedule,
      tabs.kit,
      tabs.me,
      me.pending,
      me.contact,
      me.sheet.title,
    ]) {
      expect(PROTOTYPE, words).toContain(words);
    }
  });

  it("names the badges as the design does, in the glossary’s words, and carries no amount", () => {
    // The design's Credit and Free read as what they are: a free service visit, and a visit with nothing to charge.
    expect(badges).toMatchObject({ prepaid: "Prepaid", credit: "Free visit", free: "No charge" });
    expect(DESIGN).toContain(badges.prepaid);
    // The fourth, a consultation and fit in one visit paid for once fitted, is one no board draws (ADR 0105).
    expect(DESIGN).not.toContain(badges.at_visit);
    // No money on a job's card: a Prepaid or Credit badge only. An amount shows only on a consultation's Options, what
    // the client would pay, on the service a demo may become and on an add-on, which they agree to (ADRs 0425, 0431),
    // on an advance on the fit, which the technician sends (ADR 0432), on Me's incentives for this month, what the
    // technician earned, and on Payslips, each month's net pay.
    const amounts = sources.filter((path) => readFileSync(path, "utf8").includes("@maneman/web-kit/money"));
    expect(amounts.map((path) => path.replaceAll("\\", "/")).sort()).toEqual([
      "apps/tech/src/me/PayslipsScreen.tsx",
      "apps/tech/src/me/Standing.tsx",
      "apps/tech/src/steps/AddOnSheet.tsx",
      "apps/tech/src/steps/AddOns.tsx",
      "apps/tech/src/steps/Advance.tsx",
      "apps/tech/src/steps/OptionsList.tsx",
      "apps/tech/src/steps/OwnPatchAsk.tsx",
      "apps/tech/src/steps/ServiceInstead.tsx",
    ]);
  });

  // The label's field drew a barcode, though a label is typed, never scanned.
  it("draws no barcode: a piece’s label is typed", () => {
    expect(sources.filter((path) => readFileSync(path, "utf8").includes("pieceId"))).toEqual([]);
  });
});

// The other technician's first name may reach the phone,
// with when the job went to them. The prompt's example: "Ops moved this job to Sandeep at 10:40".
describe("a job ops gave to another technician", () => {
  /** 11:30 am in India on 14 January 2027. */
  const NOW = new Date("2027-01-14T06:00:00.000Z");
  const givenAway = (moved: { technician: string; at: string | null } | null) =>
    whatStopped({ note: "superseded", fields: ["technician"], moved }, NOW);

  it("names them, by first name, and when", () => {
    expect(plainSpaces(givenAway({ technician: "Sameer", at: "2027-01-14T05:10:00.000Z" }))).toBe(
      "Ops moved this job to Sameer at 10:40 am.",
    );
  });

  it("names the day of a move made on another", () => {
    expect(plainSpaces(givenAway({ technician: "Sameer", at: "2027-01-13T12:40:00.000Z" }))).toBe(
      "Ops moved this job to Sameer on Wed 13 Jan, 6:10 pm.",
    );
  });

  it("names them without a time for a job moved in FSM itself", () => {
    expect(givenAway({ technician: "Sameer", at: null })).toBe("Ops moved this job to Sameer.");
  });

  it("ends the sentence once after a name that ends in a full stop", () => {
    expect(givenAway({ technician: "Imran K.", at: null })).toBe("Ops moved this job to Imran K.");
  });

  it("names nobody where the API named nobody, and says ops cancelled a cancelled job, offline or not", () => {
    expect(givenAway(null)).toBe("This job is someone else’s now.");
    expect(whatStopped({ note: "superseded", fields: ["status", "technician"], moved: null }, NOW)).toBe(
      "Ops cancelled this job.",
    );
  });
});

// A step the API stopped holds a visit back too, and nothing of it is then on its way (steps/service-change.ts).
describe("a visit the phone still holds part of", () => {
  it("is never said to be sending", () => {
    expect(steps.serviceInstead.failed.unsent).not.toMatch(/sending/i);
  });
});

describe("a no-show refused once the visit has begun", () => {
  it("is not broken at its hyphen", () => {
    expect(whatStopped({ note: "already_started", fields: [] })).toContain("no-\u2060show");
  });
});

// The banner read "4446a6e4 · Ops moved this job to another time." once the moved job
// locked again, with no client name left on the phone and no word of where the job went.
describe("a job ops moved to another time", () => {
  /** 11:30 am in India on Thursday 14 January 2027. */
  const NOW = new Date("2027-01-14T06:00:00.000Z");
  /** 4:00 pm that day, the start the technician knew. */
  const FOUR_PM = "2027-01-14T10:30:00.000Z";
  const movedTo = (startsNow: string | null) =>
    whatStopped({ note: "superseded", fields: ["time"], moved: null, startsAt: FOUR_PM }, NOW, startsNow);

  const relocked: HeldJob = {
    starts_at: "2027-01-15T03:30:00.000Z",
    type: "consultation",
    one_visit: false,
    sector: "Gurgaon",
    client: null,
  };

  it("says the day and time it moved to, once the card read again carries them", () => {
    expect(plainSpaces(movedTo("2027-01-14T12:30:00.000Z"))).toBe("Ops moved this job to today, 6:00 pm.");
    expect(plainSpaces(movedTo("2027-01-15T03:30:00.000Z"))).toBe("Ops moved this job to tomorrow, 9:00 am.");
    expect(plainSpaces(movedTo("2027-01-18T03:30:00.000Z"))).toBe("Ops moved this job to Mon 18 Jan, 9:00 am.");
  });

  it("says only that the time changed while the phone holds no newer start", () => {
    expect(movedTo(FOUR_PM)).toBe("Ops changed the time.");
    expect(movedTo(null)).toBe("Ops changed the time.");
  });

  it("is named by the time the technician knew, its kind and its area, never by its ID", () => {
    expect(plainSpaces(changed.line(jobLabel(relocked, FOUR_PM, NOW), movedTo(relocked.starts_at)))).toBe(
      "4:00 pm demo · Gurgaon: Ops moved this job to tomorrow, 9:00 am.",
    );
  });

  it("names the day of a job that is not today’s, and what it can when the phone holds less", () => {
    expect(jobLabel(relocked, null, NOW)).toBe("Tomorrow, 9:00 am demo · Gurgaon");
    expect(jobLabel({ ...relocked, one_visit: true }, FOUR_PM, NOW)).toBe("4:00 pm demo and fit · Gurgaon");
    expect(plainSpaces(jobLabel({ ...relocked, starts_at: "2027-01-18T03:30:00.000Z" }, null, NOW))).toBe(
      "Mon 18 Jan, 9:00 am demo · Gurgaon",
    );
    expect(jobLabel(undefined, FOUR_PM, NOW)).toBe("4:00 pm");
    expect(jobLabel(undefined, null, NOW)).toBe("A job");
  });
});

// On the day before, a locked card said it opened "the day before"; the API's unlocks_at says when.
describe("a locked card", () => {
  /** 11:30 am in India on Thursday 14 January 2027. */
  const NOW = new Date("2027-01-14T06:00:00.000Z");

  it("says it opens at 6:00 pm today, on the day before the visit", () => {
    expect(plainSpaces(job.locked.opens("2027-01-14T12:30:00.000Z", NOW))).toBe("Opens today, 6:00 pm.");
  });

  it("names the day when it opens on another", () => {
    expect(plainSpaces(job.locked.opens("2027-01-15T12:30:00.000Z", NOW))).toBe("Opens tomorrow, 6:00 pm.");
    expect(plainSpaces(job.locked.opens("2027-01-17T12:30:00.000Z", NOW))).toBe("Opens Sun 17 Jan, 6:00 pm.");
  });

  it("says to open the job again once the hour has passed with the screen up", () => {
    expect(job.locked.opens("2027-01-14T05:30:00.000Z", NOW)).toBe("It’s open now. Open the job again.");
  });
});

// The door said "within 200 m" whatever radius ops had set.
describe("the door", () => {
  it("says the radius ops set, and no number on a card kept without one", () => {
    expect(plainSpaces(notHome.arrived.body(350))).toBe("Check in within 350 m of the door.");
    expect(notHome.arrived.body(null)).toBe("Check in at the door.");
  });
});

describe("photographs never touch the phone’s gallery", () => {
  it("has no file input anywhere, which is what could save to the camera roll", () => {
    const withFileInput = sources.filter((path) => /type=["']file["']/.test(readFileSync(path, "utf8")));
    expect(withFileInput).toEqual([]);
  });

  it("uses no `capture` attribute, which on some phones writes to the gallery", () => {
    // A JSX attribute, as against the content module's `capture` copy: `capture=` or a bare `capture />`.
    const withCapture = sources
      .filter((path) => path.endsWith(".tsx"))
      .filter((path) => /\scapture(=|\s*\/?>)/.test(readFileSync(path, "utf8")));
    expect(withCapture).toEqual([]);
  });

  // The encoding is shared with the site's try-on copy (packages/web-kit/small-jpeg.ts, ADR 0084).
  it("takes its frames from getUserMedia into a canvas", () => {
    const capture = readFileSync(`${SOURCE}/camera/capture.ts`, "utf8");
    const encoder = readFileSync("packages/web-kit/small-jpeg.ts", "utf8");
    expect(capture).toContain("getUserMedia");
    // One still of the camera's frame, the photograph and its thumbnail both drawn from it.
    expect(capture).toContain("still(video,");
    expect(capture).toContain("smallJpeg(frame,");
    expect(capture).toContain("thumbnailJpeg(frame,");
    expect(encoder).toContain("toBlob");
    expect(encoder).toContain("image/jpeg");
  });

  it("re-encodes to about the 250 KB ADR 0039's R2 budget assumes", () => {
    const encoder = readFileSync("packages/web-kit/small-jpeg.ts", "utf8");
    expect(encoder).toContain("SMALL_JPEG_BYTES = 250 * 1024");
    expect(readFileSync("docs/decisions/0039-phase-2-budget.md", "utf8")).toContain("about 250 KB each");
  });
});

// Durations read "0 m", "1 m" and "180 min" on one phone; and "m" is the metres the close-out's distance is in.
describe("a length", () => {
  it("reads in minutes, the booked length and the time a job took alike", () => {
    expect(plainSpaces(job.minutes(45))).toBe("45 min");
    expect(plainSpaces(job.minutes(90))).toBe("1 h 30 min");
    expect(plainSpaces(job.minutes(180))).toBe("3 h");
    expect(plainSpaces(closeOut.length(1, 22))).toBe("1 h 22 min");
    expect(plainSpaces(closeOut.length(0, 0))).toBe("Under 1 min");
  });
});
