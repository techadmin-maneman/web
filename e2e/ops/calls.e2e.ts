// AI calls reviewed (docs/decisions/0465-calls-reviewed.md): the list, one call and its drawers, each kind's week and its
// eight, at every size, with calls made up. Each test answers for a server of its own.

import type { Locator, Page, Route } from "@playwright/test";
import { calls as copy } from "../../apps/ops/src/content/calls.ts";
import { callWeeks as weeks } from "../../apps/ops/src/content/call-weeks.ts";
import { library } from "../../apps/ops/src/content/library.ts";
import { said as leaving } from "../../apps/ops/src/content/said.ts";
import { shell } from "../../apps/ops/src/content.ts";
import { EDITING } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { holds, named } from "../holds.ts";
import { expect, test } from "../support.ts";
import { answer, fails, json, type Answers } from "./fixtures.ts";
import {
  CHANGED_CALL,
  GOOD_CALL,
  KIND_WEEKS,
  LAST_WEEK,
  LONG_CALL,
  LONG_KIND_WEEKS,
  LONG_LIST,
  LONG_WEEK,
  LOW_CALL,
  REVIEWED_LIST,
  RULE_CALL,
  WAITING,
  type Reviewed,
} from "./fixtures/calls.ts";

const page390 = { width: 390, height: 844 };
/** A phone with its browser's own bars drawn. */
const SHORT_PHONE = { width: 390, height: 664 };
const SCREEN = "main, dialog";
const [LIST, CALL] = ["GET /api/calls", "GET /api/calls/{id}"] as const;
const REVIEW = "POST /api/calls/{id}/review";
const WEEK = "/calls/weeks?week=2026-12-14";
const KIND = `/calls/weeks/${KIND_WEEKS.id}?week=2026-12-14`;
const ASKED = "Did it ask for the booking?";

const button = (at: Page | Locator, name: string) => at.getByRole("button", { name, exact: true });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const pathOf = ({ id }: Pick<Reviewed, "id">) => `/calls/${id}`;
const idOf = (route: Route) => new URL(route.request().url()).pathname.split("/")[3] ?? "";

/** A server with these calls, each leaving the list as it is reviewed. */
function serverOf(calls: readonly Reviewed[]) {
  const held = new Map(calls.map((call) => [call.id, call]));
  const sent: unknown[] = [];
  const waiting = () => {
    const left = WAITING.calls.filter(({ id }) => held.get(id)?.reviewed === null);
    return { waiting: left.length, more: false, calls: left };
  };
  const answers: Answers = {
    [LIST]: (route) => json(waiting())(route),
    [CALL]: (route) => {
      const call = held.get(idOf(route));
      return (call === undefined ? fails(404, "not_found") : json({ call }))(route);
    },
    [REVIEW]: (route) => {
      const call = held.get(idOf(route));
      if (call === undefined) return fails(404, "not_found")(route);
      sent.push(route.request().postDataJSON());
      const by = { by: "ops@localhost", at: "2026-12-25T08:00:00.000Z" };
      const after: Reviewed = {
        ...{ ...call, reviews: call.reviews + 1, reviewed: by },
        last: { what: "agreed", ...by },
      };
      held.set(call.id, after);
      return route.fulfill({ status: 204 });
    },
  };
  return { answers, sent, set: (call: Reviewed) => held.set(call.id, call) };
}

/** How many lines of words a box shows. */
const linesOf = (words: Locator): Promise<number> =>
  words.evaluate((box) => {
    const range = document.createRange();
    range.selectNodeContents(box);
    let [lines, foot] = [0, -Infinity];
    for (const { top, bottom } of [...range.getClientRects()].sort((one, other) => one.top - other.top)) {
      if (top > foot - (bottom - top) / 2) lines += 1;
      foot = Math.max(foot, bottom);
    }
    return lines;
  });

test("agrees with the calls waiting, one after another, and comes back to the list after the last", async ({
  page,
}) => {
  const server = serverOf([RULE_CALL, LOW_CALL]);
  await answer(page, server.answers);
  await page.goto("/calls");
  await expect(page.getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("navigation").getByRole("link", { name: shell.nav.calls }).last()).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("link", { name: RULE_CALL.person, exact: true }).click();
  await expect(title(page)).toHaveText(RULE_CALL.person);
  await button(page, copy.page.agree).click();
  await expect(title(page)).toHaveText(LOW_CALL.person);
  await button(page, copy.page.agree).click();
  await expect(page.getByText(copy.page.last, { exact: true })).toBeVisible();
  await expect(page.getByText(copy.none.waiting, { exact: true })).toBeVisible();
  expect(server.sent).toEqual([
    { over: 0, verdict: { what: "agreed" } },
    { over: 0, verdict: { what: "agreed" } },
  ]);
});

