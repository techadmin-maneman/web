// The job sheet ops set in the console, and the technician app reads with the job
// (src/routes/ops/job-sheet.ts, docs/decisions/0087-consumables-and-stock.md;
// docs/open-points.md, item 28). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: until ops save a list the committed one stands; a saved
// list keeps each item's code through a rename and retires what it leaves
// out; a phone that queued a retired item offline is still understood; and
// the card, the steps, FSM's summary and the Tasks board all read the words
// ops gave.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CHECKLIST, PARTIAL_REASONS } from "../../../src/config/job-sheet.ts";
import { markDatabase, request } from "../helpers.ts";
import { JOB, PERSON, working, type Working } from "../job-fixtures.ts";

interface List {
  items: { code: string; label: string; client?: string | null }[];
  retired: { code: string; label: string; client?: string | null }[];
  set_by: string | null;
  set_at: string | null;
}

interface Sheet {
  checklists: (List & { visit_type: string })[];
  partial_reasons: List;
  lost_reasons: List;
  not_fitted_reasons: List;
  failure_reasons: List;
}

let job: Working;

const sheet = async (): Promise<Sheet> => (await request(job.ops, "/api/job-sheet")).json<Sheet>();
const serviceList = (answer: Sheet) => answer.checklists.find((list) => list.visit_type === "service");

/** The service visit's committed six, with the second renamed, the fourth taken off and one added. */
const EDITED = [
  { code: "piece_removed", label: "Piece removed" },
  { code: "scalp_cleaned", label: "Scalp cleaned and dried" },
  { code: "piece_cleaned", label: "Piece cleaned" },
  { code: "piece_refitted", label: "Piece refitted" },
  { code: "cut_and_styled", label: "Cut and styled" },
  { label: "Photo angles checked" },
];

beforeEach(async () => {
  await markDatabase();
  job = await working();
});

describe("before ops save a list", () => {
  it("answers the committed lists, and says nobody set them", async () => {
    const answer = await sheet();

    expect(serviceList(answer)).toEqual({
      visit_type: "service",
      items: CHECKLIST.service.map((item) => ({ code: item.id, label: item.label, client: item.client })),
      retired: [],
      set_by: null,
      set_at: null,
    });
    expect(answer.partial_reasons.items.map((item) => item.code)).toEqual(PARTIAL_REASONS.map((reason) => reason.id));
  });

  it("gives the technician's card the committed checklist and reasons, words and all", async () => {
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<Record<string, unknown>>();
    expect(card.checklist).toEqual(CHECKLIST.service.map(({ id, label }) => ({ id, label })));
    expect(card.partial_reasons).toEqual(PARTIAL_REASONS);
  });
});

