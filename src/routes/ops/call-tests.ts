// "Send a test" of a flow's call, behind Access (Growth; docs/decisions/0441-calls-in-the-flows.md): the approved words
// rung on one of the team, and what came of it while its drawer is open. A number is never told or taken here, and the
// call is kept nowhere (src/domain/calls/test-calls.ts).

import { z } from "@hono/zod-openapi";
import { placeTestCall, readTestCall, type TestCall } from "../../domain/calls/test-calls.ts";
import { opsEntry, recordAudit } from "../../domain/platform/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse, type ErrorCode } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { TOLD_RESULTS } from "../../policy/calls.ts";
import { ASK_TYPES } from "../../policy/flows.ts";
import { callParams, heldCall, writtenBy } from "./call-words.ts";

const PATH = "/api/flows/{id}/calls/{step}/test";

const placeRoute = opsRoute({
  method: "post",
  path: PATH,
  summary: "Ring one of the team with a call's approved words. No client's record or count has it",
  request: {
    params: callParams,
    body: {
      required: true,
      ...json(
        z
          .object({
            to: z.email().max(254).openapi({ description: "The member of staff's Access e-mail." }),
            language: z.enum(["en", "hi"]),
            revision: z.uuid().openapi({ description: "The `revision` of the approved words, as they were read." }),
          })
          .strict()
          .openapi("CallWordsTest"),
      ),
    },
  },
  responses: {
    200: {
      description: "What came of placing it",
      ...json(
        z
          .object({
            state: z.enum(["calling", "not_placed", "not_known"]).openapi({
              description: "not_known: no answer came, so they may be ringing, and it is not placed again.",
            }),
            call: z.union([z.string(), z.null()]).openapi({ description: "What reading it back names." }),
          })
          .strict()
          .openapi("TestCallPlaced"),
      ),
    },
    400: errorResponse("invalid_request: fields names to where they have no mobile"),
    404: errorResponse("not_found: there is no such flow"),
    409: errorResponse(
      "superseded: other words stand since they were read, or none are approved; number_in_use: the mobile is a " +
        "client's by now; not_ready: staging does not call the mobile; not_changeable: the call is locked",
    ),
    503: errorResponse("unavailable: calls are off"),
  },
});

const readRoute = opsRoute({
  method: "get",
  path: `${PATH}/{call}`,
  summary: "What a test of a call has come to",
  request: { params: callParams.extend({ call: z.string().min(1).max(200) }) },
  responses: {
    200: {
      description: "Still calling, or how it ended",
      ...json(
        z
          .union([
            z.object({ state: z.literal("calling") }).strict(),
            z
              .object({
                state: z.literal("ended"),
                result: z.enum(TOLD_RESULTS),
                seconds: z.number(),
                note: z.union([z.string(), z.null()]),
                found: z.array(
                  z
                    .object({
                      name: z.string(),
                      type: z.enum(ASK_TYPES),
                      answer: z.union([z.string(), z.number(), z.boolean(), z.null()]),
                    })
                    .strict(),
                ),
                transcript: z.array(z.object({ who: z.enum(["assistant", "person"]), said: z.string() }).strict()),
              })
              .strict(),
          ])
          .openapi("TestCallNow"),
      ),
    },
    404: errorResponse("not_found: it is no test of this call"),
    503: errorResponse("unavailable: calls are off"),
  },
});

const REFUSED = {
  calls_off: { code: "unavailable" },
  conflict: { code: "superseded" },
  nobody: { code: "invalid_request", fields: ["to"] },
  client: { code: "number_in_use" },
  off_allowlist: { code: "not_ready" },
} as const satisfies Record<
  Extract<TestCall, { state: "refused" }>["why"],
  { readonly code: ErrorCode; readonly fields?: readonly string[] }
>;

export function registerOpsCallTests(app: App): void {
  app.openapi(placeRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const { to: typed, language, revision } = c.req.valid("json");
    const to = typed.toLowerCase();
    const { config, deps, log } = c.var;
    const context = { db: c.env.DB, provider: deps.calling, settings: config.settings.calling, log };
    const { flow, step } = held;
    const placed = await placeTestCall(context, { flow, step, to, language, revision });
    if (placed.state === "refused") {
      const refused = REFUSED[placed.why];
      return refuse(c, refused.code, "fields" in refused ? refused.fields : undefined);
    }
    const written = writtenBy(c);
    const detail = { step, to, language, state: placed.state };
    await recordAudit(
      c.env.DB,
      opsEntry(written, "call_words.test", { kind: "call_words", id: flow }, detail),
      written.now,
    );
    return c.json({ state: placed.state, call: placed.state === "calling" ? placed.id : null }, 200);
  });

  app.openapi(readRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    const provider = c.var.deps.calling;
    if (provider === null) return refuse(c, "unavailable");
    const { flow, step } = held;
    const now = await readTestCall({ db: c.env.DB, provider }, { flow, step, call: c.req.valid("param").call });
    if (now === null) return refuse(c, "not_found");
    if (now.state === "calling") return c.json({ state: now.state }, 200);
    const found = now.found.map((each) => ({ ...each }));
    const transcript = now.transcript.map(({ who, said }) => ({ who, said }));
    return c.json({ ...now, found, transcript }, 200);
  });
}
