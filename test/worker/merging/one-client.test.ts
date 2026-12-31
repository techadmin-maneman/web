// What a client has one of, as two records of theirs become one (docs/decisions/0397-merging-two-clients.md): the
// address their visits go to, the patch they wear, the try-on they keep, their referral card and their hair profile.
// Every name, number and address is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { latestFits, latestProfile, recordFromClient, versionsOf } from "../../../src/domain/clients/hair-profiles.ts";
import { recordsToMerge } from "../../../src/domain/merging/merge.ts";
import { letMergedFilesGo } from "../../../src/domain/merging/merged-files.ts";
import { liveCard } from "../../../src/domain/referrals/referral-cards.ts";
import { SKIN_AND_ALLERGIES_MAX } from "../../../src/policy/hair-profile.ts";
import { aConsent, aHairProfile, aHold, anAddress, aTechnician, aVisit } from "../fixtures/index.ts";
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

  it("is the one a visit is booked at, over the one a time is held for and not yet paid", async () => {
    await aTechnician({ id: "t1", city: "Gurgaon" });
    const held = { person_id: KEPT, technician_id: "t1", pincode: "122018" };
    const { id: hold = "" } = await aHold(held);
    await aVisit({ person_id: MERGED, technician_id: "t1", service_pincode: "122002" });
    expect(await foretold()).toBe("Tower C");

    // Paid for, it is as good as booked.
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = ?2 WHERE id = ?1").bind(hold, AT).run();
    expect(await foretold()).toBe("House 12");
    await env.DB.prepare("UPDATE slot_holds SET confirmed_at = NULL WHERE id = ?1").bind(hold).run();
    await merge();
    expect(await current()).toEqual([{ person_id: KEPT, line1: "Tower C" }]);
  });

  // Ops booked it by the pincode, say, and the record has no address yet.
  it("is never given to a visit in another city, whichever is kept", async () => {
    await env.DB.prepare("DELETE FROM addresses WHERE person_id = ?1").bind(MERGED).run();
    await aVisit({ id: "theirs", person_id: MERGED, service_pincode: "110019" });
    expect(await merge()).toBe("address_required");
    expect(await merge(MERGED, KEPT)).toBe("address_required");
    expect(await rows("SELECT id FROM people WHERE merged_into IS NOT NULL")).toEqual([]);
    expect(await rows("SELECT action FROM audit_log")).toEqual([]);

    await env.DB.prepare("UPDATE appointments SET service_pincode = '122002' WHERE id = 'theirs'").run();
    expect(await merge()).toBe("merged");
    expect(await current()).toEqual([{ person_id: KEPT, line1: "House 12" }]);
  });

  it("is in the city it was saved with, where its pincode is on no list of ours", async () => {
    await env.DB.prepare("UPDATE addresses SET pincode = '122999' WHERE person_id = ?1").bind(KEPT).run();
    await env.DB.prepare("DELETE FROM addresses WHERE person_id = ?1").bind(MERGED).run();
    await aVisit({ person_id: MERGED, service_pincode: "122002" });
    expect(await merge()).toBe("merged");
    expect(await current()).toEqual([{ person_id: KEPT, line1: "House 12" }]);
  });

  it("is not held against a visit that keeps the address it has", async () => {
    await aVisit({ person_id: MERGED, service_pincode: "110019" });
    expect(await merge()).toBe("merged");
    expect(await current()).toEqual([{ person_id: KEPT, line1: "Tower C" }]);
  });
});

describe("the patch they wear that we did not supply", () => {
  const worn = (id: string, person: string, kind: string, at: string, stopped: string | null = null) =>
    writeRow(
      "current_patches",
      {
        id,
        person_id: person,
        kind,
        fitted_month: "2026-04",
        ends_month: "2026-10",
        calls_stopped_at: stopped,
        recorded_at: at,
      },
      {},
    );
  const standing = () =>
    rows("SELECT id, person_id, calls_stopped_at AS stopped FROM current_patches WHERE replaced_at IS NULL");

  it("is the one recorded last, on either record, the other kept as one they wore before", async () => {
    await worn("later", MERGED, "silk", "2026-09-02T05:00:00.000Z");
    await worn("earlier", KEPT, "mono", "2026-09-01T05:00:00.000Z");
    await merge();
    expect(await standing()).toEqual([{ id: "later", person_id: KEPT, stopped: null }]);
    expect(await rows("SELECT id, person_id, replaced_at FROM current_patches WHERE replaced_at IS NOT NULL")).toEqual([
      { id: "earlier", person_id: KEPT, replaced_at: "2026-09-02T05:00:00.000Z" },
    ]);
  });

  it("is not called about where they asked so on the record whose patch does not stand", async () => {
    await worn("later", KEPT, "silk", "2026-09-02T05:00:00.000Z");
    await worn("earlier", MERGED, "mono", "2026-09-01T05:00:00.000Z", "2026-09-01T06:00:00.000Z");
    await merge();
    expect(await standing()).toEqual([{ id: "later", person_id: KEPT, stopped: "2026-09-01T06:00:00.000Z" }]);
  });

  it("is the one there is, where the other record has none", async () => {
    await worn("only", MERGED, "silk", "2026-09-02T05:00:00.000Z");
    await merge();
    expect(await standing()).toEqual([{ id: "only", person_id: KEPT, stopped: null }]);
  });
});

