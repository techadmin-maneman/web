// A technician's SOS on every console screen (docs/decisions/0248-safety.md): a red banner for each not yet handled,
// oldest first, read again every half minute, with whose it is, the visit, when, a map while there is a position, and
// whether they said they are safe. Operations mark one handled, which takes it off; one that was not is said by the
// technician's name.

import { VERBS } from "@maneman/brand/action-icons";
import { GLYPHS } from "@maneman/brand/icons";
import { Banner } from "@maneman/ui/Banner";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { clockOf } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useEffect, useRef, useState } from "react";
import { mapLink } from "@rules/policy/safety.ts";
import { api, type OpenSos } from "../api.ts";
import { PUT_BACK } from "../content/put-back.ts";
import { shell } from "../content/shell.ts";
import { useAccess, useAccessSettled } from "../lib/access.ts";
import styles from "./shell.module.css";

const copy = shell.sos;

/** How often the banner asks again: an SOS must reach a screen left open within the minute. */
const READ_EVERY_MS = 30_000;

/** What it is about: the visit, that their phone gave no place, and whether they are safe. */
function aboutWords({ visit, position, safe_at: safeAt }: OpenSos): string {
  return [
    visit === null ? copy.noVisit : copy.visit(visit.client_name, clockOf(visit.starts_at)),
    ...(position === null ? [copy.noMap] : []),
    safeAt === null ? copy.call : copy.safe(clockOf(safeAt)),
  ].join(" · ");
}

function OneSos({ sos, mayHandle, onRead }: { sos: OpenSos; mayHandle: boolean; onRead: () => Promise<void> }) {
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const handle = () =>
    once(async () => {
      setRefused(null);
      const answer = await api.sosHandled(sos.id);
      // Not found among the open ones: somebody else has handled it.
      const isHandled = answer.ok || answer.code === "not_found";
      if (!isHandled) setRefused(errorText(PUT_BACK, answer));
      // The strip goes, and its button with it, so the keyboard goes on from the page.
      else if (document.activeElement === button.current) document.getElementById("content")?.focus();
      await onRead();
    });
  return (
    <>
      <Banner
        tone="red"
        icon={GLYPHS.warning}
        role="alert"
        title={copy.title(sos.technician.name, clockOf(sos.sent_at))}
        className={styles.strip}
        action={
          sos.position === null && !mayHandle ? undefined : (
            <>
              {sos.position !== null && (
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
                <Button ref={button} variant="primary" size="small" busy={busy} onClick={() => void handle()}>
                  {copy.handled}
                </Button>
              )}
            </>
          )
        }
      >
        {aboutWords(sos)}
      </Banner>
      <RefusedPress row={sos.technician.name} said={refused} again={() => void handle()} />
    </>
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
    <>
      {open.map((sos) => (
        <OneSos key={sos.id} sos={sos} mayHandle={mayHandle} onRead={read} />
      ))}
    </>
  );
}
