// A WhatsApp message we are about to send, as its reader gets it: WhatsApp's dark bubble, the message's own lines kept,
// and `over` them the card WhatsApp draws of the link in it, its picture first.

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./message-preview.module.css";

/** A link's card: its picture, what it is called, its line, and the site it goes to. */
export interface LinkCard {
  readonly picture: ReactNode;
  readonly title: string;
  readonly line: string;
  readonly from: string;
}

export function MessagePreview({ over, children }: { readonly over?: LinkCard; readonly children: string }) {
  if (over === undefined) return <p className={typeLook("body", classes(styles.message, styles.words))}>{children}</p>;
  return (
    <div className={classes(styles.message, styles.linked)}>
      <div className={styles.over}>
        {over.picture}
        <div className={styles.about}>
          <p className={typeLook("secondary", strong)}>{over.title}</p>
          <p className={typeLook("caption")}>{over.line}</p>
          <p className={typeLook("caption")}>{over.from}</p>
        </div>
      </div>
      <p className={typeLook("body", styles.words)}>{children}</p>
    </div>
  );
}
