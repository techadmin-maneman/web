// What the CRM is told while one record of a client is merged into their other (docs/decisions/0397-merging-two-clients.md):
// a change on its way as it is, and a lead whose answer was lost.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CRM_SEARCH_SETTLES_MS } from "../../../src/config/pipeline.ts";
import { owedUpdate } from "../../../src/domain/clients/contact-updates.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import type { CrmProvider } from "../../../src/providers/crm/index.ts";
import { eraseInCrm, syncLead } from "../../../src/queues/crm-sync.ts";
import { updateContact } from "../../../src/queues/crm-contact-update.ts";
import { aPerson } from "../fixtures/index.ts";
import { fakeDependencies, markDatabase, NOW, phaseOneLead } from "../helpers.ts";
import { log, recordingCrm } from "./crm-sync-fixtures.ts";

beforeEach(async () => {
  await markDatabase();
});

/** Two records of one client: the one to go, with a lead still to send and perhaps a CRM record, and the one to keep. */
async function twoRecords(ids: { readonly merged: string | null; readonly kept: string | null }) {
  const leadId = await phaseOneLead();
  const merged = (await env.DB.prepare("SELECT id FROM people").first<string>("id")) ?? "";
  await env.DB.prepare("UPDATE people SET zoho_lead_id = ?2 WHERE id = ?1").bind(merged, ids.merged).run();
  const { id: kept = "" } = await aPerson({ zoho_lead_id: ids.kept });
  const merge = async () => {
    const by = { actor: { kind: "staff" as const, id: "asha@maneman.test" }, requestId: "r", now: NOW };
    await mergeClients(env.DB, { kept, merged, ...by });
    // The kept client's own update has gone by the time the late one lands.
    await env.DB.prepare("DELETE FROM crm_contact_updates").run();
  };
  return { leadId, merged, kept, merge };
}

const crmRecordOf = (personId: string) =>
  env.DB.prepare("SELECT zoho_lead_id, crm_erased_at FROM people WHERE id = ?1").bind(personId).first();

/** A CRM that merges the two records while it is asked, then answers or loses the answer. */
function crmMergingMeanwhile(merge: () => Promise<void>, answer: "answers" | "is lost") {
  const crm = recordingCrm();
  const blanked: unknown[] = [];
  const meanwhile = async () => {
    await merge();
    if (answer === "is lost") throw new Error("Zoho timed out");
  };
  const merging: CrmProvider = {
    ...crm,
    syncLead: async (lead, knownId) => {
      await meanwhile();
      return crm.syncLead(lead, knownId);
    },
    updateContact: async (contact, knownId) => {
      await meanwhile();
      return crm.updateContact(contact, knownId);
    },
    erasePerson: (...asked) => {
      blanked.push(asked);
      return Promise.resolve({ found: true });
    },
  };
  return { blanked, deps: fakeDependencies({ crm: merging }) };
}

describe.each(["answers", "is lost"] as const)(
  "a change on its way as its record is merged, where the CRM %s",
  (answer) => {
    it("is written again with the client kept, where the CRM record is theirs now", async () => {
      const { merged, kept, merge } = await twoRecords({ merged: "zoho-1", kept: null });
      const { deps, blanked } = crmMergingMeanwhile(merge, answer);

      await updateContact(env.DB, deps, log, { personId: merged, inviteAttached: false, attempts: 1 });

      expect(blanked).toEqual([]);
      expect(await crmRecordOf(kept)).toMatchObject({ zoho_lead_id: "zoho-1" });
      expect(await owedUpdate(env.DB, kept)).not.toBeNull();
    });

    it("is blanked as merged, where the client kept has a CRM record of their own", async () => {
      const { merged, kept, merge } = await twoRecords({ merged: "zoho-1", kept: "zoho-7" });
      const { deps, blanked } = crmMergingMeanwhile(merge, answer);

      await updateContact(env.DB, deps, log, { personId: merged, inviteAttached: false, attempts: 1 });

      expect(blanked).toEqual([[merged, "zoho-1", "merged"]]);
      expect(await crmRecordOf(kept)).toMatchObject({ zoho_lead_id: "zoho-7" });
    });
  },
);

describe("a lead whose answer is lost as its record is merged", () => {
  it("leaves nothing to blank, where the CRM record is the kept client's now", async () => {
    const { leadId, merged, kept, merge } = await twoRecords({ merged: "zoho-1", kept: null });
    const { deps } = crmMergingMeanwhile(merge, "is lost");

    await syncLead(env.DB, deps, log, leadId);

    expect(await crmRecordOf(merged)).toEqual({ zoho_lead_id: null, crm_erased_at: NOW.toISOString() });
    expect(await owedUpdate(env.DB, kept)).not.toBeNull();
  });

  it("is looked for until the CRM's search would show it, where the CRM may have made a record of its own", async () => {
    const { leadId, merged, merge } = await twoRecords({ merged: null, kept: "zoho-7" });
    const { deps } = crmMergingMeanwhile(merge, "is lost");
    await syncLead(env.DB, deps, log, leadId);
    const at = (afterMs: number) =>
      fakeDependencies({ crm: recordingCrm(), now: () => new Date(NOW.getTime() + afterMs) });

    await eraseInCrm(env.DB, at(CRM_SEARCH_SETTLES_MS - 1), log, merged);
    expect(await crmRecordOf(merged)).toMatchObject({ crm_erased_at: null });

    await eraseInCrm(env.DB, at(CRM_SEARCH_SETTLES_MS), log, merged);
    expect(await crmRecordOf(merged)).not.toMatchObject({ crm_erased_at: null });
  });
});
