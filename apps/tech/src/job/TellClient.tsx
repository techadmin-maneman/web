// Navigate, Call and Message on the job (docs/prompts/tech-redesign.md, "Job"), each a tile. Message opens the sheet of
// words (./TellNext.tsx); what the API sent of them shows beneath as "Sent: …". A client who takes no WhatsApp updates is
// called instead.

import { GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { useState } from "react";
import { firstNameOf } from "@rules/lib/names.ts";
import type { Job } from "../api.ts";
import { job as copy } from "../content.ts";
import { callLink, wayTo } from "../lib/navigate.ts";
import { useHolds } from "../lib/still.ts";
import { toldOf } from "../store/told.ts";
import { typeLook } from "@maneman/ui/type";
import { type Sent, takesUpdates } from "./MessageSheet.tsx";
import { TellNext } from "./TellNext.tsx";
import type { SheetNews } from "./useJobPage.ts";
import styles from "./tell-client.module.css";

export function TellClient({ job, sheets }: { job: Job; sheets: SheetNews }) {
  const [open, setOpen] = useState(false);
  useHolds(open, sheets.onSheet);
  const [sent, setSent] = useState<Sent>(() => toldOf(job.id));
  const client = job.client;
  const who = client === null ? null : firstNameOf(client.name);
  const message = client !== null && takesUpdates(job);
  const last = sent.running_late ?? sent.on_the_way;
  return (
    <>
      <div className={styles.actions}>
        {job.address !== null && (
          // A new tab, so a technician who has taken the route back still has the app open behind it.
          <ButtonLink
            variant="secondary"
            size="action"
            className={styles.tile}
            href={wayTo(job.address)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon d={GLYPHS.navigate} size="md" />
            <span>{copy.navigate}</span>
          </ButtonLink>
        )}
        {client !== null && who !== null && (
          <ButtonLink
            variant="secondary"
            size="action"
            className={styles.tile}
            href={callLink(client.mobile)}
            aria-label={copy.call(who)}
          >
            <Icon d={GLYPHS.phone} size="md" />
            <span>{copy.callShort}</span>
          </ButtonLink>
        )}
        {message && who !== null && (
          <Button
            variant="secondary"
            size="action"
            className={styles.tile}
            aria-label={copy.message(who)}
            onClick={() => {
              setOpen(true);
            }}
          >
            <Icon d={GLYPHS.bubble} size="md" />
            <span>{copy.messageShort}</span>
          </Button>
        )}
      </div>
      {client !== null && who !== null && !client.whatsapp && job.progress.outcome === null && (
        <p className={typeLook("secondary", styles.said)}>{copy.tell.noWhatsApp(who)}</p>
      )}
      {last !== undefined && client?.whatsapp !== false && (
        // Read out as it goes by the message at the foot (./TellNext.tsx), so not again here.
        <p className={typeLook("secondary", styles.said)}>{copy.tell.sent(last.words)}</p>
      )}
      {open && who !== null && (
        <TellNext
          telling={{ job, who }}
          isChanged={sheets.change !== null}
          events={sheets.events}
          offline={sheets.offline}
          sent={sent}
          onWent={(preset, words) => {
            setSent((was) => ({ ...was, [preset]: { words, at: new Date().toISOString() } }));
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
