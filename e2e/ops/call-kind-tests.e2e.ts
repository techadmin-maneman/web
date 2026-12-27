// A kind of call tried before it goes on calls (docs/decisions/0467-a-change-is-tried-first.md): changed, rung, scored and
// approved, over a server made up here, as nobody may be rung from a test; and what the drawer does where that goes wrong.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { empty } from "./answer.ts";
import { answer, fails, json } from "./fixtures.ts";
import { DEMO_BOOKING, TEST_CALL, TRIES, type Kind, type Tries } from "./fixtures/call-kinds.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { CLOSE } from "../../packages/ui/words.ts";

const ME = "ops@localhost";
const CALLER = "Asks the price twice";
const BRIEF = "Say the technician tells them what it costs.";
const ON_CALLS = { id: "tried-on-calls", score: 75 };
const OPEN: Tries["hours"] = { opens: 600, closes: 1140, rings: "now" };
const SHUT: Tries["hours"] = { ...OPEN, rings: "tomorrow" };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

/** One kind and its one caller, as the server has them: what was rung, and whether they have hung up. */
class Server {
  kind: Kind = DEMO_BOOKING;
  hours = OPEN;
  /** What the next ring is answered, after it was taken. */
  answers: (route: Route) => Promise<void> = json({ state: "calling" }, 201);
  rung: { id: string; caller: string; to: string; language: string; revision: string }[] = [];
  approved: unknown[] = [];
  added: { name: string; part: string; goes_well: string }[] = [];
  isOver = false;
  /** Whether one that ended since the last read did worse, for which the approval on its way is refused. */
  isWorse = false;

  private one(id: string): NonNullable<Tries["latest"]> {
    const call = { ...TEST_CALL, id, caller: CALLER, staff: ME };
    if (this.isOver) return call;
    return { ...call, state: "calling", seconds: null, score: null, lines: [], found: [], turns: [] };
  }

  private tries(named: string | null): Tries {
    const last = this.rung.at(-1)?.id;
    const isTried = last !== undefined && this.isOver;
    const [tried, is, score] = this.isWorse ? (["worse", "worse", 60] as const) : (["as_good", "better", 88] as const);
    return {
      ...TRIES.none,
      ...{ stands: isTried ? tried : "not_tested", averages: isTried ? { now: 75, next: score } : null },
      ...{ hours: this.hours, phones: [ME] },
      callers: [
        {
          ...{ id: CALLER, name: CALLER, part: "Ask what a patch costs.\nThen take the Sunday time.", goes_well: "" },
          ...{ is: isTried ? is : "not_rung", why: null, broken: [], now: ON_CALLS },
          next: isTried ? { id: `${last}${is}`, score } : null,
        },
        ...this.added.map((each) => ({
          ...{ ...each, id: each.name, is: "not_rung" as const, why: null, broken: [] },
          ...{ now: null, next: null },
        })),
      ],
      latest: last !== undefined && (named === last || isTried) ? this.one(last) : null,
    };
  }