test("stands the list under Calls in the trail, on a panel of its own", async ({ page }) => {
  await answer(page, { [LIST]: json(WAITING) });
  await page.goto("/calls");
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  const trail = page.getByRole("navigation", { name: shell.crumbs });
  await expect(trail).toHaveText(`${shell.nav.calls}${shell.sections["calls-to-review"]}`);
  const [behind, ground] = await table.evaluate((box) => {
    const panel = box.closest("section");
    const colourOf = (each: Element | null) => (each === null ? "" : getComputedStyle(each).backgroundColor);
    return [colourOf(panel), colourOf(document.body)];
  });
  expect(behind).not.toBe(ground);
  expect(behind).not.toBe("");
});

test("says who was first in sight on a short phone, and what is changed stands", async ({ page }) => {
  await page.setViewportSize(SHORT_PHONE);
  const server = serverOf([LOW_CALL]);
  await answer(page, {
    ...server.answers,
    [REVIEW]: (route) => {
      server.set(CHANGED_CALL);
      return fails(409, "superseded")(route);
    },
  });
  await page.goto(pathOf(LOW_CALL));
  await button(page, copy.page.note.title).scrollIntoViewIfNeeded();
  await button(page, copy.page.agree).click();
  await expect(page.getByRole("alert").filter({ hasText: copy.page.still })).toBeInViewport({ ratio: 1 });

  server.set(LOW_CALL);
  await page.reload();
  await button(page, copy.page.changeLabel(ASKED)).click();
  const drawer = drawerOf(page, ASKED);
  await drawer.getByLabel(copy.page.answers.no, { exact: true }).check();
  await button(drawer, copy.page.line.save).click();
  const said = drawer.getByRole("alert").filter({ hasText: "Neha changed this" });
  await expect(said).toBeInViewport({ ratio: 1 });
  await expect(drawer.getByLabel(copy.page.answers.no, { exact: true })).toBeChecked();
  const [notice, first] = [
    await said.locator("xpath=../..").boundingBox(),
    await drawer.getByText(copy.page.line.first, { exact: true }).boundingBox(),
  ];
  if (notice === null || first === null) throw new Error("the notice or what follows it is not drawn");
  expect(first.y - (notice.y + notice.height)).toBeGreaterThanOrEqual(12);
});