describe("a checklist ops save", () => {
  it("keeps each code through a rename, makes a code for a new item, and retires the one left out", async () => {
    const answer = await job.opsPost("/api/job-sheet/checklists/service", { items: EDITED });

    expect(answer.status).toBe(200);
    const list = serviceList(await answer.json<Sheet>());
    // Sent without client words, each item's are the technician's.
    expect(list?.items).toEqual(
      [
        { code: "piece_removed", label: "Piece removed" },
        { code: "scalp_cleaned", label: "Scalp cleaned and dried" },
        { code: "piece_cleaned", label: "Piece cleaned" },
        { code: "piece_refitted", label: "Piece refitted" },
        { code: "cut_and_styled", label: "Cut and styled" },
        { code: "photo_angles_checked", label: "Photo angles checked" },
      ].map((item) => ({ ...item, client: item.label })),
    );
    expect(list?.retired).toEqual([
      { code: "adhesive_renewed", label: "Adhesive renewed", client: "Adhesive renewed" },
    ]);
    expect(list?.set_by).toBe("ops@localhost");

    const audit = await env.DB.prepare(
      "SELECT subject_id, detail FROM audit_log WHERE action = 'job_sheet.set'",
    ).first<{
      subject_id: string;
      detail: string;
    }>();
    expect(audit?.subject_id).toBe("checklist/service");
    // "Cut and styled" is the committed label already, so it is not counted as renamed.
    expect(JSON.parse(audit?.detail ?? "{}")).toEqual({ items: 6, added: 1, renamed: 4, retired: 1 });
  });

  it("brings back an item it retired when it is sent again, and leaves the other kinds' lists alone", async () => {
    await job.opsPost("/api/job-sheet/checklists/service", { items: EDITED });
    await job.opsPost("/api/job-sheet/checklists/service", {
      items: [...EDITED.slice(0, 5), { code: "adhesive_renewed", label: "Adhesive renewed" }],
    });

    const answer = await sheet();
    const list = serviceList(answer);
    expect(list?.items.map((item) => item.code)).toContain("adhesive_renewed");
    expect(list?.retired).toEqual([
      { code: "photo_angles_checked", label: "Photo angles checked", client: "Photo angles checked" },
    ]);
    expect(answer.checklists.find((each) => each.visit_type === "replacement")?.set_by).toBeNull();
  });

  it.each([
    ["an empty list, which no technician could finish", { items: [] }, "items"],
    ["a list past twenty", { items: Array.from({ length: 21 }, (_, n) => ({ label: `Step ${String(n)}` })) }, "items"],
    [
      "two items of the same words",
      { items: [{ label: "Piece removed" }, { label: "piece removed" }] },
      "items.1.label",
    ],
    ["a code the list never held", { items: [{ code: "made_up", label: "Made up" }] }, "items.0.code"],
    ["a label of nothing but spaces", { items: [{ label: "   " }] }, "items.0.label"],
    ["client words of nothing but spaces", { items: [{ label: "Piece removed", client: "  " }] }, "items.0.client"],
  ])("refuses %s, and changes nothing", async (_, body, field) => {
    const answer = await job.opsPost("/api/job-sheet/checklists/service", body);

    expect(answer.status).toBe(400);
    expect((await answer.json<{ error: { fields: string[] } }>()).error.fields).toContain(field);
    expect(serviceList(await sheet())?.set_by).toBeNull();
  });

  it("keeps what the client reads apart from the technician's words, and nothing for an item only they need", async () => {
    const answer = await job.opsPost("/api/job-sheet/checklists/service", {
      items: [
        { code: "piece_removed", label: "Piece removed", client: "Hair patch removed" },
        { label: "Base checked against its label", client: null },
      ],
    });

    expect(serviceList(await answer.json<Sheet>())?.items).toEqual([
      { code: "piece_removed", label: "Piece removed", client: "Hair patch removed" },
      { code: "base_checked_against_its_label", label: "Base checked against its label", client: null },
    ]);
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ checklist: unknown }>();
    expect(card.checklist).toEqual([
      { id: "piece_removed", label: "Piece removed" },
      { id: "base_checked_against_its_label", label: "Base checked against its label" },
    ]);
  });

  it("reaches the technician's card, and a phone that ticked a retired item offline is still taken", async () => {
    await job.opsPost("/api/job-sheet/checklists/service", { items: EDITED });

    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ checklist: { id: string }[] }>();
    expect(card.checklist.map((item) => item.id)).toEqual([
      "piece_removed",
      "scalp_cleaned",
      "piece_cleaned",
      "piece_refitted",
      "cut_and_styled",
      "photo_angles_checked",
    ]);

    await job.workTo("checklist");
    const ticked = await job.post(
      `/api/tech/jobs/${JOB}/checklist`,
      { done: ["piece_removed", "adhesive_renewed", "photo_angles_checked"] },
      "event-checklist-01",
    );
    expect(ticked.status).toBe(202);
  });

  it("refuses words left to be written later, for the technician or the client", async () => {
    const items = [{ label: "PLACEHOLDER Old hair patch removed" }, { label: "Scalp cleaned", client: "TBD" }];
    const answer = await job.opsPost("/api/job-sheet/checklists/replacement", { items });

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["items.0.label", "items.1.client"] } });
  });

  it("refuses a code no list of the kind ever held", async () => {
    await job.workTo("checklist");
    const answer = await job.post(`/api/tech/jobs/${JOB}/checklist`, { done: ["made_up"] }, "event-checklist-01");

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["done"] } });
  });
});

describe("the lost reasons ops keep", () => {
  it("reach a consultation's card, and the one picked as it closes is kept with the visit", async () => {
    await env.DB.prepare("UPDATE appointments SET type = 'consultation' WHERE id = ?1").bind(JOB).run();
    const saved = await job.opsPost("/api/job-sheet/lost-reasons", {
      items: [{ code: "price", label: "The price" }, { label: "Moving abroad" }],
    });
    expect((await saved.json<Sheet>()).lost_reasons.items.map((reason) => reason.code)).toEqual([
      "price",
      "moving_abroad",
    ]);
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ lost_reasons: unknown }>();
    expect(card.lost_reasons).toEqual([
      { id: "price", label: "The price" },
      { id: "moving_abroad", label: "Moving abroad" },
    ]);

    await job.workTo("consumables");
    await job.post(`/api/tech/jobs/${JOB}/consumables`, { items: [], short_reason: "other" }, "event-consumables-01");
    const never = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "done", lost_reason: "stars" },
      "event-outcome-01",
    );
    expect(never.status).toBe(400);
    expect(await never.json()).toMatchObject({ error: { fields: ["lost_reason"] } });
    const closed = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "done", lost_reason: "moving_abroad" },
      "event-outcome-02",
    );
    expect(closed.status).toBe(202);
    expect(
      await env.DB.prepare("SELECT lost_reason FROM visit_outcomes WHERE appointment_id = ?1").bind(JOB).first(),
    ).toEqual({
      lost_reason: "moving_abroad",
    });
  });

  it("are none on any visit but a consultation's", async () => {
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ lost_reasons: unknown }>();
    expect(card.lost_reasons).toEqual([]);
  });
});

