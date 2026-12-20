// The planner's tickets, examples and plan (docs/planner/README.md): every ticket has the template's sections in its
// order, quotes the ask and records at least one answered question, and carries no phone number or priced figure, as
// the repository is public. This checks the shape only; /ask's own checks hold the meaning. Every ticket the plan links
// is there, and the four skills that write and run them are present.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PLANNER = "docs/planner";
const SECTIONS = ["Means", "Now", "Change", "Not in scope", "Done when", "Questions asked", "Open"];
/**
 * An Indian mobile number after +91, 91, 0 or nothing, split only where people split one: 5 + 5, or 3 + 3 + 4,
 * 4 + 3 + 3 and 2 + 4 + 4 with the same mark both times, so a pair of line ranges ("640-720 1100-1180") is no number.
 */
const SPLIT = String.raw`[\s.\u2013-]{0,3}`;
const PHONE = new RegExp(
  String.raw`(?<!\d)(?:\+?91${SPLIT}|0)?[6-9](?:\d{4}${SPLIT}\d{5}` +
    String.raw`|\d{2}(${SPLIT})\d{3}\1\d{4}|\d{3}(${SPLIT})\d{3}\2\d{3}|\d(${SPLIT})\d{4}\3\d{4})(?!\d)`,
);
/** A figure after ₹, Rs or INR, or before /-, Rs, INR, rupees, lakhs or crores. Not "k": a 4K photo is no price. */
const PRICE = /₹\s?\d|\b(?:rs|inr)\.?\s?\d|\d\s?(?:\/-|(?:rupees?|rs|inr|lakhs?|lacs?|crores?)\b)/i;

/** A phone number or a price, which the public repository must not carry. */
const privateProblems = (text: string): string[] => [
  ...(PHONE.test(text) ? ["a phone number"] : []),
  ...(PRICE.test(text) ? ["a price"] : []),
];

const markdownIn = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith(".md") && name !== "README.md")
        .map((name) => join(folder, name))
    : [];

