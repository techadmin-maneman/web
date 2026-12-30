// The kinds of leave a member of staff is given, which only the part that asks for one says (../lib/LeaveKind.tsx).

/** The kinds of leave, as Frappe HR counts balances. */
export const LEAVE_KINDS = {
  label: "Type",
  names: { casual: "Casual", sick: "Sick", privilege: "Privilege", unpaid: "Unpaid" },
} as const;
