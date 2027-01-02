// The one connection to Frappe HR's REST API every part of the provider (./frappe.ts) calls through: each request
// signed with the integration user's API key through vendorFetch, which never logs the URL or the key; Frappe's
// refusals as HrRefused; and the employee read behind each console's guard (Test employees on staging alone).

import type { FrappeSettings } from "../../config/hr-settings.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import { reasonOf, text, type Doc } from "./frappe-docs.ts";
import { HrRefused } from "./types.ts";

export const resource = (doctype: string, name?: string) =>
  `/api/resource/${encodeURIComponent(doctype)}${name === undefined ? "" : `/${encodeURIComponent(name)}`}`;

const query = (params: Record<string, unknown>) =>
  "?" +
  new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]),
  ).toString();

export const dataOf = (answer: unknown): unknown => (answer as { data?: unknown } | null)?.data ?? null;
const messageOf = (answer: unknown): unknown => (answer as { message?: unknown } | null)?.message ?? null;

/** The calls every part below makes: one request, a list, a server method, and the employee behind staging's guard. */
export interface Site {
  call(step: string, method: string, path: string, body?: unknown): Promise<unknown>;
  list(step: string, doctype: string, params: Record<string, unknown>): Promise<Doc[]>;
  method(step: string, path: string, args: Doc): Promise<unknown>;
  /** A file Frappe serves, as its bytes; null where Frappe has none. */
  file(step: string, path: string): Promise<Uint8Array | null>;
  /** The integration user's own name, as Frappe records it as each document's owner. */
  me(): Promise<string>;
  /** Null for no such employee; refused on staging for anyone but a Test employee. */
  employeeDoc(id: string): Promise<Doc | null>;
  /** As employeeDoc, and refused for no such employee. */
  existing(id: string): Promise<Doc>;
  readonly testOnly: boolean;
}

export function frappeSite(
  settings: FrappeSettings,
  deps: VendorFetchDependencies & { readonly timeoutMs?: number },
): Site {
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const headers = { Authorization: `token ${settings.apiKey}:${settings.apiSecret}`, Accept: "application/json" };
  let integrationUser: Promise<string> | null = null;

  /** One call; null for a GET of something Frappe does not have. Any other failure is an HrRefused. */
  async function call(step: string, method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await vendorFetch(deps, { vendor: "frappe-hr", step, timeoutMs }, settings.url + path, {
      method,
      headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response instanceof VendorUnreachable) throw new HrRefused("unavailable", response.message);
    const answer: unknown = await response.json().catch(() => null);
    if (response.ok) return answer;
    if (response.status === 404 && method === "GET") return null;
    // Our key, our pace, or Frappe itself: nothing about the record, so it is asked again later.
    if ([401, 403, 429].includes(response.status) || response.status >= 500) {
      throw new HrRefused(
        "unavailable",
        `Frappe answered ${String(response.status)}: ${reasonOf(answer)}`,
        response.status,
      );
    }
    throw new HrRefused("validation", reasonOf(answer), response.status);
  }

  async function file(step: string, path: string): Promise<Uint8Array | null> {
    const response = await vendorFetch(deps, { vendor: "frappe-hr", step, timeoutMs }, settings.url + path, {
      headers,
    });
    if (response instanceof VendorUnreachable) throw new HrRefused("unavailable", response.message);
    if (response.status === 404) return null;
    if (!response.ok) throw new HrRefused("unavailable", `Frappe answered ${String(response.status)}`, response.status);
    return new Uint8Array(await response.arrayBuffer());
  }

  /** Read once by this site, which one request or one scheduled run makes for itself. */
  const known = new Map<string, Doc>();
  const site: Site = {
    call,
    file,
    testOnly: settings.testOnly,
    async list(step, doctype, params) {
      const rows = dataOf(await call(step, "GET", resource(doctype) + query({ limit_page_length: 500, ...params })));
      return Array.isArray(rows) ? (rows as Doc[]) : [];
    },
    async method(step, path, args) {
      return messageOf(await call(step, "POST", `/api/method/${path}`, args));
    },
    me() {
      integrationUser ??= call("logged_user", "GET", "/api/method/frappe.auth.get_logged_user").then(
        (answer) => text(messageOf(answer)) ?? "",
      );
      return integrationUser;
    },
    async employeeDoc(id) {
      const doc = dataOf(await call("employee", "GET", resource("Employee", id))) as Doc | null;
      if (doc === null) return null;
      const test = Number(doc.mm_test_employee) === 1;
      if (settings.testOnly && !test) {
        throw new HrRefused("not_test", `${id} is not a Test employee, and staging touches only those`);
      }
      // Production's guard, the mirror of staging's: a Test employee is staging's, never a real technician.
      if (!settings.testOnly && test) {
        throw new HrRefused("not_test", `${id} is a Test employee, which production passes over`);
      }
      return doc;
    },
    async existing(id) {
      const doc = known.get(id) ?? (await site.employeeDoc(id));
      if (doc === null) throw new HrRefused("validation", `Frappe has no employee ${id}`);
      known.set(id, doc);
      return doc;
    },
  };
  return site;
}

/** The employees each console keeps: staging its Test employees alone, production everyone else. */
export const testFilter = (site: Site): unknown[] => [["mm_test_employee", site.testOnly ? "=" : "!=", 1]];
