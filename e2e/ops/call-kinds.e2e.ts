// Kinds of call (docs/decisions/0453-kinds-of-call.md): one added, written and approved from the list to its page, over
// the local mm-api and a kind of the test's own; and what its page holds at every size, with a kind made up.

import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { holds, named } from "../holds.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, fails, json } from "./fixtures.ts";
import {
  AGENTS,
  DEMO_BOOKING,
  FILES,
  kindsWith,
  LONG_KIND,
  NOT_WRITTEN,
  REFUSED_IN_LIST,
  TRIES,
  triesFor,
  withAgent,
  type Kind,
} from "./fixtures/call-kinds.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";

const LIST = "/settings/kinds-of-call";
const KIND = "GET /api/call-kinds/{kind}";
const ITS_TRIES = "GET /api/call-kinds/{kind}/tries";
const PHONE = { width: 390, height: 844 };
/** A phone with its browser's own bars drawn. */
const SHORT_PHONE = { width: 390, height: 664 };
/** The page and what opens over it, without the console's own bars. */
const SCREEN = "main, dialog";

const button = (at: Page | Locator, name: string | RegExp) =>
  at.getByRole("button", { name, exact: typeof name === "string" });
const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const pencil = (page: Page, part: string) => button(page, copy.changeLabel(part));
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
/** The keyboard is on the page's heading: what was pressed has gone. */
const keyboardGoesOn = (page: Page) => expect(page.getByRole("heading", { level: 1 })).toBeFocused();

/** Our own item of the library, which every kind uses. */
const OURS = FILES.find(({ own }) => own)?.name ?? "";

/** The kind as somebody else then has it. */
const changedBy = (kind: Kind, by: string): Kind => {
  if (kind.draft === null) throw new Error("the kind has no draft");
  return {
    ...kind,
    revision: "11111111-1111-4111-8111-000000000004",
    draft: {
      ...kind.draft,
      shape: { ...kind.draft.shape, brief: "Ask what they want, then book it." },
      set: { by, at: "2027-08-31T06:30:00.000Z" },
    },
  };
};

/** Writes one of its three texts in the drawer its pencil opens. */
async function write(page: Page, part: string, text: string): Promise<void> {
  await pencil(page, part).click();
  const drawer = drawerOf(page, part);
  await drawer.getByRole("textbox").fill(text);
  await button(drawer, copy.save).click();
  await expect(drawer).toBeHidden();
}

async function approve(page: Page): Promise<void> {
  await button(page, copy.approve.button).click();
  await button(drawerOf(page, copy.approve.title), copy.approve.anyway).click();
  await expect(page.getByText(copy.approve.done, { exact: true })).toBeVisible();
  await keyboardGoesOn(page);
}

/** Adds a kind from the list, named as no other test's is, and opens its page. */
async function added(page: Page): Promise<string> {
  const name = `Winter offer ${randomUUID().slice(0, 8)}`;
  await page.goto(LIST);
  await button(page, copy.add).click();
  const drawer = drawerOf(page, copy.add);
  await drawer.getByLabel(copy.name).fill(name);
  await button(drawer, copy.add).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await keyboardGoesOn(page);
  await page.getByRole("link", { name, exact: true }).click();
  await expect(heading(page, name)).toBeVisible();
  return name;
}

/** Writes what a kind cannot be approved without: its three texts; and picks another voice, and all it may book. */
async function written(page: Page): Promise<void> {
  await write(page, copy.texts.opening_en, "Hi {first name}, this is Asha from Mane Man.");
  await write(page, copy.texts.opening_hi, "Hi {first name}, मैं Asha बोल रही हूँ, Mane Man से।");
  await write(page, copy.texts.brief, "Tell them of the offer.");
  await page.locator("summary", { hasText: copy.setUp.title }).click();
  await button(page, copy.setUpRows.voice).click();
  const setUp = drawerOf(page, copy.setUp.title);
  await setUp.getByLabel(copy.setUpRows.voice).selectOption(copy.voices.asha);
  await setUp.getByLabel(copy.setUpRows.books).selectOption(copy.books.both);
  await button(setUp, copy.save).click();
  await expect(setUp).toBeHidden();
}

