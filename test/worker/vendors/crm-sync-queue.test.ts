import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { eraseInCrm, handleCrmSyncBatch, syncLead } from "../../../src/queues/crm-sync.ts";
import { oweContactUpdate, owedUpdate } from "../../../src/domain/clients/contact-updates.ts";
import type { CrmLead, CrmProvider } from "../../../src/providers/crm/index.ts";
import { NOW, captureLogs, fakeDependencies, markDatabase, phaseOneLead, stubCrmThatFails } from "../basics.ts";
import { eraseByMobile } from "../erasing.ts";
import { fakeBatch } from "../batches.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { aPerson } from "../fixtures/index.ts";
import type { RowOf } from "../fixtures/rows.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { CRM_SEARCH_SETTLES_MS, MAX_SYNC_ATTEMPTS, QUICK_RETRY_DELAY_SECONDS } from "../../../src/config/pipeline.ts";
import { log, recordingCrm, leadRow, openAlertKeys } from "./crm-sync-fixtures.ts";

let logs: ReturnType<typeof captureLogs>;

beforeEach(async () => {
  await markDatabase();
  logs = captureLogs();
});

describe("crm-sync: the queue batch", () => {
  const batchOf = (bodies: unknown[]) => fakeBatch("mm-crm-sync-local", bodies);

  it("acknowledges a synced lead and sends a first failure back for a delayed retry", async () => {
    const ok = await phaseOneLead();
    const failing = await phaseOneLead("+919810000002", "Delhi");
    let call = 0;
    const crm: CrmProvider = {
      syncLead: () =>
        ++call === 1 ? Promise.resolve({ crmLeadId: "z", created: true }) : Promise.reject(new Error("down")),
      erasePerson: () => Promise.resolve({ found: false }),
      eraseContact: () => Promise.resolve({ found: false }),
      updateContact: () => Promise.resolve({ crmLeadId: null }),
    };
    const batch = batchOf([
      { lead_id: ok, request_id: "r1" },
      { lead_id: failing, request_id: "r2" },
    ]);

    await handleCrmSyncBatch(batch, env.DB, fakeDependencies({ crm }), log);

    expect(batch.messages[0]?.ack).toHaveBeenCalledOnce();
    expect(batch.messages[0]?.retry).not.toHaveBeenCalled();
    expect(batch.messages[1]?.retry).toHaveBeenCalledWith({ delaySeconds: QUICK_RETRY_DELAY_SECONDS });
    expect(batch.messages[1]?.ack).not.toHaveBeenCalled();
    expect((await leadRow(ok))?.sync_state).toBe("synced");
    expect((await leadRow(failing))?.sync_state).toBe("failed");
  });

  it("acknowledges a failure after the first, leaving it to the sweeper", async () => {
    const leadId = await phaseOneLead();
    await env.DB.prepare("UPDATE leads SET sync_attempts = 1 WHERE id = ?").bind(leadId).run();
    const batch = batchOf([{ lead_id: leadId, request_id: "sweeper" }]);

    await handleCrmSyncBatch(batch, env.DB, fakeDependencies({ crm: stubCrmThatFails("down") }), log);

    expect(batch.messages[0]?.ack).toHaveBeenCalledOnce();
    expect(batch.messages[0]?.retry).not.toHaveBeenCalled();
  });

  it("acknowledges an erasure once the CRM record is blanked", async () => {
    await phaseOneLead();
    const summary = await eraseByMobile("+919810000001", NOW);
    const personId = summary?.personId ?? "";
    const crm = recordingCrm();
    const batch = batchOf([{ erase_person_id: personId, request_id: "r1" }]);

    await handleCrmSyncBatch(batch, env.DB, fakeDependencies({ crm }), log);

    expect(crm.erasures).toEqual([{ personId, knownId: null }]);
    expect(batch.messages[0]?.ack).toHaveBeenCalledOnce();
  });

  // A D1 read outside any catch rejected the whole batch, and every message came back at once.
  it("tries again a message D1 failed, and still syncs the rest of the batch", async () => {
    const ok = await phaseOneLead();
    let failed = false;
    const flaky = new Proxy(env.DB, {
      get(target, key) {
        if (key === "prepare" && !failed) {
          failed = true;
          return () => {
            throw new Error("D1_ERROR: Network connection lost.");
          };
        }
        const value: unknown = Reflect.get(target, key);
        return typeof value === "function" ? (value.bind(target) as unknown) : value;
      },
    });
    const batch = batchOf([
      { lead_id: "00000000-0000-4000-8000-000000000000", request_id: "r1" },
      { lead_id: ok, request_id: "r2" },
    ]);

    await handleCrmSyncBatch(batch, flaky, fakeDependencies(), log);

    expect(batch.messages[0]?.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    expect(batch.messages[1]?.ack).toHaveBeenCalledOnce();
    expect((await leadRow(ok))?.sync_state).toBe("synced");
  });

  it("drops a malformed message instead of retrying it forever", async () => {
    const batch = batchOf([{ lead: "nope" }]);
    await handleCrmSyncBatch(batch, env.DB, fakeDependencies(), log);
    expect(batch.messages[0]?.ack).toHaveBeenCalledOnce();
  });
});

describe("crm-sync: erasing a person", () => {
  /** A person whose lead reached the CRM as zoho-1, then erased. */
  async function erasedPerson(): Promise<string> {
    const leadId = await phaseOneLead();
    await syncLead(env.DB, fakeDependencies({ crm: recordingCrm() }), log, leadId);
    return (await eraseByMobile("+919810000001", NOW))?.personId ?? "";
  }

  function erasure(personId: string) {
    return env.DB.prepare("SELECT crm_erased_at, crm_erasure_attempts, crm_erasure_error FROM people WHERE id = ?")
      .bind(personId)
      .first();
  }

  it("blanks the CRM record it knows, once, however often the message comes", async () => {
    const personId = await erasedPerson();
    const crm = recordingCrm();
    const deps = fakeDependencies({ crm });

    expect(await eraseInCrm(env.DB, deps, log, personId)).toEqual({ retrySoon: false });
    await eraseInCrm(env.DB, deps, log, personId); // a duplicate message

    expect(crm.erasures).toEqual([{ personId, knownId: "zoho-1" }]);
    expect(await erasure(personId)).toEqual({
      crm_erased_at: NOW.toISOString(),
      crm_erasure_attempts: 1,
      crm_erasure_error: null,
    });
  });

  it("keeps a scrubbed error, retries the first failure soon, and alerts at the last attempt", async () => {
    const personId = await erasedPerson();
    const deps = fakeDependencies({ crm: stubCrmThatFails("Zoho 500 INTERNAL_ERROR: rejected +91 98100 00001") });

    expect(await eraseInCrm(env.DB, deps, log, personId)).toEqual({ retrySoon: true });
    expect(await erasure(personId)).toEqual({
      crm_erased_at: null,
      crm_erasure_attempts: 1,
      crm_erasure_error: "Zoho 500 INTERNAL_ERROR: rejected [redacted]",
    });
    expect(await eraseInCrm(env.DB, deps, log, personId)).toEqual({ retrySoon: false });
    expect(deps.alerts).toEqual([]);

    await env.DB.prepare("UPDATE people SET crm_erasure_attempts = ? WHERE id = ?")
      .bind(MAX_SYNC_ATTEMPTS - 1, personId)
      .run();
    await eraseInCrm(env.DB, deps, log, personId);
    expect(deps.alerts).toEqual([
      expect.stringContaining(`Send person ${personId}'s erasure again from Tasks`) as string,
    ]);
    expect(await openAlertKeys()).toEqual([`crm_erasure:${personId}`]);

    await eraseInCrm(env.DB, fakeDependencies(), log, personId);
    expect(await openAlertKeys()).toEqual([]);
  });

  it("calls a merged record's lead that, and no one's erasure", async () => {
    const { id: kept = "" } = await aPerson({ zoho_lead_id: "zoho-7" });
    const { id: merged = "" } = await aPerson({ zoho_lead_id: "zoho-8" });
    const by = { actor: { kind: "staff" as const, id: "asha@maneman.test" }, requestId: "r", now: NOW };
    await mergeClients(env.DB, { kept, merged, ...by });
    await env.DB.prepare("UPDATE people SET crm_erasure_attempts = ?1 WHERE id = ?2")
      .bind(MAX_SYNC_ATTEMPTS - 1, merged)
      .run();
    const deps = fakeDependencies({ crm: stubCrmThatFails("Zoho 503") });
    await eraseInCrm(env.DB, deps, log, merged);
    expect(deps.alerts).toEqual([expect.stringContaining(`Send merged record ${merged}'s second CRM lead`) as string]);
  });

  it("does nothing for a person who was never erased", async () => {
    await phaseOneLead();
    const person = await env.DB.prepare("SELECT id FROM people").first<{ id: string }>();
    const crm = recordingCrm();

    expect(await eraseInCrm(env.DB, fakeDependencies({ crm }), log, person?.id ?? "")).toEqual({ retrySoon: false });

    expect(crm.erasures).toEqual([]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "crm_erasure_unknown_person" }));
  });

  it("never sends an erased person's lead to the CRM, and gives it up at once", async () => {
    const leadId = await phaseOneLead();
    await eraseByMobile("+919810000001", NOW);
    const crm = recordingCrm();

    expect(await syncLead(env.DB, fakeDependencies({ crm }), log, leadId)).toEqual({ retrySoon: false });

    expect(crm.calls).toEqual([]);
    expect(await leadRow(leadId)).toMatchObject({
      sync_state: "failed",
      sync_attempts: MAX_SYNC_ATTEMPTS,
      last_sync_error: "person erased",
    });
  });

  /** A CRM that syncs the lead, but the person is erased while it does. */
  function crmErasingDuringSync(erase: CrmProvider["erasePerson"]) {
    const crm = recordingCrm();
    return {
      ...crm,
      syncLead: async (lead: CrmLead, knownId: string | null) => {
        await eraseByMobile("+919810000001", NOW);
        return crm.syncLead(lead, knownId);
      },
      erasePerson: erase,
    };
  }

  it("blanks the record again when the person is erased while their lead is on its way", async () => {
    const leadId = await phaseOneLead();
    const erasures: (string | null)[] = [];
    const crm = crmErasingDuringSync((_personId, knownId) => {
      erasures.push(knownId);
      return Promise.resolve({ found: true });
    });
    const deps = fakeDependencies({ crm });

    expect(await syncLead(env.DB, deps, log, leadId)).toEqual({ retrySoon: false });

    expect(erasures).toEqual(["zoho-1"]);
    expect((await leadRow(leadId))?.sync_state).toBe("synced");
    expect(deps.leadNotices).toEqual([]);
  });

  /** A CRM that syncs the lead, but its person's record is merged into `kept` while it does. */
  async function syncedWhileMerged(kept: RowOf<"people">) {
    const leadId = await phaseOneLead();
    const merged = (await env.DB.prepare("SELECT id FROM people").first<string>("id")) ?? "";
    const { id = "" } = await aPerson(kept);
    const crm = recordingCrm();
    const blanked: unknown[] = [];
    const merging = {
      ...crm,
      syncLead: async (lead: CrmLead, knownId: string | null) => {
        const by = { actor: { kind: "staff" as const, id: "asha@maneman.test" }, requestId: "r", now: NOW };
        await mergeClients(env.DB, { kept: id, merged, ...by });
        return crm.syncLead(lead, knownId);
      },
      erasePerson: (...asked: Parameters<CrmProvider["erasePerson"]>) => {
        blanked.push(asked);
        return Promise.resolve({ found: true });
      },
    };
    await syncLead(env.DB, fakeDependencies({ crm: merging }), log, leadId);
    const { results: leads } = await env.DB.prepare("SELECT id, zoho_lead_id FROM people ORDER BY merged_into").all();
    return { kept: id, merged, leads, blanked };
  }

  // docs/decisions/0397-merging-two-clients.md
  it("passes the lead to the client a record was merged into while it was on its way", async () => {
    const { kept, merged, leads, blanked } = await syncedWhileMerged({});
    expect(leads).toEqual([
      { id: kept, zoho_lead_id: "zoho-1" },
      { id: merged, zoho_lead_id: null },
    ]);
    expect(blanked).toEqual([]);
  });

  it("blanks it as merged where that client has a lead of their own", async () => {
    const { kept, merged, leads, blanked } = await syncedWhileMerged({ zoho_lead_id: "zoho-7" });
    expect(leads).toContainEqual({ id: kept, zoho_lead_id: "zoho-7" });
    expect(blanked).toEqual([[merged, "zoho-1", "merged"]]);
  });

  it("leaves the sweeper to blank it when that second erasure fails", async () => {
    const leadId = await phaseOneLead();
    const crm = crmErasingDuringSync(() => Promise.reject(new Error("Zoho 503 down")));

    await syncLead(env.DB, fakeDependencies({ crm }), log, leadId);

    const person = await env.DB.prepare("SELECT crm_erased_at, crm_erasure_error FROM people").first();
    expect(person).toEqual({ crm_erased_at: null, crm_erasure_error: "Zoho 503 down" });
    expect((await leadRow(leadId))?.sync_state).toBe("synced");
  });

  it("owes the erasure again when the lead's answer is lost as the person is erased", async () => {
    const leadId = await phaseOneLead();
    const { id: personId } = (await env.DB.prepare("SELECT id FROM people").first<{ id: string }>()) ?? { id: "" };
    const crm: CrmProvider = {
      ...recordingCrm(),
      syncLead: async () => {
        await eraseByMobile("+919810000001", NOW);
        await env.DB.prepare("UPDATE people SET crm_erased_at = ?, crm_erasure_attempts = ?")
          .bind(NOW.toISOString(), MAX_SYNC_ATTEMPTS)
          .run();
        throw new Error("Zoho timed out");
      },
    };

    expect(await syncLead(env.DB, fakeDependencies({ crm }), log, leadId)).toEqual({ retrySoon: false });

    expect(await erasure(personId)).toEqual({
      crm_erased_at: null,
      crm_erasure_attempts: 0,
      crm_erasure_error: "Zoho timed out",
    });
  });

  // Zoho's search shows a new record up to two minutes after it is made.
  it("looks again for the record of a lead never answered for, until the CRM's search would show it", async () => {
    const leadId = await phaseOneLead();
    await syncLead(env.DB, fakeDependencies({ crm: stubCrmThatFails("Zoho timed out") }), log, leadId);
    const personId = (await eraseByMobile("+919810000001", NOW))?.personId ?? "";
    const at = (afterMs: number) =>
      fakeDependencies({ crm: recordingCrm(), now: () => new Date(NOW.getTime() + afterMs) });

    expect(await eraseInCrm(env.DB, at(CRM_SEARCH_SETTLES_MS - 1), log, personId)).toEqual({ retrySoon: false });
    expect(await erasure(personId)).toMatchObject({ crm_erased_at: null, crm_erasure_attempts: 0 });

    await eraseInCrm(env.DB, at(CRM_SEARCH_SETTLES_MS), log, personId);
    expect((await erasure(personId))?.crm_erased_at).not.toBeNull();
  });

  it.each([
    ["every lead of theirs was answered for", "source = 'form', sync_state = 'synced'"],
    ["they only used the try-on", "source = 'tryon', sync_state = 'pending'"],
  ])("is done at once where the CRM has no record and %s, whoever else's lead waits", async (_case, lead) => {
    const leadId = await phaseOneLead();
    await phaseOneLead("+919810000002", "Delhi");
    await env.DB.prepare(`UPDATE leads SET ${lead} WHERE id = ?`).bind(leadId).run();
    const personId = (await eraseByMobile("+919810000001", NOW))?.personId ?? "";

    await eraseInCrm(env.DB, fakeDependencies({ crm: recordingCrm() }), log, personId);

    expect((await erasure(personId))?.crm_erased_at).toBe(NOW.toISOString());
  });
});

