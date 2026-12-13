// A message's kind in words, where the console names one: a Care thread's automatic messages, and Tasks' messages not
// delivered.

/** The kinds whose own words would read badly. */
const NAMED: Readonly<Record<string, string>> = {
  consultation_confirmation: "Consultation booked",
  tryon_result: "Try-on result",
  upi_received: "UPI received",
};

/** "Visit reminder" from "visit_reminder". */
export const messageKindName = (kind: string): string => {
  const words = kind.replace(/_/g, " ");
  return NAMED[kind] ?? words.charAt(0).toUpperCase() + words.slice(1);
};
