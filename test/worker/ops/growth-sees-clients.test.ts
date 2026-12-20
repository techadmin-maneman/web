// What the Growth role sees of a client once fitted (docs/decisions/0421-one-profile-one-timeline.md, point 9): the list,
// the page and every tab of it, as Care does, and nothing it may not do. Every name and number is made up.

import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { aChat, aPerson, aVisit } from "../fixtures/index.ts";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person, post } from "./staff-fixtures.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const NEHA = "neha@maneman.test";
const CHAT = "22222222-2222-4222-8222-222222222222";

let growth: App;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aPerson({ id: CLIENT, name: "Arjun Mehta", mobile_e164: "+919876511111" });
  await aVisit({ person_id: CLIENT, type: "first_fit", status: "completed", service_city: "Gurgaon" });
  await aChat({ id: CHAT, person_id: CLIENT, mobile_e164: "+919876511111" });
  await listStaff(NEHA, []);
  await enforce();
});

describe("a client, to a Growth login", () => {
  const PAGE = [
    `/api/clients/${CLIENT}`,
    ...[
      "timeline",
      "photos",
      "consents",
      "pieces",
      "hair-profile",
      "notes",
      "alerts",
      "stock-match",
      "custom-orders",
    ].map((tab) => `/api/clients/${CLIENT}/${tab}`),
    `/api/conversations/${CHAT}`,
  ];

  it("is in the list, and opens with every tab and its chat", async () => {
    await holdRole(NEHA, "growth");
    growth = opsAs(person(NEHA));
    const listed = await (await request(growth, "/api/clients")).json<{ clients: { id: string }[] }>();
    expect(listed.clients.map((client) => client.id)).toContain(CLIENT);
    for (const path of PAGE) expect([path, (await request(growth, path)).status]).toEqual([path, 200]);
    expect((await post(growth, `/api/clients/${CLIENT}/photos/view`, {})).status).not.toBe(403);
  });

  it("is kept to the cities the role is given", async () => {
    await holdRole(NEHA, "growth", "city:Delhi");
    growth = opsAs(person(NEHA));
    for (const path of PAGE.slice(0, 3)) expect([path, (await request(growth, path)).status]).toEqual([path, 404]);
  });

  it("is not theirs to change, download or merge", async () => {
    await holdRole(NEHA, "growth");
    growth = opsAs(person(NEHA));
    expect((await request(growth, `/api/clients/${CLIENT}/export.html`)).status).toBe(403);
    expect((await request(growth, `/api/clients/${CLIENT}/merge/${CLIENT}`)).status).toBe(403);
    for (const [path, body] of [
      ["birth-year", { birth_year: 1984 }],
      ["notes", { text: "Called them." }],
      ["merge", { other: CLIENT, spoke_to_client: true }],
    ] as const)
      expect([path, (await post(growth, `/api/clients/${CLIENT}/${path}`, body)).status]).toEqual([path, 403]);
  });
});
