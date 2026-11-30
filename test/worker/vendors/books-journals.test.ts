// Payroll's calls to Zoho Books (src/providers/books/zoho-journals.ts), on Books' own Zoho client: the chart of
// accounts read, a payable account made, and a journal found by its reference or recorded in rupees. Answers follow
// Books' documentation; nothing here is anyone's real figure.

import { describe, expect, it } from "vitest";
import { json } from "../helpers.ts";
import { BOOKS_API, booksCalls, sent, tokenIssued, ZOHO_TOKEN_URL, zohoBooks } from "./books-provider-fixtures.ts";

describe("payroll in Books", () => {
  it("reads the chart of accounts, and makes a payable account where one is missing", async () => {
    const { books, calls } = zohoBooks({
      [ZOHO_TOKEN_URL]: () => tokenIssued(),
      [`${BOOKS_API}/chartofaccounts`]: (call) =>
        call.method === "POST"
          ? json({ code: 0, chart_of_account: { account_id: "4242595000001700001" } })
          : json({
              code: 0,
              chartofaccounts: [
                {
                  account_id: "4242595000000000361",
                  account_name: "Salaries and Employee Wages",
                  account_type: "expense",
                },
              ],
            }),
    });
    expect(await books.accounts()).toEqual([
      { id: "4242595000000000361", name: "Salaries and Employee Wages", type: "expense" },
    ]);
    expect(await books.createAccount({ name: "PF payable", type: "other_current_liability" })).toBe(
      "4242595000001700001",
    );
    expect(sent(booksCalls(calls).at(-1))).toEqual({
      account_name: "PF payable",
      account_type: "other_current_liability",
    });
  });

  it("finds a journal by its reference, and records one with its lines in rupees", async () => {
    const { books, calls } = zohoBooks({
      [ZOHO_TOKEN_URL]: () => tokenIssued(),
      [`${BOOKS_API}/journals`]: (call) =>
        call.method === "POST"
          ? json({ code: 0, journal: { journal_id: "4242595000001800002" } })
          : json({ code: 0, journals: [{ journal_id: "4242595000001800001", reference_number: "Payroll 2026-11" }] }),
    });
    expect(await books.findJournal("Payroll 2026-11")).toBe("4242595000001800001");
    expect(await books.findJournal("Payroll 2026-12")).toBeNull();
    const id = await books.recordJournal({
      date: "2027-01-05",
      reference: "Payroll 2026-12",
      notes: "December 2026's payroll",
      lines: [
        { accountId: "a-wages", side: "debit", paise: 3_300_050, description: "Salaries less reimbursements" },
        { accountId: "a-net", side: "credit", paise: 3_300_050, description: "Net pay owed" },
      ],
    });
    expect(id).toBe("4242595000001800002");
    expect(sent(booksCalls(calls).at(-1))).toEqual({
      journal_date: "2027-01-05",
      reference_number: "Payroll 2026-12",
      notes: "December 2026's payroll",
      line_items: [
        {
          account_id: "a-wages",
          debit_or_credit: "debit",
          amount: 33_000.5,
          description: "Salaries less reimbursements",
        },
        { account_id: "a-net", debit_or_credit: "credit", amount: 33_000.5, description: "Net pay owed" },
      ],
    });
  });
});
