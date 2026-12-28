// The words typed in a day's or a time's box (./usePickingDay.ts, ./usePickingTime.ts), until it is left with one in it.
// Words left that name none stay, and give way to a value given from outside the box, a colleague's or another choice's,
// and to the box being turned off.

import { useState } from "react";

export function useTypedWords(value: string, onValue: (value: string) => void, disabled: boolean) {
  const [typed, setTyped] = useState<string | null>(null);
  /** Whether the box has been left with them. */
  const [settled, setSettled] = useState(false);
  // The value given, and the last this box passed on itself: another is from outside.
  const [given, setGiven] = useState(value);
  const [passed, setPassed] = useState(value);
  if (value !== given) setGiven(value);
  const isOutside = value !== given && value !== passed;
  if (typed !== null && (disabled || (isOutside && settled))) setTyped(null);
  return {
    typed,
    setTyped,
    settled,
    setSettled,
    pass: (next: string) => {
      setPassed(next);
      onValue(next);
    },
  };
}
