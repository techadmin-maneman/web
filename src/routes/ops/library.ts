// The call library, behind Access: what the AI calls answer from (docs/decisions/0454-the-call-library.md). Whoever
// manages Growth or clients and care adds, replaces and retires a file. A price file asks for Settings, Prices as well,
// to change it or to move one in or out of that role; without it, its name and role are all that is given of it.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { kindsByFile } from "../../domain/calls/kind-library.ts";
import {
  addLibraryItem,
  checkLibraryItem,
  replaceLibraryFile,
  restoreLibraryItem,
  retireLibraryItem,
  setLibraryItem,
  useVersionAgain,
  type LibraryMoved,
  type LibraryWrong,
} from "../../domain/calls/library-changes.ts";
import { keepFile, originalFile } from "../../domain/calls/library-files.ts";
import {
  libraryItem,
  libraryItems,
  libraryText,
  libraryVersions,
  type LibraryItem,
} from "../../domain/calls/library.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { actorOf, written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { permits, wouldPermit } from "../../http/staff-access.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import { DAY_MS } from "../../lib/durations.ts";
import {
  CHANGING_THE_LIBRARY,
  FILE_BYTES_AT_MOST,
  FILE_NAME_AT_MOST,
  LIBRARY_ROLES,
  SEEING_PRICES,
  type LibraryRole,
} from "../../policy/library.ts";

type Ops = Context<AppEnv>;

const KindsSchema = z.array(z.object({ id: z.string(), name: z.string() }).strict());
const DidSchema = z.object({ by: z.string(), at: z.iso.datetime() }).strict();
const BySomeoneSchema = z.object({ by: z.union([z.string(), z.null()]), at: z.iso.datetime() }).strict();
const RoleSchema = z.enum(LIBRARY_ROLES).openapi({ description: "`script` is suggestions, `tone` the brand's voice." });