for (const width of [390, 1440]) {
  test(`says why a change is not saved over a Save that stays where it is, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 664 });
    let refuses: (route: Route) => Promise<void> = fails(403, "not_permitted");
    await answer(page, { ...serverOf([RULE_CALL]).answers, [REVIEW]: (route) => refuses(route) });
    await page.goto(pathOf(RULE_CALL));
    for (const [row, name, other, asks] of [
      [ASKED, ASKED, copy.page.answers.yes, copy.page.line.unchanged],
      [RULE_CALL.rules[0] ?? "", copy.page.rulesTitle, copy.page.notBroken, copy.page.rulesUnchanged],
    ] as const) {
      await button(page, copy.page.changeLabel(row)).click();
      const drawer = drawerOf(page, name);
      const save = button(drawer, copy.page.line.save);
      await expect(save).toBeInViewport({ ratio: 1 });
      await drawer.evaluate((each) => Promise.all(each.getAnimations({ subtree: true }).map((one) => one.finished)));
      const stood = await save.boundingBox();
      const says = async (words: string) => {
        await save.click();
        const said = drawer.getByRole("alert").filter({ hasText: words });
        await expect(said).toBeInViewport({ ratio: 1 });
        expect(await save.boundingBox()).toEqual(stood);
        const [over, foot] = [await said.boundingBox(), await save.boundingBox()];
        expect((over?.y ?? 0) + (over?.height ?? 0)).toBeLessThanOrEqual(foot?.y ?? 0);
      };
      await says(asks);
      await drawer.getByLabel(other, { exact: true }).first().check();
      refuses = fails(403, "not_permitted");
      await says(copy.page.errors.not_permitted);
      refuses = (route) => route.abort();
      await says(copy.page.errors.unconfirmed);
      await button(drawer, EDITING.cancel).click();
      await button(page, leaving.unsaved.yes).click();
      await expect(drawer).toBeHidden();
    }
  });
}

test("keeps the drawer a note is written in until the note is in, its button in words at the foot", async ({
  page,
}) => {
  const { promise: arrived, resolve: arrive } = Promise.withResolvers<null>();
  const server = serverOf([LOW_CALL]);
  await answer(page, {
    ...server.answers,
    "POST /api/calls/{id}/note": async (route) => {
      await arrived;
      const note = { note: "Ask about daylight.", by: "ops@localhost", at: "2026-12-25T08:00:00.000Z" };
      server.set({ ...LOW_CALL, notes: [note] });
      await route.fulfill({ status: 204 });
    },
  });
  await page.goto(pathOf(LOW_CALL));
  await button(page, copy.page.note.title).click();
  const drawer = drawerOf(page, copy.page.note.title);
  await expect(button(drawer, copy.page.note.title)).toHaveText(copy.page.note.title);
  await button(drawer, copy.page.note.title).click();
  await expect(drawer.getByLabel(copy.page.note.box)).toHaveAccessibleDescription(new RegExp(copy.page.errors.note));
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByLabel(copy.page.note.box).fill("Ask about daylight.");
  await button(drawer, copy.page.note.title).click();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeVisible();
  arrive(null);
  await expect(drawer).toBeHidden();
  await expect(page.getByText("Ask about daylight.", { exact: true })).toBeVisible();
});

for (const [name, call] of Object.entries({
  low: LOW_CALL,
  broken: RULE_CALL,
  good: GOOD_CALL,
  changed: CHANGED_CALL,
})) {
  test(`a ${name} call can be read by anyone, on a phone and a laptop`, async ({ page }) => {
    await answer(page, { [LIST]: json(WAITING), [CALL]: json({ call }) });
    await page.goto(pathOf(call));
    await expect(title(page)).toBeVisible();
    expect(await axeViolations(page), "a laptop").toEqual([]);
    await page.setViewportSize(page390);
    await page.locator("main summary").last().click();
    expect(await axeViolations(page), "a phone").toEqual([]);
  });
}

test("sets each rule's name clear of the line above it", async ({ page }) => {
  await answer(page, serverOf([RULE_CALL]).answers);
  await page.goto(pathOf(RULE_CALL));
  await button(page, copy.page.changeLabel(RULE_CALL.rules[0] ?? "")).click();
  const second = drawerOf(page, copy.page.rulesTitle).getByRole("group", { name: "Claimed a cure", exact: true });
  await expect(second).toBeVisible();
  const clear = await second.evaluate((choice) => {
    const [line, name] = [choice.parentElement, choice.querySelector("legend")];
    return line === null || name === null ? 0 : name.getBoundingClientRect().top - line.getBoundingClientRect().top;
  });
  expect(clear).toBeGreaterThanOrEqual(12);
  expect(await second.evaluate((choice) => getComputedStyle(choice).borderTopWidth)).toBe("0px");
});

test("gives a phone's answers and titles the room to stand on their lines", async ({ page }) => {
  await page.setViewportSize(page390);
  await answer(page, {
    ...serverOf([LOW_CALL]).answers,
    "GET /api/call-weeks": json(LAST_WEEK),
    "GET /api/call-weeks/{kind}": json(KIND_WEEKS),
  });
  await page.goto(pathOf(LOW_CALL));
  const found = page.getByRole("region", { name: copy.page.found, exact: true });
  await expect(found.getByRole("definition")).toHaveCount(LOW_CALL.found.length);
  for (const each of await found.getByRole("definition").all()) expect(await linesOf(each)).toBe(1);

  // The names begin together, at the panel's inset, however long each is.
  const begins = await found.getByRole("term").evaluateAll((names) =>
    names.map((name) => {
      const words = document.createRange();
      words.selectNodeContents(name);
      return Math.round(words.getBoundingClientRect().left);
    }),
  );
  expect(new Set(begins).size).toBe(1);

  const agree = await button(page, copy.page.agree).boundingBox();
  const bar = await page.getByRole("navigation").last().boundingBox();
  if (agree === null || bar === null) throw new Error("the foot or the console's bar is not drawn");
  expect(agree.y + agree.height).toBeLessThanOrEqual(bar.y);

  for (const path of [WEEK, KIND]) {
    await page.goto(path);
    const week = page.getByText(weeks.week(LAST_WEEK.week, false), { exact: true });
    await expect(week).toBeVisible();
    expect(await linesOf(title(page)), path).toBe(1);
    expect(await linesOf(week), path).toBe(1);
  }

  // The chart runs to its panel's side, but for the column its last figure has there.
  const chart = page.getByRole("figure").locator("svg");
  const ends = await chart.evaluate((drawn) => {
    const right = drawn.getBoundingClientRect().right;
    const last = [...drawn.querySelectorAll("circle")].at(-1)?.getBoundingClientRect().right ?? 0;
    const words = [...drawn.querySelectorAll("text")].map((each) => each.getBoundingClientRect().right);
    return { past: right - last, over: Math.max(...words) - right };
  });
  expect(ends.past).toBeLessThanOrEqual(32);
  expect(ends.over).toBeLessThanOrEqual(1);
});

for (const size of [
  { width: 320, zoom: 1 },
  { width: 390, zoom: 1.3 },
  { width: 1024, zoom: 1 },
  { width: 1280, zoom: 1 },
]) {
  test(`holds calls and weeks of long words at ${named(size)}`, async ({ page }) => {
    test.slow();
    await answer(page, {
      [LIST]: json(LONG_LIST),
      [CALL]: json({ call: LONG_CALL }),
      "GET /api/call-weeks": json(LONG_WEEK),
      "GET /api/call-weeks/{kind}": json(LONG_KIND_WEEKS),
    });
    await page.setViewportSize({ width: size.width, height: 760 });
    for (const path of ["/calls", WEEK, KIND, pathOf(LONG_CALL)]) {
      await page.goto(path);
      await expect(page.getByRole("main").getByRole("region").first()).toBeVisible();
      await holds(page, size, path, SCREEN);
    }
    const [rule, line] = [LONG_CALL.rules[0] ?? "", LONG_CALL.lines[0]?.question ?? ""];
    for (const [opens, drawer] of [
      [copy.page.changeLabel(rule), copy.page.rulesTitle],
      [copy.page.changeLabel(line), line],
      [copy.page.keep.title, copy.page.keep.title],
    ] as const) {
      await button(page, opens).click();
      await expect(drawerOf(page, drawer)).toBeVisible();
      await holds(page, size, drawer, SCREEN);
      await page.keyboard.press("Escape");
      await expect(drawerOf(page, drawer)).toBeHidden();
    }
  });
}

test("keeps a long rule's words clear of its badge's corners, on a tablet", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 760 });
  await answer(page, { [LIST]: json(LONG_LIST) });
  await page.goto("/calls");
  const badge = page.getByRole("cell").getByText(LONG_CALL.rules[0] ?? "", { exact: true });
  expect(await linesOf(badge)).toBeGreaterThan(2);
  const cut = await badge.evaluate((box) => {
    const { left, right, top, bottom } = box.getBoundingClientRect();
    const round = parseFloat(getComputedStyle(box).borderTopLeftRadius);
    const corner = Math.min(round, (right - left) / 2, (bottom - top) / 2);
    const words = document.createRange();
    words.selectNodeContents(box);
    // The ends of each line's letters, a little in from its top and foot.
    return [...words.getClientRects()].filter((line) =>
      [line.top + 4, line.bottom - 4].some((y) => {
        const into = Math.max(top + corner - y, y - (bottom - corner), 0);
        const edge = corner - Math.sqrt(Math.max(corner ** 2 - into ** 2, 0));
        return line.left < left + edge || line.right > right - edge;
      }),
    ).length;
  });
  expect(cut, "lines a corner cuts").toBe(0);
});

test("keeps a score, a line's figures and the way back on one line each, on a tablet", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 760 });
  const { person, kind } = LONG_CALL;
  await answer(page, {
    [LIST]: json({ ...REVIEWED_LIST, calls: REVIEWED_LIST.calls.map((call) => ({ ...call, person, kind })) }),
    "GET /api/call-weeks/{kind}": json(LONG_KIND_WEEKS),
  });
  const cells = page.getByRole("cell");
  await page.goto("/calls?tab=reviewed");
  expect.soft(await linesOf(cells.filter({ hasText: "was 63" })), "the score").toBe(1);
  await page.goto(KIND);
  await expect(page.getByRole("table")).toBeVisible();
  const figures = await cells.filter({ hasText: /^\d+\sof\s\d+$/u }).all();
  expect(figures.length).toBeGreaterThan(5);
  for (const each of figures) expect.soft(await linesOf(each), "a line's figures").toBe(1);
  const crumbs = page.getByRole("navigation", { name: shell.crumbs }).getByRole("listitem");
  expect(await linesOf(crumbs.nth(-2)), "the way back").toBe(1);
});

test("keeps each figure of the week whole beside the longest names, and lets the answer's words wrap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await answer(page, { "GET /api/call-weeks": json(LONG_WEEK) });
  await page.goto("/calls/weeks?week=2026-12-14");
  await expect(page.getByRole("table")).toBeVisible();
  for (const words of ["was 29 of 51", "was USD 3.36", weeks.notScored]) {
    expect(await linesOf(page.getByRole("cell").getByText(words)), words).toBe(1);
  }
  const room = page.getByRole("table");
  expect(
    await room.evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0)),
  ).toBeLessThanOrEqual(0);
});

/** What passes through a word of the chart, or beside it too close to tell: each named, none being right. */
const crossed = (chart: Locator): Promise<string[]> =>
  chart.evaluate((drawn) => {
    interface Box {
      readonly left: number;
      readonly right: number;
      readonly top: number;
      readonly bottom: number;
    }
    const meet = (one: Box, other: Box) =>
      one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
    const words = [...drawn.querySelectorAll("text")].map((each) => {
      const { left, right, top, bottom } = each.getBoundingClientRect();
      // A line of letters is less tall than its box.
      const box = { left, right, top: top + 3, bottom: bottom - 3 };
      return { says: each.textContent, box };
    });
    const path = drawn.querySelector("path");
    const at = drawn.getBoundingClientRect();
    // No line is drawn where no week has a score.
    const length = path?.getTotalLength() ?? 0;
    const along = Array.from({ length: length > 0 ? 1500 : 0 }, (_, nth) => {
      const { x = 0, y = 0 } = path?.getPointAtLength((length * nth) / 1499) ?? {};
      return { left: at.left + x - 1, right: at.left + x + 1, top: at.top + y - 1, bottom: at.top + y + 1 };
    });
    const lines = [...drawn.querySelectorAll("line")].map((each) => each.getBoundingClientRect());
    const thick = lines.map(({ left, right, top, bottom }) => ({
      ...{ left: left - 0.5, right: right + 0.5, top: top - 0.5, bottom: bottom + 0.5 },
    }));
    const points = [...drawn.querySelectorAll("circle")].map((each) => each.getBoundingClientRect());
    // Words beside each other stand at least six pixels apart, or they read as one.
    const apart = ({ left, right, ...rest }: Box) => ({ ...rest, left: left - 3, right: right + 3 });
    return words.flatMap(({ says, box }, nth) => [
      ...(words.some((other, at) => at > nth && meet(apart(box), apart(other.box))) ? [`${says}: other words`] : []),
      ...(points.some((point) => meet(box, point)) ? [`${says}: a point`] : []),
      ...(along.some((part) => meet(box, part)) ? [`${says}: the score's line`] : []),
      ...(thick.some((line) => meet(box, line)) ? [`${says}: a line`] : []),
    ]);
  });

