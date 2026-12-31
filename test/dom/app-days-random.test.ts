// The booking sheet's days (apps/app/src/booking/useDays.ts), in random orders of a service picked, later days asked for, the
// days read again after a time was taken, a day or a start chosen, and each answer coming, or failing, when it likes. Whatever
// the order: every day shown is of the service picked last, and once; a time taken is never offered or chosen again there once
// its days have been read again; and later days are said to be on their way, or to have failed, only as those asked for that
// service are.

import { act } from "react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { api, type Availability, type Wanted } from "../../apps/app/src/api.ts";
import { useDays, type Days } from "../../apps/app/src/booking/useDays.ts";
import { addDays } from "@maneman/web-kit/dates";
import { randomOf } from "./app-home-network.ts";
import { renderHook } from "./render-hook.ts";

const PRICE = { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 };
const WANTED: Wanted = { type: "service", tier: "standard" };
const OPENS = "2026-09-22";
const HOURS = ["09:00", "12:00"];

const startAt = (date: string, hour: string) => new Date(`${date}T${hour}:00+05:30`).toISOString();
/** Three days from `from`, each of its starts open, the visit `minutes` long, which says whose they are. */
const daysFrom = (from: string, minutes: number): Availability => ({
  type: "service",
  service: { tier: "standard", name: "Service visit", minutes },
  price: PRICE,
  add_ons: [],
  change_notice_hours: 24,
  opens: OPENS,
  last: "2026-12-22",
  days: [0, 1, 2].map((after) => {
    const date = addDays(from, after);
    const starts = HOURS.map((time) => {
      const at = startAt(date, time);
      return { time, starts_at: at, arrives_by: at, open: true, change_charged: false, recommended: false };
    });
    const window = { window: "morning", start: "09:00", end: "20:00", open: true, change_charged: false } as const;
    return { date, price: { ...PRICE, amount: minutes }, windows: [window], starts };
  }),
});

type Answer = Awaited<ReturnType<typeof api.availability>>;
interface Asked {
  readonly what: "later" | "again";
  readonly of: number;
  readonly from: string;
  readonly taken: string | null;
  readonly answer: (answer: Answer) => void;
}

afterEach(() => {
  vi.restoreAllMocks();
});

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;

  // The service picked last, by how many were picked, and what is still to be answered.
  let service = 0;
  let waiting: Asked[] = [];
  let asking: "later" | "again" = "later";
  let refused: string | null = null;
  // Whether the later days last asked for this service failed; and its starts taken, its days read again since.
  let isFailed = false as boolean;
  const taken = new Set<string>();
  vi.spyOn(api, "availability").mockImplementation((_wanted, _moving, from) => {
    const [what, of, start] = [asking, service, refused];
    return new Promise((answer) => {
      waiting.push({ what, of, from: from ?? OPENS, taken: start, answer });
    });
  });
  const { current, unmount } = renderHook<Days>(() =>
    useDays({
      dispatch: () => undefined,
      movingId: undefined,
      offeredDate: undefined,
      offeredWindow: null,
      addressMissing: { current: false },
    }),
  );
  onTestFinished(unmount);
  const picked = () => {
    service += 1;
    isFailed = false;
    taken.clear();
    current().showDays(daysFrom(OPENS, service));
  };
  act(picked);

  const isLaterAsked = () => waiting.some((each) => each.what === "later" && each.of === service);
  const steps: Readonly<Record<string, () => unknown>> = {
    "a service picked": picked,
    "later days": () => {
      [asking, refused, isFailed] = ["later", null, false];
      void current().showLater(WANTED);
    },
    "a time taken": () => {
      const { chosenStart, date } = current();
      if (chosenStart === null || date === null) return;
      [asking, refused] = ["again", chosenStart];
      void current().askAgainFrom(WANTED, date, chosenStart);
    },
    "a day chosen": () => {
      current().chooseDate(pick(current().availability?.days ?? []).date);
    },
    "a start chosen": () => {
      const starts = current().availability?.days.find((day) => day.date === current().date)?.starts ?? [];
      const open = starts.filter((start) => start.open);
      if (open.length > 0) current().setChosenStart(pick(open).starts_at);
    },
  };
  const comes = async () => {
    const one = pick(waiting);
    waiting = waiting.filter((each) => each !== one);
    const isOk = random() < 0.75;
    if (one.what === "later" && one.of === service) isFailed = !isOk;
    if (isOk && one.of === service && one.taken !== null) taken.add(one.taken);
    names.push(`${one.what} of ${String(one.of)} ${isOk ? "comes" : "fails"}`);
    await act(async () => {
      one.answer((isOk ? { ok: true, body: daysFrom(one.from, one.of) } : { ok: false, status: 503 }) as Answer);
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  for (let turn = 0; turn < 24; turn += 1) {
    // While the days are read again the sheet holds its other controls, and the later days' button while they come.
    const held = current().askingAgain;
    const can = Object.keys(steps).filter((name) => !held && !(name === "later days" && isLaterAsked()));
    if (waiting.length > 0 && (can.length === 0 || random() < 0.4)) await comes();
    else {
      const name = pick(can);
      names.push(name);
      act(() => {
        steps[name]?.();
      });
    }

    const { availability, chosenStart, laterAsk } = current();
    const days = availability?.days ?? [];
    const dates = days.map((day) => day.date);
    expect(new Set(days.map((day) => day.price.amount)), `${at()}: another service's days`).toEqual(new Set([service]));
    expect(dates, `${at()}: a day twice, or out of order`).toEqual([...new Set(dates)].sort());
    const starts = days.flatMap((day) => day.starts);
    expect(laterAsk, `${at()}: what is said of the later days`).toBe(
      isLaterAsked() ? "busy" : isFailed ? "failed" : "idle",
    );
    const open = starts.filter((start) => start.open).map((start) => start.starts_at);
    expect(
      open.filter((start) => taken.has(start)),
      `${at()}: a time taken is offered`,
    ).toEqual([]);
    if (chosenStart !== null) expect(open, `${at()}: a time that is not offered`).toContain(chosenStart);
  }
}

it.each(Array.from({ length: 150 }, (_, at) => at + 1))("shows the days of the service picked last: order %i", live);