describe("the reasons a hair system failed, as ops keep them", () => {
  it("stand at the six committed until saved, and reach a replacement's card alone", async () => {
    expect((await sheet()).failure_reasons.items.map((reason) => reason.code)).toEqual([
      "edges_lifting",
      "shedding",
      "base_torn",
      "colour_faded",
      "client_damage",
      "other",
    ]);
    const saved = await job.opsPost("/api/job-sheet/failure-reasons", {
      items: [{ code: "edges_lifting", label: "Edges lifting at the front" }, { label: "Knots slipping" }],
    });
    const list = (await saved.json<Sheet>()).failure_reasons;
    expect(list.items).toEqual([
      { code: "edges_lifting", label: "Edges lifting at the front" },
      { code: "knots_slipping", label: "Knots slipping" },
    ]);
    expect(list.retired.map((reason) => reason.code)).toEqual([
      "shedding",
      "base_torn",
      "colour_faded",
      "client_damage",
      "other",
    ]);

    const service = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ failure_reasons: unknown }>();
    expect(service.failure_reasons).toEqual([]);
    await env.DB.prepare("UPDATE appointments SET type = 'replacement' WHERE id = ?1").bind(JOB).run();
    const replacement = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ failure_reasons: unknown }>();
    expect(replacement.failure_reasons).toEqual([
      { id: "edges_lifting", label: "Edges lifting at the front" },
      { id: "knots_slipping", label: "Knots slipping" },
    ]);
  });
});

describe("the not fitted reasons ops keep", () => {
  it("reach a fit's card, and the one picked as Can't fit today closes it is ops' task to rebook", async () => {
    await env.DB.prepare("UPDATE appointments SET type = 'first_fit', tier = 'essential' WHERE id = ?1")
      .bind(JOB)
      .run();
    const saved = await job.opsPost("/api/job-sheet/not-fitted-reasons", {
      items: [{ code: "piece_damaged", label: "Hair patch damaged" }, { label: "Base too small" }],
    });
    expect((await saved.json<Sheet>()).not_fitted_reasons.items.map((reason) => reason.code)).toEqual([
      "piece_damaged",
      "base_too_small",
    ]);
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ not_fitted_reasons: unknown }>();
    expect(card.not_fitted_reasons).toEqual([
      { id: "piece_damaged", label: "Hair patch damaged" },
      { id: "base_too_small", label: "Base too small" },
    ]);

    await job.workTo("piece");
    const closed = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "partial", reason: "no_piece", cannot_fit: true, not_fitted_reason: "base_too_small" },
      "event-outcome-01",
    );
    expect(closed.status).toBe(202);
    const board = await (
      await job.opsGet("/api/tasks")
    ).json<{
      groups: { group: string; tasks: { facts: { not_fitted: string | null } }[] }[];
    }>();
    const [task] = board.groups.find((each) => each.group === "partial_visit")?.tasks ?? [];
    expect(task?.facts.not_fitted).toBe("Base too small");
  });

  it("name the reason in the committed list's words before ops save one, on the task and the client's page", async () => {
    await env.DB.prepare("UPDATE appointments SET type = 'first_fit', tier = 'essential' WHERE id = ?1")
      .bind(JOB)
      .run();
    await job.workTo("piece");
    const closed = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "partial", reason: "no_piece", cannot_fit: true, not_fitted_reason: "piece_damaged" },
      "event-outcome-01",
    );
    expect(closed.status).toBe(202);
    const board = await (
      await job.opsGet("/api/tasks")
    ).json<{
      groups: { group: string; tasks: { facts: { not_fitted: string | null } }[] }[];
    }>();
    const [task] = board.groups.find((each) => each.group === "partial_visit")?.tasks ?? [];
    expect(task?.facts.not_fitted).toBe("Hair patch damaged");
    const client = await (
      await job.opsGet(`/api/clients/${PERSON}`)
    ).json<{
      visits: {
        upcoming: { id: string; not_fitted_reason: unknown }[];
        past: { id: string; not_fitted_reason: unknown }[];
      };
    }>();
    const visit = [...client.visits.upcoming, ...client.visits.past].find((each) => each.id === JOB);
    expect(visit?.not_fitted_reason).toEqual({ code: "piece_damaged", label: "Hair patch damaged" });
  });

  it("are none on a visit that fits nothing", async () => {
    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ not_fitted_reasons: unknown }>();
    expect(card.not_fitted_reasons).toEqual([]);
  });
});