  async stands(page: Page): Promise<void> {
    await answer(page, {
      "GET /api/call-kinds/{kind}": (route) => json({ kind: this.kind })(route),
      "PATCH /api/call-kinds/{kind}": (route) => {
        const { draft } = this.kind;
        if (draft === null) throw new Error("the kind has no draft");
        const { brief } = route.request().postDataJSON() as { brief: string };
        this.kind = {
          ...this.kind,
          revision: crypto.randomUUID(),
          draft: { ...draft, shape: { ...draft.shape, brief } },
        };
        return json({ kind: this.kind })(route);
      },
      "GET /api/call-kinds/{kind}/tries": (route) =>
        json(this.tries(new URL(route.request().url()).searchParams.get("try")))(route),
      "POST /api/call-kinds/{kind}/tries": (route) => {
        if (this.hours.rings !== "now") return fails(409, "window_closed")(route);
        this.rung.push(route.request().postDataJSON() as Server["rung"][number]);
        return this.answers(route);
      },
      "POST /api/call-kinds/{kind}/callers": (route) => {
        this.added.push(route.request().postDataJSON() as Server["added"][number]);
        return empty()(route);
      },
      "POST /api/call-kinds/{kind}/approve": (route) => {
        this.approved.push(route.request().postDataJSON());
        if (this.isWorse) return fails(409, "superseded")(route);
        this.kind = { ...this.kind, live: this.kind.draft, draft: null };
        return json({ kind: this.kind })(route);
      },
    });
    await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}`);
    await expect(button(page, copy.test.button)).toBeVisible();
  }
}

/** Opens the drawer and rings the reader's own phone. */
async function rings(page: Page) {
  await button(page, copy.test.button).click();
  const drawer = drawerOf(page, copy.test.button);
  await expect(drawer.getByText("Ask what a patch costs.")).toBeVisible();
  await button(page, copy.test.now).click();
  return drawer;
}
/** The page of how each caller did. */
async function triesOf(page: Page, server: Server): Promise<void> {
  await server.stands(page);
  await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}/tries`);
  await expect(button(page, copy.tries.add)).toBeVisible();
}
const latest = (page: Page) => page.getByRole("region", { name: copy.latestTest });

test("changes a kind, rings its caller, reads the score and approves it", async ({ page }) => {
  const server = new Server();
  await server.stands(page);
  await button(page, copy.changeLabel(copy.texts.brief)).click();
  const writing = drawerOf(page, copy.texts.brief);
  await writing.getByRole("textbox").fill(BRIEF);
  await button(page, copy.save).click();
  await expect(writing).toBeHidden();
  await expect(page.getByText(copy.notRung)).toBeVisible();

  const drawer = await rings(page);
  await expect(drawer.getByRole("status")).toHaveText(copy.test.calling(null));
  expect(await axeViolations(page)).toEqual([]);
  expect(server.rung).toMatchObject([{ caller: CALLER, to: ME, language: "hi", revision: server.kind.revision }]);
  // The panel stays as the score takes the form's place, or it would slide in again, and its title has the keyboard.
  const panel = await drawer.elementHandle();
  server.isOver = true;
  await expect(drawer.getByText(copy.test.of(ON_CALLS.score))).toBeVisible();
  await expect(drawer.getByText(copy.test.played(null, CALLER))).toBeVisible();
  expect(await panel.evaluate((each) => each.isConnected)).toBe(true);
  await expect(drawer.getByRole("heading", { name: copy.test.button })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
  await button(page, CLOSE).click();
  await expect(latest(page).getByText(copy.test.of(ON_CALLS.score))).toBeVisible();

  const revision = server.kind.revision;
  await button(page, copy.approve.button).click();
  await drawerOf(page, copy.approve.title).getByRole("button", { name: copy.approve.button, exact: true }).click();
  await expect(page.getByText(copy.approve.done, { exact: true })).toBeVisible();
  await expect(button(page, copy.approve.button)).toHaveCount(0);
  const read = [ON_CALLS.id, `${String(server.rung[0]?.id)}better`].toSorted();
  expect(server.approved).toEqual([{ revision, tries: read }]);
});

test("goes on ringing with its drawer closed, and has the score on the page read next", async ({ page }) => {
  const server = new Server();
  await server.stands(page);
  const drawer = await rings(page);
  await expect(drawer.getByRole("status")).toHaveText(copy.test.calling(null));
  await button(page, CLOSE).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByText(copy.notRung)).toBeVisible();
  server.isOver = true;
  await page.reload();
  await expect(latest(page).getByText(copy.test.of(ON_CALLS.score))).toBeVisible();
  expect(server.rung).toHaveLength(1);
});

test("goes on with a call whose answer was lost, and never rings it again", async ({ page }) => {
  const server = new Server();
  server.answers = fails(500, "internal_error");
  await server.stands(page);
  const drawer = await rings(page);
  await expect(drawer.getByRole("status")).toHaveText(copy.test.calling(null));
  server.isOver = true;
  await expect(drawer.getByText(copy.test.of(ON_CALLS.score))).toBeVisible();
  expect(server.rung).toHaveLength(1);
});

