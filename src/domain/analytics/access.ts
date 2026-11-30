// Who may read what in the reporting copy (docs/decisions/0154-targets-and-reporting-access.md): each department each
// member of staff let into the console works in, at their highest level in its areas, at each place a role of theirs
// is given, so Zoho Analytics can share each dashboard to them filtered to their places. Someone taken off the Staff
// list, or switched off, leaves it the same night.

import { DEPARTMENTS, LEVELS, type Department, type Level } from "../../policy/access.ts";
import { AREAS, type Area } from "../../policy/areas.ts";
import { DEPARTMENT_AREAS } from "../../policy/decide.ts";
import { BUILT_IN_ROLES, type RoleLevels } from "../../policy/roles.ts";
import type { TableRows } from "../../providers/warehouse/index.ts";

type AccessRow = {
  readonly email: string;
  readonly department: string;
  readonly level: Level;
  readonly geography: string;
  readonly place: string;
};

/**
 * Each department's areas, as DEPARTMENT_AREAS has them, but Admin's: Settings · Team and System, which only Admin's own
 * work reaches, so a role that changes one page of Settings is not shared Admin's dashboards.
 */
const SHARED_BY: Readonly<Record<Department, readonly Area[]>> = {
  ...DEPARTMENT_AREAS,
  admin: ["settings_team", "settings_system"],
};

type HeldRow = { email: string; role: string; geography: string; place: string | null };
type LevelRow = { role_id: string; area: string; level: string };

const higher = (one: Level | undefined, other: Level): Level =>
  one !== undefined && LEVELS.indexOf(one) >= LEVELS.indexOf(other) ? one : other;

/** Each role's levels: a built-in one's from the release, one of the business's own from its rows. */
function levelsOf(role: string, rows: readonly LevelRow[]): RoleLevels {
  if (Object.hasOwn(BUILT_IN_ROLES, role)) return BUILT_IN_ROLES[role as keyof typeof BUILT_IN_ROLES].levels;
  const levels: Partial<Record<Area, Level>> = {};
  for (const row of rows.filter((each) => each.role_id === role)) {
    const area = AREAS.find((each) => each === row.area);
    const level = LEVELS.find((each) => each === row.level);
    if (area !== undefined && level !== undefined) levels[area] = level;
  }
  return levels;
}

export async function accessRows(db: D1Database): Promise<TableRows> {
  const [held, levelRows] = await Promise.all([
    db
      .prepare(
        `SELECT r.email, r.role, r.geography, r.place FROM staff_roles r
         JOIN staff s ON s.email = r.email WHERE s.active = 1 ORDER BY r.email, r.given_at, r.id`,
      )
      .all<HeldRow>(),
    db.prepare("SELECT role_id, area, level FROM role_levels").all<LevelRow>(),
  ]);
  const rows = new Map<string, AccessRow>();
  for (const each of held.results) {
    const levels = levelsOf(each.role, levelRows.results);
    const place = each.place ?? "";
    for (const department of DEPARTMENTS) {
      const reached = SHARED_BY[department].flatMap((area) => levels[area] ?? []);
      if (reached.length === 0) continue;
      const key = `${each.email}|${department}|${each.geography}|${place}`;
      const level = reached.reduce((best, one) => higher(best, one));
      rows.set(key, {
        email: each.email,
        department,
        level: higher(rows.get(key)?.level, level),
        geography: each.geography,
        place,
      });
    }
  }
  return {
    table: "access",
    key: ["email", "department", "geography", "place"],
    stamped: false,
    rows: [...rows.values()],
  };
}
