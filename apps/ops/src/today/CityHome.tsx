// The City head's home on Today (ADR 0227), in their city: today's visits and those running late, the money collected
// today and the concerns open; beside Needs you, each technician's day, and who is away. Its sentence is how much of
// the day is booked.

import type { Loaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { clockOf, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, type ReactNode } from "react";
import type { Tasks } from "../api.ts";
import { collectedLabel, dispatch, visitCount } from "../content.ts";
import { today as copy } from "../content/today.ts";
import { useHeading } from "../frame/PageHead.tsx";
import { useCity } from "../lib/city.ts";
import { SECTION_NAMES } from "../route.ts";
import { roadFigures } from "./DispatchHome.tsx";
import { countOf } from "./homes.ts";
import { AsideList, boardFigure, HomeLayout, pendingFigure, type AsideRow, type Shown } from "./HomeLayout.tsx";
import { useReadState } from "./reads.ts";
import { awayToday, useRoadState, type Road } from "./road.ts";
import { todayApi } from "./today-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

/** The money collected today, once read: its figure, holding its room while read, and the amount for a sentence. */
export function useCollected(note?: string): { figure: Shown; amount: string | null } {
  const date = todayInIndia(apiNow());
  const { city } = useCity();
  const read = useCallback(() => todayApi.money(date, city), [date, city]);
  const { value: money, pending } = useReadState(read, "GET /api/payments");
  const label = collectedLabel(true);
  if (money === null && pending) return { figure: pendingFigure(label, "payments", note !== undefined), amount: null };
  if (money === null) return { figure: null, amount: null };
  const amount = rupees(money.collected);
  return {
    figure: { label, value: amount, note, page: "payments" },
    amount,
  };
}

/** Each technician on today's board: how many visits, the first of them, and whether they are away. */
function technicians(road: Road): AsideRow[] {
  return road.board.technicians.map((technician) => {
    const visits = road.visits.filter((visit) => visit.technician === technician.name);
    const [first] = visits;
    return {
      key: technician.technician_id,
      lead: visitCount(visits.length),
      title: technician.name,
      ...(first === undefined ? {} : { meta: clockOf(first.block.starts_at) }),
      ...(awayToday(road, technician.technician_id)
        ? { state: { words: dispatch.board.away, tone: STATE_TONES.technician.away_on_today } }
        : {}),
    };
  });
}

export function CityHome({ board, needs }: { readonly board: Loaded<Tasks>; readonly needs: ReactNode }) {
  const { road, pending } = useRoadState();
  const { city } = useCity();
  const { visits, late } = roadFigures(road, pending);
  const collected = useCollected().figure;
  const booked = road?.board.utilisation.find((day) => day.date === road.date)?.percent;
  useHeading(booked === undefined ? undefined : copy.greeting.city(city, booked));
  const concerns = boardFigure(board, (tasks) => countOf(tasks, "grievance"), {
    label: SECTION_NAMES.grievances,
    tone: STATE_TONES.concern.open,
    page: "grievances",
  });
  return (
    <HomeLayout
      figures={[visits, late, collected, concerns]}
      needs={needs}
      aside={
        <AsideList
          page="dispatch"
          id="today-technicians"
          title={SECTION_NAMES.technicians}
          rows={road === null ? null : technicians(road)}
          none={dispatch.board.empty}
        />
      }
    />
  );
}
