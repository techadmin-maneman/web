// How a WhatsApp message or form says a day and a time in Hindi (docs/decisions/0375-the-whatsapp-menu.md).

import { weekdayOf } from "../lib/india-time.ts";

/** Hindi's parts of the day, each with the hour it ends before. */
const DAY_PARTS: readonly (readonly [number, string])[] = [
  [4, "रात"],
  [12, "सुबह"],
  [16, "दोपहर"],
  [20, "शाम"],
  [24, "रात"],
];

const WEEKDAYS = ["रवि", "सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि"];

const MONTHS = [
  "जनवरी",
  "फ़रवरी",
  "मार्च",
  "अप्रैल",
  "मई",
  "जून",
  "जुलाई",
  "अगस्त",
  "सितंबर",
  "अक्टूबर",
  "नवंबर",
  "दिसंबर",
];

/** Which part of the day a minute of it falls in: "सुबह", the morning. */
const dayPart = (minute: number): string => DAY_PARTS.find(([before]) => minute < before * 60)?.[1] ?? "";

/** A time without its part of the day: "9:30", "7". */
function clockWords(minute: number): string {
  const [hour, past] = [Math.floor(minute / 60) % 12, minute % 60];
  return `${String(hour === 0 ? 12 : hour)}${past === 0 ? "" : `:${String(past).padStart(2, "0")}`}`;
}

/** "सुबह 9:30", "शाम 7". */
export const hindiTime = (minute: number): string => `${dayPart(minute)} ${clockWords(minute)}`;

/** A time said after another: "10" where both are in the same part of the day, else "दोपहर 12". */
export const hindiTimeAfter = (first: number, then: number): string =>
  dayPart(first) === dayPart(then) ? clockWords(then) : hindiTime(then);

/** "सुबह 11:30 से दोपहर 12", "सुबह 10 से 10:30". */
export const hindiTimeRange = (from: number, to: number): string => `${hindiTime(from)} से ${hindiTimeAfter(from, to)}`;

/** "2026-12-10" → "10 दिसंबर". */
function dayMonth(isoDate: string): string {
  const [, month = 1, day = 1] = isoDate.split("-").map(Number);
  return `${String(day)} ${MONTHS[month - 1] ?? ""}`;
}

/** "2026-12-10" → "गुरु 10 दिसंबर". */
export const hindiDate = (isoDate: string): string => `${WEEKDAYS[weekdayOf(isoDate)] ?? ""} ${dayMonth(isoDate)}`;

/** "2026-12-10" → "10 दिसंबर 2026". */
export const hindiFullDate = (isoDate: string): string => `${dayMonth(isoDate)} ${isoDate.slice(0, 4)}`;
