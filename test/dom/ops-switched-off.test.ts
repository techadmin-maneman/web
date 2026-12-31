// Switching a technician off and on (apps/ops/src/technicians/TechnicianSwitch.tsx): what one switched off leaves to
// reassign, their visits, or nothing at all where they had none; and one whose answer never came. Every name is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { TechnicianSummary } from "../../apps/ops/src/api.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const api = vi.hoisted(() => ({ switchOff: vi.fn(), switchOn: vi.fn(), letSwitchOffGo: vi.fn() }));
vi.mock("../../apps/ops/src/technicians/technicians-api.ts", () => ({ techniciansApi: api }));
vi.mock("../../apps/ops/src/technicians/ToCollect.tsx", () => ({ CollectLine: () => null }));

const { Returned, SwitchOff, SwitchOn } = await import("../../apps/ops/src/technicians/TechnicianSwitch.tsx");

const technician = { id: "t-1", name: "Imran Qureshi", visits_to_come: 2 } as TechnicianSummary;
const press = (words: string) =>
  act(async () => {
    [...document.querySelectorAll("button")]
      .find((each) => (each.getAttribute("aria-label") ?? each.textContent) === words)
      ?.click();
    await answered();
  });

it("draws nothing for a technician with no visits", () => {
  expect(renderToStaticMarkup(createElement(Returned, { visits: [] }))).toBe("");
});

it("says switching off is not confirmed where no answer came, and is a new one once they are switched on", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const done = vi.fn(() => Promise.resolve(true));
  for (const code of ["unconfirmed", "internal_error"]) {
    api.switchOff.mockResolvedValue({ ok: false, status: 500, code, requestId: null });
    act(() => {
      root.render(createElement(SwitchOff, { key: code, technician, onSwitchedOff: done }));
    });
    await press(technicians.switchOff.openLabel(technician.name));
    await press(technicians.switchOff.confirm);
    expect(document.body.textContent).toContain(technicians.errors.unconfirmed);
  }
  expect(done).not.toHaveBeenCalled();
  api.switchOn.mockResolvedValue({ ok: true, body: { active: true } });
  act(() => {
    root.render(createElement(SwitchOn, { technician, onSwitchedOn: () => Promise.resolve() }));
  });
  await press(technicians.switchOn.openLabel(technician.name));
  expect(api.letSwitchOffGo).toHaveBeenCalledWith("t-1");
  act(() => {
    root.unmount();
  });
  page.remove();
});
