// What a form or a row's panel does, side by side beneath it: Cancel and Save, or a decision's buttons. A message stands
// clear of them (./Messages.tsx).

import type { ReactNode } from "react";
import form from "./forms.module.css";

export function FormActions({ children }: { readonly children: ReactNode }) {
  return (
    <div className={form.actions} data-panel-foot="">
      {children}
    </div>
  );
}