test("has no way to ring outside the hours, which may end while the drawer is open", async ({ page }) => {
  const server = new Server();
  await server.stands(page);
  await button(page, copy.test.button).click();
  await expect(button(page, copy.test.now)).toBeVisible();
  server.hours = SHUT;
  await button(page, copy.test.now).click();
  const drawer = drawerOf(page, copy.test.button);
  const hours = copy.test.hours(SHUT.opens, SHUT.closes, "tomorrow");
  await expect(drawer.getByText(hours)).toBeVisible();
  await expect(button(page, copy.test.now)).toHaveCount(0);
  await page.reload();
  await button(page, copy.test.button).click();
  await expect(drawer.getByText(hours)).toBeVisible();
  await expect(button(page, copy.test.now)).toHaveCount(0);
  expect(server.rung).toEqual([]);
});

/** The middle of where two buttons that take each other's place both stand. */
async function spotOf(one: Locator, other: () => Promise<Locator>): Promise<readonly [number, number]> {
  const first = await one.boundingBox();
  const second = await (await other()).boundingBox();
  if (first === null || second === null) throw new Error("a button is not drawn");
  const left = Math.max(first.x, second.x);
  const right = Math.min(first.x + first.width, second.x + second.width);
  if (right - left < 4) throw new Error("neither stands where the other was");
  return [(left + right) / 2, first.y + first.height / 2];
}
/** Longer than what has just come takes no press for (docs/decisions/0469-a-second-tap-is-the-firsts.md). */
const REST_MS = 600;

for (const width of [1440, 390]) {
  test(`rings nobody by a second press where Ring now has just come, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const server = new Server();
    await server.stands(page);
    await button(page, copy.test.button).click();
    const now = button(page, copy.test.now);
    const again = button(page, copy.test.again);
    await expect(now).toBeVisible();
    const spot = await spotOf(now, async () => {
      await now.click();
      server.isOver = true;
      await expect(again).toBeVisible();
      return again;
    });
    await page.waitForTimeout(REST_MS);
    await page.mouse.click(...spot);
    await expect(now).toBeVisible();
    // A second press, on what the first has just brought.
    await page.mouse.click(...spot);
    await page.waitForTimeout(REST_MS);
    expect(server.rung).toHaveLength(1);
    await page.mouse.click(...spot);
    await expect.poll(() => server.rung.length).toBe(2);
    // One made in the frame the score comes, which a wait by the locator would see too late.
    await page.waitForFunction(
      (name) => [...document.querySelectorAll("button")].some((each) => each.textContent === name),
      copy.test.again,
    );
    await page.mouse.click(...spot);
    await page.waitForTimeout(REST_MS);
    await expect(again).toBeVisible();
    await page.mouse.click(...spot);
    await expect(now).toBeVisible();
  });

  test(`leaves nothing by a second press where Approve's foot has changed, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const server = new Server();
    server.rung = [{ id: TEST_CALL.id, caller: CALLER, to: ME, language: "hi", revision: DEMO_BOOKING.revision }];
    server.isOver = true;
    await server.stands(page);
    await button(page, copy.approve.button).click();
    const drawer = drawerOf(page, copy.approve.title);
    const approve = drawer.getByRole("button", { name: copy.approve.button, exact: true });
    const keep = drawer.getByRole("button", { name: copy.approve.keep, exact: true });
    await expect(approve).toBeVisible();
    await page.waitForTimeout(REST_MS);
    server.isWorse = true;
    const spot = await spotOf(approve, async () => {
      await approve.click();
      await expect(keep).toBeVisible();
      return keep;
    });
    await page.mouse.click(...spot);
    await page.waitForTimeout(REST_MS);
    await expect(drawer.getByText(copy.approve.endedSince)).toBeVisible();
    expect(server.approved).toHaveLength(1);
    await page.mouse.click(...spot);
    await expect(drawer).toBeHidden();
  });
  test(`rings nobody by a second press of Ring next, and reads both calls after, at ${String(width)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const server = new Server();
    await triesOf(page, server);
    const next = button(page, copy.tries.next);
    await expect(next).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    const box = await next.boundingBox();
    if (box === null) throw new Error("Ring next is not drawn");
    const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.mouse.click(...spot);
    await page.mouse.click(...spot);
    await page.waitForTimeout(REST_MS);
    const drawer = drawerOf(page, copy.test.button);
    await expect(drawer.getByText("Ask what a patch costs.")).toBeVisible();
    expect(server.rung).toHaveLength(0);
    await button(page, copy.test.now).click();
    server.isOver = true;
    await expect(button(page, copy.test.again)).toBeVisible();
    expect(server.rung).toHaveLength(1);
    await button(page, CLOSE).click();
    await expect(drawer).toBeHidden();
    await expect(next).toHaveCount(0);
    await page.getByRole("button", { name: width === 390 ? CALLER : copy.tries.open(CALLER) }).click();
    const both = drawerOf(page, CALLER);
    await expect(both.getByRole("heading", { name: copy.tries.side(copy.tries.columns.next, 88) })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test(`adds a caller, who is then rung from the page, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const server = new Server();
    await triesOf(page, server);
    await button(page, copy.tries.add).click();
    const drawer = drawerOf(page, copy.tries.add);
    const { keep } = calls.page;
    await drawer.getByLabel(keep.name, { exact: true }).fill("Wants it by a wedding");
    await drawer.getByLabel(keep.part, { exact: true }).fill("Say you marry in three weeks.");
    await drawer.getByLabel(keep.goesWell, { exact: true }).fill("It offers the first free day.");
    expect(await axeViolations(page)).toEqual([]);
    await drawer.getByRole("button", { name: copy.tries.add, exact: true }).click();
    await expect(page.getByText(copy.tries.added, { exact: true })).toBeVisible();
    await expect(drawer).toBeHidden();
    expect(server.added).toHaveLength(1);
    const row = width === 390 ? /^Wants it by a wedding/ : copy.tries.ring("Wants it by a wedding", false);
    await page.getByRole("button", { name: row }).click();
    await expect(drawerOf(page, copy.test.button).getByText("Say you marry in three weeks.")).toBeVisible();
    expect(server.rung).toEqual([]);
  });
}

