// The call library, behind Access: what the AI calls answer from (docs/decisions/0454-the-call-library.md). Whoever
// manages Growth or clients and care adds, replaces and retires a file. A price file asks for Settings, Prices as well,
// to change it or to move one in or out of that role; without it, its name and role are all that is given of it.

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
  versionFile,
  wholeLibraryItem,
  type LibraryItem,
} from "../../domain/calls/library.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { actorOf, written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { permits, wouldPermit } from "../../http/staff-access.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import { DAY_MS } from "../../lib/durations.ts";
import {
  CHANGING_THE_LIBRARY,
  FILE_BYTES_AT_MOST,
  isForEveryKind,
  SEEING_PRICES,
  type LibraryRole,
} from "../../policy/library.ts";
import {
  addRoute,
  checkRoute,
  fileRoute,
  goBackRoute,
  listRoute,
  oneRoute,
  replaceRoute,
  restoreRoute,
  retireRoute,
  setRoute,
  uploadRoute,
} from "./library.schemas.ts";

type Ops = Context<AppEnv>;

const seesPrices = (c: Ops): Promise<boolean> => wouldPermit(c, SEEING_PRICES);

type Uses = Awaited<ReturnType<typeof kindsByFile>>;
const pickersOf = ({ id }: LibraryItem, { kinds, using }: Uses) => kinds.filter((kind) => using.get(id)?.has(kind.id));
/** The kinds that use an item, in their order. */
const usersOf = (item: LibraryItem, uses: Uses) =>
  isForEveryKind(item) && item.retired === null ? [...uses.kinds] : pickersOf(item, uses);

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
  const whole = await wholeLibraryItem(db, id);
  if (whole === null) return null;
  const { item, text, versions } = whole;
  const [uses, dueAt, prices, manages] = await Promise.all([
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
      picked_by: pickersOf(item, uses),
      mine: manages && !hidden && !item.own,
      hidden,
      text: hidden ? null : text,
      versions: versions.map(({ version, inUse, role, set, file }) => ({
        ...{ version, in_use: inUse, role, set },
        file: file === null || hidden || (role === "prices" && !prices) ? null : { name: file.name, kept: file.kept },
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
    const asked = await versionFile(c.env.DB, id, version);
    if (asked === null) return refuse(c, "not_found");
    if (asked.forPrices && !(await permits(c, SEEING_PRICES))) return refuse(c, "not_permitted");
    const { file, item, inUse } = asked;
    if (file?.kept !== true) return refuse(c, "not_found");
    const missing = inUse ? ALERT_WORDS.library_file_missing : ALERT_WORDS.library_old_file_missing;
    const original = await originalFile({ db: c.env.DB, bucket: c.env.LIBRARY }, file, c.var.deps.alertOnce, {
      message: missing({ item }),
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

/** One of the day's uploads taken; false once none is left. */
const takeUpload = (c: Ops): Promise<boolean> =>
  takeOne(c.env.DB, "library_upload", "files", { now: c.var.deps.now(), settings: c.var.config.settings });

/**
 * Whether the caller may be told which item has the words they sent, or that none has: a name taken says that much. To
 * one who may not see prices each telling costs an upload, so a price file's words are not found out by trying.
 */
const mayBeTold = async (c: Ops): Promise<boolean> => (await seesPrices(c)) || (await takeUpload(c));

function registerAdding(app: App): void {
  app.openapi(uploadRoute, async (c) => {
    const bytes = await cappedBody(c.req.raw, FILE_BYTES_AT_MOST);
    if (bytes === null) return refuse(c, "invalid_request", ["file"]);
    if (!(await takeUpload(c))) return refuse(c, "busy");
    const kept = await keepFile(
      { db: c.env.DB, bucket: c.env.LIBRARY },
      { name: c.req.valid("header")["x-file-name"], bytes, by: actorOf(c).id, now: c.var.deps.now() },
    );
    return kept === null ? refuse(c, "invalid_request", ["file"]) : c.json(kept, 201);
  });

  app.openapi(addRoute, async (c) => {
    const given = c.req.valid("json");
    if (given.role === "prices" && !(await permits(c, SEEING_PRICES))) return refuse(c, "not_permitted");
    const added = await addLibraryItem(c.env.DB, given, written(c));
    const tells = added.outcome === "twice" || (added.outcome === "wrong" && added.why === "name.taken");
    if (tells && !(await mayBeTold(c))) return refuse(c, "busy");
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
    case "not_permitted":
      return refuse(c, moved.outcome);
    case "twice":
      if (!(await mayBeTold(c))) return refuse(c, "busy");
      return refuse(c, "invalid_request", wrongFields(moved));
    case "wrong":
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
    const store = { db: c.env.DB, bucket: c.env.LIBRARY };
    return moving(c, id, () => replaceLibraryFile(store, { id, ...c.req.valid("json") }, written(c)));
  });
  app.openapi(goBackRoute, (c) => {
    const { item: id } = c.req.valid("param");
    const move = { id, ...c.req.valid("json") };
    return moving(c, id, async () =>
      useVersionAgain(c.env.DB, { ...move, seesPrices: await seesPrices(c) }, written(c)),
    );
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
