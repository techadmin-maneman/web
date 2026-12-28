// The kinds a flow's call may be of, as they are now (docs/decisions/0453-kinds-of-call.md): those approved and not retired,
// each by its approved version, but for the one that answers our line. What changes one is in
// src/domain/calls/call-kind-changes.ts.

import { z } from "zod";
import { storedJson } from "../../lib/stored-json.ts";
import { ANSWERS_OUR_LINE, CallKindShape } from "../../policy/call-kinds.ts";
import type { KindsNow } from "../../policy/flow-kinds.ts";

const Shape = z.object({ finds: CallKindShape.shape.finds, told: CallKindShape.shape.told });

/** A kind a call may be of: what it finds out, and what it is told of the person. */
export interface KindNow extends z.infer<typeof Shape> {
  readonly id: string;
  readonly name: string;
}

/** Every one of them, in their list's order. */
async function kindsToChoose(db: D1Database): Promise<readonly KindNow[]> {
  const { results } = await db
    .prepare(
      `SELECT k.id, k.name, v.shape FROM call_kinds k JOIN call_kind_versions v ON v.kind_id = k.id
       WHERE k.retired_at IS NULL AND k.id <> ?1 AND v.version = (SELECT MAX(a.version) FROM call_kind_versions a
         WHERE a.kind_id = k.id AND a.approved_at IS NOT NULL)
       ORDER BY k.position, k.id`,
    )
    .bind(ANSWERS_OUR_LINE)
    .all<{ readonly id: string; readonly name: string; readonly shape: string }>();
  return results.map(({ id, name, shape }) => ({ id, name, ...storedJson(Shape, shape, "call_kind_versions.shape") }));
}

export interface FlowKinds {
  /** The kinds its calls may be of now, with what each finds out and is told. */
  readonly call_kinds: KindNow[];
  /** Those retired, which words of before may still be of. */
  readonly retired_kinds: Pick<KindNow, "id" | "name">[];
}
/** The kinds as a flow's page reads them. */
export async function kindsOfFlow(db: D1Database): Promise<FlowKinds> {
  const [now, retired] = await Promise.all([
    kindsToChoose(db),
    db
      .prepare("SELECT id, name FROM call_kinds WHERE retired_at IS NOT NULL ORDER BY position, id")
      .all<Pick<KindNow, "id" | "name">>(),
  ]);
  return { call_kinds: [...now], retired_kinds: retired.results };
}

export const kindsNow = async (db: D1Database): Promise<KindsNow> =>
  new Map((await kindsToChoose(db)).map(({ id, finds }) => [id, finds]));

/** Holds while none of these kinds is retired, their IDs in JSON bound at `kinds`. */
export const noneRetiredSql = (kinds: number): string =>
  `NOT EXISTS (SELECT 1 FROM call_kinds k JOIN json_each(?${String(kinds)}) n ON n.value = k.id
               WHERE k.retired_at IS NOT NULL)`;
