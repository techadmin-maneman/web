// A technician's state on the roster, as the redesign's Status column draws it: in training, away on leave today, their
// kit short for the visits allotted ahead (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md),
// or working. And their pay grade, read from pay's own route for those whose access gives grades
// (docs/decisions/0307-the-people-rulings.md); nobody else sees one.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { useLoad } from "@maneman/ui/useLoad";
import { useMemo } from "react";
import type { Leave, StockDemand, TechnicianPay, TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { stockApi } from "../stock/index.ts";
import { technicianPayApi } from "../technician-pay/index.ts";

export type RosterState = "training" | "away" | "kit_short" | "working";

/** A row of the roster: who they are, and the leave they are down for. */
type Row = TechnicianSummary & { readonly leave?: readonly Leave[] };

/** Their state today, the first that holds: in training, away, kit short, else working. */
export function stateOf(row: Row, today: string, short: ReadonlySet<string>): RosterState {
  if (row.training_end_date !== null && row.training_end_date >= today) return "training";
  if ((row.leave ?? []).some((leave) => leave.from <= today && today <= leave.to)) return "away";
  if (short.has(row.id)) return "kit_short";
  return "working";
}

const TONES: Readonly<Record<RosterState, BadgeTone>> = {
  working: "done",
  away: "neutral",
  kit_short: "attention",
  training: "warning",
};

export function StateBadge({ state }: { state: RosterState }) {
  return <Badge tone={TONES[state]}>{technicians.states[state]}</Badge>;
}

/** One stock code a kit is short of for its technician's visits allotted ahead. */
export type KitShort = StockDemand["kits_short"][number];

/**
 * What each technician's kit is short of for the visits allotted ahead, by their id; nothing read where the person may
 * not see stock.
 */
export function useKitShortfalls(): ReadonlyMap<string, readonly KitShort[]> {
  const mayRead = useAccess().mayCall("GET /api/stock/demand");
  const [loaded] = useLoad<StockDemand>(mayRead ? stockApi.demand : unread);
  return useMemo(() => {
    const byTechnician = new Map<string, KitShort[]>();
    if (loaded.state !== "loaded") return byTechnician;
    for (const short of loaded.value.kits_short) {
      byTechnician.set(short.technician_id, [...(byTechnician.get(short.technician_id) ?? []), short]);
    }
    return byTechnician;
  }, [loaded]);
}

/** The technicians whose kit is short for the visits allotted ahead. */
export function useKitsShort(): ReadonlySet<string> {
  const shortfalls = useKitShortfalls();
  return useMemo(() => new Set(shortfalls.keys()), [shortfalls]);
}

/** Each technician's grade by their id, for those whose access gives grades; null for everyone else. */
export function useGrades(): ReadonlyMap<string, string> | null {
  const access = useAccess();
  const mayRead = access.mayCall("GET /api/technician-pay");
  const [loaded] = useLoad<TechnicianPay>(mayRead ? technicianPayApi.technicianPay : unread);
  return useMemo(() => {
    if (!mayRead || loaded.state !== "loaded") return null;
    const names = new Map(loaded.value.grades.map((grade) => [grade.id, grade.name]));
    return new Map(
      loaded.value.technicians.flatMap((each) => {
        const name = each.grade_id === null ? undefined : names.get(each.grade_id);
        return name === undefined ? [] : [[each.id, name] as const];
      }),
    );
  }, [mayRead, loaded]);
}

/** A read the person may not make, answered at once as refused, so nothing is asked of the API. */
const unread = () => Promise.resolve({ ok: false as const, status: 403, requestId: null });