// A confirmed change of number stayed in D1, and the CRM lead kept the old one. An invite ops attach is
// sent the same way (docs/decisions/0089-an-invite-is-not-lost.md).
describe("crm-sync: the CRM down", () => {
  const breaker = () => env.DB.prepare("SELECT failures, reopens_at FROM vendor_breakers WHERE vendor = 'crm'").first();

  it("is held off after five failures of its own: leads wait uncounted, ops hear once, and an answer closes it", async () => {
    const leads = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => phaseOneLead(`+91981000010${String(n)}`, "Gurgaon")));
    const deps = fakeDependencies({ crm: stubCrmThatFails("Zoho 503 unavailable") });
    for (const leadId of leads) await syncLead(env.DB, deps, log, leadId);

    // The fifth failure held it, and counted against the CRM; the sixth lead was not tried.
    expect(await breaker()).toMatchObject({ failures: 5, reopens_at: expect.any(String) as string });
    expect((await Promise.all(leads.map(leadRow))).map((row) => row?.sync_attempts)).toEqual([1, 1, 1, 1, 0, 0]);
    expect(deps.alerts).toEqual([expect.stringContaining("Check Zoho CRM's status: it has failed 5 times in a row")]);
    expect(await openAlertKeys()).toEqual(["vendor_down:crm"]);

    // Past the hold, the first answer closes it, and its alert.
    const later = new Date(Date.now() + 16 * 60_000);
    const answered = fakeDependencies({ crm: recordingCrm(), now: () => later });
    await syncLead(env.DB, answered, log, leads[5] ?? "");
    expect(await breaker()).toMatchObject({ failures: 0, reopens_at: null });
    expect(await openAlertKeys()).toEqual([]);
  });

  it("is up again once it answers an erasure, though it has no record yet", async () => {
    const leads = await Promise.all([1, 2, 3, 4, 5].map((n) => phaseOneLead(`+91981000010${String(n)}`, "Gurgaon")));
    const down = fakeDependencies({ crm: stubCrmThatFails("Zoho 503 unavailable") });
    for (const leadId of leads) await syncLead(env.DB, down, log, leadId);
    const past = new Date(Date.now() + 16 * 60_000);
    const personId = (await eraseByMobile("+919810000101", past))?.personId ?? "";

    await eraseInCrm(env.DB, fakeDependencies({ crm: recordingCrm(), now: () => past }), log, personId);

    expect(await breaker()).toMatchObject({ failures: 0, reopens_at: null });
    expect(await openAlertKeys()).toEqual([]);
  });

  it("is not held off by the CRM refusing records", async () => {
    const leads = await Promise.all([1, 2, 3, 4, 5].map((n) => phaseOneLead(`+91981000020${String(n)}`, "Delhi")));
    const refusing = {
      ...stubCrmThatFails("unused"),
      syncLead: () => Promise.reject(new ProviderError(400, "INVALID_DATA", "a field is not one")),
    };
    const deps = fakeDependencies({ crm: refusing });
    for (const leadId of leads) await syncLead(env.DB, deps, log, leadId);
    expect(await breaker()).toBeNull();
  });
});

