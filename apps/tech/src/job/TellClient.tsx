// Navigate, Call and Message on the job (docs/prompts/tech-redesign.md, "Job"), each a tile. Message opens a sheet:
// pick the minutes, then "On my way, 20 min" or "Running 20 min late", sent to the client on WhatsApp from our number
// (docs/decisions/0145-technician-presets.md). Each goes once; what went shows beneath as "Sent: …". A client who
// takes no WhatsApp updates is called instead.

import { GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { Sheet } from "@maneman/ui/Sheet";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { usePressed } from "@maneman/ui/usePressed";
import { useState } from "react";
import { firstNameOf } from "@rules/lib/names.ts";
import type { Job } from "../api.ts";
import { job as copy } from "../content.ts";
import { callLink, wayTo } from "../lib/navigate.ts";
import { type OnSheet, useHolds } from "../lib/still.ts";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";
import { clock } from "../lib/when.ts";
import { queue, type Queued, replay } from "../store/outbox.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./tell-client.module.css";

type Preset = "on_the_way" | "running_late";

/** What was sent, by preset: its words and when. */
export type Sent = Readonly<Partial<Record<Preset, { readonly words: string; readonly at: string }>>>;

/** A word the phone has kept to send, with the queue's own record of it. */
export type OnSent = (preset: Preset, words: string, kept: Queued) => void;

const MINUTES = [10, 20, 30, 45, 60] as const;

/** Whether the client can be sent a word from the job: not once the technician is at the door, nor after the close. */
export const takesUpdates = (job: Job): boolean =>
  job.client?.whatsapp === true && job.progress.outcome === null && job.progress.checked_in_at === null;

/** The sheet of words to send the client, from the job and from Today's next job alike. */
export function MessageSheet({
  job,
  who,
  sent,
  whyNot = null,
  onSent,
  onClose,
}: {
  readonly job: Job;
  readonly who: string;
  readonly sent: Sent;
  /** Why no word can go now, said above them; null where one can. */
  readonly whyNot?: string | null;
  readonly onSent: OnSent;
  readonly onClose: () => void;
}) {
  const [minutes, setMinutes] = useState<number>(20);
  const [busy, keep] = useSheetKeeps(onClose);
  const tell = (preset: Preset, words: string) =>
    keep(async () => {
      const kept = await queue("update", job.id, { preset, minutes });
      void replay();
      onSent(preset, words, kept);
    });
  const pressed = usePressed(busy);
  const word = (preset: Preset, words: string) => {
    const at = sent[preset]?.at;
    return (
      <Button
        variant={preset === "on_the_way" ? "primary" : "secondary"}
        size="action"
        className={styles.word}
        {...pressed(preset, () => void tell(preset, words), at !== undefined || whyNot !== null)}
      >
        {at === undefined ? words : copy.tell.sentAt(clock(at))}
      </Button>
    );
  };
  return (
    <Sheet
      title={copy.tell.title(who)}
      closeLabel={copy.tell.close}
      held={busy}
      foot={
        <div className={styles.words}>
          {word("on_the_way", copy.tell.onTheWay(minutes))}
          {word("running_late", copy.tell.late(minutes))}
        </div>
      }
      onClose={onClose}
    >
      <div className={styles.panel}>
        {whyNot !== null && (
          <p className={typeLook("secondary", styles.said)} role="status">
            {whyNot}
          </p>
        )}
        <div className={styles.minutes} role="group" aria-label={copy.tell.minutes}>
          {MINUTES.map((each) => (
            <ToggleButton
              key={each}
              className={styles.minute}
              pressed={each === minutes}
              onClick={() => {
                setMinutes(each);
              }}
            >
              {copy.tell.minute(each)}
            </ToggleButton>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

/** Navigate, Call and Message, each a tile; Message opens the sheet of words to send, and says what went. */
export function TellClient({ job, onSheet }: { job: Job; onSheet: OnSheet }) {
  const [open, setOpen] = useState(false);
  useHolds(open, onSheet);
  const [sent, setSent] = useState<Sent>({});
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
        <p className={typeLook("secondary", styles.said)} role="status">
          {copy.tell.sent(last.words)}
        </p>
      )}
      {open && who !== null && (
        <MessageSheet
          job={job}
          who={who}
          sent={sent}
          onSent={(preset: Preset, words: string) => {
            setSent((was) => ({ ...was, [preset]: { words, at: new Date().toISOString() } }));
            setOpen(false);
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
