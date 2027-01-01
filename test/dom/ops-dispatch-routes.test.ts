// A day on the road, opened from a day's head on the dispatch board (apps/ops/src/dispatch/DayRoutes.tsx): its map's room
// is there before the map is, and each drive stands under the stop it leads to. Every name is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { dispatch } from "../../apps/ops/src/content.ts";
import { DayRoutes } from "../../apps/ops/src/dispatch/DayRoutes.tsx";
import { states } from "../../packages/ui/words.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan, wordsInSight } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const DATE = "2026-09-23";
const [FIRST, SECOND] = ["77000000-0000-4000-8000-0000000000a1", "77000000-0000-4000-8000-0000000000a2"];
const copy = dispatch.routes;

const stop = (id: string, at: string, sector: string, located: boolean) => ({
  ...{ appointment_id: id, starts_at: `${DATE}T${at}:00.000Z`, ends_at: `${DATE}T09:00:00.000Z`, window: "morning" },
  ...{ type: "service", sector, client: "Rohit M.", located },
});
const dayOf = (located: boolean, driveTimes = "shown") => ({
  ...{ date: DATE, city: null, drive_times: driveTimes },
  technicians: [
    {
      ...{ technician_id: "66000000-0000-4000-8000-000000000001", name: "Imran Qureshi", initials: "IQ" },
      colour: "1f6feb",
      stops: [stop(FIRST, "03:30", "Sec 45", located), stop(SECOND, "05:30", "Sec 57", located)],
      legs: located ? [{ from: FIRST, to: SECOND, minutes: 45, km: 12.3, gap_minutes: 30, fits: false }] : [],
    },
  ],
});

let day: unknown;
let mapAnswers: () => Promise<Response>;
let asked: number;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  asked = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      if (!new URL(url, "https://ops.maneman.test").pathname.endsWith("/map")) return Response.json(day);
      asked += 1;
      return mapAnswers();
    }),
  );
});

const unavailable = () =>
  Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r", fields: [] } }, { status: 503 }));

async function open(): Promise<void> {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
    vi.unstubAllGlobals();
  });
  act(() => {
    root.render(createElement(DayRoutes, { date: DATE, city: null, onClose: vi.fn() }));
  });
  await answered();
}

const words = () => wordsInSight(document.querySelector("dialog[open]"));
const alt = copy.mapAlt(plainDay(DATE));

it("keeps the map's room while it is asked for, and says where it does not come", async () => {
  day = dayOf(true);
  let answer: (reply: Response) => void = () => undefined;
  mapAnswers = () => new Promise((resolve) => (answer = resolve));
  await open();
  expect(asked).toBe(1);
  expect(document.body.textContent).toContain(alt);
  expect(words()).toContain("Imran Qureshi");

  answer(await unavailable());
  await answered();
  expect(words()).toContain(states.failed);
  expect(document.querySelectorAll("li")).toHaveLength(2);

  const again = [...document.querySelectorAll("button")].find((each) => each.textContent.includes(states.failed));
  act(() => {
    again?.click();
  });
  await answered();
  expect(asked).toBe(2);
});

it.each([
  ["no stop has a pin", dayOf(false)],
  ["drive times are off", dayOf(true, "off")],
  ["nobody is on the road", { ...dayOf(true), technicians: [] }],
])("asks for no map where %s", async (_why, given) => {
  day = given;
  mapAnswers = unavailable;
  await open();
  expect(asked).toBe(0);
  expect(document.body.textContent).not.toContain(alt);
});

it("puts the drive to a stop under it", async () => {
  day = dayOf(true);
  mapAnswers = unavailable;
  await open();
  const stops = [...document.querySelectorAll("li")].map((each) => each.textContent);
  expect(stops).toEqual([
    "9:00 amSec 45 · service · Rohit M.",
    `11:00 amSec 57 · service · Rohit M.${copy.tight(45, 30)}`,
  ]);
});
