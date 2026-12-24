// What the drawer that publishes a flow says of its draft (apps/ops/src/flows/publish-words.ts).

import { describe, expect, it } from "vitest";
import {
  BACK,
  branchAdded,
  fallAdded,
  fallRemoved,
  messageGoes,
  moved,
  ON,
  pathAdded,
  pathMoved,
  removed,
  switched,
  waitAdded,
} from "../../../../apps/ops/src/flows/flow-edit.ts";
import { laterThan, placeCalled, skipWords, stepsGone } from "../../../../apps/ops/src/flows/drawer-words.ts";
import {
  changesSaid,
  changeWords,
  checksOf,
  readAs,
  stepsToApprove,
} from "../../../../apps/ops/src/flows/publish-words.ts";
import { pathsOfStep, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import { askWords, placeWords } from "../../../../apps/ops/src/flows/step-words.ts";
import { flowChanges } from "../../../../src/policy/flow-diff.ts";
import type { FlowDefinition, FlowStep } from "../../../../src/policy/flows.ts";
import { flowRead, pastSent } from "./flow-reads.ts";

type Condition = Extract<FlowStep, { kind: "branch" }>["paths"][number]["when"][number];
const AFTER = flowRead("after");
const steps = AFTER.definition.steps;
const message = steps.find((step) => step.kind === "message" && step.goes !== "any_time");
const branch = steps.find((step) => step.kind === "branch" && step.paths.length > 1);
if (message === undefined || branch === undefined) throw new Error("After the demo has lost its steps");

function said(now: FlowDefinition | null): string[] {
  if (now === null) throw new Error("no such edit");
  const draft = readAs(AFTER, now);
  return flowChanges(AFTER.definition, now).map((change) => changeWords(AFTER, draft, change));
}

describe("a draft's changes in words", () => {
  it("says what a message did and what it does now", () => {
    expect(said(switched(AFTER.definition, message.id, false))).toEqual([expect.stringMatching(/: on, now off$/)]);
    expect(said(messageGoes(AFTER.definition, message.id, "any_time"))).toEqual([
      expect.stringMatching(/: from 6 pm, now at once$/),
    ]);
  });

  it("says where a wait now sends those it is past for, and a path's new name", () => {
    const steps = AFTER.definition.steps.map((step) =>
      step.id === "two_days" && step.kind === "wait" && "by" in step.until
        ? { ...step, until: { ...step.until, if_past: "week" } }
        : step,
    );
    expect(said({ ...AFTER.definition, steps })).toEqual([
      expect.stringMatching(/^“.+”, if it’s already past: goes straight on, now \S/),
    ]);
    const asides = AFTER.definition.asides?.map((aside) => ({ ...aside, name: "Gone quiet" })) ?? [];
    expect(said({ ...AFTER.definition, asides })).toEqual(["Path: Lost, now Gone quiet"]);
    expect(placeWords(readAs(AFTER, { ...AFTER.definition, asides }), "lost_wait")).toBe("Gone quiet");
  });

  it("names each step added or removed by its kind", () => {
    const counted = { side: "after", moment: "trigger" } as const;
    const wait = waitAdded(AFTER, "start", { id: "wait_1", counted, past: "on", unit: "days", many: 4 });
    expect(said(wait)).toEqual([expect.stringMatching(/^Added after “The start”: Wait, 4 days after /)]);
    const paths = [{ when: [{ fact: "fit_was_booked" } as const], to: ON }];
    const parted = branchAdded(AFTER, "start", { id: "branch_1", paths, otherwise: ON });
    expect(said(parted)).toContainEqual(
      expect.stringMatching(
        /^Added after “The start”: “A fit was booked\?”, with 2 paths: “A fit was booked” to “.+”, “Everyone else” to “.+”$/,
      ),
    );
    expect(said(removed(AFTER.definition, message.id))).toContainEqual(
      expect.stringMatching(/^Removed: WhatsApp message, /),
    );
  });

  it("says a branch's paths and a fall-off by their words", () => {
    expect(said(pathMoved(AFTER.definition, branch.id, 0, 1))).toEqual([
      expect.stringMatching(/^“.+”: its paths in a new order$/),
    ]);
    const fall = { at: "flow", happens: "credits_given_back", to: message.id } as const;
    expect(fall.to).not.toBe(BACK);
    const falls = said(fallAdded(AFTER.definition, fall, { fall: "fall_9", end: "end_9" }));
    expect(falls).toEqual([expect.stringMatching(/^Added: Fall-off, .+: on “.+”, to “.+”$/)]);
  });
});

describe("a draft's changes beside each other", () => {
  const lines = (now: FlowDefinition) => changesSaid(AFTER, readAs(AFTER, now), flowChanges(AFTER.definition, now));

  it("say which wait changed, and one line for each, told apart by the path it is on", () => {
    const longer = (ids: readonly string[], days: number) => ({
      ...AFTER.definition,
      steps: steps.map((step) =>
        ids.includes(step.id) && step.kind === "wait"
          ? { ...step, until: { after: "visit" as const, by: { days } } }
          : step,
      ),
    });
    expect(lines(longer(["two_days"], 3))).toEqual(["Second wait: 2 days after the demo, now 3 days after the demo"]);
    const week = lines(longer(["week", "week_own", "week_booked"], 6));
    expect(week).toHaveLength(3);
    expect(new Set(week).size).toBe(3);
    expect(week.every((line) => /^Third wait, after .+: 7 days after the demo, now 6 days/.test(line))).toBe(true);
    expect(lines(longer(["week_own"], 6))).toEqual([expect.stringMatching(/^Third wait, after /)]);
  });

  it("say where a fall-off led and that it leads nowhere now", () => {
    const without = removed(AFTER.definition, "two_days");
    expect(lines(without)).toContainEqual(expect.stringMatching(/^Fall-off “.+”, on “.+”: to “.+”, now nowhere$/));
  });

  it("name the path where a step moved comes after one thing still, and where a wait skips to", () => {
    const day = flowRead("day");
    const of = (now: FlowDefinition | null) => {
      if (now === null) throw new Error("no such edit");
      return changesSaid(day, readAs(day, now), flowChanges(day.definition, now));
    };
    const moves = of(moved(day, "reminder", "path:which_reminder:0")).filter((line) => line.includes(": after "));
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatch(/: after “.+”, now after “.+”$/);
    const [before, after] = (moves[0] ?? "").split(": after ")[1]?.split(", now after ") ?? [];
    expect(before).not.toBe(after);
    const skips = (if_past: string) => ({
      ...AFTER.definition,
      steps: steps.map((step) =>
        step.id === "few_hours" && step.kind === "wait" && "by" in step.until
          ? { ...step, until: { ...step.until, if_past } }
          : step,
      ),
    });
    const was = readAs(AFTER, skips("two_days"));
    const now = skips("week");
    expect(changesSaid(was, readAs(AFTER, now), flowChanges(was.definition, now))).toEqual([
      expect.stringMatching(/, if it’s already past: skips to the next wait, now skips to “7 days after the demo, /),
    ]);
  });

  it("name the wait a skip leads to where another was put before it in the same draft", () => {
    const wait = { counted: { side: "after", moment: "visit" }, past: "on", unit: "days", many: 1 } as const;
    const put = (flow: typeof AFTER, after: string) => {
      const now = waitAdded(flow, after, { id: "nearer", ...wait });
      if (now === null) throw new Error("no such edit");
      return changesSaid(AFTER, readAs(AFTER, now), flowChanges(AFTER.definition, now));
    };
    expect(put(pastSent(AFTER, "few_hours", "two_days"), "few_hours")).toContain(
      "“3 hours after the demo”, if it’s already past: goes straight on, now skips to “2 days after the demo”",
    );
    // The same of a wait added with its skip.
    const added = waitAdded(AFTER, "start", { id: "first", ...wait, past: "skip" });
    if (added === null) throw new Error("no such edit");
    const both = pastSent(readAs(AFTER, added), "first", "two_days");
    expect(put(both, "first")).toContainEqual(
      expect.stringMatching(/if it’s already past, skips to “2 days after the demo”$/),
    );
  });

  it("name the path a step is moved to, each its own", () => {
    const on = (place: string) => {
      const now = moved(AFTER, "nudge", place);
      if (now === null) throw new Error("no such edit");
      return lines(now).filter((line) => line.includes(", now after "));
    };
    expect(on("path:may_follow:0")).toEqual([
      expect.stringMatching(/: after “.+ Everyone else”, now after “.+ A fit was booked”$/i),
    ]);
    const [first, others] = [on("path:may_follow:0"), on("path:may_follow:else")];
    expect(others).toHaveLength(1);
    expect(others).not.toEqual(first);
  });

  it("name a step by a path only while it is first on that path", () => {
    const placed = moved(AFTER, "week_none", "may_follow");
    if (placed === null) throw new Error("no such edit");
    const said = lines(placed);
    expect(said.join("\n")).not.toMatch(/ to “[^”]*WhatsApp about launches not given”/);
    expect(said).toContainEqual(expect.stringMatching(/ to “7 days after the demo/));
    expect(placeWords(AFTER, "week_none")).toBe("WhatsApp about launches not given");
  });

  it("name each way a step moved was come to by, in one pair of quotes each", () => {
    const skips = pastSent(AFTER, "two_days", "week_own");
    const now = moved(skips, "week_own", "nudge");
    if (now === null) throw new Error("no such edit");
    const [line = ""] = changesSaid(skips, readAs(skips, now), flowChanges(skips.definition, now)).filter((each) =>
      each.includes(", now after "),
    );
    expect(line).toMatch(/: after “[^“”]+” or “[^“”]+”, now after “First fit nudge”$/);
  });

  it("tell two steps apart that paths of one name lead to", () => {
    const to = (step: string) => lines(pathAdded(AFTER, "may_follow", { when: [{ fact: "fit_booked" }], to: step }));
    const [week, day, booked] = [to("week_own"), to("day_own"), to("week_booked")];
    expect(week).toEqual([
      expect.stringMatching(/ added, to “7 days after the demo, after They wear their own hair patch”$/),
    ]);
    expect(day).toEqual([
      expect.stringMatching(/ added, to “8 days after the demo, after They wear their own hair patch”$/),
    ]);
    expect(booked).toEqual([
      expect.stringMatching(/ added, to “7 days after the demo, after A fit is booked or a hair patch is on order”$/),
    ]);
  });

  it("name the way of those a wait is past for, where a step is put on it", () => {
    const credits = flowRead("credits");
    const now = moved(credits, "last_after", "path:first_days:past");
    if (now === null) throw new Error("no such edit");
    const [line] = changesSaid(credits, readAs(credits, now), flowChanges(credits.definition, now));
    expect(line).toMatch(/^3 days before .+: after “.+”, now after “.+past.*”$/i);
  });

  it("say that a wait in force still skips past a step put between, and where to", () => {
    const fit = pastSent(flowRead("fit"), "few_hours", "first_days");
    const credits = flowRead("credits");
    const asks = {
      id: "branch_1",
      paths: [{ when: [{ fact: "replacement" } as const], to: "end" }],
      otherwise: ON,
    };
    const linesOf = (flow: typeof fit, now: FlowDefinition | null) => {
      if (now === null) throw new Error("no such edit");
      return changesSaid(flow, readAs(flow, now), flowChanges(flow.definition, now));
    };
    // Another wait of it comes 3 days after too.
    for (const [place, follows] of [
      ["few_hours", "Aftercare guide"],
      ["aftercare", "3 hours after the fit"],
    ] as const)
      expect(linesOf(fit, branchAdded(fit, place, asks))).toEqual([
        expect.stringMatching(/^Added after /),
        `“3 hours after the fit”, if it’s already past: still skips to “3 days after the fit, after ${follows}”`,
      ]);
    // One that skips elsewhere now, to a wait that comes at the same time, says which.
    const other = linesOf(fit, moved(fit, "few_hours", "path:may_ask:else"));
    expect(other.filter((line) => line.includes("already past: ") && line.endsWith("changed"))).toEqual([]);
    const demo = pastSent(AFTER, "few_hours", "two_days");
    expect(linesOf(demo, branchAdded(demo, "few_hours", asks))).toContain(
      "“3 hours after the demo”, if it’s already past: still skips to “2 days after the demo”",
    );
    expect(linesOf(credits, branchAdded(credits, "first_days", asks))).toContainEqual(
      expect.stringMatching(/^“3 days before .+”, if it’s already past: still skips to “.+”$/),
    );
    // Past the wait it skips to, nothing it passes over is another's.
    expect(linesOf(fit, branchAdded(fit, "first_days", asks))).toEqual([expect.stringMatching(/^Added after /)]);
  });

  it("say that a wait skips to what came after one taken out, where a step is put between too", () => {
    const counted = { side: "after", moment: "trigger" } as const;
    const fit = pastSent(flowRead("fit"), "few_hours", "first_days");
    const added = waitAdded(fit, "few_hours", { id: "wait_1", counted, past: "on", unit: "days", many: 1 });
    if (added === null) throw new Error("no such edit");
    const now = removed(added, "first_days");
    expect(changesSaid(fit, readAs(fit, now), flowChanges(fit.definition, now))).toContainEqual(
      expect.stringMatching(/^“3 hours after the fit”, if it’s already past: .+, now .+$/),
    );
  });

  it("name waits of one time apart, those that follow the same step too", () => {
    const waits = ["week_own", "week_booked", "week_none"];
    const named = waits.map((id) => skipWords(AFTER, id));
    expect(new Set(named).size).toBe(waits.length);
    const counted = { side: "after", moment: "trigger" } as const;
    const wait = { counted, past: "on", unit: "days", many: 5 } as const;
    // Each follows a wait of 7 days, on a path of its own.
    const one = waitAdded(AFTER, "week_own", { id: "wait_1", ...wait });
    const both = one === null ? null : waitAdded(readAs(AFTER, one), "week_booked", { id: "wait_2", ...wait });
    if (both === null) throw new Error("no such edit");
    const flow = readAs(AFTER, both);
    for (const words of [placeCalled, skipWords]) expect(words(flow, "wait_1")).not.toBe(words(flow, "wait_2"));
    expect(placeCalled(flow, "wait_1")).toMatch(/, after .+They wear their own hair patch$/);
  });

  it("say where a step added sends whoever it is past for, and tell apart those that go", () => {
    const counted = { side: "after", moment: "trigger" } as const;
    const wait = waitAdded(AFTER, "start", { id: "wait_1", counted, past: "end", unit: "days", many: 4 });
    if (wait === null) throw new Error("no such edit");
    expect(lines(wait)).toEqual([
      expect.stringMatching(/^Added after “The start”: Wait, .+; if it’s already past, leaves/),
    ]);
    const gone = lines(removed(AFTER.definition, "still_going_ahead")).filter((line) =>
      line.startsWith("Removed: Wait"),
    );
    expect(gone.length).toBeGreaterThan(1);
    expect(new Set(gone).size).toBe(gone.length);
    expect(lines(removed(AFTER.definition, "week"))).toEqual([
      "Removed: Wait, 7 days after the demo, after First fit nudge",
    ]);
  });

  it("name what each fall-off taken out watched", () => {
    const without = ["going_ahead.booked", "still_going_ahead.booked"].reduce(fallRemoved, AFTER.definition);
    const gone = lines(without);
    expect(gone).toHaveLength(2);
    expect(new Set(gone).size).toBe(2);
    expect(gone[0]).toMatch(/^Removed: Fall-off, .+: on “.+”$/);
  });

  it("say before which a path is added, where it is not the last asked, and where an added branch leads", () => {
    const asks = [{ fact: "fit_booked" as const }];
    const added = pathAdded(AFTER, "may_follow", { when: asks, to: ON });
    const at = steps.find((step) => step.id === "may_follow");
    if (at?.kind !== "branch") throw new Error("no such edit");
    const [last] = lines(added);
    const [first] = lines(pathMoved(added, "may_follow", at.paths.length, -1));
    expect(last).toMatch(/^“.+”: path “A fit is booked” added, to “.+”$/);
    expect(first).toMatch(/^“.+”: path “A fit is booked” added before “.+”, to “.+”$/);
    const parted = (to: string) =>
      branchAdded(AFTER, "follow_up", { id: "branch_1", paths: [{ when: asks, to }], otherwise: ON });
    const [ends, goesOn] = [parted("end"), parted(ON)];
    if (ends === null || goesOn === null) throw new Error("no such edit");
    expect(lines(ends)).not.toEqual(lines(goesOn));
    const fallen = fallAdded(
      ends,
      { at: "branch_1:else", happens: "demo_lost", to: "week" },
      { fall: "fall_9", end: "end_9" },
    );
    expect(lines(fallen)).toEqual([
      ...lines(ends),
      expect.stringMatching(/^Added: Fall-off, .+: on “.+ Everyone else”/i),
    ]);
  });

  it("say that who does not answer goes on past a step put after the wait", () => {
    const moves = flowRead("moves");
    const counted = { side: "after", moment: { step: "proposed" } } as const;
    const now = waitAdded(moves, "answer", { id: "wait_1", counted, past: "on", unit: "days", many: 4 });
    if (now === null) throw new Error("no such edit");
    const said = changesSaid(moves, readAs(moves, now), flowChanges(moves.definition, now));
    expect(said).toHaveLength(2);
    expect(said[1]).toMatch(/^“Until they move it, 3 hours at most”, if .+: goes straight on, now goes to .+/);
  });

  it("say a path aside came or went", () => {
    const { asides = [], ...without } = AFTER.definition;
    const its = asides.map(({ id }) => ({ change: "aside_leads" as const, aside: id }));
    expect(changesSaid(AFTER, readAs(AFTER, without), its)).toEqual(["Removed: Path, Lost"]);
    expect(changesSaid(readAs(AFTER, without), AFTER, its)).toEqual(["Added: Path, Lost"]);
  });

  it("count no end among the steps that go", () => {
    const without = AFTER.definition.steps.filter(({ id }) => !["week_none", "end"].includes(id));
    expect(stepsGone(AFTER.definition, { ...AFTER.definition, steps: without })).toBe(1);
  });

  it("tell places that read the same apart", () => {
    const later = laterThan(AFTER, "two_days").map(([, words]) => words);
    expect(new Set(later.filter((words) => !words.startsWith("End"))).size).toBe(
      later.filter((words) => !words.startsWith("End")).length,
    );
  });
});

describe("a branch's names", () => {
  const named = (definition: FlowDefinition, id: string) => {
    const flow = readAs(AFTER, definition);
    return [askWords(flow, id), ...pathsOfStep(treeOf(flow), id).map(({ label }) => label)];
  };
  const asks = (id: string, when: Condition[]) => ({
    ...AFTER.definition,
    steps: steps.map((step) =>
      step.id === id && step.kind === "branch"
        ? { ...step, paths: step.paths.map((path, at) => (at === 0 ? { ...path, when } : path)) }
        : step,
    ),
  });

  it("are the page's own as a release brought it, and stay so with a path more", () => {
    const [own, ...paths] = named(AFTER.definition, "going_ahead");
    expect([own, paths.at(-1)]).toEqual(["Nudge them?", "Everyone else"]);
    const more = pathAdded(AFTER, "going_ahead", { when: [{ fact: "review_asked" }], to: ON });
    expect(named(more, "going_ahead")[0]).toBe("Nudge them?");
  });

  it("are its conditions once ops add it or change what it asks", () => {
    const paths = [{ when: [{ fact: "fit_was_booked" } as const], to: ON }];
    const parted = branchAdded(AFTER, "start", { id: "branch_1", paths, otherwise: ON });
    if (parted === null) throw new Error("no such edit");
    expect(named(parted, "branch_1")).toEqual(["A fit was booked?", "A fit was booked", "Everyone else"]);
    expect(named(asks("may_follow", [{ fact: "review_asked" }]), "may_follow")).toEqual([
      "Review asked before?",
      "Review asked before",
      "Everyone else",
    ]);
  });
});

describe("the checks before publishing", () => {
  it("are all met where nothing is wrong", () => {
    const checks = checksOf(AFTER, []);
    expect(checks).toHaveLength(4);
    expect(checks.every(({ isMet }) => isMet)).toBe(true);
  });

  it("say only that a flow sends nothing where it has nothing to send", () => {
    const checks = checksOf(AFTER, [{ check: "empty" }]);
    expect(checks).toEqual([{ isMet: false, words: expect.any(String) as string }]);
  });

  it("say which path to take a message about launches off", () => {
    const [, launches] = checksOf(AFTER, [{ check: "launches", step: "nudge" }])
      .filter(({ isMet }) => !isMet)
      .concat(checksOf(AFTER, [{ check: "launches", step: "follow_up" }]).filter(({ isMet }) => !isMet));
    expect(launches?.words).toMatch(/^“.+” is about launches\. Take it off the path “.+”\.$/);
  });

  it("say whose new words hold it, and that ours are approved once only WhatsApp is left", () => {
    const held = (standing: "draft" | "with_whatsapp") =>
      checksOf(AFTER, [{ check: "new_words", step: message.id, standing }]).map(({ isMet, words }) => [isMet, words]);
    expect(held("draft")[0]).toEqual([false, expect.stringMatching(/^“.+” has words to approve\.$/)]);
    expect(held("draft")).toHaveLength(4);
    expect(held("with_whatsapp").slice(0, 2)).toEqual([
      [false, expect.stringMatching(/^“.+” is with WhatsApp\.$/)],
      [true, "Every message is approved"],
    ]);
  });

  it("say in one line whose words are ours to approve", () => {
    const [first, second] = AFTER.definition.steps.filter(({ kind }) => kind === "message");
    const draft = (step = "") => ({ check: "new_words", step, standing: "draft" }) as const;
    const said = checksOf(AFTER, [draft(first?.id), draft(second?.id)]).filter(({ isMet }) => !isMet);
    expect(said).toHaveLength(1);
    expect(said[0]?.words).toMatch(/^“.+” and “.+” have words to approve\.$/);
  });

  it("name each message once that waits on our approval, and none that waits on WhatsApp", () => {
    const words = (standing: "draft" | "not_received" | "with_whatsapp" | "refused") =>
      ({ check: "new_words", step: message.id, standing }) as const;
    expect(stepsToApprove(AFTER, [words("draft"), words("draft")])).toHaveLength(1);
    expect(stepsToApprove(AFTER, [words("not_received")])).toHaveLength(1);
    expect(stepsToApprove(AFTER, [words("with_whatsapp"), words("refused")])).toEqual([]);
    const script = { en: "Hello {{1}}.", hi: "नमस्ते {{1}}।" };
    const calls = AFTER.definition.steps.map((step): FlowStep =>
      step.kind === "message"
        ? {
            id: step.id,
            kind: "call",
            script,
            asks: [],
            tries: 1,
            hours_apart: 1,
            hours: { from: 10, to: 19 },
            longest: { days: 1 },
            if_none: step.next,
            next: step.next,
          }
        : step,
    );
    const ring = calls.find(({ kind }) => kind === "call")?.id ?? "";
    const rings = readAs(AFTER, { ...AFTER.definition, steps: calls });
    const drafted = { check: "new_words", step: ring, standing: "draft" } as const;
    expect(stepsToApprove(rings, [drafted, drafted])).toEqual([
      expect.objectContaining({ call: { id: AFTER.id, step: ring } }),
    ]);
  });

  it("say which words a wait makes untrue", () => {
    const wait = AFTER.definition.steps.find(({ kind }) => kind === "wait")?.id ?? "";
    const said = (by: string | null) =>
      checksOf(AFTER, [{ check: "untrue", step: message.id, word: "tomorrow", wait: by }]).find(({ isMet }) => !isMet);
    expect(said(wait)?.words).toMatch(/^“.+” says “tomorrow”, and now goes \d.+\. Change its words or the wait\.$/);
    expect(said(null)?.words).toMatch(/ goes at another time\. Change its words or when it goes\.$/);
  });

  it("say first what is wrong, in place of the check it fails", () => {
    const checks = checksOf(AFTER, [
      { check: "approved", step: message.id },
      { check: "nowhere", of: "step", id: message.id },
    ]);
    expect(checks.map(({ isMet }) => isMet)).toEqual([false, false, true, true]);
    expect(checks[0]?.words).toMatch(/^WhatsApp hasn’t approved “.+” yet\.$/);
    expect(checks[1]?.words).toMatch(/^“.+” leads nowhere\. Choose where they go\.$/);
  });

  it("name a message ops wrote as they called it, where its words can’t go out", () => {
    const messages = [{ template: message.kind === "message" ? message.template : "", name: "A last word" }];
    const [first] = checksOf({ ...AFTER, messages }, [{ check: "words", step: message.id, problem: "" }]);
    expect(first).toEqual({ isMet: false, words: expect.stringMatching(/^“A last word” has words/) as string });
  });
});
