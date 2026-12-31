// The ops console's own values, held to their sources: the launch panel shows
// the message the queue will actually send, and sends people to the public
// site's booking page.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { profile } from "../../../../apps/app/src/content.ts";
import { settings } from "../../../../apps/ops/src/content/settings.ts";
import * as ops from "../../../../apps/ops/src/content.ts";
import { SESSION_CALLS } from "../../../../apps/ops/src/content/activity-sentences.ts";
import { BOOKING_URL, dispatch } from "../../../../apps/ops/src/content.ts";
import { areas } from "../../../../apps/ops/src/content/areas.ts";
import { deletions, grievances } from "../../../../apps/ops/src/content/decisions.ts";
import { care } from "../../../../apps/ops/src/content/care.ts";
import { staffNotes } from "../../../../apps/ops/src/content/client-notes.ts";
import { UNCONFIRMED } from "../../../../apps/ops/src/content/common.ts";
import { ledger } from "../../../../apps/ops/src/content/ledger.ts";
import { packagesCopy } from "../../../../apps/ops/src/content/packages.ts";
import { DELETION_ALERT_AFTER_MS } from "../../../../src/domain/privacy/deletion.ts";
import { GRIEVANCE_ANSWERED_WITHIN_DAYS } from "../../../../src/policy/grievances.ts";
import { inForce } from "../../../../src/config/approved-templates.ts";
import { renderMessage } from "../../../../src/config/message-templates.ts";
import { HOSTNAME } from "../../../../src/config/environments.ts";
import { BOOKING_WINDOWS } from "../../../../src/config/scheduling.ts";
import { DAY_OF_WEEK, HOUR_OF_DAY, MINUTE_OF_DAY } from "../../../../src/config/setting-units.ts";
import { MOVE_REASONS } from "../../../../src/policy/dispatch.ts";
import { boundsOf, isChoice, OPS_SETTINGS, type NumberSetting } from "../../../../src/policy/ops-settings.ts";
import { VISIT_TYPES } from "../../../../src/config/visit-types.ts";
import { DENSITIES } from "../../../../src/policy/hair-profile.ts";
import { plain } from "../../front-ends/plain-text.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-20T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the ops console’s content", () => {
  it("previews the launch alert word for word, with the first name left as a placeholder", () => {
    const url = BOOKING_URL.staging;
    expect(areas.launch.message("Bandra W", url)).toBe(
      renderMessage(inForce("launch_alert_v1"), ["{first name}", "Bandra W", url]),
    );
  });

  it("sends people to the public site’s booking page, in each environment", () => {
    expect(BOOKING_URL.staging).toBe(`https://${HOSTNAME.staging}/book`);
    expect(BOOKING_URL.production).toBe(`https://${HOSTNAME.production}/book`);
  });
});

// Ops are shown how long a request has left against a time we have already
// promised the client, so the two have to be the same number
// (docs/decisions/0049-dpdp.md, docs/open-points.md, item 51).
describe("what the DPDP queues promise", () => {
  it("counts a grievance down to the answer time the client’s app names, as /api/me gives it", () => {
    expect(grievances.queue.answerDays).toBe(GRIEVANCE_ANSWERED_WITHIN_DAYS);
    expect(plain(profile.data.sent(GRIEVANCE_ANSWERED_WITHIN_DAYS))).toContain(
      `within ${String(grievances.queue.answerDays)} days`,
    );
  });

  it("counts a deletion request down to a window the ops alert falls inside", () => {
    const alertAfterDays = DELETION_ALERT_AFTER_MS / 86_400_000;
    expect(deletions.queue.processDays).toBeGreaterThan(alertAfterDays);
  });
});

describe("the dispatch board’s words", () => {
  it("offers every reason the policy allows but a skill, which nothing records yet, and no other", () => {
    expect(dispatch.move.reasons.map((each) => each.reason)).toEqual(
      MOVE_REASONS.filter((reason) => reason !== "skill_needed"),
    );
  });

  it("names every kind of visit the board can draw", () => {
    for (const type of VISIT_TYPES) {
      expect(dispatch.types[type], type).toBeTruthy();
      expect(dispatch.typeNames[type], type).toBeTruthy();
    }
  });

  it("writes every window the API answers with", () => {
    for (const window of BOOKING_WINDOWS) expect(dispatch.windows[window], window).toBeTruthy();
  });

  // Activity read "Technician app request · POST /api/tech/jobs/{id}/outcome".
  it("says what each change a client or a technician makes was, as Activity lists it", () => {
    // Made before anyone is signed in, or never logged: a photograph's bytes, an address as it is typed, PostHog's
    // batches, which the forwarder relays with no session (src/routes/public/usage-forward.ts).
    const unlogged =
      /\/auth\/(otp|verify)|\/client-errors$|\/address\/suggestions$|\/upload-url$|photos\/\{token\}|\/position$|\/usage\/(e|s|i\/v0\/e)\/$/;
    for (const document of ["docs/openapi-client.json", "docs/openapi-tech.json"]) {
      const { paths } = JSON.parse(readFileSync(document, "utf8")) as { paths: Record<string, object> };
      for (const [path, methods] of Object.entries(paths)) {
        for (const method of Object.keys(methods).filter((each) => each !== "get" && !unlogged.test(path))) {
          const call = `${method.toUpperCase()} ${path}`;
          expect(SESSION_CALLS[call], call).toBeTruthy();
        }
      }
    }
  });
});

