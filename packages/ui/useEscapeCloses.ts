// Escape inside a part that has something open in it closes that alone: not the drawer, nor the row being changed, that it
// stands in (./TimePicker.tsx, ./DatePicker.tsx, ./CalendarMonths.tsx).

import { useLayoutEffect, type RefObject } from "react";

export function useEscapeCloses(part: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useLayoutEffect(() => {
    const element = part.current;
    if (!open || element === null) return undefined;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    element.addEventListener("keydown", escape);
    return () => {
      element.removeEventListener("keydown", escape);
    };
  });
}
