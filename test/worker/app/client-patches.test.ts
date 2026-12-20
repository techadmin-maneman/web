// Another brand's hair patch in the client's own app (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): the
// one they wear now on Home (GET /api/me), and each one worn in their visits' history (GET /api/visits). NOW is Monday
// 21 September 2026, 12 noon in India. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { setCurrentPatch } from "../../../src/domain/clients/current-patch.ts";
import type { App } from "../../../src/http/context.ts";
import { monthsWorn, PATCH_RULE } from "../../../src/policy/current-patch.ts";
import { client, SANA, technician, visit } from "../booking/client-booking-fixtures.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

type Who = Awaited<ReturnType<typeof client>>;

let app: App;
let lead: Who;

const LACE = { brand: "Norvane", kind: "french_lace", fitted_month: "2026-07" } as const;
const read = async <T>(path: string, who: Who): Promise<T> =>
  (await request(app, path, { headers: { Cookie: who.cookie } })).json<T>();
const now = async (who = lead) => (await read<{ own_hair_patch: unknown }>("/api/me", who)).own_hair_patch;
const worn = async (who = lead) => (await read<{ their_patches: unknown[] }>("/api/visits", who)).their_patches;

async function recorded(patch: Parameters<typeof setCurrentPatch>[1]["patch"], minutes = 0): Promise<void> {
  const at = new Date(NOW.getTime() + minutes * 60_000);
  const audit = { surface: "ops", actor: { kind: "service", id: "ci.access" }, requestId: "req-1" } as const;
  const worn = monthsWorn(PATCH_RULE);
  await setCurrentPatch(env.DB, { personId: lead.id, patch, worn, callsStopped: false, audit, now: at });
}

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(SANA, "Sana Mirza", "SM");
  lead = await client(true);
});

describe("another brand's hair patch in the client's app", () => {
  it("is on Home with its months and its services, and in their history while worn", async () => {
    expect(await now()).toBeNull();
    expect(await worn()).toEqual([]);
    await recorded({ ...LACE, last_service_date: "2026-09-10" });
    expect(await now()).toEqual({
      ...{ ...LACE, ends_month: "2027-01" },
      ...{ last_service_on: "2026-09-10", next_service_on: "2026-10-10" },
    });
    expect(await worn()).toEqual([{ id: expect.any(String) as string, ...LACE, came_off: null }]);
  });

  it("is not on Home while nothing is known of it, nor once they wear none", async () => {
    const unknown = { brand: null, kind: "not_known", fitted_month: null } as const;
    await recorded(unknown);
    expect(await now()).toBeNull();
    await recorded({ ...unknown, brand: "Norvane" }, 1);
    expect(await now()).toMatchObject({ brand: "Norvane", ends_month: null, next_service_on: null });
    await recorded({ ...unknown, kind: "none" }, 2);
    expect(await now()).toBeNull();
    expect(await worn()).toEqual([]);
  });

  it("leaves Home once we fit them, and stays in their history to that day", async () => {
    await recorded(LACE);
    await visit(lead.id, "first_fit", "completed", "2026-09-20T06:30:00.000Z", SANA);
    expect(await now()).toBeNull();
    expect(await worn()).toEqual([expect.objectContaining({ ...LACE, came_off: "2026-09-20" })]);
  });

  it("is the client's own alone", async () => {
    await recorded(LACE);
    const other = await client(true);
    expect(await now(other)).toBeNull();
    expect(await worn(other)).toEqual([]);
  });
});
