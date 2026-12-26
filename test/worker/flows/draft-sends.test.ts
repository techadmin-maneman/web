// What a client is sent while a flow is edited and published (docs/decisions/0436-flows-as-data.md): a draft changes
// nothing, whoever is part-way finishes on the version they started, whoever starts later takes the new one, and a
// publish in the middle of a pass sends no one a message twice or leaves one out. NOW is Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { publishDraft, saveDraft } from "../../../src/domain/flows/drafts.ts";
import { markOf } from "../../../src/domain/flows/draft-state.ts";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import { serve } from "../../../src/domain/flows/pass.ts";
import { messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { figuresOf, loadFlows, serveTimed } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { changedDuring, FIGURES, minute, passOf } from "./timed-pass.ts";

const FIRST = "11111111-1111-4111-8111-111111111111";
const LATER = "22222222-2222-4222-8222-222222222222";
const DAY = 24 * 3_600_000;
const evening = (days: number) => new Date(Date.parse("2026-09-21T12:30:00Z") + days * DAY);
const HELD = { awaiting: new Set<never>(), reviewLink: null };

const demoFor = async (person: string, start: string) => {
  await aPerson({ id: person });
  await aConsent(person);
  await aConsent(person, {
    purpose: "whatsapp_launches",
    notice_version: "whatsapp-launches-v1",
    granted: 1,
    created_at: "2026-09-01T06:30:00.000Z",
  });
  await aVisit({
    person_id: person,
    type: "consultation",
    status: "completed",
    window_start: start,
    technician_id: "t1",
  });
};

const edit = { id: "after", actor: { kind: "staff", id: "ops@example.com" }, now: NOW, requestId: "test" } as const;
const newest = async (): Promise<string> =>
  (await env.DB.prepare(
    "SELECT definition FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1",
  ).first<string>("definition")) ?? "";

/** Keeps a draft that has the nudge three days after the demo, and the last one off. */
async function draftOfThreeDays(): Promise<void> {
  const text = await newest();
  const live = FlowDefinition.parse(JSON.parse(text));
  const definition: FlowDefinition = {
    ...live,
    steps: live.steps.map((step) => {
      if (step.id === "two_days" && step.kind === "wait")
        return { ...step, until: { after: "visit" as const, by: { days: 3 } } };
      return step.id === "last_nudge" && step.kind === "message" ? { ...step, off: true as const } : step;
    }),
  };
  expect(await saveDraft(env.DB, { ...edit, based_on: await markOf(text), definition })).toEqual({ kind: "done" });
}
const publish = async () => {
  const based_on = await markOf(await newest());
  expect(await publishDraft(env.DB, { ...edit, based_on, others: {} }, createLogger())).toEqual({ kind: "done" });
};

/** What each client was sent, by how many days on, over an evening's jobs and the minute after them. */
async function sentOver(days: readonly number[], before: (day: number) => Promise<unknown> = () => Promise.resolve()) {
  const sent: string[] = [];
  for (const day of days) {
    await before(day);
    await passOf([AFTER_DEMO, FIT_NUDGES], evening(day), { held: HELD });
    await minute(evening(day));
    const { results } = await env.DB.prepare(
      "SELECT person_id, kind FROM outbound_messages WHERE created_at = ?1 ORDER BY person_id, kind",
    )
      .bind(evening(day).toISOString())
      .all<{ person_id: string; kind: string }>();
    sent.push(
      ...results.map(({ person_id, kind }) => `${person_id === FIRST ? "first" : "later"} ${String(day)} ${kind}`),
    );
  }
  return sent;
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnician({ id: "t1" });
  await demoFor(FIRST, "2026-09-21T06:30:00.000Z");
});

const AS_PUBLISHED = ["first 0 consultation_follow_up", "first 2 fit_nudge", "first 7 fit_last_nudge"];

it("changes nothing that is sent while it is a draft", async () => {
  await draftOfThreeDays();
  expect(await sentOver([0, 1, 2, 3, 7])).toEqual(AS_PUBLISHED);
});

it("is taken by whoever starts once it is published, and not by whoever is part-way", async () => {
  await draftOfThreeDays();
  const sent = await sentOver([0, 1, 2, 3, 4, 7, 8], async (day) => {
    if (day !== 1) return;
    await publish();
    await demoFor(LATER, "2026-09-22T06:30:00.000Z");
  });
  expect(sent).toEqual([
    "first 0 consultation_follow_up",
    "later 1 consultation_follow_up",
    "first 2 fit_nudge",
    "later 4 fit_nudge",
    "first 7 fit_last_nudge",
  ]);
});

it.each(["once its versions are read", "before it writes"])(
  "may be published in the middle of a pass, %s, and each message goes once",
  async (when) => {
    await draftOfThreeDays();
    const given = { now: evening(0), log: createLogger(), hours: 18, held: HELD };
    if (when === "before it writes") {
      let published = false;
      const db = changedDuring(async () => {
        if (!published) await publish();
        published = true;
      });
      await serveTimed({ ...given, db, figures: FIGURES }, [AFTER_DEMO]);
    } else {
      const [loaded] = await loadFlows(env.DB, ["after"]);
      await publish();
      const { held, ...rest } = given;
      const kinds = { message: messageStep(env.DB, held) };
      if (loaded?.flow)
        await serve(
          { ...rest, db: env.DB, valueOf: figuresOf(FIGURES), promotionTimes: PROMOTION_TIMES, kinds },
          loaded.flow,
          AFTER_DEMO,
        );
    }
    // The run began on the version the pass had read, and finishes on it.
    expect(await sentOver([1, 2, 3, 7])).toEqual(AS_PUBLISHED.slice(1));
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages").first("n")).toBe(3);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs").first("n")).toBe(1);
  },
);
