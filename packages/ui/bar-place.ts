// Where the bar that holds a form's or a screen's actions (./ActionBar.tsx) is drawn: at the screen's foot, unless what
// it is in says otherwise here. A drawer says its own foot (./drawer-inside.tsx), the console's pages the form's end
// (./form-bar.tsx). It is apart from both, so that an app with neither loads neither.

import { createContext, type ComponentType, type ReactNode } from "react";

/** What draws a bar's buttons, already in their order; null for a screen's foot. */
export const BarPlace = createContext<ComponentType<{ readonly children: ReactNode }> | null>(null);
