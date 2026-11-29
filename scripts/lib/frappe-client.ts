// The Frappe HR client the scripts use: the site's REST API, signed with an API key and secret read from the env file
// (docs/env-files.md, `.env.frappe`). Neither is ever printed. Every answer is JSON; a refusal throws with Frappe's own
// message, so a script reports why the site said no.

import { requiredEnv } from "./zoho-script-client.ts";

export type FrappeDoc = Record<string, unknown>;

export class FrappeRefused extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface FrappeScriptClient {
  /** The site's host, for what a script reports. */
  readonly site: string;
  /** The document, or null when the site has none of that name. */
  doc(doctype: string, name: string): Promise<FrappeDoc | null>;
  /** The names of the documents matching every field given. */
  names(doctype: string, filters: Readonly<Record<string, unknown>>): Promise<string[]>;
  /** The documents' fields asked for, for every document matching the filters. */
  list(doctype: string, fields: readonly string[], filters?: Readonly<Record<string, unknown>>): Promise<FrappeDoc[]>;
  insert(doctype: string, doc: FrappeDoc): Promise<FrappeDoc>;
  update(doctype: string, name: string, doc: FrappeDoc): Promise<FrappeDoc>;
  submit(doctype: string, name: string): Promise<void>;
  cancel(doctype: string, name: string): Promise<void>;
  remove(doctype: string, name: string): Promise<void>;
  rename(doctype: string, from: string, to: string): Promise<void>;
  /** A whitelisted server method, by its dotted path; its `message`. */
  method(path: string, args?: Readonly<Record<string, unknown>>): Promise<unknown>;
}

const resource = (doctype: string, name?: string): string =>
  `/api/resource/${encodeURIComponent(doctype)}${name === undefined ? "" : `/${encodeURIComponent(name)}`}`;

/** Frappe's reason for a refusal: its exception's last line, without the traceback. */
function reasonOf(json: unknown, status: number): string {
  if (typeof json === "object" && json !== null) {
    const answer = json as { exception?: unknown; _server_messages?: unknown; message?: unknown };
    if (typeof answer.exception === "string") return answer.exception.split("\n").at(-1) ?? answer.exception;
    if (typeof answer._server_messages === "string") {
      try {
        const messages = JSON.parse(answer._server_messages) as string[];
        return messages.map((m) => (JSON.parse(m) as { message?: string }).message ?? m).join("; ");
      } catch {
        return answer._server_messages;
      }
    }
    if (typeof answer.message === "string") return answer.message;
  }
  return `HTTP ${String(status)}`;
}

export function frappeScriptClient(
  env: Readonly<Record<string, string | undefined>> = process.env,
): FrappeScriptClient {
  const base = requiredEnv("FRAPPE_URL", env).replace(/\/+$/, "");
  const authorization = `token ${requiredEnv("FRAPPE_API_KEY", env)}:${requiredEnv("FRAPPE_API_SECRET", env)}`;

  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: authorization,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text === "" ? null : JSON.parse(text);
    } catch {
      // Not JSON: the status says enough.
    }
    if (!response.ok) throw new FrappeRefused(response.status, reasonOf(json, response.status));
    return json;
  }

  const data = (json: unknown): FrappeDoc => (json as { data?: FrappeDoc } | null)?.data ?? {};
  const query = (params: Record<string, unknown>): string =>
    "?" +
    new URLSearchParams(
      Object.entries(params).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]),
    ).toString();

  return {
    site: new URL(base).host,
    async doc(doctype, name) {
      try {
        return data(await call("GET", resource(doctype, name)));
      } catch (error) {
        if (error instanceof FrappeRefused && error.status === 404) return null;
        throw error;
      }
    },
    async names(doctype, filters) {
      const rows = await this.list(doctype, ["name"], filters);
      return rows.map((row) => String(row.name));
    },
    async list(doctype, fields, filters = {}) {
      const answer = await call("GET", resource(doctype) + query({ fields, filters, limit_page_length: 0 }));
      return (answer as { data?: FrappeDoc[] } | null)?.data ?? [];
    },
    async insert(doctype, doc) {
      return data(await call("POST", resource(doctype), doc));
    },
    async update(doctype, name, doc) {
      return data(await call("PUT", resource(doctype, name), doc));
    },
    async submit(doctype, name) {
      await call("PUT", resource(doctype, name), { docstatus: 1 });
    },
    async cancel(doctype, name) {
      await call("POST", "/api/method/frappe.client.cancel", { doctype, name });
    },
    async remove(doctype, name) {
      await call("DELETE", resource(doctype, name));
    },
    async rename(doctype, from, to) {
      await call("POST", "/api/method/frappe.client.rename_doc", { doctype, old_name: from, new_name: to });
    },
    async method(path, args = {}) {
      const answer = await call("POST", `/api/method/${path}`, args);
      return (answer as { message?: unknown } | null)?.message ?? null;
    },
  };
}