test("adds a kind with two answers and three details, approves it, and keeps an edit as a draft", async ({ page }) => {
  test.slow();
  const name = await added(page);
  await written(page);

  for (const [answers, type] of [
    ["Wants the offer", copy.types.yes_no],
    ["Day they want", copy.types.day],
  ] as const) {
    await button(page, copy.addAnswer).click();
    const drawer = drawerOf(page, copy.addAnswer);
    await drawer.getByLabel(copy.answer.name).fill(answers);
    await drawer.getByLabel(copy.answer.type).selectOption(type);
    await button(drawer, copy.addAnswer).click();
    await expect(drawer).toBeHidden();
    await expect(button(page, answers)).toBeVisible();
  }

  await button(page, copy.told.person).click();
  const told = drawerOf(page, copy.told.about);
  await told.getByLabel(copy.details.area, { exact: true }).check();
  await button(told, copy.save).click();
  const { first_name: first, language, area } = copy.details;
  await expect(page.getByRole("cell", { name: `${first}, ${language}, ${area}`, exact: true })).toBeVisible();

  await approve(page);
  await expect(page.getByText(copy.status.on, { exact: true })).toBeVisible();
  await expect(button(page, copy.approve.button)).toHaveCount(0);

  await write(page, copy.texts.brief, "Tell them of the offer, then ask what day suits.");
  await page.reload();
  await expect(page.getByText(`${copy.voices.asha}, ${copy.models.model_1}, books and moves`)).toBeVisible();
  await expect(page.getByText(copy.draft(1), { exact: true })).toBeVisible();
  await page.getByText(copy.versions.now, { exact: true }).click();
  await expect(page.getByText("Tell them of the offer.", { exact: true })).toBeVisible();
  await page.goto(LIST);
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText(copy.toApprove);
});

test("goes back to the version before, as a draft, and is retired and brought back", async ({ page }) => {
  test.slow();
  await added(page);
  await written(page);
  await approve(page);
  await write(page, copy.texts.brief, "Tell them the offer is over.");
  await approve(page);

  const useAgain = button(page, new RegExp(`^${copy.history.use}: `));
  await useAgain.click();
  await button(drawerOf(page, copy.history.asks), copy.history.yes).click();
  await expect(page.getByText(copy.draft(1), { exact: true })).toBeVisible();
  await expect(page.getByText("Tell them of the offer.")).toBeVisible();
  await expect(useAgain).toBeFocused();

  await button(page, copy.more).click();
  await button(page, copy.discard.button).click();
  await button(page.getByRole("dialog"), copy.discard.button).click();
  await expect(page.getByText(copy.discard.done, { exact: true })).toBeVisible();
  await expect(button(page, copy.more)).toBeFocused();

  await button(page, copy.more).click();
  await button(page, copy.retire.button).click();
  await button(page.getByRole("dialog"), copy.retire.button).click();
  await expect(page.getByText(copy.status.retired, { exact: true })).toBeVisible();
  await expect(pencil(page, copy.texts.brief)).toHaveCount(0);
  await keyboardGoesOn(page);
  await button(page, copy.restore.button).click();
  await expect(page.getByText(copy.status.retired, { exact: true })).toHaveCount(0);
  await expect(pencil(page, copy.texts.brief)).toBeVisible();
  await keyboardGoesOn(page);

  await button(page, copy.addAnswer).click();
  const adding = drawerOf(page, copy.addAnswer);
  await adding.getByLabel(copy.answer.name).fill("Wants the offer");
  await button(adding, copy.addAnswer).click();
  await expect(adding).toBeHidden();
  await button(page, "Wants the offer").click();
  await button(page.getByRole("dialog"), copy.remove).click();
  await button(page.getByRole("dialog").last(), copy.remove).click();
  await expect(button(page, "Wants the offer")).toHaveCount(0);
  await keyboardGoesOn(page);
});

