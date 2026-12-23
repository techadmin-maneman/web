// A flow's step that sends a message ops wrote (src/domain/flows/step-kinds.ts): held until WhatsApp has passed its words,
// written as the kind it goes as, and once by its own step. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import { aPerson } from "../fixtures/index.ts";
import { added, ASHA, passAll } from "../messages/own-message-fixtures.ts";
import { remindOfCredits } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
/** The last instant of 21 October 2026 in India, a month after the first reminder and a week after the last. */
const ENDS = new Date("2026-10-21T18:29:59.999Z");
const evening = (date: string) => new Date(`${date}T12:30:00.000Z`);
const FIRST = evening("2026-09-21");
const LAST = evening("2026-10-14");

/** A third version of the credits flow, each of its messages `id`. */
const sends = (id: string) =>
  env.DB.prepare(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT flow_id, 3, live_at, ?1, replace(definition, '"credits_expiring_v2"', ?2)
     FROM flow_versions WHERE flow_id = 'credits' AND version = 2`,
  )
    .bind(ENGINE, `"${id}"`)
    .run();
const written = async () =>
  (await env.DB.prepare("SELECT kind, flow_step FROM outbound_messages ORDER BY created_at").all()).results;

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000092" });
  const given = { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: evening("2026-01-05") } as const;
  await grantCredits(env.DB, { ...given, expiresAt: ENDS }).run();
});

describe("a step with a message ops wrote", () => {
  it("is held until WhatsApp has passed its words", async () => {
    const id = await added();
    await sends(id);
    expect(await remindOfCredits(FIRST)).toEqual([]);
    await passAll(id);
    expect(await remindOfCredits(FIRST)).toHaveLength(1);
  });

  it("goes once by its own step, whatever other step of ops' own went before it", async () => {
    const id = await added();
    await passAll(id);
    await sends(id);
    expect(await remindOfCredits(FIRST)).toHaveLength(1);
    expect(await remindOfCredits(FIRST)).toEqual([]);
    expect(await remindOfCredits(LAST)).toHaveLength(1);
    const [first, last] = await written();
    expect([first?.kind, last?.kind]).toEqual(["flow_message", "flow_message"]);
    expect(first?.flow_step).not.toBe(last?.flow_step);
  });

  it("is written as the kind of the code's message it was copied from", async () => {
    const copied = await copyMessage(env.DB, { from: "credits_expiring_v2", name: "Credits (copy)" }, ASHA);
    if (copied.outcome !== "copied") throw new Error(copied.outcome);
    await passAll(copied.id);
    await sends(copied.id);
    // The first goes in English alone, and a copy's words go only once both languages have passed.
    expect(await remindOfCredits(FIRST)).toEqual([]);
    await env.DB.prepare(
      `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
       SELECT t.wording_id, 'hi', t.body, t.takes, t.buttons, t.status
       FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id WHERE w.message = ?1`,
    )
      .bind(copied.id)
      .run();
    expect(await remindOfCredits(FIRST)).toHaveLength(1);
    expect(await written()).toMatchObject([{ kind: "credits_expiring" }]);
  });

  it("is held where the message is not there", async () => {
    await sends(`own_${"0".repeat(24)}`);
    expect(await remindOfCredits(FIRST)).toEqual([]);
  });
});
