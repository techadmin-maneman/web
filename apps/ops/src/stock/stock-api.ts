// Stock's calls to mm-api: movements recorded, the places, the labelled units and lots, transfers received or sent
// back, and the demand on stock. Each is the console's client's (../api.ts), one function a route, so a call is found,
// and changed, in one place.

import type { Sent } from "@maneman/web-kit/api";
import {
  client,
  type StockPlaceAdd,
  type StockPlaceChange,
  type StockCount,
  type StockDelivery,
  type StockTransfer,
  type StockWriteOff,
} from "../api.ts";
import type { paths } from "../api-schema.ts";

export const stockApi = {
  addUnits: (body: Sent<paths["/api/stock/units"]["post"]>) => client.post("/api/stock/units", { body }),
  demand: () => client.get("/api/stock/demand"),
  toSend: () => client.get("/api/stock/to-send"),
  /** Made the first time it is asked for, and the same ever after: nothing a screen shows changes. */
  labelLot: (id: string) => client.post("/api/stock/lots/{id}/label", { path: { id }, looks: true }),
  receiveTransfer: (id: string, body: Sent<paths["/api/stock/transfers/{id}/receive"]["post"]>) =>
    client.post("/api/stock/transfers/{id}/receive", { path: { id }, body }),
  sendBack: (id: string) => client.post("/api/stock/transfers/{id}/send-back", { path: { id } }),
  unit: (code: string) => client.get("/api/stock/units/{code}", { path: { code } }),
  units: (query: NonNullable<paths["/api/stock/units"]["get"]["parameters"]["query"]>) =>
    client.get("/api/stock/units", { query }),
  recordDelivery: (delivery: StockDelivery) => client.post("/api/stock/deliveries", { body: delivery }),
  recordTransfer: (moved: StockTransfer) => client.post("/api/stock/transfers", { body: moved }),
  /** The ledger takes the difference from what it held. */
  recordCount: (counted: StockCount) => client.post("/api/stock/counts", { body: counted }),
  recordWriteOff: (lost: StockWriteOff) => client.post("/api/stock/write-offs", { body: lost }),
  /** Lets go the key of a write of these fields whose answer was lost: the same again is then a new one. */
  letGo: (url: string, fields: Readonly<Record<string, unknown>>) => {
    client.letGo(url, fields);
  },
  /** The movements of some days, either end left open. */
  movements: (query: NonNullable<paths["/api/stock/movements"]["get"]["parameters"]["query"]>) =>
    client.get("/api/stock/movements", { query }),
  /** Rows of a file, written in order; one refused as it is written stops the rest. */
  recordMovements: (movements: Sent<paths["/api/stock/movements"]["post"]>["movements"]) =>
    client.post("/api/stock/movements", { body: { movements } }),
  addStockPlace: (place: StockPlaceAdd) => client.post("/api/stock/places", { body: place }),
  changeStockPlace: (id: string, change: StockPlaceChange) =>
    client.post("/api/stock/places/{id}", { path: { id }, body: change }),
};
