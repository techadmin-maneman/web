// The API's side of a demo changed into a service of the client's own hair patch (src/routes/tech/jobs.service-instead.ts):
// the offer, and the change, which the job's card then says. Registered after ./fake-tech.ts, so it answers first.

import type { Page } from "@playwright/test";
import { assertInContract } from "../contract.ts";
import type { Fake } from "./fake-tech.ts";
import { JOB_ID, type TechReply } from "./fixtures.ts";

const PATH = `/api/tech/jobs/${JOB_ID}/service-instead`;
/** When the fake says the demo was changed; the screens never show it. */
const CHANGED_AT = "2026-09-21T07:30:00.000Z";

/** What is offered, and what the change is refused with; a test sets either as it goes. */
export interface Instead {
  answer: TechReply<"/api/tech/jobs/{id}/service-instead">;
  refused: "not_found" | "taken" | null;
}

/** The demo changed in place: a service to be paid by a link, its tasks to do again. */
function change(fake: Fake, price: number | null): void {
  fake.type = "service";
  fake.service = { tier: "own_patch", name: "Service, your own hair patch" };
  fake.ownPatch = { accepted_at: null, asked_at: null, asks: 0, price };
  fake.badge = "at_visit";
  fake.mayBeService = false;
  fake.progress = { ...fake.progress, steps_done: fake.progress.steps_done.filter((step) => step !== "checklist") };
}

export async function fakeServiceInstead(page: Page, fake: Fake, answer: Instead["answer"]): Promise<Instead> {
  const instead: Instead = { answer, refused: null };
  await page.route(`**${PATH}`, (route) => {
    if (!fake.online) return route.abort();
    const method = route.request().method();
    const reply = (status: number, json?: unknown) => {
      assertInContract("tech", method, PATH, status, json);
      return json === undefined ? route.fulfill({ status }) : route.fulfill({ status, json });
    };
    if (method === "GET") return reply(200, instead.answer);
    fake.writes.push({ path: PATH, eventId: null, startsAt: null, body: null });
    if (instead.refused !== null) {
      const error = { code: instead.refused, request_id: "test", fields: [] };
      return reply(instead.refused === "taken" ? 409 : 404, { error });
    }
    const offer = instead.answer.offer;
    change(fake, offer?.price ?? null);
    return reply(201, { changed_at: CHANGED_AT, minutes: offer?.minutes ?? 0, price: offer?.price ?? 0 });
  });
  return instead;
}
