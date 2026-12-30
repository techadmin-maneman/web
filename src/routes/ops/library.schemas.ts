// The call library's routes as the console calls them (./library.ts): what each is sent and what it answers.

import { z } from "@hono/zod-openapi";
import { errorResponse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { FILE_NAME_AT_MOST, LIBRARY_ROLES, TEXT_SENT_AT_MOST } from "../../policy/library.ts";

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
      description: "The kinds of call that use it, drafts included. Our own and the brand tone, every kind.",
    }),
    picked_by: KindsSchema.openapi({
      description: "Those that picked it, drafts included: none may as it is retired.",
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
            role: RoleSchema,
            set: BySomeoneSchema,
            file: z.union([z.object({ name: z.string(), kept: z.boolean() }).strict(), z.null()]).openapi({
              description:
                "Null where hidden, our own, or replaced as a price file and the caller may not see prices. " +
                "`kept` is false a year after it was last in use.",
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
  "superseded: it changed since it was read; not_changeable: it is our own, or retired; in_use: a kind of call picked it, and `picked_by` has which",
);
const WRONG = errorResponse(
  "invalid_request: `name.` or `text.` with `empty`, `too_long`, `taken` or `twice`, the last with `item.` and the ID " +
    "of the one that has the same words; `file` where it is not the caller's, or has gone",
);
const BUSY = errorResponse("busy: more files were uploaded, or refused as already there, than a day's work makes");
const over = { revision: z.string() };
const filed = {
  file: z.uuid().openapi({ description: "The upload's ID." }),
  text: z.string().max(TEXT_SENT_AT_MOST).openapi({ description: "Its text, as the console read it from the file." }),
};
const body = <T extends z.ZodRawShape>(shape: T) => ({
  params,
  body: { required: true, ...json(z.object(shape).strict()) },
});

export const listRoute = opsRoute({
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
export const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "One item of the call library: its text and its versions",
  request: { params },
  responses: { 200: answer, 404: NO_ITEM },
});
export const fileRoute = opsRoute({
  method: "get",
  path: `${PATH}/versions/{version}/file`,
  summary: "The original a version was read from",
  request: { params: params.extend({ version: z.coerce.number().int().positive() }) },
  responses: {
    200: { description: "The file", content: { "application/octet-stream": { schema: z.string() } } },
    403: errorResponse("not_permitted: it is a price file, or was replaced as one, and the caller may not see prices"),
    404: errorResponse("not_found: there is no such version, or its original is not there"),
  },
});
/** Its letters escaped, as a header holds none but the plainest: in the address it would stand in every log of one. */
const FileNameSchema = z
  .string()
  .transform((escaped, context) => {
    try {
      return decodeURIComponent(escaped).trim();
    } catch {
      context.addIssue("not a name with its letters escaped");
      return z.NEVER;
    }
  })
  .pipe(z.string().min(1).max(FILE_NAME_AT_MOST))
  .openapi({ type: "string", description: "The file's name on disk, each letter escaped as in an address." });
export const uploadRoute = opsRoute({
  method: "post",
  path: "/api/library-files",
  summary:
    "Upload a text, Word or PDF file of at most 10 MB, to add to the library; one never added goes within a day or so",
  request: { headers: z.object({ "x-file-name": FileNameSchema }) },
  responses: {
    201: { description: "Kept", ...json(z.object({ id: z.uuid() }).strict().openapi("LibraryFileKept")) },
    400: errorResponse("invalid_request: `file` is over 10 MB, or no text, Word or PDF file"),
    503: BUSY,
  },
});
export const addRoute = opsRoute({
  method: "post",
  path: "/api/library",
  summary: "Add an uploaded file to the library, with the text read from it",
  request: {
    body: { required: true, ...json(z.object({ ...filed, name: z.string().max(200), role: RoleSchema }).strict()) },
  },
  responses: { 201: answer, 403: NOT_THEIRS, 400: WRONG, 503: BUSY },
});
const changed = { 200: answer, 403: NOT_THEIRS, 404: NO_ITEM, 409: LATE, 503: BUSY };
export const setRoute = opsRoute({
  method: "patch",
  path: PATH,
  summary: "Rename an item, or give it another role",
  request: body({ ...over, name: z.string().max(200).optional(), role: RoleSchema.optional() }),
  responses: { ...changed, 400: WRONG },
});
export const replaceRoute = opsRoute({
  method: "post",
  path: `${PATH}/replace`,
  summary: "Put another file in place of the one in use, for every kind of call that uses it",
  request: body({ ...over, ...filed }),
  responses: { ...changed, 400: WRONG },
});
export const goBackRoute = opsRoute({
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
export const checkRoute = overRoute("check", "Say an item's text is still right");
export const retireRoute = overRoute(
  "retire",
  "Take an item no kind of call uses out of the library, its versions kept",
);
export const restoreRoute = overRoute("restore", "Bring a retired item back as it was");