/** Numbers from nought to one, the same each time for a seed. */
function chance(seed: number): () => number {
  let at = seed;
  return () => {
    at = (at * 48_271) % 2_147_483_647;
    return at / 2_147_483_647;
  };
}

const dayAfter = (week: string, days: number): string =>
  new Date(Date.parse(week) + days * 86_400_000).toISOString().slice(0, 10);

/** A kind's weeks by chance: one to 26 of them, any score or none, and versions approved on any of their days. */
function weeksByChance(seed: number) {
  const next = chance(seed);
  const upTo = (most: number) => Math.floor(next() * (most + 1));
  const [week] = KIND_WEEKS.weeks;
  if (week === undefined) throw new Error("the kind has no week");
  const count = 1 + upTo(25);
  // Some move a little about the low line, where words are likeliest to meet; the rest go anywhere.
  const near = next() < 0.4;
  const scores = Array.from({ length: count }, () => {
    if (next() < 0.1) return null;
    return near ? 60 + upTo(20) : upTo(100);
  });
  const from = dayAfter("2026-12-14", -7 * (count - 1));
  const days = Array.from({ length: upTo(3) }, () => upTo(7 * count - 1)).toSorted((one, other) => one - other);
  return {
    ...KIND_WEEKS,
    weeks: scores.map((score, nth) => ({ ...week, week: dayAfter(from, 7 * nth), score, answered: upTo(140) })),
    approved: days.map((day) => ({ on: dayAfter(from, day), by: "neha@team.test", changes: [] })),
  };
}

