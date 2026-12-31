// A month's visit pay and holiday pay sent to Frappe HR's payroll (src/domain/hr/payroll-inputs.ts), as the Technician
// pay page shows it beside the month's statement.

import { z } from "@hono/zod-openapi";

/** What a send could not read, so did not send. */
const NOT_READ = {
  unread: z.number().int().openapi({ description: "How many people Frappe would not read." }),
  expenses_unread: z
    .boolean()
    .openapi({ description: "The approved expense reports, or who they are owed to, could not be read." }),
};

export const PayrollToSendSchema = z
  .object({
    month: z.string(),
    people: z.number().int().openapi({ description: "How many people the send pays." }),
    total: z.number().int().openapi({ description: "Paise: visit pay, holiday pay and expenses together." }),
    holiday_pay: z.number().int().openapi({ description: "Paise, of the total." }),
    expenses: z.number().int().openapi({ description: "Paise, of the total." }),
    without_rate: z.array(z.string()),
    not_in_frappe: z.array(z.string()),
    ...NOT_READ,
  })
  .strict()
  .openapi("PayrollToSend", { description: "What a month's send to payroll would come to. Nothing is written." });

export const PayrollSendSchema = z
  .object({
    sent_at: z.string().openapi({ description: "When it last went." }),
    sent_by: z.string().openapi({ description: "Who sent it; cron for the send on the 1st." }),
    lines_sent: z.number().int().openapi({ description: "Lines Frappe took new or changed." }),
    without_rate: z
      .array(z.string())
      .openapi({ description: "Technicians with visits at no rate in force, whose pay for them was held back." }),
    not_in_frappe: z
      .array(z.string())
      .openapi({ description: "Technicians with pay and no Frappe employee, whose pay was held back." }),
    refused: z
      .number()
      .int()
      .openapi({ description: "People whose lines Frappe refused, sent again with the next send." }),
  })
  .strict()
  .openapi("PayrollSend");

/** The record, and what became of this send: the record's own count puts those not read with the refused. */
export const PayrollSentSchema = PayrollSendSchema.extend({
  refused_only: z.number().int().openapi({ description: "Of `refused`, those Frappe refused as they were sent." }),
  ...NOT_READ,
}).openapi("PayrollSent");
