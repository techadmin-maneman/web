// A form's bar (./ActionBar.tsx) where the form ends: on a page of the console, and in a drawer's own foot, whose
// buttons are there already. One at a drawer's foot is drawn by the drawer (./drawer-inside.tsx) in the same look.

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import form from "./forms.module.css";
import styles from "./form-bar.module.css";

/** The look of a form's buttons side by side, wherever they stand. */
export const barLook = styles.bar;

/** Beneath the form, on a page. */
export const UnderForm = ({ children }: { readonly children: ReactNode }) => (
  <div className={classes(form.actions, styles.bar)} data-panel-foot="">
    {children}
  </div>
);

/** On a line of its own in the foot of the drawer it is written in. */
export const WithinFoot = ({ children }: { readonly children: ReactNode }) => (
  <div className={classes(styles.bar, styles.within)}>{children}</div>
);