describe("the partial reasons ops save", () => {
  const REASONS = [
    { code: "client_stopped_it", label: "Client stopped it partway" },
    { code: "piece_not_ready", label: "The piece was not ready" },
    { label: "Power cut" },
  ];

  it("reach the card in their order, and a new one closes a job partial", async () => {
    const saved = await job.opsPost("/api/job-sheet/partial-reasons", { items: REASONS });
    expect((await saved.json<Sheet>()).partial_reasons.retired.map((reason) => reason.code)).toEqual([
      "client_unwell",
      "more_time_needed",
      "scalp_not_suitable",
      "skin_reaction",
    ]);

    const card = await (await job.get(`/api/tech/jobs/${JOB}`)).json<{ partial_reasons: unknown }>();
    expect(card.partial_reasons).toEqual([
      { id: "client_stopped_it", label: "Client stopped it partway" },
      { id: "piece_not_ready", label: "The piece was not ready" },
      { id: "power_cut", label: "Power cut" },
    ]);

    await job.workTo("outcome");
    const closed = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "partial", reason: "power_cut" },
      "event-outcome-01",
    );
    expect(closed.status).toBe(202);
  });

  it("never take the code of a close the app makes itself, whatever ops word one", async () => {
    const worded = [{ label: "Cannot service" }, { label: "No piece" }, { label: "No show" }];
    const saved = await job.opsPost("/api/job-sheet/partial-reasons", { items: worded });
    expect((await saved.json<Sheet>()).partial_reasons.items.map((reason) => reason.code)).toEqual([
      "cannot_service_2",
      "no_piece_2",
      "no_show_2",
    ]);
  });

  it("still take a reason ops have retired, which a phone may have queued offline, and refuse one never listed", async () => {
    await job.opsPost("/api/job-sheet/partial-reasons", { items: REASONS });
    await job.workTo("outcome");

    const unknown = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "partial", reason: "stars_misaligned" },
      "event-outcome-01",
    );
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ error: { fields: ["reason"] } });

    const retired = await job.post(
      `/api/tech/jobs/${JOB}/outcome`,
      { outcome: "partial", reason: "client_unwell" },
      "event-outcome-02",
    );
    expect(retired.status).toBe(202);
  });

  it("refuse a list past twelve", async () => {
    const answer = await job.opsPost("/api/job-sheet/partial-reasons", {
      items: Array.from({ length: 13 }, (_, n) => ({ label: `Reason ${String(n)}` })),
    });
    expect(answer.status).toBe(400);
  });

  it("name a partial visit's task on the Tasks board in ops' words", async () => {
    const closed = async (reason: string) => {
      await env.DB.batch([
        env.DB.prepare("UPDATE appointments SET status = 'terminated', fsm_status = 'Terminated' WHERE id = ?1").bind(
          JOB,
        ),
        env.DB.prepare(
          `INSERT INTO visit_outcomes (id, appointment_id, ended_at, outcome, partial_reason, updated_at)
           VALUES ('visit-1', ?1, '2026-09-21T08:40:00.000Z', 'partial', ?2, '2026-09-21T08:40:00.000Z')
           ON CONFLICT (appointment_id) DO UPDATE SET partial_reason = excluded.partial_reason`,
        ).bind(JOB, reason),
      ]);
    };
    const partialTask = async () => {
      const board = await (
        await request(job.ops, "/api/tasks")
      ).json<{
        groups: { group: string; tasks: { person: { id: string } | null; detail: string | null }[] }[];
      }>();
      return board.groups.find((group) => group.group === "partial_visit")?.tasks[0];
    };

    // Until ops save the reasons, the committed words.
    await closed("piece_not_ready");
    expect(await partialTask()).toMatchObject({
      person: { id: PERSON },
      detail: "service Hair patch not ready",
    });

    await job.opsPost("/api/job-sheet/partial-reasons", { items: REASONS });
    expect((await partialTask())?.detail).toBe("service The piece was not ready");
    await closed("client_unwell");
    expect((await partialTask())?.detail).toBe("service Client unwell");
  });
});
