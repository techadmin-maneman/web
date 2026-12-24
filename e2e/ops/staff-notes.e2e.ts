// Staff's notes on a client: nothing on their page told the next member of staff what to bear in mind before a call or
// a visit. Each note now sits at the page's right, with who wrote it and when, changed or taken off where it stands,
// and a box beneath to add one.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { CLIENT, fails, json, type OpsReply } from "./fixtures.ts";
import { openClient } from "./clients-fixtures.ts";
import { staffNotes } from "../../apps/ops/src/content/client-notes.ts";

const copy = staffNotes;

type Notes = OpsReply<"/api/clients/{id}/notes">;

const NOTE = {
  id: "5a000000-0000-4000-8000-000000000001",
  body: "Prefers mornings.",
  written_by: "priya@maneman.in",
  written_at: "2027-09-20T05:00:00.000Z",
};

test("writes a note on the client, changes it where it stands and takes it off, each saying who and when", async ({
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
  await drawer.getByLabel(copy.label, { exact: true }).fill(NOTE.body);
  await drawer.getByRole("button", { name: copy.addNote }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(copy.added)).toBeVisible();
  await expect(add).toBeFocused();
  await expect(strip.getByRole("listitem")).toHaveText([new RegExp(`^${NOTE.body}`)]);
  await expect(strip).toContainText(copy.by("Priya", "20 Sep 2027"));
  expect(await axeViolations(page)).toEqual([]);

  await strip.getByRole("button", { name: copy.change }).click();
  await expect(strip.getByLabel(copy.label, { exact: true })).toHaveValue(NOTE.body);
  await strip.getByLabel(copy.label, { exact: true }).fill("Prefers early mornings.");
  await strip.getByRole("button", { name: copy.save }).click();
  await expect(strip.getByRole("listitem")).toHaveText([/^Prefers early mornings\./]);

  await strip.getByRole("button", { name: copy.takeOff }).click();
  await expect(strip.getByRole("listitem")).toHaveCount(0);
  expect(sent).toEqual([
    { body: NOTE.body, replaces: null },
    { body: "Prefers early mornings.", replaces: NOTE.id },
  ]);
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
  await expect(strip.getByRole("alert")).toBeVisible();
  await expect(strip.getByRole("listitem")).toHaveText([new RegExp(`^${NOTE.body}`)]);
  expect(await axeViolations(page)).toEqual([]);

  refuses = false;
  await strip.getByRole("button", { name: copy.takeOff }).click();
  await expect(strip.getByRole("listitem")).toHaveCount(0);
  await expect(strip.getByRole("alert")).toHaveCount(0);
});
