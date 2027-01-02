// A receipt or an invoice, opened from the client app (apps/app/src/payments/useOpenDocument.ts): for the one who tapped
// it alone, and not once another window has signed somebody else in.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { receiptUrl } from "../../apps/app/src/api.ts";
import { payments } from "../../apps/app/src/content.ts";
import { rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { OpenDocument } from "../../apps/app/src/payments/OpenDocument.tsx";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked, notTheApi, ownFile } from "./contract-fetch.ts";

const RECEIPT = receiptUrl("00000000-0000-4000-8000-000000000801");
const pdf = () => ownFile(new Blob(["pdf"]));
const notReady = () => Response.json({ error: { code: "not_ready", request_id: "r" } }, { status: 409 });

let answers: (reply: Response) => void;
const tab = { close: vi.fn(), location: { href: "" } };
const opens = vi.fn(() => tab);

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  [tab.location.href] = [""];
  tab.close.mockClear();
  opens.mockClear();
  vi.stubGlobal("open", opens);
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => new Promise<Response>((resolve) => (answers = resolve))),
  );
  URL.createObjectURL = () => "blob:the-receipt";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Tapped, `then` done while the file is on its way, and the API's answer. */
async function tapped(then: () => void, reply: Response) {
  const page = document.createElement("div");
  const root = createRoot(page);
  act(() => {
    root.render(createElement(OpenDocument, { url: RECEIPT, notReady: "Not ready.", children: "Receipt" }));
  });
  act(() => {
    page.querySelector("button")?.click();
  });
  then();
  await act(async () => {
    answers(reply);
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  const said = page.textContent;
  act(() => {
    root.unmount();
  });
  return said;
}
const nothing = () => undefined;

it("opens for the one who tapped it, and says on its row why not", async () => {
  await tapped(nothing, pdf());
  expect([tab.location.href, tab.close.mock.calls.length]).toEqual(["blob:the-receipt", 0]);
  expect(await tapped(nothing, notReady())).toBe("ReceiptNot ready.");
  expect(await tapped(nothing, notTheApi())).toBe(`Receipt${payments.notOpened}`);
});

it("opens nothing, and says nothing, once somebody else is in", async () => {
  expect(await tapped(rememberSignedIn, pdf())).toBe("Receipt");
  expect([tab.location.href, tab.close.mock.calls.length]).toEqual(["", 1]);
  answers = nothing;
  opens.mockClear();
  expect(await tapped(nothing, pdf())).toBe("Receipt");
  expect(opens).not.toHaveBeenCalled();
});