describe("crm-sync: a changed number, address or invite", () => {
  const PERSON = "44444444-4444-4444-8444-444444444444";

  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO people (id, created_at, mobile_e164, name, zoho_lead_id)
         VALUES (?1, ?2, '+919810000003', 'Rohit Malhotra', 'zoho-9')`,
      ).bind(PERSON, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
         VALUES ('address-1', ?1, ?2, 'House 12', 'Sector 65', 'Gurgaon', '122018')`,
      ).bind(PERSON, NOW.toISOString()),
    ]);
  });

  function update(crm: CrmProvider, attempts = 1, more: { invite_attached?: true; update_person_id?: string } = {}) {
    const body = { update_person_id: PERSON, request_id: "r", ...more };
    const batch = fakeBatch("mm-crm-sync-local", [body], { attempts });
    const [message] = batch.messages;
    if (message === undefined) throw new Error("the batch holds no message");
    const deps = fakeDependencies({ crm });
    return { message, deps, done: handleCrmSyncBatch(batch, env.DB, deps, log) };
  }

  it("writes the person's name, number and city, as D1 has them now, onto their record", async () => {
    const crm = recordingCrm();
    const { message, done } = update(crm);
    await done;
    expect(crm.updates).toEqual([
      {
        contact: {
          personId: PERSON,
          name: "Rohit Malhotra",
          mobileE164: "+919810000003",
          city: "Gurgaon",
          inviteCode: null,
          inviteAttached: false,
          lastContact: null,
          askedNot: false,
        },
        knownId: "zoho-9",
      },
    ]);
    expect(message.ack).toHaveBeenCalled();
  });

  it("writes the invite the person now carries, as ops attached it", async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO people (id, created_at, mobile_e164, name)
         VALUES ('55555555-5555-4555-8555-555555555555', ?1, '+919810000004', 'Vikram Sethi')`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO referral_codes (code, person_id, created_at, updated_at)
         VALUES ('VSAB23', '55555555-5555-4555-8555-555555555555', ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, attached_by,
           attach_reason, created_at, updated_at)
         VALUES ('attr-1', 'VSAB23', ?1, ?2, 'consultation', 'ops@localhost', 'Named Vikram', ?2, ?2)`,
      ).bind(PERSON, NOW.toISOString()),
    ]);
    const crm = recordingCrm();
    await update(crm, 1, { invite_attached: true }).done;
    expect(crm.updates).toMatchObject([{ contact: { personId: PERSON, inviteCode: "VSAB23", inviteAttached: true } }]);
  });

  it("writes that they asked us not to contact them, while it stands", async () => {
    await env.DB.prepare("INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES (?1, 1, ?2)")
      .bind(PERSON, NOW.toISOString())
      .run();
    const crm = recordingCrm();
    for (const contactable of [0, 1]) {
      await env.DB.prepare("UPDATE people SET contactable = ?2 WHERE id = ?1").bind(PERSON, contactable).run();
      await update(crm).done;
    }
    expect(crm.updates).toMatchObject([{ contact: { askedNot: true } }, { contact: { askedNot: false } }]);
  });

  it("writes their last closed chat: India's date, and what it was about", async () => {
    await env.DB.prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
         closed_at, close_reason, created_at, updated_at)
       VALUES ('cv1', ?1, '+919810000003', 'closed', ?2, ?2, ?2, '2026-10-11T19:00:00.000Z', 'fit_problem', ?2, ?2)`,
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    const crm = recordingCrm();
    await update(crm).done;
    // 7 pm in UTC on the 11th is half past midnight on the 12th in India.
    expect(crm.updates).toMatchObject([{ contact: { lastContact: { date: "2026-10-12", reason: "Fit problem" } } }]);
  });

  it("writes a number as the name of someone who gave none, and blanks both once it is another client's", async () => {
    await env.DB.prepare("UPDATE people SET name = '' WHERE id = ?1").bind(PERSON).run();
    const crm = recordingCrm();
    await update(crm).done;
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(PERSON).run();
    await update(crm).done;
    expect(crm.updates).toMatchObject([
      { contact: { mobileE164: "+919810000003", name: "+919810000003" } },
      { contact: { mobileE164: null, name: "No name" } },
    ]);
  });

  // Their record may still go by the number they wrote from, as their name came later.
  it("writes the name they have given by now, with no number, once theirs is another client's", async () => {
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(PERSON).run();
    const crm = recordingCrm();
    await update(crm).done;
    expect(crm.updates).toMatchObject([{ contact: { mobileE164: null, name: "Rohit Malhotra" } }]);
  });

  it.each([
    ["lands", () => Promise.resolve({ crmLeadId: "zoho-9" })],
    ["is not answered", () => Promise.reject(new Error("Zoho 504 timed out"))],
  ])("blanks the record again where they are erased as the update is sent, and it %s", async (_, answered) => {
    const erasures: (string | null)[] = [];
    const crm: CrmProvider = {
      ...recordingCrm(),
      updateContact: async () => {
        await eraseByMobile("+919810000003", NOW);
        return answered();
      },
      erasePerson: (_personId, knownId) => {
        erasures.push(knownId);
        return Promise.resolve({ found: true });
      },
    };
    const { message, done } = update(crm);
    await done;
    expect(erasures).toEqual(["zoho-9"]);
    expect(message.ack).toHaveBeenCalled();
  });

  it("stays owed a number given up as the update reads them", async () => {
    let reads = 0;
    const givenUpBetween = new Proxy(env.DB, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key);
        if (key !== "prepare") return typeof value === "function" ? (value as () => unknown).bind(target) : value;
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!/FROM (people p|crm_contact_updates)\b/.test(sql) || ++reads !== 2) return statement;
          return {
            bind: (...values: unknown[]) => ({
              first: async () => {
                await env.DB.batch([
                  env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(PERSON),
                  oweContactUpdate(env.DB, { personId: PERSON, inviteAttached: false, now: NOW }),
                ]);
                return statement.bind(...values).first();
              },
            }),
          };
        };
      },
    });
    const crm = recordingCrm();
    const batch = fakeBatch("mm-crm-sync-local", [{ update_person_id: PERSON, request_id: "r" }], { attempts: 1 });
    await handleCrmSyncBatch(batch, givenUpBetween, fakeDependencies({ crm }), log);
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(await owedUpdate(env.DB, PERSON)).not.toBeNull();
  });

  // Care may close a chat before the sweeper has sent the lead its first message made (ADR 0396).
  it("stays owed to someone whose lead is still to be sent, and is let go once nothing of theirs is", async () => {
    const leadId = await phaseOneLead();
    const person = await env.DB.prepare("SELECT person_id FROM leads WHERE id = ?1").bind(leadId).first("person_id");
    const id = String(person);
    await oweContactUpdate(env.DB, { personId: id, inviteAttached: false, now: NOW }).run();
    const without = { ...recordingCrm(), updateContact: () => Promise.resolve({ crmLeadId: null }) };
    await update(without, 1, { update_person_id: id }).done;
    expect(await owedUpdate(env.DB, id)).not.toBeNull();

    await env.DB.prepare("UPDATE leads SET sync_state = 'failed', sync_attempts = 1").run();
    await update(without, 1, { update_person_id: id }).done;
    expect(await owedUpdate(env.DB, id)).not.toBeNull();

    // Out of tries, or a try-on, which never goes to the CRM: neither makes them a record.
    const gone = [`'failed', sync_attempts = ${String(MAX_SYNC_ATTEMPTS)}`, "'pending', source = 'tryon'"];
    for (const state of gone) {
      await env.DB.prepare(`UPDATE leads SET sync_state = ${state}`).run();
      await oweContactUpdate(env.DB, { personId: id, inviteAttached: false, now: NOW }).run();
      await update(without, 1, { update_person_id: id }).done;
      expect(await owedUpdate(env.DB, id), state).toBeNull();
    }
  });

  it("writes nothing for a person erased since", async () => {
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(PERSON, NOW.toISOString()).run();
    const crm = recordingCrm();
    await update(crm).done;
    expect(crm.updates).toEqual([]);
  });

  it("tries again on the queue, then leaves what is owed to the sweeper, and tells ops nothing", async () => {
    const failing = update(stubCrmThatFails("Zoho 500 down"));
    await failing.done;
    expect(failing.message.retry).toHaveBeenCalled();

    const last = update(stubCrmThatFails("Zoho 500 down"), 3);
    await last.done;
    expect(last.message.ack).toHaveBeenCalled();
    expect(last.deps.alerts).toEqual([]);
  });

  it("tells ops to write it by hand when the CRM refuses the record", async () => {
    const refusing = {
      ...stubCrmThatFails("unused"),
      updateContact: () => Promise.reject(new ProviderError(400, "INVALID_DATA", "the mobile is not one")),
    };
    const refused = update(refusing);
    await refused.done;
    expect(refused.message.ack).toHaveBeenCalled();
    expect(refused.deps.alerts).toEqual([
      expect.stringContaining(`Update client ${PERSON}'s CRM lead by hand: their new number, city or invite`) as string,
    ]);
  });
});
