// An answer to any of the console's reads, made from docs/openapi-ops.json: long names, counts in four figures, three of
// everything. One place, item or person has the same id and name wherever it is read, so a page finds what it looks up.
// Every name is made up.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { documentedPath } from "../contract.ts";
import { json } from "./answer.ts";

interface Schema {
  readonly $ref?: string;
  readonly type?: string | readonly string[];
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
  readonly oneOf?: readonly Schema[];
  readonly allOf?: readonly Schema[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly items?: Schema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly maxLength?: number;
  readonly format?: string;
  readonly pattern?: string;
}

interface Described {
  readonly paths: Readonly<
    Record<
      string,
      Readonly<Record<string, { responses?: Record<string, { content?: Record<string, { schema: Schema }> }> }>>
    >
  >;
  readonly components: { readonly schemas: Readonly<Record<string, Schema>> };
}

const API = JSON.parse(readFileSync("docs/openapi-ops.json", "utf8")) as Described;

export const madeId = (at: number): string => `e2e0aaaa-0000-4000-8000-00000000000${String(at)}`;
/** What a code may be: a flow's, a kind of call's, an item's. */
export const madeCode = (at: number): string => ["bonding_glue", "walker_tape", "scalp_cleanser"][at] ?? "bonding_glue";
const NAMES = [
  "Raghunandan Venkataraghavan",
  "Bonding adhesive, extra strong hold",
  "Secunderabad and Hyderabad store",
];
const DAY = ["2026-12-21", "2026-12-22", "2026-12-23"];

/** Words for a field, by its own name. */
function wordsFor(key: string, at: number): string {
  if (/(^|_)(id|by_id|endpoint|session)$/.test(key)) return madeId(at);
  if (/code$|^(key|setting|tier|flow|step|rule|kind|template|item|part|version_id)$/.test(key)) return madeCode(at);
  if (/mobile|phone/.test(key)) return `+9198100000${String(10 + at)}`;
  if (key.includes("gstin")) return "07AABCU9603R1ZM";
  if (key.includes("email")) return `raghunandan.v${String(at)}@example.com`;
  if (key.includes("month")) return "2026-12";
  if (key.includes("pincode")) return `11000${String(at + 1)}`;
  if (key.includes("currency")) return "INR";
  if (key.includes("country")) return "IN";
  if (key.includes("colour")) return "1B";
  if (/_at$|^at$|^(since|from|to|start|end)$/.test(key)) return `${DAY[at] ?? DAY[0] ?? ""}T05:30:00.000Z`;
  if (/(^|_)(day|date|on|until)$/.test(key)) return DAY[at] ?? "";
  if (key.includes("time")) return "10:30";
  if (key.includes("initials")) return "RV";
  if (/^(unit|sku)$/.test(key)) return key === "unit" ? "ml" : "bottle";
  if (/url|link|path/.test(key)) return "https://maneman.in/made-up";
  return NAMES[at] ?? NAMES[0] ?? "";
}

/** A string to a pattern: what the field's name gives, else the first of the shapes the API uses that fits. */
function toPattern(pattern: string, key: string, at: number): string {
  const [, source = pattern, flags = "u"] = /^(.*)\/([a-z]*)$/.exec(pattern) ?? [];
  const fits = new RegExp(source, flags);
  const tries = [
    wordsFor(key, at),
    madeCode(at),
    ...["2026-12", "10:30", `11000${String(at + 1)}`, "+919810000010", "9810000010", "add_on:beard", "Delhi", "IN"],
    ...["07AABCU9603R1ZM", "INR", "a1b2c3", "a".repeat(64), "AB1234", "LUM-2026-0042", "U12345DL2024PTC123456"],
  ];
  const found = tries.find((each) => fits.test(each));
  if (found === undefined) throw new Error(`nothing made up fits ${pattern}, for ${key}`);
  return found;
}

function numberFor(schema: Schema, key: string, at: number): number {
  const least = schema.minimum ?? 0;
  const most = schema.maximum ?? Number.MAX_SAFE_INTEGER;
  const usual = /percent|share|rate/.test(key)
    ? 42
    : /size|hours|minutes|days|tries|position|level|version|revision/.test(key)
      ? 3 + at
      : /unit|each/.test(key)
        ? 1250
        : /price|paise|amount|cost|spent|paid/.test(key)
          ? 124_000 + at * 100
          : 1240 + key.length + at;
  return Math.min(Math.max(usual, least), most);
}

/** What a thing ended by. */
const ENDED = /^(retired|closed|cancelled|removed|ended|deleted|expired|switched_off)/;
/** The most lists or records one inside another before the rest are empty: a flow's steps hold steps. */
const DEEPEST = 7;

function made(schema: Schema, key: string, at: number, deep: number): unknown {
  if (schema.$ref !== undefined) {
    const named = API.components.schemas[schema.$ref.split("/").at(-1) ?? ""];
    if (named === undefined) throw new Error(`no ${schema.$ref}`);
    return made(named, key, at, deep);
  }
  if (schema.const !== undefined) return schema.const;
  if (schema.enum !== undefined) return schema.enum[at % schema.enum.length];
  const ways = schema.anyOf ?? schema.oneOf;
  if (ways !== undefined) {
    const nothing = ways.some((each) => each.type === "null");
    // What a thing ended or was refused by is left out, so it is still in the lists of what is open.
    if (nothing && (deep > DEEPEST || ENDED.test(key))) return null;
    const some = ways.filter((each) => each.type !== "null");
    return made(some[at % some.length] ?? {}, key, at, deep);
  }
  if (schema.allOf !== undefined)
    return Object.assign({}, ...schema.allOf.map((each) => made(each, key, at, deep))) as unknown;
  const type = typeof schema.type === "string" ? schema.type : schema.type?.find((each) => each !== "null");
  switch (type) {
    case undefined:
      return null;
    case "object":
      return Object.fromEntries(
        Object.entries(schema.properties ?? {})
          .filter(([name]) => deep <= DEEPEST || schema.required?.includes(name) === true)
          .map(([name, each]) => [name, made(each, name, at, deep + 1)]),
      );
    case "array": {
      const many = deep > DEEPEST ? 0 : 3;
      const count = Math.min(Math.max(many, schema.minItems ?? 0), schema.maxItems ?? many);
      return Array.from({ length: count }, (_, index) =>
        made(schema.items ?? {}, key.replace(/s$/, ""), index, deep + 1),
      );
    }
    case "integer":
    case "number":
      return numberFor(schema, key, at);
    case "boolean":
      return at === 0 && !ENDED.test(key);
    case "null":
      return null;
    case "string": {
      if (schema.format === "uuid") return madeId(at);
      if (schema.format === "date") return DAY[at] ?? DAY[0];
      if (schema.format === "date-time") return `${DAY[at] ?? DAY[0] ?? ""}T05:30:00.000Z`;
      if (schema.pattern !== undefined) return toPattern(schema.pattern, key, at);
      return wordsFor(key, at).slice(0, schema.maxLength);
    }
    default:
      return null;
  }
}

/** Reads the local mm-api answers itself: who is signed in, and the rules every page stands on. */
const REAL = /^\/api\/(whoami|health|storage|settings|message-words|alerts)\b/;
/** Lists asked for by a write, as their filters hold people's names. */
const FINDS = ["/api/leads/find", "/api/clients/find"];

/** What a read is answered with, about what was asked for: its month, its kind of call. Undefined for no JSON. */
function madeFor(method: string, asked: URL): unknown {
  const path = documentedPath("ops", method, asked.pathname);
  const read = path === null ? undefined : API.paths[path]?.[method.toLowerCase()]?.responses?.["200"];
  const body = read?.content?.["application/json"]?.schema;
  if (path === null || body === undefined) return undefined;
  const answer = made(body, "", 0, 0) as Record<string, unknown>;
  const about = path.endsWith("}") ? { id: asked.pathname.split("/").at(-1) } : {};
  for (const [name, value] of Object.entries({ ...about, ...Object.fromEntries(asked.searchParams) }))
    if (typeof answer[name] === "string") answer[name] = value;
  return answer;
}

/** Answers every read of the console's with what is made up. */
export async function makeUp(page: Page): Promise<void> {
  await page.route("**/api/**", async (route) => {
    const method = route.request().method();
    const asked = new URL(route.request().url());
    const { pathname } = asked;
    if (REAL.test(pathname) || (method !== "GET" && !FINDS.includes(pathname))) return route.fallback();
    const body = madeFor(method, asked);
    return body === undefined ? route.fallback() : json(body)(route);
  });
}