const listed = {
  id: z.string(),
  name: z.string(),
  role: RoleSchema,
  own: z
    .boolean()
    .openapi({ description: "Whether it is ours, made from the site and Settings: it is not changed here." }),
  checked: BySomeoneSchema.openapi({ description: "Who last said it is right; `by` is null for our own." }),
  due: z.boolean().openapi({ description: "Whether it is due a check." }),
  retired: z.union([DidSchema, z.null()]),
};
const ItemSchema = z
  .object({
    ...listed,
    revision: z.string().openapi({ description: "The item as it stands, which a change names." }),
    due_at: z
      .union([z.iso.datetime(), z.null()])
      .openapi({ description: "When it is next due a check; null for our own, and for one retired." }),
    used_by: KindsSchema.openapi({
      description: "The kinds of call that use it, drafts included: none may as it is retired. Our own, every kind.",
    }),
    mine: z.boolean().openapi({ description: "Whether the caller may change it." }),
    hidden: z
      .boolean()
      .openapi({ description: "Whether its text and files are kept from the caller, who may not see prices." }),
    text: z.union([z.string(), z.null()]).openapi({ description: "Null where hidden, or our own not made yet." }),
    versions: z
      .array(
        z
          .object({
            version: z.number().int(),
            in_use: z.boolean(),
            set: BySomeoneSchema,
            file: z.union([z.object({ name: z.string(), kept: z.boolean() }).strict(), z.null()]).openapi({
              description: "Null where hidden, or our own. `kept` is false a year after it was last in use.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "Newest first." }),
  })
  .strict()
  .openapi("LibraryItem");

const answer = {
  description: "The item as it now stands",
  ...json(z.object({ item: ItemSchema }).strict().openapi("LibraryItemAnswer")),
};
const params = z.object({ item: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/) });
const PATH = "/api/library/{item}";
const NO_ITEM = errorResponse("not_found: there is no such item");
const NOT_THEIRS = errorResponse("not_permitted: it is a price file, or would be, and the caller may not see prices");
const LATE = errorResponse(
  "superseded: it changed since it was read; not_changeable: it is our own, or retired; in_use: a kind of call uses it, and `used_by` has which",
);
const WRONG = errorResponse(
  "invalid_request: `name.` or `text.` with `empty`, `too_long`, `taken` or `twice`, the last with `item.` and the ID " +
    "of the one that has the same words; `file` where it is not the caller's, or has gone",
);
const over = { revision: z.string() };
const filed = {
  file: z.uuid().openapi({ description: "The upload's ID." }),
  text: z.string().max(FILE_BYTES_AT_MOST).openapi({ description: "Its text, as the console read it from the file." }),
};
const body = <T extends z.ZodRawShape>(shape: T) => ({
  params,
  body: { required: true, ...json(z.object(shape).strict()) },
});

const listRoute = opsRoute({
  method: "get",
  path: "/api/library",
  summary: "What the AI calls answer from: each item, never its text",
  responses: {
    200: {
      description: "The items, A to Z, those retired included",
      ...json(
        z
          .object({
            items: z.array(
              z
                .object({
                  ...listed,
                  used_by: z
                    .array(z.string())
                    .openapi({ description: "The kinds of call that use it, by ID, drafts included." }),
                })
                .strict(),
            ),
            kinds: KindsSchema.openapi({ description: "The kinds of call not retired, in order." }),
            may_add: z.boolean(),
            sees_prices: z
              .boolean()
              .openapi({ description: "Whether the caller may read, add and change a price file." }),
          })
          .strict()
          .openapi("LibraryList"),
      ),
    },
  },
});
const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "One item of the call library: its text and its versions",
  request: { params },
  responses: { 200: answer, 404: NO_ITEM },
});
const fileRoute = opsRoute({
  method: "get",
  path: `${PATH}/versions/{version}/file`,
  summary: "The original a version was read from",
  request: { params: params.extend({ version: z.coerce.number().int().positive() }) },
  responses: {
    200: { description: "The file", content: { "application/octet-stream": { schema: z.string() } } },
    403: errorResponse("not_permitted: it is a price file, and the caller may not see prices"),
    404: errorResponse("not_found: there is no such version, or its original is not there"),
  },
});
const uploadRoute = opsRoute({
  method: "post",
  path: "/api/library-files",
  summary:
    "Upload a text, Word or PDF file of at most 10 MB, to add to the library; one never added goes within a day or so",
  request: { query: z.object({ name: z.string().trim().min(1).max(FILE_NAME_AT_MOST) }) },
  responses: {
    201: { description: "Kept", ...json(z.object({ id: z.uuid() }).strict().openapi("LibraryFileKept")) },
    400: errorResponse("invalid_request: `file` is over 10 MB, or no text, Word or PDF file"),
    503: errorResponse("busy: more files were uploaded today than a day's work makes"),
  },
});
const addRoute = opsRoute({
  method: "post",
  path: "/api/library",
  summary: "Add an uploaded file to the library, with the text read from it",
  request: {
    body: { required: true, ...json(z.object({ ...filed, name: z.string().max(200), role: RoleSchema }).strict()) },
  },
  responses: { 201: answer, 403: NOT_THEIRS, 400: WRONG },
});
const changed = { 200: answer, 403: NOT_THEIRS, 404: NO_ITEM, 409: LATE };
const setRoute = opsRoute({
  method: "patch",
  path: PATH,
  summary: "Rename an item, or give it another role",
  request: body({ ...over, name: z.string().max(200).optional(), role: RoleSchema.optional() }),
  responses: { ...changed, 400: WRONG },
});
const replaceRoute = opsRoute({
  method: "post",
  path: `${PATH}/replace`,
  summary: "Put another file in place of the one in use, for every kind of call that uses it",
  request: body({ ...over, ...filed }),
  responses: { ...changed, 400: WRONG },
});
const goBackRoute = opsRoute({
  method: "post",
  path: `${PATH}/go-back`,
  summary: "Use an older version again",
  request: body({ ...over, version: z.number().int().positive() }),
  responses: { ...changed, 400: WRONG },
});
const overRoute = <A extends string>(act: A, summary: string) =>
  opsRoute({
    method: "post",
    path: `${PATH}/${act}` as const,
    summary,
    request: body(over),
    responses: { ...changed, 400: WRONG },
  });
const checkRoute = overRoute("check", "Say an item's text is still right");
const retireRoute = overRoute("retire", "Take an item no kind of call uses out of the library, its versions kept");
const restoreRoute = overRoute("restore", "Bring a retired item back as it was");

const seesPrices = (c: Ops): Promise<boolean> => wouldPermit(c, SEEING_PRICES);

/** The kinds that use an item, in their order: our own goes to every one. */
const usersOf = ({ id, own }: LibraryItem, { kinds, using }: Awaited<ReturnType<typeof kindsByFile>>) =>
  own ? [...kinds] : kinds.filter((kind) => using.get(id)?.has(kind.id));

/** The fields of a refusal of what was given: `item.` and its ID where another has the same words. */
function wrongFields(wrong: LibraryWrong): string[] {
  if (wrong.outcome === "wrong") return [wrong.why];
  return wrong.outcome === "twice" ? ["text.twice", `item.${wrong.item}`] : ["file"];
}

/** When an item is next due a check; null for our own, and for one retired. */
type DueAt = (item: LibraryItem) => string | null;
async function dueAtOf(c: Ops): Promise<DueAt> {
  const { libraryCheckDays } = await opsInputs(c);
  return ({ own, retired, checked }) =>
    own || retired !== null ? null : new Date(Date.parse(checked.at) + libraryCheckDays * DAY_MS).toISOString();
}
function inList(c: Ops, item: LibraryItem, dueAt: DueAt) {
  const { id, name, role, own, checked, retired } = item;
  const at = dueAt(item);
  return { ...{ id, name, role, own, checked, retired }, due: at !== null && at <= c.var.deps.now().toISOString() };
}

async function asItStands(c: Ops, id: string) {
  const db = c.env.DB;
  const item = await libraryItem(db, id);
  if (item === null) return null;
  const [text, versions, uses, dueAt, prices, manages] = await Promise.all([
    libraryText(db, id),
    libraryVersions(db, id),
    kindsByFile(db),
    dueAtOf(c),
    seesPrices(c),
    wouldPermit(c, CHANGING_THE_LIBRARY),
  ]);
  const hidden = item.role === "prices" && !prices;
  return {
    item: {
      ...inList(c, item, dueAt),
      due_at: dueAt(item),
      revision: item.revision,
      used_by: usersOf(item, uses),
      mine: manages && !hidden && !item.own,
      hidden,
      text: hidden ? null : text,
      versions: versions.map(({ version, inUse, set, file }) => ({
        ...{ version, in_use: inUse, set },
        file: hidden || file === null ? null : { name: file.name, kept: file.kept },
      })),
    },
  };
}

function registerReads(app: App): void {
  app.openapi(listRoute, async (c) => {
    const [items, uses, dueAt, prices, manages] = await Promise.all([
      libraryItems(c.env.DB),
      kindsByFile(c.env.DB),
      dueAtOf(c),
      seesPrices(c),
      wouldPermit(c, CHANGING_THE_LIBRARY),
    ]);
    const shown = items.map((item) => ({
      ...inList(c, item, dueAt),
      used_by: usersOf(item, uses).map(({ id }) => id),
    }));
    return c.json({ items: shown, kinds: [...uses.kinds], may_add: manages, sees_prices: prices }, 200);
  });

  app.openapi(oneRoute, async (c) => {
    const stands = await asItStands(c, c.req.valid("param").item);
    return stands === null ? refuse(c, "not_found") : c.json(stands, 200);
  });

  app.openapi(fileRoute, async (c) => {
    const { item: id, version } = c.req.valid("param");
    const item = await libraryItem(c.env.DB, id);
    if (item === null) return refuse(c, "not_found");
    if (item.role === "prices" && !(await permits(c, SEEING_PRICES))) return refuse(c, "not_permitted");
    const file = (await libraryVersions(c.env.DB, id)).find((each) => each.version === version)?.file ?? null;
    if (file?.kept !== true) return refuse(c, "not_found");
    const original = await originalFile({ db: c.env.DB, bucket: c.env.LIBRARY }, file, c.var.deps.alertOnce, {
      message: ALERT_WORDS.library_file_missing({ item: id }),
      link: "/settings/library",
    });
    if (original === null) return refuse(c, "not_found");
    return new Response(original.body, {
      headers: {
        "Content-Type": original.type,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replaceAll("'", "%27")}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

function registerAdding(app: App): void {
  app.openapi(uploadRoute, async (c) => {
    const bytes = await cappedBody(c.req.raw, FILE_BYTES_AT_MOST);
    if (bytes === null) return refuse(c, "invalid_request", ["file"]);
    const now = c.var.deps.now();
    const day = { now, settings: c.var.config.settings };
    if (!(await takeOne(c.env.DB, "library_upload", "files", day))) return refuse(c, "busy");
    const kept = await keepFile(
      { db: c.env.DB, bucket: c.env.LIBRARY },
      { name: c.req.valid("query").name, bytes, by: actorOf(c).id, now },
    );
    return kept === null ? refuse(c, "invalid_request", ["file"]) : c.json(kept, 201);
  });

  app.openapi(addRoute, async (c) => {
    const given = c.req.valid("json");
    if (given.role === "prices" && !(await permits(c, SEEING_PRICES))) return refuse(c, "not_permitted");
    const added = await addLibraryItem(c.env.DB, given, written(c));
    if (added.outcome !== "done") return refuse(c, "invalid_request", wrongFields(added));
    const stands = await asItStands(c, added.id);
    if (stands === null) throw new Error("a library item just added is not there");
    return c.json(stands, 201);
  });
}

/** Makes a change of an item, where the caller may change one of its role, and answers with it as it then stands. */
async function moving(c: Ops, id: string, move: () => Promise<LibraryMoved>, role?: LibraryRole) {
  const item = await libraryItem(c.env.DB, id);
  if (item === null) return refuse(c, "not_found");
  if ([item.role, role].includes("prices") && !(await permits(c, SEEING_PRICES))) return refuse(c, "not_permitted");
  const moved = await move();
  switch (moved.outcome) {
    case "done":
      break;
    case "conflict":
      return refuse(c, "superseded");
    case "not_found":
    case "not_changeable":
    case "in_use":
      return refuse(c, moved.outcome);
    case "wrong":
    case "twice":
    case "no_file":
      return refuse(c, "invalid_request", wrongFields(moved));
  }
  const stands = await asItStands(c, id);
  return stands === null ? refuse(c, "not_found") : c.json(stands, 200);
}

function registerChanges(app: App): void {
  app.openapi(setRoute, (c) => {
    const { item: id } = c.req.valid("param");
    const change = c.req.valid("json");
    return moving(c, id, () => setLibraryItem(c.env.DB, { id, ...change }, written(c)), change.role);
  });
  app.openapi(replaceRoute, (c) => {
    const { item: id } = c.req.valid("param");
    return moving(c, id, () => replaceLibraryFile(c.env.DB, { id, ...c.req.valid("json") }, written(c)));
  });
  app.openapi(goBackRoute, (c) => {
    const { item: id } = c.req.valid("param");
    return moving(c, id, () => useVersionAgain(c.env.DB, { id, ...c.req.valid("json") }, written(c)));
  });
  app.openapi(checkRoute, (c) => {
    const { item: id } = c.req.valid("param");
    return moving(c, id, () => checkLibraryItem(c.env.DB, { id, ...c.req.valid("json") }, written(c)));
  });
  app.openapi(retireRoute, (c) => {
    const { item: id } = c.req.valid("param");
    return moving(c, id, () => retireLibraryItem(c.env.DB, { id, ...c.req.valid("json") }, written(c)));
  });
  app.openapi(restoreRoute, (c) => {
    const { item: id } = c.req.valid("param");
    return moving(c, id, () => restoreLibraryItem(c.env.DB, { id, ...c.req.valid("json") }, written(c)));
  });
}

export function registerOpsLibrary(app: App): void {
  registerReads(app);
  registerAdding(app);
  registerChanges(app);
}
