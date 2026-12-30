// What stands above a screen's title while it is true (./Banners.tsx, ./Unsaved.tsx, ../App.tsx): no signal in navy, and
// what went wrong in red, with the one act it asks for.

import { GLYPHS } from "@maneman/brand/icons";
import { Banner } from "@maneman/ui/Banner";
import { Notice, type NoticeProps } from "@maneman/ui/Notice";
import type { ReactNode } from "react";
import styles from "./frame.module.css";

export function Strip({ action, children }: Pick<NoticeProps, "action" | "children">) {
  return (
    <Notice tone="bad" className={styles.strip} live {...(action === undefined ? {} : { action })}>
      {children}
    </Notice>
  );
}

export function NoSignalStrip({ children }: { readonly children: ReactNode }) {
  return (
    <Banner tone="navy" icon={GLYPHS.cloudOff} role="status" className={styles.strip}>
      {children}
    </Banner>
  );
}
