// Staff's notes on a client: nothing on their page told the next member of staff what to bear in mind before a call or
// a visit. Each note now sits at the page's right, with who wrote it and when, taken off where it stands,
// and changed or added in a drawer.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { CLIENT, fails, json, type OpsReply } from "./fixtures.ts";
import { openClient } from "./clients-fixtures.ts";
import { staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { LEAVING, SAID } from "../../packages/ui/words.ts";

const copy = staffNotes;

type Notes = OpsReply<"/api/clients/{id}/notes">;

const NOTE = {
  id: "5a000000-0000-4000-8000-000000000001",
  body: "Prefers mornings.",
  written_by: "priya@maneman.in",
  written_at: "2027-09-20T05:00:00.000Z",
};

test("writes a note on the client, changes it in a drawer and takes it off, each saying who and when", async ({
  page,
}) => {
  const sent: unknown[] = [];
  let notes: Notes = { notes: [] };
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": (route: Route) => json(notes)(route),
    "POST /api/clients/{id}/notes": (route: Route) => {
      const written = route.request().postDataJSON() as { body: string; replaces: string | null };
      sent.push(written);
      notes = {
        notes: [{ ...NOTE, id: written.replaces === null ? NOTE.id : `${NOTE.id.slice(0, -1)}2`, body: written.body }],
      };
      return json(notes, 201)(route);
    },
    "POST /api/clients/{id}/notes/{note_id}/take-off": (route: Route) => {
      notes = { notes: [] };
      return json(notes)(route);
    },
  });
  const strip = page.getByRole("region", { name: copy.title });
  await expect(strip).toContainText(copy.none);
  // Add, in the card's head, opens a drawer to write it in; once added, the keyboard is back on Add.
  const add = strip.getByRole("button", { name: copy.add });
  await add.click();
  const drawer = page.getByRole("dialog", { name: copy.formTitle });
  await expect(drawer.getByLabel(copy.label, { exact: true })).toBeFocused();
  await drawer.getByLabel(copy.label, { exact: true }).fill(NOTE.body);
  await drawer.getByRole("button", { name: copy.addNote }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(copy.added)).toBeVisible();
  await expect(add).toBeFocused();
  await expect(strip.getByRole("listitem")).toHaveText([new RegExp(`^${NOTE.body}`)]);
  await expect(strip).toContainText(copy.by("Priya", "20 Sep 2027"));
  expect(await axeViolations(page)).toEqual([]);

  // Change opens a drawer on the note's words; left with nothing typed, the keyboard is back on it.
  const change = strip.getByRole("button", { name: copy.change });
  const changing = page.getByRole("dialog", { name: copy.label, exact: true });
  await change.click();
  await expect(changing.getByLabel(copy.label, { exact: true })).toHaveValue(NOTE.body);
  await expect(changing.getByLabel(copy.label, { exact: true })).toBeFocused();
  await expect(strip.getByRole("textbox")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(changing).toHaveCount(0);
  await expect(change).toBeFocused();
  await change.click();
  await changing.getByLabel(copy.label, { exact: true }).fill("Prefers early mornings.");
  // With something typed, Escape asks first, and staying keeps it.
  await page.keyboard.press("Escape");
  await expect(changing.getByText(LEAVING.asks.changing)).toBeVisible();
  await changing.getByRole("button", { name: LEAVING.no }).click();
  await expect(changing.getByLabel(copy.label, { exact: true })).toHaveValue("Prefers early mornings.");
  await changing.getByRole("button", { name: copy.save }).click();
  await expect(changing).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(strip.getByRole("listitem")).toHaveText([/^Prefers early mornings\./]);

  await strip.getByRole("button", { name: copy.takeOff }).click();
  await expect(strip.getByRole("listitem")).toHaveCount(0);
  expect(sent).toEqual([
    { body: NOTE.body, replaces: null },
    { body: "Prefers early mornings.", replaces: NOTE.id },
  ]);
});

test("holds the words of a note while it is saved, and finds the keyboard a place where it landed unheard", async ({
  page,
}) => {
  let notes: Notes = { notes: [NOTE] };
  const heard = Promise.withResolvers<undefined>();
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": (route: Route) => json(notes)(route),
    "POST /api/clients/{id}/notes": async (route: Route) => {
      notes = { notes: [{ ...NOTE, id: `${NOTE.id.slice(0, -1)}2`, body: "Prefers early mornings." }] };
      await heard.promise;
      return fails(500, "internal_error")(route);
    },
  });
  const strip = page.getByRole("region", { name: copy.title });
  const changing = page.getByRole("dialog", { name: copy.label, exact: true });
  const box = changing.getByRole("textbox");
  await strip.getByRole("button", { name: copy.change }).click();
  await box.fill("Prefers early mornings.");
  await changing.getByRole("button", { name: copy.save }).click();
  await expect(box).toHaveAttribute("readonly", "");
  heard.resolve(undefined);
  await expect(changing.getByRole("alert")).toContainText(copy.errors.unconfirmed);
  await page.keyboard.press("Escape");
  await changing.getByRole("button", { name: LEAVING.yes }).click();
  await expect(strip.getByRole("listitem")).toHaveText([/^Prefers early mornings\./]);
  await expect(strip.getByRole("button", { name: copy.add })).toBeFocused();
});

test("says why a note could not be taken off, which stays, until it is", async ({ page }) => {
  let refuses = true;
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": (route: Route) => json({ notes: refuses ? [NOTE] : [] })(route),
    "POST /api/clients/{id}/notes/{note_id}/take-off": (route: Route) =>
      refuses ? fails(503, "unavailable")(route) : json({ notes: [] })(route),
  });
  const strip = page.getByRole("region", { name: copy.title });
  await strip.getByRole("button", { name: copy.takeOff }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(strip.getByRole("listitem")).toHaveText([new RegExp(`^${NOTE.body}`)]);
  expect(await axeViolations(page)).toEqual([]);

  refuses = false;
  await strip.getByRole("button", { name: copy.takeOff }).click();
  await expect(strip.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("puts a note taken off back with Undo", async ({ page }) => {
  let notes: Notes = { notes: [NOTE] };
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": (route: Route) => json(notes)(route),
    "POST /api/clients/{id}/notes/{note_id}/take-off": (route: Route) => {
      notes = { notes: [] };
      return json(notes)(route);
    },
    "POST /api/clients/{id}/notes/{note_id}/restore": (route: Route) => {
      notes = { notes: [NOTE] };
      return json(notes)(route);
    },
  });
  const strip = page.getByRole("region", { name: copy.title });
  await strip.getByRole("button", { name: copy.takeOff }).click();
  await expect(strip.getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: SAID.undo }).click();
  await expect(strip.getByRole("listitem")).toHaveText([new RegExp(`^${NOTE.body}`)]);
});
