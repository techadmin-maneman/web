// The agents whose newest words wait for somebody, and those of a kind retired, whatever is done to them at the provider
// (./agent-table-rows.ts).

import { expect, it } from "vitest";
import { heldInEach, SAID, TABLES } from "./agent-table-rows.ts";
import { aKind, bringTo } from "./agent-table.ts";
import { run } from "./someone-to-call.ts";

heldInEach(TABLES.waiting);

it("rings nobody once its kind is retired, and is put right all the same for when that comes back", async () => {
  const made = await aKind();
  await bringTo("in step", made);
  await run("UPDATE call_kinds SET retired_at = ?1, retired_by = 'neha'", "2026-10-05T05:00:00.000Z");
  made.agent().categories = [];
  expect(await made.look()).toEqual({ found: [], left: null });
  expect(made.agent().categories.map(({ name }) => name)).toContain("result");
  made.agent().categories = [];
  expect(await made.rings()).toEqual({ words: null, isStopped: false });
  await run("UPDATE call_kinds SET retired_at = NULL, retired_by = NULL");
  // Brought back before the next look: its calls wait for it.
  expect(await made.rings()).toEqual({ words: null, isStopped: false });
  expect((await made.look()).found).toMatchObject([{ found: "edited" }]);
  expect(await made.rings()).toEqual({ words: SAID.before, isStopped: true });
});
