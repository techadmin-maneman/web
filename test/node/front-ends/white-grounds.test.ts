// A second button's fill is white on the page and a step darker on a card (packages/brand/tokens.css). A screen that
// draws a white box of its own, or shades a row, says so to the buttons in it: else they are white on white, and an icon
// has no box. A Panel, a drawer and a sheet say it by themselves.

import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { ratio, rulesOf, hexOf } from "../contrast.ts";

const SHEETS = execFileSync("git", ["ls-files", "--", "apps/ops/src/*.css", "packages/ui/selection-bar.module.css"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && !/\/(flows|styles)\//.test(file));

const PAINTS_WHITE = /(?<![\w-])background(-color)?: var\(--ui-raised\)/;

/** White, and with no second button on it; but for the day's board, whose free starts are a plus on the board itself. */
const HOLDS_NONE = [
  'apps/ops/src/care/messages-screen.module.css .list [aria-current="true"]',
  "apps/ops/src/care/thread.module.css .bubble",
  "apps/ops/src/clients/clients.module.css .recentCard",
  "apps/ops/src/dispatch/dispatch-screen.module.css .scroll",
  "apps/ops/src/marketing/marketing.module.css .why:not(.places) :is(th, td).after",
  "apps/ops/src/technicians/technicians.module.css .weekDay",
];

it("every white box the console draws itself darkens the buttons on it a step", () => {
  const white = SHEETS.flatMap((file) =>
    rulesOf(file)
      .filter(([, body]) => PAINTS_WHITE.test(body))
      .map(([selector, body]) => ({ at: `${file} ${selector}`, isSaid: body.includes("--ui-quiet: var(--ui-tint);") })),
  );
  expect(white.filter(({ isSaid }) => isSaid).length).toBeGreaterThan(5);
  expect(white.filter(({ isSaid }) => !isSaid).map(({ at }) => at)).toEqual(HOLDS_NONE);
});

it("a chosen task's row, shaded, keeps its buttons white", () => {
  const chosen = rulesOf("apps/ops/src/tasks/tasks-screen.module.css").find(([selector]) => selector === ".chosen > *");
  expect(chosen?.[1]).toContain("--ui-quiet: var(--ui-raised);");
});

// The camera's frame is dark in every theme, while the page it opens over is light: the page's pressed grey would leave
// its white cross unread.
it("the camera's cross is read while it is pressed or pointed at, over a white photograph too", () => {
  const rules = new Map(rulesOf("packages/ui/photo-capture.module.css"));
  expect(rules.get(".close")).toContain("--ui-pressed: var(--white-016);");
  expect(rules.get(".closeOver")).toContain("--ui-pressed: var(--ink-night);");
  // Half the pressed fill, as a pointer over it draws it (packages/ui/icon-button.module.css), on white.
  const half = [1, 3, 5].map((at) => (Number.parseInt(hexOf("--ink-night").slice(at, at + 2), 16) + 255) / 2);
  const pointed = `#${half.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
  expect(ratio("#ffffff", pointed)).toBeGreaterThanOrEqual(3);
});
