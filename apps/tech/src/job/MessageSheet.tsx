// The words a technician may send a visit's client on WhatsApp, from our number (docs/decisions/0145-technician-presets.md):
// the minutes, then "On my way, 20 min" or "Running 20 min late". Each goes once.

import { Button } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { Sheet } from "@maneman/ui/Sheet";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { typeLook } from "@maneman/ui/type";
import { usePressed } from "@maneman/ui/usePressed";
import { useState } from "react";
import type { Job } from "../api.ts";
import { job as copy } from "../content.ts";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";
import { clock } from "../lib/when.ts";
import { queue, type Queued, replay } from "../store/outbox.ts";
import styles from "./tell-client.module.css";

type Preset = "on_the_way" | "running_late";

export type Sent = Readonly<Partial<Record<Preset, { readonly words: string; readonly at: string }>>>;

export type OnSent = (preset: Preset, words: string, kept: Queued, pressed: number) => void;

const MINUTES = [10, 20, 30, 45, 60] as const;

/** Whether the client can be sent a word from the job: not once the technician is at the door, nor after the close. */
export const takesUpdates = (job: Job): boolean =>
  job.client?.whatsapp === true && job.progress.outcome === null && job.progress.checked_in_at === null;

export function MessageSheet({
  job,
  who,
  startsAt,
  sent,
  isChanged,
  whyNot,
  onSent,
  onClose,
}: {
  readonly job: Job;
  readonly who: string;
  /** The visit's start as Message was pressed: a word goes only while it is still that. */
  readonly startsAt: string;
  readonly sent: Sent;
  readonly isChanged: boolean;
  readonly whyNot: string | null;
  readonly onSent: OnSent;
  readonly onClose: () => void;
}) {
  const [minutes, setMinutes] = useState<number>(20);
  const [busy, keep] = useSheetKeeps(onClose);
  const tell = (preset: Preset, words: string) =>
    keep(async () => {
      const pressed = Date.now();
      const kept = await queue("update", job.id, { preset, minutes }, startsAt);
      void replay();
      onSent(preset, words, kept, pressed);
    });
  const pressed = usePressed(busy);
  const word = (preset: Preset, words: string) => {
    const at = sent[preset]?.at;
    return (
      <Button
        variant={preset === "on_the_way" ? "primary" : "secondary"}
        size="action"
        className={styles.word}
        {...pressed(preset, () => void tell(preset, words), at !== undefined || isChanged || whyNot !== null)}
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
        {isChanged && <Refusal said={copy.changed.title} />}
        {whyNot !== null && !isChanged && (
          <p className={typeLook("secondary", styles.said)} role="status">
            {whyNot}
          </p>
        )}
        <ToggleGroup className={styles.minutes} label={copy.tell.minutes}>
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
        </ToggleGroup>
      </div>
    </Sheet>
  );
}
