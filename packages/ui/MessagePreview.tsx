// A WhatsApp message we are about to send, as its reader gets it: WhatsApp's dark bubble, the message's own lines kept.

import { typeLook } from "./type.ts";
import styles from "./message-preview.module.css";

export function MessagePreview({ children }: { readonly children: string }) {
  return <p className={typeLook("body", styles.message)}>{children}</p>;
}
