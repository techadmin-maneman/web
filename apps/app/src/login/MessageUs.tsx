// The way out of a limit on codes: a WhatsApp chat with us, under the line that names the limit.

import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { login, whatsapp } from "../content.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import styles from "./login.module.css";

export function MessageUs() {
  return (
    <WhatsAppButton className={styles.link} href={whatsappChat(whatsapp.number)}>
      {login.messageUs}
    </WhatsAppButton>
  );
}
