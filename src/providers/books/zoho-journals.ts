// Payroll in Zoho Books (docs/hr/frappe-hr-design.md, "Payroll to Books"), behind BooksProvider (./index.ts): the
// chart of accounts a payroll journal's accounts are found in, a payable account made where one is missing, and the
// journal itself, looked for by its reference before it is recorded, so an answer that never came records nothing
// twice. Amounts are rupees here, as everywhere in Books.
//   GET  /books/v3/chartofaccounts                  { chartofaccounts }
//   POST /books/v3/chartofaccounts                  { chart_of_account }
//   GET  /books/v3/journals&reference_number=       { journals }
//   POST /books/v3/journals                         { journal }

import { z } from "zod";
import type { ZohoBooksSettings } from "../../config/settings.ts";
import { createZohoRequester, type ZohoRequesterDependencies } from "../zoho-http.ts";
import type { BooksProvider } from "./index.ts";
import { booksApi, type BooksApi } from "./zoho.ts";

type Journals = Pick<BooksProvider, "accounts" | "createAccount" | "findJournal" | "recordJournal">;

const AccountsFound = z.object({
  chartofaccounts: z
    .array(z.object({ account_id: z.string(), account_name: z.string(), account_type: z.string() }))
    .default([]),
});

const JournalsFound = z.object({
  journals: z.array(z.object({ journal_id: z.string(), reference_number: z.string().nullish() })).default([]),
});

/** Payroll's calls, on Books' own Zoho client and organisation. */
export const createZohoJournals = (settings: ZohoBooksSettings, deps: ZohoRequesterDependencies): Journals =>
  journalCalls(booksApi(createZohoRequester("books", settings, deps), settings.orgId));

function journalCalls({ at, read }: BooksApi): Journals {
  return {
    async accounts() {
      const found = await read({ step: "accounts", path: at("/chartofaccounts"), schema: AccountsFound, under: [] });
      return found.chartofaccounts.map((each) => ({
        id: each.account_id,
        name: each.account_name,
        type: each.account_type,
      }));
    },

    createAccount: (account) =>
      read({
        step: "create_account",
        path: at("/chartofaccounts"),
        schema: z.string(),
        under: ["chart_of_account", "account_id"],
        write: { method: "POST", body: { account_name: account.name, account_type: account.type } },
      }),

    async findJournal(reference) {
      const found = await read({
        step: "find_journal",
        path: at("/journals", `&reference_number=${encodeURIComponent(reference)}`),
        schema: JournalsFound,
        under: [],
      });
      return found.journals.find((each) => each.reference_number === reference)?.journal_id ?? null;
    },

    recordJournal: (journal) =>
      read({
        step: "record_journal",
        path: at("/journals"),
        schema: z.string(),
        under: ["journal", "journal_id"],
        write: {
          method: "POST",
          body: {
            journal_date: journal.date,
            reference_number: journal.reference,
            notes: journal.notes,
            line_items: journal.lines.map((line) => ({
              account_id: line.accountId,
              debit_or_credit: line.side,
              amount: line.paise / 100,
              description: line.description,
            })),
          },
        },
      }),
  };
}
