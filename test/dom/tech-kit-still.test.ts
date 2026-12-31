// Kit beneath a Safety sheet (apps/tech/src/kit/KitScreens.tsx): a receive that lands there takes its card away only as the
// sheet closes, and the heading then takes the keyboard from the button that went. Every name and number is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Kit } from "../../apps/tech/src/api.ts";
import { kit as copy } from "../../apps/tech/src/content.ts";
import { sheetDrawn } from "../../apps/tech/src/lib/sos.ts";
import { answered } from "./render-hook.ts";

const TOP_UP = {
  id: "tr-1",
  code: "glue",
  name: "Bonding glue",
  unit: "ml",
  sku: "bottle",
  sku_size: 100,
  quantity: 200,
  sent_at: "2026-12-22T05:00:00.000Z",
  units: [],
};
const KIT = {
  today: "2026-12-31",
  ...{ held: [], tools: [], deliveries: [], returned: [], forecast: [], pieces: [], items: [] },
  ...{ asked: null, check_by: null, visits: 0 },
  coming: [TOP_UP],
} as unknown as Kit;

let answer: () => void = () => undefined;
vi.mock("../../apps/tech/src/api.ts", async (original) => ({
  ...(await original<object>()),
  api: {
    receiveTopUp: () =>
      new Promise((resolve) => {
        answer = () => {
          resolve({ ok: true, body: { ...KIT, coming: [] } });
        };
      }),
  },
}));
vi.mock("../../apps/tech/src/session.ts", () => ({ useSession: () => ({ noNetwork: false }) }));
vi.mock("../../apps/tech/src/frame/SyncLabel.tsx", () => ({ SyncLabel: () => null }));
vi.mock("../../apps/tech/src/kit/part.ts", async () => {
  const { KitBody } = await import("../../apps/tech/src/kit/KitBody.tsx");
  return { kitPart: { here: () => ({ KitBody }) }, readKit: () => Promise.resolve({ ok: true, body: KIT }) };
});
const { KitScreen } = await import("../../apps/tech/src/kit/KitScreens.tsx");

it("keeps the card a receive took until the sheet over it closes, then gives the heading the keyboard", async () => {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  act(() => {
    root.render(createElement(KitScreen));
  });
  await answered();
  const receive = () => [...page.querySelectorAll("button")].find((each) => each.textContent === copy.coming.receive);
  const button = receive();
  act(() => {
    button?.focus();
    button?.click();
  });
  expect(document.activeElement).toBe(button);
  const closes: (() => void)[] = [];
  act(() => {
    closes.push(sheetDrawn());
  });
  answer();
  await answered();
  expect(receive()).toBeDefined();
  act(() => {
    for (const close of closes) close();
  });
  expect(receive()).toBeUndefined();
  expect(document.activeElement).toBe(page.querySelector("h1"));
  act(() => {
    root.unmount();
  });
  page.remove();
});