for (const width of [320, 390, 1024, 1440]) {
  test(`keeps the chart's words clear of its lines, points and marks at ${String(width)}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height: 800 });
    // The ends of the scale at the ends of the line, then thirty by chance.
    const ends = [0, 50, 70, 75, 100].map((score) => ({
      ...KIND_WEEKS,
      weeks: KIND_WEEKS.weeks.map((each, nth) => ({ ...each, score: nth % 2 === 0 ? 100 - score : score })),
    }));
    const noneAtLast = {
      ...KIND_WEEKS,
      weeks: KIND_WEEKS.weeks.map((each, nth, all) => (nth === all.length - 1 ? { ...each, score: null } : each)),
    };
    const byChance = Array.from({ length: 30 }, (_, nth) => weeksByChance(nth + 1));
    for (const [nth, kind] of [...ends, noneAtLast, ...byChance].entries()) {
      await answer(page, { "GET /api/call-weeks/{kind}": json(kind) });
      await page.goto(KIND);
      const chart = page.getByRole("figure").locator("svg");
      await expect(chart).toBeVisible();
      const what = `${String(nth)}: ${kind.weeks.map(({ score }) => score ?? "none").join(" ")}`;
      expect.soft(await crossed(chart), what).toEqual([]);
      // The column at the end is the newest week's alone: empty where that has no score.
      const atTheEnd = await chart.evaluate((drawn) =>
        [...drawn.querySelectorAll("text")]
          .filter((each) => each.getBoundingClientRect().right > drawn.getBoundingClientRect().right - 2)
          .map((each) => each.textContent),
      );
      const last = kind.weeks.at(-1)?.score ?? null;
      expect.soft(atTheEnd, what).toEqual(last === null ? [] : [String(last)]);
    }
  });
}

for (const size of [
  { width: 1440, height: 900, zoom: 1 },
  { width: 390, height: 844, zoom: 1 },
]) {
  test(`adds a file for the library with its buttons at the drawer's foot at ${named(size)}`, async ({ page }) => {
    await answer(page, { [CALL]: json({ call: LOW_CALL }) });
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(pathOf(LOW_CALL));
    await button(page, copy.page.library).click();
    const drawer = drawerOf(page, library.add);
    const below = async () => {
      const box = await button(drawer, library.add).boundingBox();
      return box === null ? null : size.height - box.y - box.height;
    };
    await expect.poll(below, "empty").toBeLessThanOrEqual(40);
    const text = "Yes, you can swim with it.\n".repeat(60);
    await drawer
      .getByLabel(library.file, { exact: true })
      .setInputFiles({ name: "Swimming.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
    await expect(drawer.getByLabel(library.name, { exact: true })).toHaveValue("Swimming");
    expect(await below(), "with a file").toBeLessThanOrEqual(40);
    expect(await below(), "with a file").toBeGreaterThan(0);
  });
}

test("leaves no empty room beside the last of five figures", async ({ page }) => {
  await answer(page, { "GET /api/call-weeks/{kind}": json(LONG_KIND_WEEKS) });
  for (const width of [390, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(KIND);
    const names = Object.values(weeks.columns);
    const cost = page
      .getByRole("main")
      .getByText(names.at(-1) ?? "", { exact: true })
      .first();
    await expect(cost).toBeVisible();
    const room = await cost.evaluate((words) => {
      const tile = words.parentElement;
      const strip = tile?.parentElement;
      const [end, edge] = [tile?.getBoundingClientRect().right ?? 0, strip?.getBoundingClientRect().right ?? 0];
      return { tiles: strip?.childElementCount, left: Math.round(edge - end) };
    });
    expect(room, String(width)).toEqual({ tiles: 5, left: 0 });
  }
});