test("marks what somebody changed as it was read, and approves it once pressed again", async ({ page }) => {
  const theirs = changedBy(DEMO_BOOKING, "arjun.rao@maneman.test");
  const approved: Kind = { ...theirs, live: theirs.draft, draft: null };
  const server = { kind: DEMO_BOOKING };
  const sent: unknown[] = [];
  await answer(page, {
    [KIND]: (route) => json(server)(route),
    [ITS_TRIES]: (route) => json(triesFor(server.kind))(route),
    "POST /api/call-kinds/{kind}/approve": (route) => {
      sent.push(route.request().postDataJSON());
      if (sent.length > 1) return json({ kind: approved })(route);
      server.kind = theirs;
      return fails(409, "superseded")(route);
    },
  });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await button(page, copy.approve.button).click();
  const drawer = drawerOf(page, copy.approve.title);
  await button(drawer, copy.approve.anyway).click();
  await expect(drawer.getByRole("alert")).toContainText("Arjun Rao changed the brief");
  // Said at the drawer's top, in sight, and not only above where it was pressed.
  await expect(drawer.getByRole("alert")).toBeInViewport();
  await expect(button(drawer, copy.approve.anyway)).toBeFocused();
  await button(drawer, copy.approve.anyway).click();
  await expect(page.getByText(copy.approve.done, { exact: true })).toBeVisible();
  expect(sent).toEqual([DEMO_BOOKING, theirs].map(({ revision }) => ({ revision, tries: [] })));
});

test("picks the library files a kind uses, our own item fixed among them", async ({ page }) => {
  const { draft } = DEMO_BOOKING;
  if (draft === null) throw new Error("the kind has no draft");
  const sent: unknown[] = [];
  let kind = DEMO_BOOKING;
  await answer(page, {
    // The page reads it again by itself, and finds what was saved.
    [KIND]: (route) => json({ kind })(route),
    [ITS_TRIES]: json(TRIES.none),
    "PATCH /api/call-kinds/{kind}": (route) => {
      const { library } = route.request().postDataJSON() as { library: string[] };
      sent.push(library);
      kind = { ...DEMO_BOOKING, draft: { ...draft, shape: { ...draft.shape, library } } };
      return json({ kind })(route);
    },
  });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await button(page, copy.library.title).click();
  const drawer = drawerOf(page, copy.library.title);
  await expect(drawer.getByRole("group").first().locator("label")).toHaveText([OURS, "Care at home"]);
  await expect(drawer.getByLabel(OURS)).toBeChecked();
  await expect(drawer.getByLabel(OURS)).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByLabel("Patch prices").check();
  await drawer.getByLabel("Demo questions").uncheck();
  await button(drawer, copy.save).click();
  await expect(page.getByRole("cell", { name: `${OURS}, Patch prices, Voice and tone`, exact: true })).toBeVisible();
  expect(sent).toEqual([["library_prices"]]);
});

test("stands More as tall as Approve beside it, at a desk and at a phone's foot", async ({ page }) => {
  await answer(page, { [KIND]: json({ kind: DEMO_BOOKING }), [ITS_TRIES]: json(TRIES.none) });
  for (const size of [{ width: 1440, height: 900 }, PHONE]) {
    await page.setViewportSize(size);
    await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
    const place = (name: string) =>
      button(page, name).evaluate((each) => {
        const { top, height } = each.getBoundingClientRect();
        return { top, height };
      });
    await expect(button(page, copy.approve.button)).toBeVisible();
    expect(await place(copy.more), `at ${String(size.width)} px`).toEqual(await place(copy.approve.button));
  }
});

test("says no test call was made in line with its panel's title", async ({ page }) => {
  await answer(page, { [KIND]: json({ kind: DEMO_BOOKING }), [ITS_TRIES]: json(TRIES.none) });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  const none = page.getByText(copy.notRung);
  await expect(none).toBeVisible();
  const title = await page.getByRole("heading", { name: copy.latestTest }).boundingBox();
  expect((await none.boundingBox())?.x).toBe(title?.x);
});

test("names the library files that keep a kind from its approval", async ({ page }) => {
  const server = {
    kind: { ...DEMO_BOOKING, too_long: { pages: 3, longest: { id: "library_questions", name: "Demo questions" } } },
  };
  await answer(page, { [KIND]: (route) => json(server)(route), [ITS_TRIES]: json(TRIES.none) });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await button(page, copy.approve.button).click();
  const drawer = drawerOf(page, copy.approve.title);
  await expect(drawer.getByText(copy.approve.tooLong(3))).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Demo questions" })).toHaveAttribute(
    "href",
    "/settings/library?item=library_questions",
  );
  await expect(button(drawer, copy.approve.anyway)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  server.kind = { ...server.kind, files: FILES.map((file) => ({ ...file, retired: file.id === "library_questions" })) };
  await page.reload();
  await button(page, copy.approve.button).click();
  await expect(drawer.getByText(copy.approve.files(1))).toBeVisible();
  await expect(drawer.getByRole("link")).toHaveText(["Demo questions"]);
});