/** What is wrong with a ticket, each as one line; none for a ticket in the template's shape. */
function ticketProblems(text: string): string[] {
  const problems: string[] = [];
  const lines = text.split("\n");
  if (!/^# \S/.test(lines[0] ?? "")) problems.push("the first line is not a title");
  if (!/^- \*\*Asked:\*\* "[^"]+"/m.test(text)) problems.push("no Asked line with the ask in quotes");
  if (/^#+ .*</m.test(text) || /<[a-z][^>]*>/i.test(text.replace(/`[^`]*`/g, "")))
    problems.push("a template placeholder is left in");
  const headings = lines.flatMap((line) => /^## (.+)$/.exec(line)?.[1] ?? []);
  if (headings.join("|") !== SECTIONS.join("|"))
    problems.push(`sections are ${headings.join(", ")}; expected ${SECTIONS.join(", ")}`);
  const asked = text.split(/^## Questions asked$/m)[1]?.split(/^## /m)[0] ?? "";
  if (!/^1\. [\s\S]*\*\*Answer:\*\* \S/m.test(asked)) problems.push("no question with its answer");
  return [...problems, ...privateProblems(text)];
}

describe("a planner ticket", () => {
  const good = [
    "# People on a link open the people",
    "",
    '- **Asked:** "What does People mean?" (17 December 2026)',
    "",
    ...SECTIONS.flatMap((section) => [
      `## ${section}`,
      "",
      section === "Questions asked" ? '1. Which people? **Answer:** "First contact"' : "- A line.",
      "",
    ]),
  ].join("\n");

  it("passes in the template's shape", () => {
    expect(ticketProblems(good)).toEqual([]);
  });

  it("fails a phone number or a priced figure, and leaves dates, ports, line ranges and ₹X alone", () => {
    const numbers = ["98765 43210", "+91 98765 43210", "+919876543210", "919876543210", "098765 43210", "987 654 3210"];
    const split = ["98765.43210", "98765–43210", "98765  43210", "98765 - 43210", "9876 543 210", "98 7654 3210"];
    for (const number of [...numbers, "9876543210", ...split])
      expect(ticketProblems(good.replace("- A line.", `- Call ${number}.`))).toEqual(["a phone number"]);
    const prices = ["₹4,500", "₹ 4500", "Rs. 4500", "Rs 4500", "rs 4500", "INR 4500", "4,500/-", "4500 rupees"];
    for (const price of [...prices, "4500 Rs", "4,500 INR", "1.2 lakh", "2 crore", "2 lakhs", "3 crores", "1 rupee"])
      expect(ticketProblems(good.replace("- A line.", `- It costs ${price}.`))).toEqual(["a price"]);
    const harmless = [
      "- 20% of a ₹X fit, by 2026-12-20, 30 to 90 days,",
      "on ports 9787 and 10230, in 3 hrs, lines 60-90 120-160 and 640-720 1100-1180, a 4K photo.",
    ].join(" ");
    expect(ticketProblems(good.replace("- A line.", harmless))).toEqual([]);
  });

  it("fails with no title, no quoted ask, no answered question, a missing section or a placeholder left in", () => {
    expect(ticketProblems(good.replace("# People", "People"))).toEqual(["the first line is not a title"]);
    expect(ticketProblems(good.replace('"What does People mean?"', "What does People mean?"))).toEqual([
      "no Asked line with the ask in quotes",
    ]);
    expect(ticketProblems(good.replace('**Answer:** "First contact"', ""))).toEqual(["no question with its answer"]);
    const renamed = ticketProblems(good.replace("## Not in scope", "## Notes"));
    expect(renamed).toHaveLength(1);
    expect(renamed[0]).toMatch(/^sections are/);
    expect(ticketProblems(good.replace("- A line.", "- <What the code does today>"))).toContain(
      "a template placeholder is left in",
    );
  });

  it("holds every ticket, done ticket and example to that shape", () => {
    const files = ["tickets", "done", "examples"].flatMap((folder) => markdownIn(join(PLANNER, folder)));
    const problems = files.flatMap((file) =>
      ticketProblems(readFileSync(file, "utf8")).map((problem) => `${file}: ${problem}`),
    );
    expect(files.length).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

/** The ticket links in a plan that lead nowhere: a link to tickets/ stands for a ticket since moved to done/. */
function missingLinks(plan: string, there: (path: string) => boolean): string[] {
  return [...plan.replace(/<!--[\s\S]*?-->/g, "").matchAll(/\]\(((?:tickets|done)\/([^)/]+\.md))\)/g)]
    .filter(([, link = "", file = ""]) => !there(link) && !there(`done/${file}`))
    .map(([, link = ""]) => link);
}

/** What is wrong with the plan's numbering: the next number must be there and past every pull request it lists. */
function numberingProblems(plan: string): string[] {
  const live = plan.replace(/<!--[\s\S]*?-->/g, "");
  const next = /^Next pull request number: (\d+)$/m.exec(live)?.[1];
  if (next === undefined) return ["no Next pull request number line"];
  const used = [...live.matchAll(/^\| *(\d+) *\|/gm)].map((match) => Number(match[1]));
  return used.filter((n) => n >= Number(next)).map((n) => `PR ${String(n)} is not below the next number ${next}`);
}

describe("the plan", () => {
  it("knows a missing next number, and one a listed pull request has reached", () => {
    expect(numberingProblems("No plan yet.")).toEqual(["no Next pull request number line"]);
    const plan =
      "Next pull request number: 3\n\n| PR | What |\n| --- | --- |\n| 1 | a |\n| 2 | b |\n<!-- | 9 | c | -->";
    expect(numberingProblems(plan)).toEqual([]);
    expect(numberingProblems(plan.replace("number: 3", "number: 2"))).toEqual(["PR 2 is not below the next number 2"]);
  });

  it("numbers on from every pull request it lists", () => {
    expect(numberingProblems(readFileSync(join(PLANNER, "PLAN.md"), "utf8"))).toEqual([]);
  });

  it("knows a link that leads nowhere, and takes one whose ticket moved to done/", () => {
    const there = (path: string) => ["tickets/a.md", "done/b.md"].includes(path);
    const plan = "[a](tickets/a.md) [b](tickets/b.md) [c](tickets/c.md) [d](done/d.md) <!-- [e](tickets/e.md) -->";
    expect(missingLinks(plan, there)).toEqual(["tickets/c.md", "done/d.md"]);
  });

  it("links only tickets that are there", () => {
    const plan = readFileSync(join(PLANNER, "PLAN.md"), "utf8");
    expect(missingLinks(plan, (path) => existsSync(join(PLANNER, path)))).toEqual([]);
  });

  it("carries no phone number or price, nor does the owner's glossary", () => {
    for (const file of ["PLAN.md", "glossary.md"])
      expect(privateProblems(readFileSync(join(PLANNER, file), "utf8")), file).toEqual([]);
  });

  it("has a worker open its pull request ready, and leave the merging and the labels to others", () => {
    const [steps = "", template = ""] = readFileSync(join(".claude", "skills", "pr", "SKILL.md"), "utf8").split(
      "## HANDOFF.md template",
    );
    expect(steps).toMatch(/Open it ready,\s+not\s+as\s+a\s+draft/);
    expect(steps).toMatch(/Never merge it yourself, add the `reviewed` label or take\s+`hold-for-review`\s+off/);
    expect(template).toContain("Open the PR ready, not as a draft");
    expect(template).toContain("Never run gh pr merge");
  });

  it("has the master settle an open pull request by the first line that fits, whatever else is true of it", () => {
    const master = readFileSync(join(".claude", "skills", "master", "SKILL.md"), "utf8");
    // Only a worker that has finished: one at work, or with a question, would be started over.
    expect(master).toMatch(/every worker that `status` shows \*\*ended\*\* with\s+`pr-open`/);
    // A failed check or a missing label comes before falling behind, and the CI run again comes last, as it is spent once.
    const order = [
      ...master.matchAll(/^\d\. \*\*(Merged|Closed|`hold|A check|It waits|BEHIND|Checks still|Checks passed)/gm),
    ];
    expect(order.map((line) => line[1])).toEqual([
      "Merged",
      "Closed",
      "`hold",
      "A check",
      "It waits",
      "BEHIND",
      "Checks still",
      "Checks passed",
    ]);
    // A stranger's fork can name its branch as ours, so no run is looked up by branch.
    expect(master).not.toMatch(/gh run list[^`]*--branch/);
  });

  // The owner, 20 December 2026: no pull request for a plan. main's PLAN.md is only the shape, so a skill that read it
  // there would find no plan.
  it("is read from its own local branch, never from main", () => {
    const skill = (name: string) => readFileSync(join(".claude", "skills", name, "SKILL.md"), "utf8");
    for (const name of ["planner", "pr", "master"]) {
      expect(skill(name), name).toMatch(/git show '<(that|plan) branch>:(docs\/planner\/PLAN\.md|<path>)'/);
      expect(skill(name), name).not.toMatch(/origin\/main:docs\/planner\/PLAN\.md|PLAN\.md` on `origin\/main`/);
    }
    expect(skill("planner")).toContain("Push nothing and open no pull request");
    expect(skill("pr")).toContain("git checkout '<plan branch>' --");
    // main's copy always says 1, so numbers taken from it would be used twice.
    expect(skill("planner")).toMatch(/The number line is the last plan's[^.]*\.3\), never the one on `main`/);
    // The plan keeps the row of a merged or closed pull request, which must not be started again.
    expect(skill("pr")).toContain("gh pr list --state all --head '<its branch>'");
    expect(skill("pr")).toMatch(/In both, leave\s+out\s+a\s+fork's\s+pull\s+request/);
    expect(skill("master")).toMatch(/no `\.\.\/web-pr-<n>`, and no pull request from its branch in\s+any state/);
    // A worker at work has no pull request yet: its row dropped, it would still open one, and that would merge itself.
    expect(skill("planner")).toMatch(/none means not started, or being built if `\.\.\/web-pr-<n>` is there/);
    expect(skill("planner")).toMatch(/but never one\s+being built/);
  });

  // The owner can build a pull request by hand, which leaves the same trace as a launch that never came.
  it("has the master ask before it launches in a worktree no worker was started in", () => {
    const master = readFileSync(join(".claude", "skills", "master", "SKILL.md"), "utf8");
    expect(master).toMatch(/\*\*never started:\*\*[^*]*never\s+`launch`\s+it\s+on\s+this\s+alone/);
  });

  it("has the four skills that write, build and run it", () => {
    for (const skill of ["ask", "planner", "pr", "master"]) {
      const file = join(".claude", "skills", skill, "SKILL.md");
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file, "utf8")).toMatch(new RegExp(`^---\\nname: ${skill}\\ndescription: \\S`));
    }
    expect(existsSync(join(PLANNER, "ticket-template.md"))).toBe(true);
  });
});
