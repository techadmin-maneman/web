// The error state: the app could not load, with a way to try again and
// a way to reach us. When the phone kept a Home with a visit on it, the visit
// is still booked, and the screen says so.

import { Broken } from "@maneman/ui/Broken";
import { Button } from "@maneman/ui/Button";
import { useScreenTitle } from "@maneman/ui/useScreenTitle";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { states, whatsapp } from "../content.ts";
import { titled } from "../lib/arrival.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import styles from "./states.module.css";

export function LoadFailed({ booked, onRetry }: { booked: boolean; onRetry: () => void }) {
  const copy = states.error;
  useScreenTitle(titled(copy.title));
  return (
    <main className={styles.failed} data-ground="card">
      <Broken
        level={1}
        title={copy.title}
        line={booked ? copy.booked : undefined}
        main={
          <Button variant="primary" size="small" onClick={onRetry}>
            {copy.retry}
          </Button>
        }
        other={
          <WhatsAppButton size="small" href={whatsappChat(whatsapp.number)}>
            {copy.message}
          </WhatsAppButton>
        }
      />
    </main>
  );
}
