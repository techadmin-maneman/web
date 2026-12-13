// What a client has one of, as two records of theirs become one (docs/decisions/0397-merging-two-clients.md): the
// address their visits go to, the patch they wear, the try-on they keep, their referral card and their hair profile.
// Every name, number and address is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { latestProfile, recordFromClient, versionsOf } from "../../../src/domain/clients/hair-profiles.ts";
import { recordsToMerge } from "../../../src/domain/merging/merge.ts";
import { letMergedFilesGo } from "../../../src/domain/merging/merged-files.ts";
import { liveCard } from "../../../src/domain/referrals/referral-cards.ts";
import { aHairProfile, aHold, anAddress, aTechnician, aVisit } from "../fixtures/index.ts";
import { AT, writeRow, type RowOf } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { insertJob } from "../tryon-fixtures.ts";
import { KEPT, merge, MERGED, rows, twoRecords } from "./merged.ts";

const TUESDAY = "2026-09-22";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await twoRecords();
  for (const [pincode, city] of [
    ["122018", "Gurgaon"],
    ["122002", "Gurgaon"],
    ["110019", "Delhi"],
  ] as const)
    await writeRow("serviceable_pincodes", { pincode, area: city, city, served: 1 }, {});
});

describe("the address their visits go to", () => {
  const KEPTS = { line1: "House 12", pincode: "122018" };
  const OTHERS = { line1: "Tower C", pincode: "122002" };
  const current = () => rows("SELECT person_id, line1 FROM addresses WHERE replaced_at IS NULL");
  /** What the preview says the address will be, with the first record kept. */
  const foretold = async () => (await recordsToMerge(env.DB, [KEPT, MERGED], NOW))?.[0]?.after.address?.line1;

  beforeEach(async () => {
    await anAddress(KEPT, KEPTS);
    await anAddress(MERGED, OTHERS);
  });

  it("is the kept record's, the other kept as one they moved from", async () => {
    expect(await foretold()).toBe("House 12");
    expect(await merge()).toBe("merged");
    expect(await current()).toEqual([{ person_id: KEPT, line1: "House 12" }]);
    expect(await rows("SELECT person_id, line1 FROM addresses WHERE replaced_at IS NOT NULL")).toEqual([
      { person_id: KEPT, line1: "Tower C" },
    ]);
  });

  it("is the other's where only the other has a visit to come, which the board then has once", async () => {
    await aTechnician({ id: "t1", city: "Gurgaon" });
    await aVisit({ id: "v1", person_id: MERGED, technician_id: "t1", service_pincode: "122002" });
    expect(await foretold()).toBe("Tower C");
    await merge();
    expect(await current()).toEqual([{ person_id: KEPT, line1: "Tower C" }]);
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const board = await (
      await request(ops, `/api/dispatch?from=${TUESDAY}`)
    ).json<{ technicians: { days: { blocks: { appointment_id: string }[] }[] }[] }>();
    const blocks = board.technicians.flatMap((row) => row.days.flatMap((day) => day.blocks));
    expect(blocks.map((block) => block.appointment_id)).toEqual(["v1"]);
  });

  it("is the other's where it has only a time held", async () => {
    await aTechnician({ id: "t1", city: "Gurgaon" });
    await aHold({ person_id: MERGED, technician_id: "t1", pincode: "122002" });
    expect(await foretold()).toBe("Tower C");
    await merge();
    expect(await current()).toEqual([{ person_id: KEPT, line1: "Tower C" }]);
  });

  it("is the kept record's where the other's visit is done, or a hold of its has run out", async () => {
    await aTechnician({ id: "t1", city: "Gurgaon" });
    await aVisit({ person_id: MERGED, status: "completed" });
    await aHold({ person_id: MERGED, technician_id: "t1", expires_at: "2026-09-20T00:00:00.000Z" });
    expect(await foretold()).toBe("House 12");
    await merge();
    expect(await current()).toEqual([{ person_id: KEPT, line1: "House 12" }]);
  });

  it("is the one there is, where either has none", async () => {
    await env.DB.prepare("DELETE FROM addresses WHERE person_id = ?1").bind(KEPT).run();
    expect(await foretold()).toBe("Tower C");
    await merge();
    expect(await current()).toEqual([{ person_id: KEPT, line1: "Tower C" }]);
  });

  it("stands where both have a visit to come in one city, and refuses two cities", async () => {
    await aVisit({ person_id: KEPT });
    await aVisit({ id: "theirs", person_id: MERGED, service_pincode: "110019" });
    expect(await merge()).toBe("visit_booked");
    expect(await merge(MERGED, KEPT)).toBe("visit_booked");
    expect(await rows("SELECT id FROM people WHERE merged_into IS NOT NULL")).toEqual([]);
    expect(await rows("SELECT action FROM audit_log")).toEqual([]);

    await env.DB.prepare("UPDATE appointments SET service_pincode = '122002' WHERE id = 'theirs'").run();
    expect(await merge()).toBe("merged");
    expect(await current()).toEqual([{ person_id: KEPT, line1: "House 12" }]);
  });
});