describe("the patch they wear", () => {
  const aPiece = (row: RowOf<"pieces">) =>
    writeRow("pieces", { id: row.piece_code ?? "", fsm_id: row.piece_code ?? "", synced_at: AT }, row);

  it("is the last fitted: the one before came off the day that went on", async () => {
    await aPiece({ piece_code: "MM-1", person_id: KEPT, fitted_at: "2026-05-01" });
    // Written again since, as its warranty is.
    await aPiece({
      piece_code: "MM-2",
      person_id: MERGED,
      fitted_at: "2026-08-20",
      synced_at: "2026-09-15T07:00:00.000Z",
    });
    await aPiece({ piece_code: "MM-3", person_id: MERGED, fitted_at: "2026-02-01", failed_at: AT });
    await merge();
    expect(await rows("SELECT piece_code, person_id, replaced_at FROM pieces ORDER BY piece_code")).toEqual([
      { piece_code: "MM-1", person_id: KEPT, replaced_at: "2026-08-20T06:30:00.000Z" },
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
  const files = async () => (await env.REFERRAL_CARDS.list()).objects.map((object) => object.key);
  const letGo = (cards = env.REFERRAL_CARDS) =>
    letMergedFilesGo({ ...env, REFERRAL_CARDS: cards }, { kept: KEPT, merged: MERGED }, NOW);

  /** Each record with a card of its own, and their yes to one. */
  beforeEach(async () => {
    for (const [code, person] of [
      ["AM1111", KEPT],
      ["AM2222", MERGED],
    ] as const) {
      await aConsent(person, { purpose: "photos_referral_cards", created_at: "2026-09-01T06:00:00.000Z" });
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
  });

  it("is the kept record's: the other's is taken down and its file deleted", async () => {
    await merge();
    // Until its file is deleted, as where the bucket is down.
    expect(await liveCard(env.DB, env.REFERRAL_CARDS, "AM2222")).toBeNull();
    await letGo();
    expect(await files()).toEqual(["cards/AM1111/v1.jpg"]);
    const left = [
      { code: "AM1111", card_state: "personal", card_version: 1, card_key: "cards/AM1111/v1.jpg" },
      { code: "AM2222", card_state: "house", card_version: 2, card_key: null },
    ];
    const cards = () => rows("SELECT code, card_state, card_version, card_key FROM referral_codes ORDER BY code");
    expect(await cards()).toEqual(left);
    // Run again each hour, it changes nothing more.
    await letGo();
    expect(await cards()).toEqual(left);
  });

  it("is deleted on the next pass where the bucket was down on the first", async () => {
    await merge();
    const down = new Proxy(env.REFERRAL_CARDS, {
      get: () => () => Promise.reject(new Error("the bucket is down")),
    });
    await expect(letGo(down)).rejects.toThrow();
    expect(await files()).toEqual(["cards/AM1111/v1.jpg", "cards/AM2222/v1.jpg"]);
    await letGo();
    expect(await files()).toEqual(["cards/AM1111/v1.jpg"]);
  });

  it("is none where their last word, on either record, was no", async () => {
    await aConsent(MERGED, { purpose: "photos_referral_cards", granted: 0, created_at: "2026-09-10T06:00:00.000Z" });
    await merge();
    await letGo();
    expect(await files()).toEqual([]);
    expect(await liveCard(env.DB, env.REFERRAL_CARDS, "AM1111")).toBeNull();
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

  it("keeps what was measured over the client's own word, dated the day they answered", async () => {
    await aHairProfile(MERGED, { created_at: MEASURED, norwood_stage: "III" });
    await recordFromClient(env.DB, KEPT, ANSWERS, NOW);
    await merge(KEPT, MERGED, new Date("2026-11-30T06:00:00.000Z"));
    const profile = await latestProfile(env.DB, KEPT);
    expect(profile?.fit).toMatchObject({ base_width_in: 8, norwood_stage: "III" });
    expect(profile?.recorded_at.slice(0, 10)).toBe(NOW.toISOString().slice(0, 10));
    expect(profile?.measured_at).toBe(MEASURED);
  });

  it.each([
    [["none"], null, ["minoxidil"], null],
    [["minoxidil", "finasteride"], null, ["minoxidil", "finasteride"], null],
    [["transplant"], 2019, ["minoxidil", "transplant"], 2019],
  ])("says every remedy either record does: %s", async (remedies, year, said, saidYear) => {
    await aHairProfile(MERGED, { created_at: MEASURED, remedies: JSON.stringify(remedies), transplant_year: year });
    await recordFromClient(env.DB, KEPT, ANSWERS, NOW);
    await merge();
    const history = (await latestProfile(env.DB, KEPT))?.history;
    expect(history).toMatchObject({ remedies: said, transplant_year: saidYear });
  });

  // Neither was said with the other in view, so an allergy told to one is never lost to the other.
  it.each([
    ["None", "Latex", "Latex"],
    ["Latex", "none.", "Latex"],
    ["No", "None", "None"],
    ["latex", "Latex", "Latex"],
    ["Eczema on the crown", "Latex", "Latex; Eczema on the crown"],
    ["No latex allergy", "Latex", "Latex; No latex allergy"],
    ["E".repeat(150), "Latex ".repeat(20).trim(), `${"Latex ".repeat(20).trim()}; ${"E".repeat(78)}…`],
  ])("says what both records do of skin and allergies: %s, then %s", async (measured, theirs, said) => {
    await aHairProfile(MERGED, { created_at: MEASURED, remedies: '["none"]', skin_and_allergies: measured });
    await recordFromClient(env.DB, KEPT, { ...ANSWERS, skinAndAllergies: theirs }, NOW);
    await merge();
    const { skin_and_allergies: kept = null } = (await latestProfile(env.DB, KEPT))?.history ?? {};
    expect(kept).toBe(said);
    expect(kept?.length).toBeLessThanOrEqual(SKIN_AND_ALLERGIES_MAX);
  });

  it("says so of two measured as well, the rest the later's, recorded by whoever merged them", async () => {
    await aHairProfile(KEPT, { created_at: MEASURED, colour: "2", skin_and_allergies: "Latex" });
    await aHairProfile(MERGED, { colour: "1B", skin_and_allergies: "None" });
    await merge();
    const [latest] = await versionsOf(env.DB, KEPT);
    expect(latest?.fit.colour).toBe("1B");
    expect(latest?.history?.skin_and_allergies).toBe("Latex");
    expect(latest?.recorded_by).toEqual({ kind: "ops", staff: "asha@maneman.test" });
    expect(latest?.measured_at).toBe(latest?.recorded_at);
    expect(latest?.recorded_at.slice(0, 10)).toBe(AT.slice(0, 10));
  });

  it("is the later of two measured, whole, and none is written where one record alone has any", async () => {
    await aHairProfile(KEPT, { created_at: MEASURED, norwood_stage: "III" });
    await aHairProfile(MERGED, { colour: "2" });
    await merge();
    expect((await latestProfile(env.DB, KEPT))?.fit).toMatchObject({ colour: "2", norwood_stage: null });
    expect(await versionsOf(env.DB, KEPT)).toHaveLength(2);
  });

  it("is matched to a patch by what it shows, where both were measured and the client answered since", async () => {
    await aHairProfile(KEPT, { created_at: MEASURED });
    await aHairProfile(MERGED, { created_at: "2026-09-01T06:00:00.000Z", density_percent: null });
    await recordFromClient(env.DB, MERGED, ANSWERS, NOW);
    await merge();
    const fit = (await latestProfile(env.DB, KEPT))?.fit;
    const matched = (await latestFits(env.DB, [KEPT])).get(KEPT);
    expect(fit).toMatchObject({ norwood_stage: "V", density_percent: null });
    expect(fit).toMatchObject({ density_percent: matched?.density_percent, colour: matched?.colour });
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
