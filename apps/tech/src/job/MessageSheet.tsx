// The words a technician may send a visit's client on WhatsApp, from our number (docs/decisions/0145-technician-presets.md):
// the minutes, then "On my way, 20 min" or "Running 20 min late". One that just went is not sent again.

import { Button } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { Sheet } from "@maneman/ui/Sheet";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { typeLook } from "@maneman/ui/type";
import { usePressed } from "@maneman/ui/usePressed";
import { useMinute } from "@maneman/ui/useMinute";
import { useState } from "react";
import type { EventBody, Job } from "../api.ts";
import { job as copy } from "../content.ts";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";
import { clock } from "../lib/when.ts";
import { queue, type Queued, replay } from "../store/outbox.ts";
import { pressedHere } from "../store/words.ts";
import styles from "./tell-client.module.css";
import { useWent } from "./words.ts";

type Preset = EventBody<"update">["preset"];

/** How long the API holds the same word back, from its press. */
const HELD_MS = 10 * 60_000;

const phoneNow = (): number => Date.now();

const MINUTES = [10, 20, 30, 45, 60] as const;

/** Whether the client can be sent a word from the job: not once the technician is at the door, nor after the close. */
export const takesUpdates = (job: Job): boolean =>
  job.client?.whatsapp === true && job.progress.outcome === null && job.progress.checked_in_at === null;

/** When a word went, while it is the last that did and would be held back; null for one that can be pressed. */
function useHeld(jobId: string, startsAt: string): (preset: Preset, minutes: number) => string | null {
  const now = useMinute(phoneNow);
  const went = useWent(jobId, startsAt);
  return (preset, minutes) =>
    went?.word.preset === preset && went.word.minutes === minutes && now - went.pressedAt < HELD_MS ? went.at : null;
}

interface MessageSheetProps {
  readonly job: Job;
  readonly who: string;
  /** The visit's start as Message was pressed: a word goes only while it is still that. */
  readonly startsAt: string;
  readonly isChanged: boolean;
  /** Whether a step of the visit was stopped, which holds all behind it. */
  readonly isStopped: boolean;
  /** Whether a word waits on the phone: any other, the last that went included, may take its place. */
  readonly isWaiting: boolean;
  readonly whyNot: string | null;
  readonly onKept: (word: Queued) => void;
  readonly onClose: () => void;
}

export function MessageSheet({
  job,
  who,
  startsAt,
  isChanged,
  isStopped,
  isWaiting,
  whyNot,
  onKept,
  onClose,
}: MessageSheetProps) {
  const [minutes, setMinutes] = useState<number>(20);
  const [busy, keep] = useSheetKeeps(onClose);
  const heldSince = useHeld(job.id, startsAt);
  const tell = (preset: Preset) =>
    keep(async () => {
      const kept = await queue("update", job.id, { preset, minutes }, startsAt);
      pressedHere(kept);
      void replay();
      onKept(kept);
    });
  const pressed = usePressed(busy);
  const word = (preset: Preset, words: string) => {
    const at = isWaiting ? null : heldSince(preset, minutes);
    return (
      <Button
        variant={preset === "on_the_way" ? "primary" : "secondary"}
        size="action"
        className={styles.word}
        {...pressed(preset, () => void tell(preset), at !== null || isChanged || isStopped)}
      >
        {at === null ? words : copy.tell.sentAt(clock(at))}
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