test("says who was first in sight on a short phone, however far down the button was pressed", async ({ page }) => {
  await page.setViewportSize(SHORT_PHONE);
  const server = { kind: DEMO_BOOKING };
  const refused = () => {
    server.kind = changedBy(DEMO_BOOKING, "arjun.rao@maneman.test");
    return fails(409, "superseded");
  };
  await answer(page, {
    [KIND]: (route) => json(server)(route),
    [ITS_TRIES]: (route) => json(triesFor(server.kind))(route),
    "PATCH /api/call-kinds/{kind}": (route) => refused()(route),
    "POST /api/call-kinds/{kind}/approve": (route) => refused()(route),
    "POST /api/call-kinds/{kind}/discard": (route) => refused()(route),
  });
  const opened = async () => {
    server.kind = DEMO_BOOKING;
    await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
    await expect(heading(page, DEMO_BOOKING.name)).toBeVisible();
  };
  const said = page.getByRole("alert").filter({ hasText: "Arjun Rao changed the brief" });

  await opened();
  await button(page, copy.approve.button).click();
  const approval = drawerOf(page, copy.approve.title);
  await approval.getByRole("heading", { level: 3 }).last().scrollIntoViewIfNeeded();
  await button(approval, copy.approve.anyway).click();
  await expect(said).toBeInViewport({ ratio: 1 });

  await opened();
  await page.getByRole("tab", { name: copy.tabs.knows }).click();
  await button(page, copy.told.person).click();
  const told = drawerOf(page, copy.told.about);
  await told.getByRole("checkbox").last().check();
  await button(told, copy.save).click();
  await expect(said).toBeInViewport({ ratio: 1 });

  await opened();
  await page.getByRole("button", { name: copy.changeLabel(copy.texts.brief) }).scrollIntoViewIfNeeded();
  await page.mouse.move(195, 300);
  await page.mouse.wheel(0, 2000);
  await button(page, copy.more).click();
  await button(page, copy.discard.button).click();
  await button(page.getByRole("dialog"), copy.discard.button).click();
  await expect(said).toBeInViewport({ ratio: 1 });
});

