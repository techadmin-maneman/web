// Where Books stands with a payment, a receipt's bill or a claim's vendor credit, as the Ledger and Purchasing show it
// (docs/decisions/0261-razorpay-money-in-books.md, 0168-bills-in-books.md, 0171-vendor-credits.md).

export const booksStatus = {
  applied: "Synced",
  invoice: "Waiting for the invoice",
  not_applied: "Recorded, not applied",
  customer: "No Books customer",
  vendor: "No Books vendor",
  bill: "Waiting for the bill",
  refused: "Books refused",
  by_hand: "Settle by hand",
  next_sync: "Next sync",
  advance: "Waiting for Books",
} as const;

export type BooksStatus = keyof typeof booksStatus;
