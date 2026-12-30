// A technician's SOS on every console screen (docs/decisions/0248-safety.md): a red banner for each not yet handled,
// oldest first, read again every half minute, with whose it is, the visit, when, a map while there is a position, and
// whether they said they are safe. Operations mark one handled, which takes it off.

import { VERBS } from "@maneman/brand/action-icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { hush, say, type Said } from "@maneman/ui/say";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { clockOf } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useEffect, useRef, useState } from "react";
import { mapLink } from "@rules/policy/safety.ts";
import { api, type OpenSos } from "../api.ts";
import { PUT_BACK } from "../content/common.ts";
import { shell } from "../content/shell.ts";
import { useAccess, useAccessSettled } from "../lib/access.ts";
import styles from "./sos-banner.module.css";

const copy = shell.sos;

/** How often the banner asks again: an SOS must reach a screen left open within the minute. */
const READ_EVERY_MS = 30_000;

function OneSos({ sos, mayHandle, onRead }: { sos: OpenSos; mayHandle: boolean; onRead: () => void }) {
  const [busy, once] = useOneAtATime();
  // Said here and not by RefusedPress, which the first load of every page would then carry.
  const refused = useRef<Said | null>(null);
  const handle = (): Promise<void> =>
    once(async () => {
      if (refused.current !== null) hush(refused.current);
      const answer = await api.sosHandled(sos.id);
      // Gone from the open ones: somebody else has handled it. An Undo's words name no page to look at, and this has none.
      if (!answer.ok && answer.code !== "not_found") {
        const words = `${sos.technician.name}: ${errorText(PUT_BACK, answer)}`;
        const again = answer.code === "not_permitted" ? undefined : () => void handle();
        refused.current = say({ words, tone: "failed", again });
      }
      onRead();
    });
  return (
    <div className={styles.sos} role="alert">
      <div className={styles.what}>
        <p className={styles.title}>{copy.title(sos.technician.name, clockOf(sos.sent_at))}</p>
        <p className={styles.line}>
          {sos.visit === null ? copy.noVisit : copy.visit(sos.visit.client_name, clockOf(sos.visit.starts_at))}
          {" · "}
          {sos.safe_at === null ? copy.call : copy.safe(clockOf(sos.safe_at))}
        </p>
      </div>
      <div className={styles.actions}>
        {sos.position === null ? (
          <span className={styles.line}>{copy.noMap}</span>
        ) : (
          <ButtonLink
            variant="secondary"
            size="small"
            href={mapLink(sos.position)}
            icon={VERBS.map}
            target="_blank"
            rel="noopener noreferrer"
          >
            {copy.map(clockOf(sos.position.at))}
          </ButtonLink>
        )}
        {mayHandle && (
          <Button variant="primary" size="small" busy={busy} onClick={() => void handle()}>
            {copy.handled}
          </Button>
        )}
      </div>
    </div>
  );
}

export function SosBanner() {
  const access = useAccess();
  // Not before whoami has said who may: a Finance or Care person's every page was refused it once.
  const mayRead = useAccessSettled() && access.mayCall("GET /api/sos");
  const mayHandle = access.mayCall("POST /api/sos/{id}/handled");
  const [open, setOpen] = useState<readonly OpenSos[]>([]);
  const read = useCallback(async () => {
    const answer = await api.openSos();
    if (answer.ok) setOpen(answer.body.open);
  }, []);
  useEffect(() => {
    // Only for those it is shown to: Operations, each for their own cities' technicians.
    if (!mayRead) return undefined;
    const ask = () => {
      read().catch(() => undefined);
    };
    ask();
    const timer = setInterval(ask, READ_EVERY_MS);
    return () => {
      clearInterval(timer);
    };
  }, [read, mayRead]);
  if (open.length === 0) return null;
  return (
    <div className={styles.banner}>
      {open.map((sos) => (
        <OneSos key={sos.id} sos={sos} mayHandle={mayHandle} onRead={() => void read()} />
      ))}
    </div>
  );
}
