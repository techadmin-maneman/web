// A month's visit pay and holiday pay sent to Frappe HR's payroll (src/domain/hr/payroll-inputs.ts), as the Technician
// pay page shows it beside the month's statement.

import { z } from "@hono/zod-openapi";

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
      .openapi({ description: "People not all of whose pay Frappe has confirmed, sent again with the next send." }),
  })
  .strict()
  .openapi("PayrollSend");
