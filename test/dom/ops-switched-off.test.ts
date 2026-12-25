// What a technician just switched off leaves to reassign (apps/ops/src/technicians/TechnicianSwitch.tsx): their visits,
// or nothing at all where they had none.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Returned } from "../../apps/ops/src/technicians/TechnicianSwitch.tsx";

it("draws nothing for a technician with no visits", () => {
  expect(renderToStaticMarkup(createElement(Returned, { visits: [] }))).toBe("");
});
