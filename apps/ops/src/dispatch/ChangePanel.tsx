// A visit on the board cancelled, closed by hand, or its technician let in past the geofence, each a step of the visit's
// drawer (./BlockDrawer.tsx). Each says what it did as it closes.

import { CancelVisit, CloseVisit } from "../clients/index.ts";
import type { Access } from "../lib/access.ts";
import { changeOf, idOf, nameOf, type BlockJob, type VisitChange } from "./job.ts";
import { LetIn } from "./LetIn.tsx";
import { apiNow } from "@maneman/web-kit/clock";

/** A visit being changed, in a step of its drawer. */
export interface Changing {
  readonly job: BlockJob;
  readonly change: VisitChange | "let_in";
}

/** The change a block's visit takes now, if the person's access reaches it. */
export function changeFor(job: BlockJob, access: Access): VisitChange | null {
  const change = changeOf(job.block, apiNow());
  if (change === "cancel" && access.mayCall("POST /api/visits/{id}/cancel")) return change;
  if (change === "close" && access.mayCall("POST /api/visits/{id}/close")) return change;
  return null;
}

export function ChangePanel({ changing, onClose }: { changing: Changing; onClose: (changed: boolean) => void }) {
  const { job, change } = changing;
  const name = job.block.person?.name ?? nameOf(job);
  if (change === "let_in") return <LetIn visitId={idOf(job)} technician={job.technician.name} onClose={onClose} />;
  if (change === "cancel") return <CancelVisit visitId={idOf(job)} name={name} onClose={onClose} />;
  return <CloseVisit visitId={idOf(job)} name={name} date={job.date} onClose={onClose} />;
}
