// A visit of each kind worked with no signal from Start visit to the close (docs/decisions/0038-offline-writes.md): what
// the phone keeps of it is what the builds before queued for the same answers, to the letter, so a visit begun on one of
// them ends on this one; and each write lands once, in the order it was done.

import type { Page } from "@playwright/test";
import * as techCopy from "../../apps/tech/src/content.ts";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import { atTheDoor, heldOnPhone } from "./on-phone.ts";
import { KINDS, workTheVisit, type Kind } from "./visit-walk.ts";

/** What the phone holds to send, in order, each as its kind and its body's own text. */
const queued = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("mm-tech");
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
    const events = await new Promise<{ kind: string; body: unknown }[]>((resolve) => {
      const request = db.transaction("outbox", "readonly").objectStore("outbox").getAll() as IDBRequest<
        { kind: string; body: unknown }[]
      >;
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
    db.close();
    return events.map((event) => `${event.kind} ${JSON.stringify(event.body)}`);
  });

const QUEUED: Record<Kind, readonly string[]> = {
  "a service": [
    "start null",
    'before_photos {"phase":"before"}',
    'checklist {"done":["piece_removed","scalp_cleaned","piece_cleaned"]}',
    'consumables {"items":[{"code":"tape_strips","quantity":5},{"code":"solvent","quantity":10}]}',
    'after_photos {"phase":"after"}',
    'outcome {"outcome":"done"}',
  ],
  "a replacement": [
    "start null",
    'before_photos {"phase":"before"}',
    'piece {"piece_code":"MM-STD-5120-A","base":"Kit stock MM-STD-5120-A","stock_code":"hs_standard","old_piece":{"piece_code":"MM-STD-4417-B"}}',
    'checklist {"done":["piece_removed","scalp_cleaned","piece_cleaned"]}',
    'consumables {"items":[{"code":"tape_strips","quantity":5},{"code":"solvent","quantity":10}]}',
    'after_photos {"phase":"after"}',
    'outcome {"outcome":"done"}',
  ],
  "a first fit": [
    "start null",
    'before_photos {"phase":"before"}',
    'profile {"fit":{"norwood_stage":"IV","colour":"1B","density_percent":120,"product":"essential","attachment":"tape","base_width_in":8,"base_length_in":10,"grey_percent":20},"history":{"remedies":["minoxidil"],"transplant_year":null,"skin_and_allergies":"Dry at the crown"},"based_on":"d0000000-0000-4000-8000-000000000001"}',
    'piece {"piece_code":"MM-STD-5120-A","base":"Kit stock MM-STD-5120-A","stock_code":"hs_essential"}',
    'checklist {"done":["piece_removed","scalp_cleaned","piece_cleaned"]}',
    'consumables {"items":[{"code":"tape_strips","quantity":5},{"code":"solvent","quantity":10}]}',
    'after_photos {"phase":"after"}',
    'outcome {"outcome":"done"}',
  ],
  "a demo": [
    "start null",
    'before_photos {"phase":"before"}',
    'checklist {"done":["piece_removed","scalp_cleaned","piece_cleaned"]}',
    'profile {"fit":{"norwood_stage":"IV","colour":null,"density_percent":null,"product":null,"attachment":null,"base_width_in":8,"base_length_in":10,"grey_percent":0},"history":null,"based_on":null}',
    'outcome {"outcome":"done","going_ahead":true,"product":"natural"}',
  ],
  "a demo and fit": [
    "start null",
    'before_photos {"phase":"before"}',
    'profile {"fit":{"norwood_stage":"IV","colour":null,"density_percent":null,"product":null,"attachment":null,"base_width_in":8,"base_length_in":10,"grey_percent":0},"history":null,"based_on":null}',
    'piece {"piece_code":"MM-STD-5120-A","product":"natural","base":"Kit stock MM-STD-5120-A","stock_code":"hs_natural"}',
    'checklist {"done":["scalp_checked","measurements_taken","options_shown","template_checked","base_trimmed","adhesive_applied","piece_set","cut_and_styled","aftercare_explained"]}',
    'consumables {"items":[{"code":"tape_strips","quantity":5},{"code":"solvent","quantity":10}]}',
    'after_photos {"phase":"after"}',
    'outcome {"outcome":"done"}',
  ],
};

for (const kind of Object.keys(KINDS) as Kind[]) {
  test(`${kind} with no signal is kept as the builds before kept it, and lands once, in order`, async ({
    page,
    context,
  }) => {
    const fake = await fakeTech(page);
    Object.assign(fake, KINDS[kind]);
    await atTheDoor(page);
    await page.goto(`/jobs/${JOB_ID}`);
    await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
    await expect(page.getByRole("button", { name: techCopy.job.start })).toBeVisible();
    await expect.poll(async () => (await heldOnPhone(page)).outbox).toBe(0);
    const before = fake.writes.length;
    fake.online = false;
    await context.setOffline(true);

    await workTheVisit(page, kind);
    await expect.poll(() => queued(page)).toEqual(QUEUED[kind]);
    expect(fake.writes.length).toBe(before);

    fake.online = true;
    await context.setOffline(false);
    await expect.poll(async () => (await heldOnPhone(page)).outbox, { timeout: 30_000 }).toBe(0);
    const sent = fake.writes.slice(before);
    expect(sent.map((write) => JSON.stringify(write.body))).toEqual(
      QUEUED[kind].map((each) => each.slice(each.indexOf(" ") + 1)),
    );
    expect(new Set(sent.map((write) => write.eventId)).size).toBe(sent.length);
  });
}
