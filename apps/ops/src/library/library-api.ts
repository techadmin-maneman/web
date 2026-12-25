// The call library, over the console's API (src/routes/ops/library.ts).

import { urlOf } from "@maneman/web-kit/api";
import { FILE_NAME_AT_MOST } from "@rules/policy/library.ts";
import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Schemas = components["schemas"];
export type LibraryList = Schemas["LibraryList"];
export type Listed = LibraryList["items"][number];
export type Item = Schemas["LibraryItem"];
export type Role = Item["role"];
/** A file uploaded, by its ID, and the text read from it. */
export interface Filed {
  readonly file: string;
  readonly text: string;
}

/** A file of the most it may be, on a slow line. */
const UPLOAD_PATIENCE_MS = 180_000;

/** A name's first so many places, never half of a letter that takes two, which no address or header can hold. */
const cutTo = (name: string, most: number): string => name.slice(0, most).replace(/[\ud800-\udbff]$/, "");

export const libraryApi = {
  items: () => client.get("/api/library"),
  item: (item: string) => client.get("/api/library/{item}", { path: { item } }),
  /** `key` is the file's own, so one sent again, its answer lost, is kept once. */
  upload: (name: string, bytes: Uint8Array<ArrayBuffer>, key: string) =>
    client.request<Schemas["LibraryFileKept"]>("POST", urlOf("/api/library-files", undefined, undefined), {
      body: new Blob([bytes]),
      headers: {
        "Content-Type": "application/octet-stream",
        "Idempotency-Key": key,
        "X-File-Name": encodeURIComponent(cutTo(name, FILE_NAME_AT_MOST)),
      },
      patience: UPLOAD_PATIENCE_MS,
    }),
  add: (given: Filed & { readonly name: string; readonly role: Role }) => client.post("/api/library", { body: given }),
  set: (item: string, given: { readonly revision: string; readonly name?: string; readonly role?: Role }) =>
    client.patch("/api/library/{item}", { path: { item }, body: given }),
  replace: (item: string, given: Filed & { readonly revision: string }) =>
    client.post("/api/library/{item}/replace", { path: { item }, body: given }),
  goBack: (item: string, revision: string, version: number) =>
    client.post("/api/library/{item}/go-back", { path: { item }, body: { revision, version } }),
  check: (item: string, revision: string) =>
    client.post("/api/library/{item}/check", { path: { item }, body: { revision } }),
  retire: (item: string, revision: string) =>
    client.post("/api/library/{item}/retire", { path: { item }, body: { revision } }),
  restore: (item: string, revision: string) =>
    client.post("/api/library/{item}/restore", { path: { item }, body: { revision } }),
  /** The original a version was read from. */
  original: (item: string, version: number) =>
    client.request<Blob>("GET", urlOf("/api/library/{item}/versions/{version}/file", { item, version }, undefined), {
      file: true,
    }),
};
export type Answered = Awaited<ReturnType<typeof libraryApi.item>>;