describe("the patch they wear", () => {
  const aPiece = (row: RowOf<"pieces">) =>
    writeRow("pieces", { id: row.piece_code ?? "", fsm_id: row.piece_code ?? "", synced_at: AT }, row);

  it("is the last fitted: the one before came off as that was recorded", async () => {
    const fitted = "2026-08-20T07:00:00.000Z";
    await aPiece({ piece_code: "MM-1", person_id: KEPT, fitted_at: "2026-05-01" });
    await aPiece({ piece_code: "MM-2", person_id: MERGED, fitted_at: "2026-08-20", synced_at: fitted });
    await aPiece({ piece_code: "MM-3", person_id: MERGED, fitted_at: "2026-02-01", failed_at: AT });
    await merge();
    expect(await rows("SELECT piece_code, person_id, replaced_at FROM pieces ORDER BY piece_code")).toEqual([
      { piece_code: "MM-1", person_id: KEPT, replaced_at: fitted },
      { piece_code: "MM-2", person_id: KEPT, replaced_at: null },
      { piece_code: "MM-3", person_id: KEPT, replaced_at: null },
    ]);
  });
});

describe("the try-on they keep", () => {
  const files = async () => (await env.CLIENT_PHOTOS.list()).objects.map((object) => object.key).sort();

  /** A try-on kept for good: its small copy and its look in the client-photos bucket. */
  async function kept(id: string, personId: string): Promise<void> {
    const [copy, look] = [`tryons/${id}/before.jpg`, `tryons/${id}/look.png`];
    for (const key of [copy, look]) await env.CLIENT_PHOTOS.put(key, "image");
    await insertJob({ id, person_id: personId, state: "expired", kept_at: AT, copy_key: copy, kept_look_key: look });
  }
  const letGo = () => letMergedFilesGo(env, { kept: KEPT, merged: MERGED }, NOW);

  it("is the kept record's own, the other's files deleted", async () => {
    await kept("ours", KEPT);
    await kept("theirs", MERGED);
    await merge();
    await letGo();
    expect(await files()).toEqual(["tryons/ours/before.jpg", "tryons/ours/look.png"]);
    expect(await rows("SELECT id, kept_at, copy_key, kept_look_key FROM tryon_jobs WHERE id = 'theirs'")).toEqual([
      { id: "theirs", kept_at: null, copy_key: null, kept_look_key: null },
    ]);
  });

  it("loses its look where the other record's first fit was photographed long ago, and keeps its photograph", async () => {
    await kept("theirs", MERGED);
    const { id: fit = "" } = await aVisit({ person_id: KEPT, type: "first_fit", status: "completed" });
    const long = "2026-03-01T06:00:00.000Z";
    await writeRow("photo_sets", { id: "set", appointment_id: fit, phase: "after", created_at: long }, {});
    await writeRow(
      "photos",
      {
        id: "photo",
        photo_set_id: "set",
        angle: "front",
        r2_key: "visits/fit/after-front.jpg",
        content_type: "image/jpeg",
        bytes: 1000,
        taken_at: long,
        created_at: long,
      },
      {},
    );
    await merge();
    await letGo();
    expect(await files()).toEqual(["tryons/theirs/before.jpg"]);
    expect(await rows("SELECT person_id, kept_at, kept_look_key FROM tryon_jobs")).toEqual([
      { person_id: KEPT, kept_at: AT, kept_look_key: null },
    ]);
  });

  it("is left whole where they are not yet fitted", async () => {
    await kept("theirs", MERGED);
    await merge();
    await letGo();
    expect(await files()).toEqual(["tryons/theirs/before.jpg", "tryons/theirs/look.png"]);
  });
});

