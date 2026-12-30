// Prices' calls to mm-api: the services and every price each has had and is to have, a price set or taken back, a
// consultation's name, line and length, and the standard costs. Each is the console's client's (../api.ts), one
// function a route, so a call is found, and changed, in one place.

import type { Sent } from "@maneman/web-kit/api";
import { client, type Kind, type PriceChange, type PriceWithdrawal } from "../api.ts";
import type { paths } from "../api-schema.ts";

export const pricesApi = {
  setStandardCost: (body: Sent<paths["/api/standard-costs"]["post"]>) => client.post("/api/standard-costs", { body }),
  standardCosts: () => client.get("/api/standard-costs"),
  /** The whole book, each price to come in it. */
  prices: () => client.get("/api/prices"),
  /** A price from the day it applies. The book gains a row; nothing already invoiced moves. */
  setPrice: (price: PriceChange) => client.post("/api/prices", { body: price }),
  /** A price still to come, taken back. The route refuses the one in force and every spent one. */
  withdrawPrice: (row: PriceWithdrawal) => client.post("/api/prices/withdraw", { body: row }),
  /** A price still to come set to another figure, from the day it had or another, at once. */
  correctPrice: (price: Sent<paths["/api/prices/correct"]["post"]>) =>
    client.post("/api/prices/correct", { body: price }),
  /** Every service, offered or retired, with every price it has had and is to have, and the two late fees. */
  services: () => client.get("/api/services"),
  /** Its code stays, and with it every price it has and every visit sold under them. */
  renameService: (kind: Kind, tier: string, name: string) =>
    client.post("/api/services/{kind}/{tier}/name", { path: { kind, tier }, body: { name } }),
  /** The line clients read under its name as they choose; an empty one clears it. */
  describeService: (kind: Kind, tier: string, description: string) =>
    client.post("/api/services/{kind}/{tier}/description", { path: { kind, tier }, body: { description } }),
  /** How long visits booked from now on are held and booked for. */
  setServiceLength: (kind: Kind, tier: string, minutes: number) =>
    client.post("/api/services/{kind}/{tier}/length", { path: { kind, tier }, body: { minutes } }),
  /** A new add-on, offered, with its first price from today. */
  addAddOn: (addOn: Sent<paths["/api/add-ons"]["post"]>) => client.post("/api/add-ons", { body: addOn }),
  /** An add-on changed from now on; a visit held or booked before keeps what it was booked with. */
  changeAddOn: (code: string, change: Sent<paths["/api/add-ons/{code}"]["patch"]>) =>
    client.patch("/api/add-ons/{code}", { path: { code }, body: change }),
  /** How long an add-on adds to one service, from now on; null to take the add-on's own again. */
  setAddOnVisitMinutes: (code: string, kind: Kind, tier: string, minutes: number | null) =>
    client.post("/api/add-ons/{code}/services/{kind}/{tier}/minutes", {
      path: { code, kind, tier },
      body: { minutes },
    }),
};
