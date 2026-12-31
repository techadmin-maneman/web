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
import { typeLook } from "@maneman/ui/type";
import { takesUpdates } from "./MessageSheet.tsx";
import { TellNext } from "./TellNext.tsx";
import type { SheetNews } from "./useJobPage.ts";
import styles from "./tell-client.module.css";
import { useWent, wordsOf } from "./words.ts";

export function TellClient({ job, sheets }: { job: Job; sheets: SheetNews }) {
  const [open, setOpen] = useState(false);
  useHolds(open, sheets.onSheet);
  const client = job.client;
  const who = client === null ? null : firstNameOf(client.name);
  const message = client !== null && takesUpdates(job) && !sheets.isBegun;
  const went = useWent(job.id, job.starts_at);
  const last = went === undefined ? null : wordsOf(went.word);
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
      {last !== null && client?.whatsapp !== false && (
        // Read out as it goes by the message at the foot (./words.ts), so not again here.
        <p className={typeLook("secondary", styles.said)}>{copy.tell.sent(last)}</p>
      )}
      {open && who !== null && (
        <TellNext
          telling={{ job, who, startsAt: job.starts_at }}
          isChanged={sheets.change !== null}
          events={sheets.events}
          offline={sheets.offline}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