describe("their referral card", () => {
  it("is the kept record's: the other's is taken down and its file deleted", async () => {
    for (const [code, person] of [
      ["AM1111", KEPT],
      ["AM2222", MERGED],
    ] as const) {
      await env.REFERRAL_CARDS.put(`cards/${code}/v1.jpg`, "jpeg");
      await writeRow(
        "referral_codes",
        {
          code,
          person_id: person,
          card_state: "personal",
          card_version: 1,
          card_key: `cards/${code}/v1.jpg`,
          created_at: AT,
          updated_at: AT,
        },
        {},
      );
    }
    await merge();
    // Until its file is deleted, as where the bucket is down.
    expect(await liveCard(env.DB, env.REFERRAL_CARDS, "AM2222")).toBeNull();
    await letMergedFilesGo(env, { kept: KEPT, merged: MERGED }, NOW);
    expect((await env.REFERRAL_CARDS.list()).objects.map((object) => object.key)).toEqual(["cards/AM1111/v1.jpg"]);
    expect(await rows("SELECT code, card_state, card_key FROM referral_codes ORDER BY code")).toEqual([
      { code: "AM1111", card_state: "personal", card_key: "cards/AM1111/v1.jpg" },
      { code: "AM2222", card_state: "house", card_key: null },
    ]);
  });
});

describe("their hair profile", () => {
  const MEASURED = "2026-08-10T06:00:00.000Z";
  const ANSWERS = { stage: "V", remedies: ["minoxidil"], skinAndAllergies: "Latex" } as const;

  it("is what was measured, the client's later answers on the other record filling what it left out", async () => {
    await aHairProfile(KEPT, { created_at: MEASURED, remedies: "[]" });
    await recordFromClient(env.DB, MERGED, ANSWERS, NOW);
    await merge();
    const profile = await latestProfile(env.DB, KEPT);
    expect(profile?.fit).toMatchObject({ base_width_in: 8, colour: "1B", product: "essential", norwood_stage: "V" });
    expect(profile?.history).toEqual({
      remedies: ["minoxidil"],
      transplant_year: null,
      skin_and_allergies: "Latex",
    });
    expect(profile?.measured_at).toBe(MEASURED);
    expect((await versionsOf(env.DB, KEPT)).map((version) => version.recorded_by.kind)).toEqual([
      "client",
      "client",
      "ops",
    ]);
  });

  it("keeps what was measured over the client's own word", async () => {
    const history = { remedies: '["finasteride"]', skin_and_allergies: "None" };
    await aHairProfile(MERGED, { created_at: MEASURED, norwood_stage: "III", ...history });
    await recordFromClient(env.DB, KEPT, ANSWERS, NOW);
    await merge();
    const profile = await latestProfile(env.DB, KEPT);
    expect(profile?.fit).toMatchObject({ base_width_in: 8, norwood_stage: "III" });
    expect(profile?.history).toMatchObject({ remedies: ["finasteride"], skin_and_allergies: "None" });
  });

  it("is the later of two measured, whole, and none is written where one record alone has any", async () => {
    await aHairProfile(KEPT, { created_at: MEASURED, norwood_stage: "III" });
    await aHairProfile(MERGED, { colour: "2" });
    await merge();
    expect((await latestProfile(env.DB, KEPT))?.fit).toMatchObject({ colour: "2", norwood_stage: null });
    expect(await versionsOf(env.DB, KEPT)).toHaveLength(2);
  });

  it("gains no version where the latest says it all", async () => {
    await recordFromClient(env.DB, KEPT, { stage: null, remedies: ["none"], skinAndAllergies: null }, NOW);
    await aHairProfile(MERGED, { created_at: "2026-09-21T07:30:00.000Z", norwood_stage: "III", remedies: '["none"]' });
    await merge();
    expect(await versionsOf(env.DB, KEPT)).toHaveLength(2);
  });

  it("takes answers sent as the records were merged", async () => {
    await merge();
    await recordFromClient(env.DB, MERGED, ANSWERS, NOW);
    expect((await latestProfile(env.DB, KEPT))?.fit.norwood_stage).toBe("V");
    expect(await rows("SELECT DISTINCT person_id FROM hair_profiles")).toEqual([{ person_id: KEPT }]);
  });
});
