// The API's side of add-ons added on the day (src/routes/tech/jobs.add-ons.ts, docs/decisions/0431-add-ons.md): those the
// visit under way may take and those on it, adding one, taking one off, and texting its link again. Registered after
// ./fake-tech.ts, so it answers first.

import type { Page } from "@playwright/test";
import { assertInContract } from "../contract.ts";
import type { Fake } from "./fake-tech.ts";
import { JOB_ID, type TechReply } from "./fixtures.ts";

type Read = TechReply<"/api/tech/jobs/{id}/add-ons">;
export type Offered = Read["offered"][number];
export type Added = Read["added"][number];

const PATH = `/api/tech/jobs/${JOB_ID}/add-ons`;

export const DYE: Offered = {
  ...{ code: "dye", name: "Dye", minutes: 30, price: 80_000 },
  ...{ in_kit: 2, late: false, next_at: null },
};
export const SCALP: Offered = {
  code: "scalp_treatment",
  name: "Scalp treatment",
  minutes: 20,
  price: 50_000,
  in_kit: 3,
  late: false,
  next_at: null,
};

/** What the visit may take and has taken, and what a write is refused with; a test sets either as it goes. */
export interface AddOns {
  offered: Offered[];
  added: Added[];
  refused: "not_found" | null;
  /** What texting a link again came to. */
  resent: "resent" | "paid" | "closed" | "not_texted";
}

/** One added on the day, as the API answers it: waiting for the client's yes. */
export const addedOf = (offer: Offered): Added => ({
  code: offer.code,
  name: offer.name,
  minutes: offer.minutes,
  price: offer.price,
  from: "visit",
  agreed: false,
  link: null,
});

export async function fakeAddOns(page: Page, fake: Fake, offered: Offered[], added: Added[] = []): Promise<AddOns> {
  const state: AddOns = { offered, added, refused: null, resent: "resent" };
  await page.route(`**${PATH}**`, (route) => {
    if (!fake.online) return route.abort();
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    const reply = (status: number, json?: unknown) => {
      assertInContract("tech", method, path, status, json);
      return json === undefined ? route.fulfill({ status }) : route.fulfill({ status, json });
    };
    const refuse = () => reply(404, { error: { code: "not_found", request_id: "test", fields: [] } });
    if (method === "GET") return reply(200, { offered: state.offered, added: state.added });
    const body = request.postDataJSON() as unknown;
    fake.writes.push({ path: `${method} ${path}`, eventId: null, startsAt: null, body });
    if (state.refused !== null) {
      // Refused as no longer offered: the API's next read offers it no more.
      if (method === "POST" && path === PATH) {
        const code = (body as { code: string }).code;
        state.offered = state.offered.filter((one) => one.code !== code);
      }
      return refuse();
    }
    if (method === "POST" && path === PATH) {
      const offer = state.offered.find((one) => one.code === (body as { code: string }).code);
      if (offer === undefined) return refuse();
      state.offered = state.offered.filter((one) => one !== offer);
      state.added = [...state.added, addedOf(offer)];
      return reply(201, addedOf(offer));
    }
    if (path.endsWith("/payment-link/resend")) return reply(200, { outcome: state.resent });
    const code = path.split("/").pop();
    state.added = state.added.filter((one) => one.code !== code);
    return reply(204);
  });
  return state;
}
