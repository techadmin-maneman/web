// "Send a test", behind Access (Growth; docs/decisions/0442-new-wording-goes-to-whatsapp.md): who on the team a step's
// words may be tried on, and a message's words sent to one of them. A number is never told or taken here.

import { z } from "@hono/zod-openapi";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { testers } from "../../domain/ops/staff-mobiles.ts";
import { sendTest, type TestOutcome } from "../../domain/ops/test-send.ts";
import { opsEntry, recordAudit } from "../../domain/platform/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse, type ErrorCode } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { actorOf } from "../../http/audit.ts";
import { heldMessage } from "../../domain/flows/held-message.ts";
import { idsOf } from "../../domain/messages/wordings-let-go.ts";

const testersRoute = opsRoute({
  method: "get",
  path: "/api/step-testers",
  summary: "Who on the team a message or a call may be tried on: those let in with a mobile on their staff record",
  responses: {
    200: {
      description: "Their Access e-mails",
      ...json(
        z
          .object({ people: z.array(z.string()) })
          .strict()
          .openapi("StepTesters"),
      ),
    },
  },
});

const testRoute = opsRoute({
  method: "post",
  path: "/api/message-words/{message}/test",
  summary: "Send the words going out to one of the team, with made-up details. No client's chat or count has it",
  request: {
    params: z.object({ message: z.string().min(1).max(80) }),
    body: {
      required: true,
      ...json(
        z
          .object({
            to: z.email().max(254).openapi({ description: "The member of staff's Access e-mail." }),
            language: z.enum(["en", "hi"]),
            going_revision: z
              .union([z.uuid(), z.null()])
              .openapi({ description: "The `revision` of the words going out, as they were read." }),
          })
          .strict()
          .openapi("MessageWordsTest"),
      ),
    },
  },
  responses: {
    204: { description: "On its way" },
    400: errorResponse("invalid_request: fields names to where they have no mobile, or language where none is written"),
    404: errorResponse("not_found: no flow sends it, and ops did not write it"),
    409: errorResponse(
      "superseded: others go out since they were read; number_in_use: the mobile is a client's by now; " +
        "template_awaiting: WhatsApp has not passed the words; not_ready: staging does not message the mobile; " +
        "not_changeable: the message is locked",
    ),
    503: errorResponse("unavailable: messages are off; whatsapp_unavailable: WhatsApp did not take it"),
    504: errorResponse("unconfirmed: WhatsApp did not answer in time, so it may have gone"),
  },
});

const REFUSED = {
  conflict: { code: "superseded" },
  nobody: { code: "invalid_request", fields: ["to"] },
  client: { code: "number_in_use" },
  not_passed: { code: "template_awaiting" },
  no_language: { code: "invalid_request", fields: ["language"] },
  off_allowlist: { code: "not_ready" },
  messages_off: { code: "unavailable" },
  whatsapp_unavailable: { code: "whatsapp_unavailable" },
  unconfirmed: { code: "unconfirmed" },
} as const satisfies Record<
  Exclude<TestOutcome, "sent">,
  { readonly code: ErrorCode; readonly fields?: readonly string[] }
>;

export function registerOpsStepTests(app: App): void {
  app.openapi(testersRoute, async (c) => c.json({ people: await testers(c.env.DB) }, 200));

  app.openapi(testRoute, async (c) => {
    const { config, deps, log, requestId } = c.var;
    const held = await heldMessage({ db: c.env.DB, now: deps.now(), log }, c.req.valid("param").message);
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const { to: typed, language, going_revision: goingRevision } = c.req.valid("json");
    const to = typed.toLowerCase();
    const context = {
      db: c.env.DB,
      messaging: config.settings.messaging,
      provider: deps.messaging,
      log,
      origin: PUBLIC_ORIGIN[config.environment],
    };
    const { message, own } = held;
    const test = { message, copiedFrom: own?.copiedFrom ?? null, language, to, goingRevision };
    const outcome = await sendTest(context, test);
    // The log is the one place a test is kept, so one that may have gone is in it too.
    if (outcome === "sent" || outcome === "unconfirmed") {
      const written = { actor: actorOf(c), requestId, now: deps.now() };
      const subject = { kind: "message_words", id: held.message };
      const detail = { ...idsOf(held.sentBy), to, language, ...(outcome === "sent" ? {} : { delivery: outcome }) };
      await recordAudit(c.env.DB, opsEntry(written, "message_words.test", subject, detail), written.now);
    }
    if (outcome === "sent") return c.body(null, 204);
    const refused = REFUSED[outcome];
    return refuse(c, refused.code, "fields" in refused ? refused.fields : undefined);
  });
}
