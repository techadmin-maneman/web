// Which flows use a kind of call, and which of them branch on an answer it would lose. A step that calls names its kind
// as `call_kind`. A flow is looked at in the version in force and in its draft. Each is asked in SQL, so a write that
// depends on the answer asks it again as it is made.

/** A flow as a refusal names it. */
export interface FlowNamed {
  readonly id: string;
  readonly name: string;
}

/** The steps of each flow as it stands and as it is drafted; a version that cannot be read has none. */
const STEPS = `flows f JOIN flow_versions v ON v.flow_id = f.id
  JOIN json_each(CASE WHEN json_valid(v.definition) THEN v.definition ELSE '{}' END, '$.steps') s
  WHERE v.version >= COALESCE((SELECT max(i.version) FROM flow_versions i
                                WHERE i.flow_id = f.id AND i.live_at IS NOT NULL), 0)`;

/** The flows with a step that calls by a kind, its ID bound at `kind`. */
export const usesSql = (kind: number): string =>
  `SELECT f.id, f.name FROM ${STEPS} AND json_extract(s.value, '$.call_kind') = ?${String(kind)}`;

/**
 * The flows with a branch on an answer of a kind's that is lost: the kind's ID bound at `kind`, and at `lost` the
 * answers as `answersLost` gives them (src/policy/call-kinds.ts), in JSON.
 */
export const branchesSql = (kind: number, lost: number): string =>
  `${usesSql(kind)} AND EXISTS (
     SELECT 1 FROM json_tree(v.definition) c JOIN json_each(?${String(lost)}) l
     WHERE c.type = 'object'
       AND CASE WHEN c.type = 'object' THEN json_extract(c.value, '$.step') END = json_extract(s.value, '$.id')
       AND CASE WHEN c.type = 'object' THEN json_extract(c.value, '$.answer') END = json_extract(l.value, '$.key')
       AND (json_extract(l.value, '$.choices') IS NULL
            OR CASE WHEN c.type = 'object' THEN json_extract(c.value, '$.is') END
               IN (SELECT value FROM json_each(l.value, '$.choices'))))`;

const namedOnce = async (statement: D1PreparedStatement): Promise<readonly FlowNamed[]> => {
  const { results } = await statement.all<FlowNamed>();
  return [...new Map(results.map((flow) => [flow.id, flow])).values()];
};

/** The flows that use a kind, drafts included. */
export const flowsUsing = (db: D1Database, kind: string): Promise<readonly FlowNamed[]> =>
  namedOnce(db.prepare(`${usesSql(1)} ORDER BY f.position, f.id`).bind(kind));

/** The flows that branch on what a version of a kind would take out. */
export const flowsBranchingOn = (db: D1Database, kind: string, lost: string): Promise<readonly FlowNamed[]> =>
  namedOnce(db.prepare(`${branchesSql(1, 2)} ORDER BY f.position, f.id`).bind(kind, lost));

/** The kind of call a flow's step names, as it is drafted or, with no draft, as it stands; null where it names none. */
export const kindOfStep = (
  db: D1Database,
  { flow, step }: { readonly flow: string; readonly step: string },
): Promise<string | null> =>
  db
    .prepare(
      `SELECT json_extract(s.value, '$.call_kind') AS kind FROM ${STEPS}
         AND f.id = ?1 AND json_extract(s.value, '$.id') = ?2 ORDER BY v.version DESC LIMIT 1`,
    )
    .bind(flow, step)
    .first<string>("kind");
