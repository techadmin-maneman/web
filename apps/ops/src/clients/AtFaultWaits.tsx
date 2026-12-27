// "Was the hair patch at fault?" while the reasons come (./AtFault.tsx): its label and its box's shape, so the buttons
// beneath stand where they will.

import { Field } from "@maneman/ui/Field";
import { PanelLoading } from "@maneman/ui/States";
import { clients } from "../content.ts";

export const AtFaultWaits = ({ className }: { readonly className?: string | undefined }) => (
  <Field label={clients.atFault.label} className={className}>
    {() => <PanelLoading shape="box" />}
  </Field>
);