test("keeps the drawer an answer is added in until the answer is in", async ({ page }) => {
  const { promise: arrived, resolve: arrive } = Promise.withResolvers<null>();
  await answer(page, {
    [KIND]: json({ kind: DEMO_BOOKING }),
    [ITS_TRIES]: json(TRIES.none),
    "PATCH /api/call-kinds/{kind}": async (route) => {
      await arrived;
      await json({ kind: DEMO_BOOKING })(route);
    },
  });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await button(page, copy.addAnswer).click();
  const drawer = drawerOf(page, copy.addAnswer);
  await drawer.getByLabel(copy.answer.name).fill("Where they live");
  await button(drawer, copy.addAnswer).click();
  await expect(button(drawer, CLOSE)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeVisible();
  arrive(null);
  await expect(drawer).toBeHidden();
});

for (const kind of [DEMO_BOOKING, NOT_WRITTEN]) {
  test(`${kind.name}'s page and its approval can be read by anyone, and the keyboard comes back`, async ({ page }) => {
    await answer(page, { [KIND]: json({ kind }), [ITS_TRIES]: json(TRIES.none) });
    await page.goto(`${LIST}/${kind.id}`);
    await expect(heading(page, kind.name)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await button(page, copy.approve.button).click();
    const drawer = drawerOf(page, copy.approve.title);
    await expect(drawer).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await button(drawer, DISMISS.cancel).click();
    await expect(button(page, copy.approve.button)).toBeFocused();
  });
}

for (const [stands, leads] of [
  ["good", copy.approve.button],
  ["worse", copy.approve.keep],
] as const) {
  test(`an approval whose test calls did ${stands} leads with "${leads}"`, async ({ page }) => {
    await answer(page, { [KIND]: json({ kind: DEMO_BOOKING }), [ITS_TRIES]: json(TRIES[stands]) });
    for (const size of [{ width: 1440, height: 900 }, PHONE]) {
      await page.setViewportSize(size);
      await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
      await button(page, copy.approve.button).click();
      const drawer = drawerOf(page, copy.approve.title);
      await expect(drawer.getByRole("heading", { name: copy.approve.tries })).toBeInViewport();
      expect(await axeViolations(page)).toEqual([]);
      const foot = drawer.locator("[data-panel-foot]").getByRole("button");
      await expect(foot.last(), `at ${String(size.width)} px`).toHaveAccessibleName(leads);
      const tops = await foot.evaluateAll((each) => each.map((one) => one.getBoundingClientRect().top));
      expect(new Set(tops).size, `its buttons are in one row at ${String(size.width)} px`).toBe(1);
    }
  });
}

test("sends what the provider refused again, from the page and from the list", async ({ page }) => {
  const server = { kind: withAgent(AGENTS.refused), list: kindsWith({ demo_booking: REFUSED_IN_LIST }) };
  await answer(page, {
    [KIND]: (route) => json({ kind: server.kind })(route),
    [ITS_TRIES]: json(TRIES.none),
    "GET /api/call-kinds": (route) => json(server.list)(route),
    "POST /api/call-kinds/{kind}/try-again": (route) => {
      server.kind = withAgent(AGENTS.updating);
      server.list = kindsWith({ demo_booking: { ...REFUSED_IN_LIST, state: "updating", why: null } });
      return json({ kind: server.kind })(route);
    },
  });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await expect(page.getByText(copy.agent.notUpdated, { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await button(page, copy.agent.tryAgain).click();
  await expect(page.getByText(copy.agent.updating, { exact: true })).toBeVisible();
  await expect(page.getByText(copy.agent.before, { exact: true })).toBeVisible();
  await expect(button(page, copy.agent.tryAgain)).toHaveCount(0);
  await keyboardGoesOn(page);

  server.list = kindsWith({ demo_booking: REFUSED_IN_LIST });
  await page.goto(LIST);
  const row = page.getByRole("row", { name: new RegExp(DEMO_BOOKING.name) });
  await expect(row).toContainText(copy.agent.toDo.refused);
  expect(await axeViolations(page)).toEqual([]);
  await button(row, copy.agent.tryAgain).click();
  await expect(row).toContainText(copy.agent.updating);
  await expect(button(page, copy.agent.tryAgain)).toHaveCount(0);
  await keyboardGoesOn(page);
});

test("turns the busy mark of Try again only for its own press", async ({ page }) => {
  const held = Promise.withResolvers<undefined>();
  const kind = { ...withAgent(AGENTS.refused), keeps: false };
  await answer(page, {
    [KIND]: json({ kind }),
    [ITS_TRIES]: json(TRIES.none),
    "POST /api/call-kinds/{kind}/retire": async (route) => {
      await held.promise;
      return json({ kind })(route);
    },
  });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await button(page, copy.more).click();
  await button(page, copy.retire.button).click();
  await button(page.getByRole("dialog"), copy.retire.button).click();
  const again = button(page, copy.agent.tryAgain);
  await expect(again).toHaveAttribute("aria-disabled", "true");
  await expect(again).not.toHaveAttribute("aria-busy");
  held.resolve(undefined);
  await expect(again).not.toHaveAttribute("aria-disabled");
});

test("makes a draft of what somebody changed at the provider", async ({ page }) => {
  const outside = withAgent(AGENTS.outside);
  let kind: typeof outside = outside;
  const sent: unknown[] = [];
  await answer(page, {
    [KIND]: (route) => json({ kind })(route),
    [ITS_TRIES]: json(TRIES.none),
    "PATCH /api/call-kinds/{kind}": (route) => {
      sent.push(route.request().postDataJSON());
      kind = { ...DEMO_BOOKING, agent: AGENTS.current };
      return json({ kind })(route);
    },
  });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  await button(page, copy.agent.outside.see).click();
  const drawer = drawerOf(page, copy.agent.outside.title);
  await expect(drawer.getByRole("heading", { level: 3 })).toHaveText([copy.texts.opening_en, copy.texts.brief]);
  expect(await axeViolations(page)).toEqual([]);
  await button(drawer, copy.agent.outside.use).click();
  await expect(drawer).toBeHidden();
  await expect(button(page, copy.approve.button)).toBeVisible();
  await expect(button(page, copy.agent.outside.see)).toHaveCount(0);
  await keyboardGoesOn(page);
  const [opening, brief] = AGENTS.outside.changed_outside.parts;
  expect(sent).toEqual([{ revision: outside.revision, opening_en: opening?.now, brief: brief?.now }]);
});

test("can be read by anyone a tab at a time on a phone, its buttons clear of the console's own", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await answer(page, { [KIND]: json({ kind: LONG_KIND }), [ITS_TRIES]: json(TRIES.none) });
  await page.goto(`${LIST}/${LONG_KIND.id}`);
  for (const tab of Object.values(copy.tabs)) {
    await page.getByRole("tab", { name: tab }).click();
    expect(await axeViolations(page), tab).toEqual([]);
    const foot = await button(page, copy.approve.button).boundingBox();
    const bar = await page.getByRole("navigation").last().boundingBox();
    if (foot === null || bar === null) throw new Error("the foot or the console's bar is not drawn");
    expect(foot.y + foot.height, tab).toBeLessThanOrEqual(bar.y);
  }
});

test("says nothing of an agent that is well, and leaves no room for it above the page", async ({ page }) => {
  await answer(page, { [KIND]: json({ kind: withAgent(AGENTS.current) }), [ITS_TRIES]: json(TRIES.none) });
  await page.goto(`${LIST}/${DEMO_BOOKING.id}`);
  const told = page.locator("#content [role=status]:empty");
  await expect(told).toHaveCount(1);
  const first = page.getByRole("region", { name: copy.says, exact: true });
  await expect(first).toBeVisible();
  const [column, panel] = [await told.locator("..").boundingBox(), await first.boundingBox()];
  expect(panel?.y).toBe(column?.y);
});

for (const size of [
  { width: 320, zoom: 1 },
  { width: 390, zoom: 1.3 },
  { width: 1024, zoom: 1 },
  { width: 1280, zoom: 1 },
]) {
  test(`holds a kind with long words at ${named(size)}`, async ({ page }) => {
    await answer(page, { [KIND]: json({ kind: LONG_KIND }), [ITS_TRIES]: json(TRIES.long) });
    await page.setViewportSize({ width: size.width, height: 760 });
    await page.goto(`${LIST}/${LONG_KIND.id}`);
    await expect(heading(page, LONG_KIND.name)).toBeVisible();
    for (const tab of size.width < 1280 ? Object.values(copy.tabs) : [""]) {
      if (tab !== "") await page.getByRole("tab", { name: tab }).click();
      await holds(page, size, `the page ${tab}`, SCREEN);
    }
    await button(page, copy.approve.button).click();
    await expect(drawerOf(page, copy.approve.title)).toBeVisible();
    await holds(page, size, "its approval", SCREEN);
    await button(drawerOf(page, copy.approve.title), copy.approve.keep).click();
    await button(page, copy.test.button).click();
    await expect(button(page, copy.test.now)).toBeVisible();
    await holds(page, size, "its test call", SCREEN);
  });

  test(`holds what is said of an agent at ${named(size)}`, async ({ page }) => {
    const server = { kind: withAgent(AGENTS.refused, LONG_KIND) };
    const { refused, tooLong: long, outside } = AGENTS;
    await answer(page, {
      [KIND]: (route) => json(server)(route),
      [ITS_TRIES]: json(TRIES.none),
      "GET /api/call-kinds": json(
        kindsWith({ demo_booking: REFUSED_IN_LIST, due: { ...REFUSED_IN_LIST, why: "too_long" } }),
      ),
    });
    await page.setViewportSize({ width: size.width, height: 760 });
    for (const [said, agent] of Object.entries({ refused, long, outside })) {
      server.kind = withAgent(agent, LONG_KIND);
      await page.goto(`${LIST}/${LONG_KIND.id}`);
      await expect(heading(page, LONG_KIND.name)).toBeVisible();
      await holds(page, size, `the page, ${said}`, SCREEN);
    }
    await button(page, copy.agent.outside.see).click();
    await expect(drawerOf(page, copy.agent.outside.title)).toBeVisible();
    await holds(page, size, "what was changed", SCREEN);
    await page.goto(LIST);
    await expect(page.getByText(copy.agent.toDo.tooLong)).toBeVisible();
    await holds(page, size, "the list", SCREEN);
  });
}
