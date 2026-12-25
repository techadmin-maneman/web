// A client's hair profile as the agent of a call may be told it (docs/decisions/0461-what-a-call-is-told.md): each column
// by its name, so that their skin and allergies are never read for one.

import { z } from "zod";
import { storedJson } from "../../lib/stored-json.ts";
import { REMEDIES, type Attachment, type Remedy } from "../../policy/hair-profile.ts";

interface Told {
  readonly norwood_stage: string | null;
  readonly base_width_in: number | null;
  readonly base_length_in: number | null;
  readonly colour: string | null;
  readonly grey_percent: number | null;
  readonly density_percent: number | null;
  readonly attachment: Attachment | null;
  readonly transplant_year: number | null;
  /** The patch range they are suited to, as clients read it. */
  readonly product_name: string | null;
}
interface Row extends Told {
  readonly remedies: string | null;
}

const Remedies = z.array(z.enum(REMEDIES));

/** Their latest version; null before one is recorded. */
export async function profileToTell(
  db: D1Database,
  personId: string,
): Promise<(Told & { readonly remedies: readonly Remedy[] }) | null> {
  const row = await db
    .prepare(
      `SELECT h.norwood_stage, h.base_width_in, h.base_length_in, h.colour, h.grey_percent, h.density_percent,
         h.attachment, h.remedies, h.transplant_year, s.name AS product_name
       FROM hair_profiles h LEFT JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
       WHERE h.person_id = ?1 ORDER BY h.created_at DESC, h.rowid DESC LIMIT 1`,
    )
    .bind(personId)
    .first<Row>();
  if (row === null) return null;
  return {
    ...row,
    remedies: row.remedies === null ? [] : storedJson(Remedies, row.remedies, "hair_profiles.remedies"),
  };
}
