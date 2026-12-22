// The task for a lead whose own hair patch is past its next service
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): by the At-risk client's rule, one at a time with the
// lead's other tasks, on the board and in Leads alike. A service is 30 days after the last, and at risk 7 days later.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, indiaDate } from "../../../src/lib/india-time.ts";
import { aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import {
  aChatWith,
  ago,
  aPersonsId,
  asksNoContact,
  contact,
  growthTeamOfTwo,
  inDays,
  leadOf,
  lose,
  NEHA,
  neha,
  OURS,
  tasks,
} from "./lead-fixtures.ts";

const DAY = 24 * 60;
const day = (daysAgo: number) => addDays(indiaDate(NOW), -daysAgo);

/** A lead whose own hair patch another place last serviced this many days ago, as recorded 60 days ago. */
async function aLeadServiced(daysAgo: number, row: object = {}): Promise<string> {
  const id = await aPersonsId({ created_at: ago(60 * DAY) });
  await writeRow(
    "current_patches",
    {
      ...{ id: `cp-${id}`, person_id: id, kind: "silk", last_service_date: day(daysAgo), recorded_at: ago(60 * DAY) },
      ...row,
    },
    {},
  );
  return id;
}

const due = () => tasks("patch_service_due");
const expectDue = async (id: string) => {
  expect(await due()).toEqual([`cp-${id}`]);
  expect((await leadOf(id)).next).toMatchObject({ why: "patch_service_due" });
};
const expectNone = async (id: string) => {
  expect(await due()).toEqual([]);
  expect((await leadOf(id)).next?.why).not.toBe("patch_service_due");
};

beforeEach(growthTeamOfTwo);

describe("a lead's own hair patch past its next service", () => {
  it("is a task for their owner seven days after the day it fell due", async () => {
    const id = await aLeadServiced(37);
    await writeRow("lead_owners", { person_id: id, email: NEHA, since: ago(1), assigned_by: NEHA }, {});
    const board = await (
      await request(neha(), "/api/tasks")
    ).json<{ groups: { group: string; tasks: { owner: string | null; facts: object; person: object }[] }[] }>();
    expect(board.groups.find(({ group }) => group === "patch_service_due")?.tasks).toEqual([
      expect.objectContaining({
        owner: NEHA,
        facts: { group: "patch_service_due", last_service_on: day(37), due_on: day(7) },
        person: expect.objectContaining({ id, mobile: expect.stringMatching(/^\+91/) as string }) as object,
      }),
    ]);
    expect((await leadOf(id)).next).toMatchObject({ why: "patch_service_due", late: false });
  });

  it("is none the day before, though Leads says when it comes", async () => {
    const id = await aLeadServiced(36);
    expect(await due()).toEqual([]);
    const { next } = await leadOf(id);
    expect(next).toMatchObject({ why: "patch_service_due", late: false });
    expect(indiaDate(new Date(next?.at ?? ""))).toBe(day(-1));
  });

  it("lapses as a client's does, ninety days on", async () => {
    const id = await aLeadServiced(30 + 7 + 90);
    await expectDue(id);
    await env.DB.prepare("UPDATE current_patches SET last_service_date = ?1")
      .bind(day(30 + 7 + 1 + 90))
      .run();
    await expectNone(id);
  });

  it("goes once a visit is booked, and comes back if that is called off", async () => {
    const id = await aLeadServiced(40);
    await expectDue(id);
    const { id: visit = "" } = await aVisit({ person_id: id, type: "consultation", window_start: inDays(2) });
    await expectNone(id);
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(visit).run();
    await expectDue(id);
  });

  it("goes once a later last service is recorded, which is a task of its own in its turn", async () => {
    const id = await aLeadServiced(80);
    await contact(id, {});
    await expectNone(id);
    await env.DB.prepare("UPDATE lead_contacts SET at = ?1")
      .bind(ago(30 * DAY))
      .run();
    await expectNone(id);
    await env.DB.prepare("UPDATE current_patches SET last_service_date = ?1").bind(day(38)).run();
    await expectDue(id);
    await env.DB.prepare("UPDATE current_patches SET last_service_date = ?1").bind(day(3)).run();
    expect(await due()).toEqual([]);
  });

  it("goes once a contact is logged, or a visit is done, since it came up", async () => {
    const id = await aLeadServiced(40);
    await aVisit({ person_id: id, type: "consultation", status: "completed", window_start: ago(5 * DAY) });
    await expectDue(id);
    await env.DB.prepare("UPDATE appointments SET window_start = ?1")
      .bind(ago(2 * DAY))
      .run();
    await expectNone(id);
    await env.DB.prepare("DELETE FROM appointments").run();
    await expectDue(id);
    await contact(id, {});
    await expectNone(id);
  });

  it("goes once one of us writes to them since it came up, not for a message before", async () => {
    const id = await aLeadServiced(40);
    const closed = () => env.DB.prepare("UPDATE conversations SET state = 'closed'").run();
    await aChatWith(id, [5 * DAY, OURS]);
    await closed();
    await expectDue(id);
    await aChatWith(id, [1, OURS]);
    await closed();
    await expectNone(id);
  });

  it("is none for one lost, one who asked us not to contact them, or not to call about it", async () => {
    const lost = await aLeadServiced(40);
    await lose(lost);
    const asked = await aLeadServiced(40);
    await asksNoContact(asked);
    await post(neha(), `/api/clients/${asked}/lost`, { lost_reason: null });
    await env.DB.prepare("DELETE FROM lead_contacts").run();
    const stopped = await aLeadServiced(40, { calls_stopped_at: ago(60 * DAY) });
    for (const id of [lost, asked, stopped]) await expectNone(id);
  });

  it("is none for a client, whose own At-risk task it is", async () => {
    const id = await aLeadServiced(40);
    await aVisit({
      ...{ person_id: id, type: "service", tier: "own_patch", status: "completed", window_start: ago(40 * DAY) },
    });
    expect(await due()).toEqual([]);
    expect(await tasks("at_risk_client")).toHaveLength(1);
  });
});

describe("beside a lead's other tasks", () => {
  it("adds no second while a follow-up is due, and comes up beside one set for later", async () => {
    const id = await aLeadServiced(40);
    const followUp = (at: string) =>
      writeRow("lead_follow_ups", { person_id: id, at, why: "contact", set_at: ago(20 * DAY), set_by: NEHA }, {});
    await followUp(ago(60));
    expect(await tasks("lead_follow_up")).toEqual([id]);
    await expectNone(id);
    await env.DB.prepare("UPDATE lead_follow_ups SET at = ?1").bind(inDays(5)).run();
    await expectDue(id);
  });

  it("adds no second while their hair patch is ending soon", async () => {
    const id = await aLeadServiced(40, { fitted_month: "2026-04", ends_month: "2026-10" });
    expect(await tasks("patch_ending")).toEqual([`cp-${id}`]);
    await expectNone(id);
  });
});
