// A technician's state on the roster, as the redesign's Status column draws it: in training, away on leave today, their
// kit short for the visits already allotted to them
// (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md), or working. And their pay grade, read from pay's own route for those whose access gives grades
// (docs/decisions/0307-the-people-rulings.md); nobody else sees one.

import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { NoValue } from "@maneman/ui/NoValue";
import { useLoad } from "@maneman/ui/useLoad";
import { useMemo } from "react";
import type { Leave, StockDemand, TechnicianPay, TechnicianSummary } from "../api.ts";
import { technicians } from "../content.ts";
import { useAccess, useAccessSettled } from "../lib/access.ts";
import { stockApi } from "../stock/index.ts";
import { technicianPayApi } from "../technician-pay/index.ts";
import { inTraining } from "@rules/policy/training.ts";

export type RosterState = "training" | "away" | "kit_short" | "working" | "unread";

/** A row of the roster: who they are, and the leave they are down for. */
type Row = TechnicianSummary & { readonly leave?: readonly Leave[] };

/**
 * Their state today, the first that holds: in training (through the day it ends, as booking reads it), away, kit
 * short, else working. Unread where the kits couldn't be read (`short` null), since a kit short
 * would not show.
 */
export function stateOf(row: Row, today: string, short: ReadonlySet<string> | null): RosterState {
  if (inTraining(row.training_end_date, today)) return "training";
  if ((row.leave ?? []).some((leave) => leave.from <= today && today <= leave.to)) return "away";
  if (short === null) return "unread";
  if (short.has(row.id)) return "kit_short";
  return "working";
}

/** Kit short is to act on, in the red the Kit tab draws it; away and in training to look at, as the head draws them. */
const TONES: Readonly<Record<Exclude<RosterState, "unread">, BadgeTone>> = {
  working: "done",
  away: "attention",
  kit_short: "warning",
  training: "attention",
};

export function StateBadge({ state }: { state: RosterState }) {
  if (state === "unread") return <NoValue />;
  return <Badge tone={TONES[state]}>{technicians.states[state]}</Badge>;
}

/** One stock code a kit is short of for its technician's visits already allotted. */
export type KitShort = StockDemand["kits_short"][number];

export interface KitShortfalls {
  /** Each technician's shortfalls by their id; empty until read, and where the person may not see stock. */
  readonly byTechnician: ReadonlyMap<string, readonly KitShort[]>;
  /** Not asked, where the person may not see stock; or the read's state, a failure leaving what is short unknown. */
  readonly state: "unasked" | "loading" | "failed" | "loaded";
  readonly retry: () => void;
}

/** What each technician's kit is short of for the visits already allotted to them; nothing read without access. */
export function useKitShortfalls(): KitShortfalls {
  const access = useAccess();
  const settled = useAccessSettled();
  const mayRead = settled && access.mayCall("GET /api/stock/demand");
  const [loaded, retry] = useLoad<StockDemand>(readOf(settled, mayRead, stockApi.demand));
  return useMemo(() => {
    const byTechnician = new Map<string, KitShort[]>();
    if (loaded.state === "loaded") {
      for (const short of loaded.value.kits_short) {
        byTechnician.set(short.technician_id, [...(byTechnician.get(short.technician_id) ?? []), short]);
      }
    }
    return { byTechnician, state: mayRead ? loaded.state : "unasked", retry };
  }, [loaded, mayRead, retry]);
}

/**
 * The technicians whose kit is short for the visits already allotted to them, by their id; null where the kits
 * couldn't be read, with the way to read them again.
 */
export function useKitsShort(): { readonly short: ReadonlySet<string> | null; readonly retry: () => void } {
  const { byTechnician, state, retry } = useKitShortfalls();
  return useMemo(
    () => ({ short: state === "failed" ? null : new Set(byTechnician.keys()), retry }),
    [byTechnician, state, retry],
  );
}

/**
 * Each technician's grade by their id, null where they have none, for those whose access gives grades; a technician
 * outside the person's reach for pay is not in it. Null for everyone else, and until read.
 */
export function useGrades(): ReadonlyMap<string, string | null> | null {
  const access = useAccess();
  const settled = useAccessSettled();
  const mayRead = settled && access.mayCall("GET /api/technician-pay");
  const [loaded] = useLoad<TechnicianPay>(readOf(settled, mayRead, technicianPayApi.technicianPay));
  return useMemo(() => {
    if (!mayRead || loaded.state !== "loaded") return null;
    const names = new Map(loaded.value.grades.map((grade) => [grade.id, grade.name]));
    return new Map(
      loaded.value.technicians.map(
        (each) => [each.id, each.grade_id === null ? null : (names.get(each.grade_id) ?? null)] as const,
      ),
    );
  }, [mayRead, loaded]);
}

/** A read the person may not make, answered at once as refused, so nothing is asked of the API. */
const unread = () => Promise.resolve({ ok: false as const, status: 403, requestId: null });

/**
 * Until whoami answers, a read that answers nothing: a read kept showing what it last answered until the next does, so
 * one refused at once before access settled would show as failed while the real read ran.
 */
const waiting = () => new Promise<never>(() => undefined);

/** The read to make: none till access settles, then the read itself where the person may make it, else refused. */
function readOf<T>(settled: boolean, mayRead: boolean, read: () => Promise<T>) {
  if (!settled) return waiting;
  return mayRead ? read : unread;
}
