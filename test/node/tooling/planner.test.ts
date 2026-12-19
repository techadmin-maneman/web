// The planner's tickets, examples and plan (docs/planner/README.md): every ticket has the template's sections in its
// order, quotes the ask and records at least one answered question, and carries no phone number or priced figure, as
// the repository is public. This checks the shape only; /ask's own checks hold the meaning. Every ticket the plan links
// is there, and the three skills that write them are present.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PLANNER = "docs/planner";
const SECTIONS = ["Means", "Now", "Change", "Not in scope", "Done when", "Questions asked", "Open"];
/** An Indian mobile number, with or without +91 and spaces, and a figure after ₹ or Rs. */
const PHONE = /(?<!\d)(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/;
const PRICE = /(?:₹|\bRs\.?)\s?\d/;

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
  if (PHONE.test(text)) problems.push("a phone number");
  if (PRICE.test(text)) problems.push("a price");
  return problems;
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

  it("fails a phone number or a priced figure, and leaves dates, percentages and ₹X alone", () => {
    for (const number of ["98765 43210", "+91 98765 43210", "+919876543210", "9876543210"])
      expect(ticketProblems(good.replace("- A line.", `- Call ${number}.`))).toEqual(["a phone number"]);
    for (const price of ["₹4,500", "₹ 4500", "Rs. 4500", "Rs 4500"])
      expect(ticketProblems(good.replace("- A line.", `- It costs ${price}.`))).toEqual(["a price"]);
    expect(ticketProblems(good.replace("- A line.", "- 20% of a ₹X fit, by 2026-12-20, 30 to 90 days."))).toEqual([]);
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

describe("the plan", () => {
  it("links only tickets that are there", () => {
    const plan = readFileSync(join(PLANNER, "PLAN.md"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const missing = [...plan.matchAll(/\]\(((?:tickets|done)\/[^)]+\.md)\)/g)]
      .map((match) => match[1] ?? "")
      .filter((link) => !existsSync(join(PLANNER, link)));
    expect(missing).toEqual([]);
  });

  it("has the three skills that write and build it", () => {
    for (const skill of ["ask", "planner", "pr"]) {
      const file = join(".claude", "skills", skill, "SKILL.md");
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file, "utf8")).toMatch(new RegExp(`^---\\nname: ${skill}\\ndescription: \\S`));
    }
    expect(existsSync(join(PLANNER, "ticket-template.md"))).toBe(true);
  });
});
