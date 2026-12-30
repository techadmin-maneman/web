// Where the client app says a press failed: beside the row pressed, or above the button that failed.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../apps/app/src/api.ts";
import { home, profile } from "../../apps/app/src/content.ts";
import { OwnPatchPanel } from "../../apps/app/src/home/OwnPatchCard.tsx";
import { SessionsCard } from "../../apps/app/src/profile/SessionsCard.tsx";

let page: HTMLElement;
let root: Root;

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));

beforeEach(() => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
});

it("says a device could not be signed out in that device's own row", async () => {
  const device = (id: string, name: string, here: boolean) => ({
    id,
    device: name,
    this_device: here,
    last_used_at: "2026-10-01T06:00:00.000Z",
  });
  const sessions = [device("s-1", "Phone", true), device("s-2", "Tablet", false), device("s-3", "Laptop", false)];
  vi.spyOn(api, "sessions").mockResolvedValue({ ok: true, body: { sessions } } as never);
  vi.spyOn(api, "signOutSession").mockResolvedValue({ ok: false, status: 500, code: "internal_error" } as never);
  act(() => {
    root.render(createElement(SessionsCard));
  });
  await settle();
  act(() => {
    page.querySelector<HTMLElement>(`[aria-label="${profile.sessions.signOutOf("Tablet")}"]`)?.click();
  });
  await settle();

  const said = [...page.querySelectorAll("li")].map((row) => row.querySelector('[role="alert"]')?.textContent ?? null);
  expect(said).toEqual([null, profile.sessions.failed, null]);
});

it("says why the own patch's line was not agreed to above its button, on the live card", () => {
  const ask = { failed: true, busy: false, offline: false, changed: null, accept: vi.fn() };
  act(() => {
    root.render(createElement(OwnPatchPanel, { ask }));
  });
  const alert = page.querySelector('[role="alert"]');
  const button = page.querySelector("button");
  expect(alert?.textContent).toBe(home.ownPatch.failed);
  expect(alert !== null && button !== null && alert.compareDocumentPosition(button)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});