test("has the score of a caller who did worse in bold, and an unrung name as heavy as the rest", async ({ page }) => {
  const server = new Server();
  server.rung = [{ id: TEST_CALL.id, caller: CALLER, to: ME, language: "hi", revision: DEMO_BOOKING.revision }];
  server.isOver = server.isWorse = true;
  server.added = [{ name: "Wants it by a wedding", part: "Say so.", goes_well: "" }];
  await triesOf(page, server);
  const weightOf = (words: string) =>
    page
      .getByRole("table")
      .getByText(words, { exact: true })
      .evaluate((each) => getComputedStyle(each).fontWeight);
  expect(await weightOf("60")).toBe("600");
  expect(await weightOf("Wants it by a wedding")).toBe(await weightOf(CALLER));
});

test("has both calls one at a time on a phone, by a switch clear of what is said over it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const server = new Server();
  server.rung = [{ id: TEST_CALL.id, caller: CALLER, to: ME, language: "hi", revision: DEMO_BOOKING.revision }];
  server.isOver = true;
  await triesOf(page, server);
  await page.getByRole("button", { name: CALLER }).click();
  const both = drawerOf(page, CALLER);
  const { side, columns, shortNow, is } = copy.tries;
  const heading = (name: string) => both.getByRole("heading", { name, exact: true });
  await expect(heading(side(columns.next, 88))).toBeVisible();
  const said = await both.getByText(`${is.better}.`).boundingBox();
  const track = await both.getByRole("radiogroup", { name: copy.version }).boundingBox();
  if (said === null || track === null) throw new Error("the switch is not drawn");
  expect(track.y - said.y - said.height).toBeGreaterThanOrEqual(12);
  await both.getByRole("radio", { name: side(shortNow, ON_CALLS.score) }).click();
  await expect(heading(side(columns.now, ON_CALLS.score))).toBeVisible();
  await expect(heading(side(columns.next, 88))).toHaveCount(0);
});
