// Finance's home on Today (ADR 0227): the money collected today, the UPI payments to record, the charges to decide and
// the payments owed; beside Needs you, today's payments, the latest first. Its sentence is what was collected today.

import type { Loaded } from "@maneman/ui/useLoad";
import type { Success } from "@maneman/web-kit/api";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, type ReactNode } from "react";
import type { Tasks } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { tasks as taskWords } from "../content.ts";
import { ledger } from "../content/ledger.ts";
import { today as copy } from "../content/today.ts";
import { useHeading } from "../frame/PageHead.tsx";
import { useCity } from "../lib/city.ts";
import { clientPath } from "../route.ts";
import { useCollected } from "./CityHome.tsx";
import { AsideList, boardFigure, HomeLayout, type AsideRow, type Shown } from "./HomeLayout.tsx";
import { countOf } from "./homes.ts";
import { useReadState } from "./reads.ts";
import { todayApi } from "./today-api.ts";
import { NoValue } from "@maneman/ui/NoValue";
import { STATE_TONES } from "../lib/state-tones.ts";

type Payment = Success<paths["/api/payments/ledger"]["get"]>["payments"][number];

function useTodaysPayments(): { readonly payments: readonly Payment[] | null; readonly pending: boolean } {
  const date = todayInIndia(apiNow());
  const { city } = useCity();
  const read = useCallback(() => todayApi.payments(date, city), [date, city]);
  const { value, pending } = useReadState(read, "GET /api/payments/ledger");
  return { payments: value?.payments ?? null, pending };
}

/** The line beneath the money collected: how many payments, its room kept only while they are read. */
function takenNote(payments: readonly Payment[] | null, pending: boolean): string | undefined {
  if (payments !== null) return copy.notes.payments(payments.filter((payment) => payment.captured_at !== null).length);
  return pending ? "" : undefined;
}

/** The payments taken today, the latest first, each with what it was for and how it was paid. */
function latest(payments: readonly Payment[]): AsideRow[] {
  return payments
    .filter((payment): payment is Payment & { captured_at: string } => payment.captured_at !== null)
    .sort((one, other) => Date.parse(other.captured_at) - Date.parse(one.captured_at))
    .map((payment) => ({
      key: payment.id,
      lead: clockOf(payment.captured_at),
      title: payment.person?.name ?? payment.reference ?? <NoValue />,
      meta: [
        ledger.kinds[payment.kind] ?? payment.kind,
        payment.method === null ? null : ledger.methods[payment.method],
      ]
        .filter((part) => part !== null && part !== undefined)
        .join(" · "),
      state: { words: rupees(payment.amount), tone: STATE_TONES.payment.captured },
      ...(payment.person === null ? {} : { to: clientPath(payment.person.id, "payments") }),
    }));
}

export function FinanceHome({ board, needs }: { readonly board: Loaded<Tasks>; readonly needs: ReactNode }) {
  const { payments, pending } = useTodaysPayments();
  const collected = useCollected(takenNote(payments, pending));
  useHeading(collected.amount === null ? undefined : copy.greeting.finance(collected.amount));
  const figures: Shown[] = [
    collected.figure,
    boardFigure(board, (tasks) => countOf(tasks, "upi_due"), {
      label: copy.tiles.upi,
      tone: STATE_TONES.payment.upi_due,
      page: "tasks",
    }),
    boardFigure(board, (tasks) => countOf(tasks, "no_show_decision") + countOf(tasks, "no_show_dispute"), {
      label: copy.tiles.charges,
      page: "payments",
    }),
    boardFigure(board, (tasks) => countOf(tasks, "payment_owed"), {
      label: taskWords.groups.payment_owed,
      tone: STATE_TONES.payment.owed,
      page: "tasks",
    }),
  ];
  return (
    <HomeLayout
      figures={figures}
      needs={needs}
      aside={
        <AsideList
          page="ledger"
          id="today-payments"
          title={ledger.title}
          rows={payments === null ? null : latest(payments)}
          none={copy.noPayments}
        />
      }
    />
  );
}
