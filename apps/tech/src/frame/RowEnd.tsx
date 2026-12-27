// What a one-line row holds, said before the chevron at its end: "English", "4 on".

import type { ReactNode } from "react";
import { typeLook } from "@maneman/ui/type";

export function RowEnd({ value }: { readonly value: ReactNode }) {
  return <span className={typeLook("secondary")}>{value}</span>;
}
