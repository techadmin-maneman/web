// The national holidays every state keeps, fixed by law (Republic Day, Independence Day, Gandhi Jayanti): field staff
// who work one are paid a day more (docs/hr/frappe-hr-design.md, "Holidays").

const NATIONAL_HOLIDAYS = ["01-26", "08-15", "10-02"] as const;

/** The national holidays in a month, "YYYY-MM-DD", in order. */
export const nationalHolidaysIn = (month: string): string[] =>
  NATIONAL_HOLIDAYS.filter((day) => day.startsWith(month.slice(5, 7))).map((day) => `${month.slice(0, 4)}-${day}`);