// Ops read "0.00 GB in R2", "Set by 5ef59a45….access" and the board's design notes.
describe("what the console shows ops", () => {
  /** Every string content.ts can put on screen: its strings, and what its functions write for sample values. */
  function shown(value: unknown, out: string[]): string[] {
    if (typeof value === "string") out.push(value);
    else if (typeof value === "function") {
      const write = value as (...args: unknown[]) => unknown;
      for (const sample of ["x", 2]) {
        try {
          shown(write(...Array.from({ length: write.length }, () => sample)), out);
        } catch {
          // A function that needs a value of another kind writes nothing for this one.
        }
      }
    } else if (Array.isArray(value)) value.forEach((each) => shown(each, out));
    else if (typeof value === "object" && value !== null) Object.values(value).forEach((each) => shown(each, out));
    return out;
  }

  const strings = shown(Object.values(ops), []);

  it("reads every line of it", () => {
    expect(strings.length).toBeGreaterThan(1500);
    expect(strings).toContain("Settings · x");
  });

  it.each([
    ["the storage’s own name", /\bR2\b/],
    ["an environment variable", /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/],
    ["a path in the repository", /\b(?:src|apps|docs|packages|scripts|migrations)\/\w/],
    ["a design board’s own words", /\bthe board's\b/i],
    ["he, his or him for a person", /\b(he|his|him)\b/i],
    ["a tail saying what did not happen", /[.!?]\s+(Nothing was \w+|Not (saved|sent))\.?$/],
  ])("carries no %s", (_, pattern) => {
    expect(strings.filter((each) => pattern.test(each))).toEqual([]);
  });
});

// A map widened to every string compiles a lookup by a state the API adds, and the page shows its raw code. A map
// keyed by a list that is not the API's says a lookup may miss, so each lookup says what it shows then.
describe("the console’s label maps", () => {
  it("keep their keys, or say a lookup may miss", () => {
    const files = execFileSync("git", ["ls-files", "apps/ops/src/content"], { encoding: "utf8" })
      .split("\n")
      .filter((path) => path.endsWith(".ts"));
    const widened = files.filter((path) =>
      /as\s+Readonly<\s*Record<string,\s*string>\s*>/.test(readFileSync(path, "utf8")),
    );
    expect(widened).toEqual([]);
  });
});

/** Units read as a time or a day, "6:00 pm" and "Monday", never as a count. */
const READ_AS_WORDS: ReadonlySet<string> = new Set([HOUR_OF_DAY, MINUTE_OF_DAY, DAY_OF_WEEK]);

// A rule's figure reads as the house writes it: "500000 rupees", "720 hours" and "1 service visits" did not.
describe("a rule's figure", () => {
  it.each([
    [500000, "rupees", "Rs. 5,00,000"],
    [720, "hours", "30 days"],
    [36, "hours", "36 hours"],
    [20, "per cent", "20%"],
    [140, "% of the straight line", "140% of the straight line"],
    [1, "service visits", "1 service visit"],
    [1, "hair patches", "1 hair patch"],
    [2, "hair patches", "2 hair patches"],
    [1, "times a day", "1 time a day"],
    [1000, "a day", "1,000 a day"],
  ])("writes %i %s as %s", (value, unit, written) => {
    expect(settings.rules.confirm.figure(value, unit)).toBe(written);
  });

  it("writes one of every unit a setting can be set to 1 in, in the singular", () => {
    const numbers = OPS_SETTINGS.filter(
      (setting): setting is (typeof OPS_SETTINGS)[number] & NumberSetting => !isChoice(setting),
    );
    const units = numbers
      .flatMap((setting) => [
        boundsOf(setting),
        ...Object.keys(setting.bounds ?? {}).map((key) => boundsOf(setting, key)),
      ])
      .filter((bounds) => bounds.min <= 1 && bounds.max >= 1 && !READ_AS_WORDS.has(bounds.unit))
      .map((bounds) => bounds.unit);
    expect(units).toContain("hair patches");
    const written = [...new Set(units)].map((unit) => settings.rules.confirm.figure(1, unit));
    expect(written.filter((words) => /^1 (?:[a-z-]+ )*?[a-z-]+s\b/.test(words))).toEqual([]);
  });
});

// A profile at 130% read as a bare "130", and the console's correction could not choose it.
describe("the hair profile's densities", () => {
  it("are worded for every density the profile takes, and only those", () => {
    expect(Object.keys(ops.clients.profile.densities).map(Number)).toEqual([...DENSITIES]);
  });
});

describe("the Book button's words", () => {
  it("keep a day's parts, and a time's hour and its am or pm, on one line", () => {
    expect(ops.clients.visits.book.bookAt("Thu 23 Sep", "12:00 pm")).toBe("Book Thu\u00a023\u00a0Sep, 12:00\u00a0pm");
  });
});

describe("what a technician's kit is short of, in words", () => {
  const kit = ops.technicians.kit;
  it("leads with the amount, saying the unit once where the name says it", () => {
    expect(kit.shortItem("Tape strips", 14, "strip")).toBe("14 tape strips");
    expect(kit.shortItem("Tape strips", 1, "strip")).toBe("1 tape strip");
    expect(kit.shortItem("Solvent", 30, "ml")).toBe("30 ml of solvent");
    expect(kit.shortItem("Shampoo sachet", 6, "sachet")).toBe("6 shampoo sachets");
    expect(kit.shortItem("Cutting comb", 2, "piece")).toBe("2 cutting combs");
    expect(kit.shortItem("Cutting comb", 1, "piece")).toBe("1 cutting comb");
    expect(kit.shortItem("Cotton pads", 3, "piece")).toBe("3 pieces of cotton pads");
    expect(kit.shortItem("Comb (large)", 2, "piece")).toBe("2 pieces of comb (large)");
    expect(kit.shortItem("Cotton pads", 1, "piece")).toBe("1 piece of cotton pads");
  });

  it("finds the unit only as the name's last word", () => {
    expect(kit.shortItem("Bonding glue", 30, "g")).toBe("30 g of bonding glue");
    expect(kit.shortItem("Solvent", 2, "l")).toBe("2 l of solvent");
  });

  it("keeps a brand's capitals", () => {
    expect(kit.shortItem("Kesh Ultra hold", 30, "ml")).toBe("30 ml of Kesh Ultra hold");
  });

  it("counts hair systems together, their names being a product's whole spec", () => {
    expect(plain(kit.shortSystems(1))).toBe("1 hair patch");
    expect(plain(kit.shortSystems(2))).toBe("2 hair patches");
    expect(plain(kit.shortNotice(["14 tape strips", "1 hair patch"]))).toBe(
      "Short for booked visits: 14 tape strips; 1 hair patch.",
    );
  });
});

describe("a range of days beside a title", () => {
  it("says one day once", () => {
    expect(plain(ledger.counted("2026-11-15", "2026-11-15"))).toBe("15 Nov");
    expect(plain(ledger.counted("2026-11-01", "2026-11-15"))).toBe("1 to 15 Nov");
  });
});

describe("a visit an add-on differs on", () => {
  const { kinds } = settings.services.addOns;
  const visitName = (kind: string, name: string) => settings.services.addOns.visitName(kind, name).replace(/\s/gu, " ");

  it("names its kind and its service, and the kind once where the service is named as its kind", () => {
    expect(visitName(kinds.first_fit, "Mane Man Premium")).toBe("First fit, Mane Man Premium");
    expect(visitName(kinds.replacement, "Replacement")).toBe("Replacement");
  });
});

/** Lists of refusals with no words for a write whose answer was lost, so it is said not to have worked. */
const SAY_IT_FAILED = [
  "purchasing.ts purchasing.letterhead.errors",
  // Read with the services' own, which have the words (apps/ops/src/prices/own-figures.ts).
  "settings.ts settings.services.addOns.errors",
  ...["tasks.ts tasks.leave.errors", "tasks.ts needsAHand.errors"],
];

/** Lists of refusals of calls that only look: with no answer each is offline, as a read is, and changed nothing. */
const ONLY_LOOK = ["clients.ts clients.find.errors", "clients.ts clients.photos.errors"];

/** The lists of refusals among some words, by where they stand: each says what a call that is not allowed is told. */
function refusalsIn(words: unknown, at: string): [string, object][] {
  if (typeof words !== "object" || words === null) return [];
  const inside = Object.entries(words).flatMap(([name, each]) => refusalsIn(each, `${at}.${name}`));
  return "not_permitted" in words && "offline" in words ? [[at, words], ...inside] : inside;
}

describe("a write whose answer was lost", () => {
  it("is never said to have failed, on any page but those named here", async () => {
    const lists: [string, object][] = [];
    for (const file of readdirSync("apps/ops/src/content")) {
      const words = (await import(`../../../../apps/ops/src/content/${file.replace(/\.ts$/, "")}.ts`)) as object;
      lists.push(...Object.entries(words).flatMap(([name, each]) => refusalsIn(each, `${file} ${name}`)));
    }
    expect(lists.length).toBeGreaterThan(100);
    expect(lists.filter(([, errors]) => !("unconfirmed" in errors)).map(([at]) => at)).toEqual([
      ...ONLY_LOOK,
      ...SAY_IT_FAILED,
    ]);
    for (const errors of [staffNotes.errors, packagesCopy.errors, care.remedy.errors])
      expect(errors).toHaveProperty("unconfirmed", UNCONFIRMED);
  });
});

describe("a held referral reward", () => {
  it("is refused in as many words, since refusing it is for good", () => {
    const { refuse, reason } = ops.referrals.queue;
    expect([refuse, reason.label, reason.confirm]).toEqual(["Refuse", "Why refuse", "Refuse"]);
  });
});
