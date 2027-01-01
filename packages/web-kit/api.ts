// The one way the front ends call mm-api (ADR 0037's "API client"). Each front end makes its client from its own
// surface's document, which `npm run openapi` writes into its api-schema.ts:
//
//   const client = createClient<paths, ErrorCode>({ onSessionEnded: ... });
//   client.get("/api/visits/{id}", { path: { id } });
//   client.post("/api/auth/otp", { body: { mobile } });
//
// so a path, a query, a body and what the answer carries are all checked
// against the API as it is. Every answer is read the same way:
//
//   - a success carries the body of its 2xx answer, null when it has none,
//     and whether the service worker answered from its copy (`cached`);
//   - a refusal carries the API's code and the fields it refused, and, on a
//     technician's write for a job given to another technician, whom and when;
//   - a call that never reached the API, gave up waiting, or was answered by
//     something that is not the API (a Wi-Fi sign-in page) is "offline"; a
//     keyed write (`keyWrites`) that may have been done all the same, as its
//     answer never came or was cut off, is "unconfirmed" and keeps its key;
//   - a session that has ended is heard in one place, `onSessionEnded`,
//     whichever call met it.
//
// Every call is same-origin, so the session's cookie goes with it and the
// Origin matches (docs/decisions/0026-hosts-and-surfaces.md).

import { pageBuild } from "./build.ts";
import { begin } from "./mid-act.ts";
import type { Keys, Turns } from "./putting-back.ts";

export type Method = "get" | "post" | "put" | "patch" | "delete";

// ---- Reading a surface's document --------------------------------------------

/** An operation as openapi-typescript writes it. */
interface Operation {
  readonly parameters: object;
  readonly responses: object;
}

/** The paths of a document that answer to `method`. */
export type PathOf<Paths, M extends Method> = {
  [P in keyof Paths]: Paths[P] extends Record<M, Operation> ? P : never;
}[keyof Paths] &
  string;

/** The operation at one path and method. */
export type OperationAt<Paths, P extends keyof Paths, M extends Method> =
  Paths[P] extends Record<M, infer Op> ? Op : never;

type JsonOf<Answer> = Answer extends { content: { "application/json": infer Body } } ? Body : null;

/** What an operation answers with when it succeeds: its 2xx answer's body, or null when it has none. */
export type Success<Op> = Op extends { responses: infer Answers }
  ? { [Status in keyof Answers]: Status extends 200 | 201 | 202 | 204 ? JsonOf<Answers[Status]> : never }[keyof Answers]
  : never;

/** What an operation is sent as its body. */
export type Sent<Op> = Op extends { requestBody?: { content: { "application/json": infer Body } } } ? Body : never;

type PathPart<Op> = Op extends { parameters: { path: infer Path } } ? { readonly path: Path } : unknown;

type QueryPart<Op> = Op extends { parameters: { query: infer Query } }
  ? { readonly query: Query }
  : Op extends { parameters: { query?: infer Query } }
    ? [Query] extends [undefined]
      ? unknown
      : { readonly query?: Query }
    : unknown;

type BodyPart<Op> = Op extends { requestBody: { content: { "application/json": infer Body } } }
  ? { readonly body: Body }
  : Op extends { requestBody?: { content: { "application/json": infer Body } } }
    ? { readonly body?: Body }
    : unknown;

/** What one call is given: its path's parts, its query and its body, as the operation asks, and how to send it. */
export type CallOptions<Op> = PathPart<Op> & QueryPart<Op> & BodyPart<Op> & Sending;

/** How to send one call, whatever the operation. */
interface Sending {
  /** Headers of the call's own, as the technician app's event id. */
  readonly headers?: Readonly<Record<string, string>>;
  /** How long to wait for this call, in milliseconds, in place of the client's own patience. */
  readonly patience?: number;
  /** It goes on its way though the page is closed or put away meanwhile, as an SOS must. Small calls only. */
  readonly keepalive?: true;
  /** It waits for no Undo on its way (./putting-back.ts), as an SOS must not. */
  readonly ahead?: true | undefined;
  /**
   * It changes nothing a screen shows, though it is not a GET: what is typed in a search, or a device's alerts given
   * again. One whose body says `confirm: false`, which asks what a write would do, is known without it.
   */
  readonly looks?: true;
}

/** What `request` sends: a body as it is or as JSON, and whether the answer is a file rather than JSON. */
interface Asking extends Sending {
  readonly body?: BodyInit;
  readonly json?: unknown;
  /** The answer is a file, as a photograph the console opens, and is kept as it came. */
  readonly file?: boolean;
  /** A file sent up: a signal that drops it may carry the smaller calls, so `onUnreached` is not told. */
  readonly upload?: true;
}

/** The options argument: required when the operation needs a path, a query or a body, and optional when not. */
type OptionsArgument<Op> = object extends CallOptions<Op> ? [options?: CallOptions<Op>] : [options: CallOptions<Op>];

// ---- Answers -----------------------------------------------------------------

/** Why a call failed without the API saying: it never reached it, or the API gave no code. */
export type LocalCode = "offline" | "unconfirmed" | "unknown";

/** The technician a job went to, by first name, and when ops moved it there (docs/open-points.md, item 92). */
export interface Moved {
  readonly technician: string;
  /** Null where nothing recorded when. */
  readonly at: string | null;
}

/**
 * A call's answer. `cached` is true when the service worker answered from its
 * copy (the header both apps' service workers set); `fields` names what an
 * invalid request got wrong, or what changed under a superseded one; `moved`,
 * on a superseded write of a job given to another technician, says to whom;
 * `requestId` is the API's ID for the call, which every line it logged of the
 * call carries, and null when the API never answered.
 */
export type Answer<T, Code extends string = string> =
  | { readonly ok: true; readonly status: number; readonly body: T; readonly cached: boolean }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: Code | LocalCode;
      readonly fields: readonly string[];
      readonly moved: Moved | null;
      readonly requestId: string | null;
    };

/** How long a call waits before it counts as no connection, in milliseconds: a GET, and any other call. */
export interface Patience {
  readonly read: number;
  readonly write: number;
}

/**
 * For an app that sets no patience of its own: past the API's slowest answer a person waits on, and well short
 * of the many minutes a browser would leave a button busy on a signal that never answers.
 */
const DEFAULT_PATIENCE: Patience = { read: 60_000, write: 60_000 };

export interface ClientOptions {
  /** How long a call waits before it counts as no connection; DEFAULT_PATIENCE unless the app sets its own. */
  readonly patience?: Patience;
  /** "manual" where a redirect is never the API's, as behind the console's Access. */
  readonly redirect?: RequestRedirect;
  /** Whether a refusal means the session has ended: a 401 unless the app says more. */
  readonly sessionEnded?: (response: Response, code: string | undefined) => boolean;
  /** The one place a session that has ended is heard, with the API's code, whichever call met it. */
  readonly onSessionEnded?: (code: string) => void;
  /**
   * Which session the app is in, or null with nobody in, read as a call goes and again as it is refused: one asked for
   * in another session, or in none, says nothing of this one's end. Without it, every call's refusal is heard.
   */
  readonly sessionNow?: () => unknown;
  /** Every answer that reached the API, once read: the technician app sets its signal from it. */
  readonly onAnswer?: (response: Response) => void;
  /** Each answer the API gave now, not one a service worker answered from its copy: the apps set their clock from it. */
  readonly onFreshAnswer?: (response: Response) => void;
  /** A call that reached nothing, or nothing that was the API. */
  readonly onUnreached?: () => void;
  /**
   * Where Cloudflare Access may stand in front of the app, as on staging: a call it sent to its login page, its sign-in
   * run out. The redirect is not followed, and the call answers as no connection, so nothing counts it as refused.
   */
  readonly onAccessLapsed?: () => void;
  /**
   * A call as it is really sent, not as it is asked for: one held behind an Undo is told as it goes, and one shared by
   * two askers once. What it gives back hears the answer before any asker does.
   */
  readonly onAsk?: (url: string) => (answer: Answer<unknown>) => void;
  /** The code of a refusal that carried none, by its status: the technician app counts a bare 409 as superseded. */
  readonly missingCode?: (status: number) => string;
  /**
   * Whether each write carries an Idempotency-Key: a new one, or, for a write sent again whose answer never came, the
   * one it went with, so the API answers it as it did rather than doing it twice. Such a write is said to be
   * `unconfirmed`, not offline: it may have been done. A call that only looks (`onlyLooks`) carries none, as its answer
   * would be the one given then, not how things stand now. The last write asked for again while it is out is not sent: it
   * shares the first's answer.
   */
  readonly keyWrites?: boolean;
  /**
   * Whether a write may still go, asked as it goes, after its wait for its turn: one that may not is never sent, and
   * answers as no connection. A call that only looks is not asked about.
   */
  readonly mayWrite?: (url: string) => boolean;
  /** A write as it goes; what it gives back is called once it is answered, or given up on. */
  readonly onSending?: () => () => void;
  /** A write the API took, once answered: the apps tell whatever shows data, which reads it again (useLoad). */
  readonly onWrite?: () => void;
  /** `puttingBack()` (./putting-back.ts), from an app that offers an Undo. */
  readonly turns?: Turns;
}

/** The header the apps' service workers set on an answer from their copy. */
const SERVED_FROM = "Mm-Served-From";

/** The header mm-api sets on every answer, refusals included. */
const REQUEST_ID = "X-Request-Id";

const OFFLINE = { ok: false, status: 0, code: "offline", fields: [], moved: null, requestId: null } as const;

/** A keyed write with no answer that says what became of it: it may have been done, and sent again is not done twice. */
const UNCONFIRMED = { ok: false, status: 0, code: "unconfirmed", fields: [], moved: null, requestId: null } as const;

/** How long a call waits: a read's patience, or a write's. */
const patienceFor = (patience: Patience, method: string): number =>
  method.toUpperCase() === "GET" ? patience.read : patience.write;

/** The headers a call goes with: the caller's own, and JSON's where it sends JSON. */
function headersOf(init: { readonly headers?: Readonly<Record<string, string>>; readonly json?: unknown }) {
  const headers: Record<string, string> = { ...init.headers };
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  const build = pageBuild();
  if (build !== null) headers["X-Client-Version"] = build;
  return headers;
}

/** A write's body as its key compares it: the JSON sent, or nothing for a body of another kind. */
const textOf = (body: BodyInit | undefined): string => (typeof body === "string" ? body : "");

/** What a write is known by till it is answered: by its own key alone where it brings one, so no other takes it up. */
const nameOf = (method: string, url: string, body: BodyInit | undefined, headers: Record<string, string>): string =>
  headers["Idempotency-Key"] === undefined ? `${method} ${url} ${textOf(body)}` : `own ${headers["Idempotency-Key"]}`;

/** The key a write goes with, set on its headers: the one it went with when its answer never came, else a new one. */
function keyFor(unanswered: Keys, sent: string | null, headers: Record<string, string>): string | null {
  if (sent === null) return null;
  const key = headers["Idempotency-Key"] ?? unanswered.get(sent)?.key ?? crypto.randomUUID();
  headers["Idempotency-Key"] = key;
  return key;
}

/** Answers given before a write's key is read (src/app.ts), and those with no code of the API's: a page not its own. */
const BEFORE_ITS_KEY = new Set<string>(["access_required", "not_permitted", "offline", "signed_out", "unknown"]);

/**
 * Whether an answer leaves it unknown what became of a keyed write: none, one cut off, the first still running, or an
 * edge's own failure. After an answer that was lost, so does each that stopped this press before its key was read, and
 * its key said to be someone else's: they signed in here since, and a new key would do the write twice.
 */
function saysNothing(answer: Answer<unknown>, wasLost: boolean): boolean {
  if (answer.ok) return false;
  const { status, code } = answer;
  if (code === "unconfirmed" || code === "idempotency_in_progress") return true;
  if (status >= 500 && code === "unknown") return true;
  return wasLost && (status >= 500 || status === 401 || code === "idempotency_key_reused" || BEFORE_ITS_KEY.has(code));
}

/**
 * Keeps a write's key until an answer of the API's says what became of it: the same one sent again is then never done
 * twice. A key another write has kept since this one went is that write's, and stays. A call that is not keyed has no
 * such doubt: with no answer it is offline. Not found after a lost one keeps it: a chat beyond reach is, its key unread.
 */
function hearing(keys: Keys, sent: string | null, key: string | null) {
  const before = sent === null ? undefined : keys.get(sent);
  const wasLost = before?.isLost === true;
  return <A extends Answer<unknown>>(answer: A): A | typeof OFFLINE | typeof UNCONFIRMED => {
    const given: Answer<unknown> = answer;
    if (sent === null || key === null) return given === UNCONFIRMED ? OFFLINE : answer;
    const isLost = saysNothing(given, wasLost);
    const kept = keys.get(sent)?.key;
    const isAnothers = kept !== undefined && kept !== key && kept !== before?.key;
    if (isAnothers) return isLost ? UNCONFIRMED : answer;
    if (isLost || given === OFFLINE) keys.set(sent, { key, isLost });
    else if (given.ok || !wasLost || given.code !== "not_found") keys.delete(sent);
    return isLost ? UNCONFIRMED : answer;
  };
}

/** Whether a write's body, as its key holds it, gave these fields; one it left out is null. */
function gave(text: string, fields: Readonly<Record<string, unknown>>): boolean {
  if (text === "") return false;
  const body = JSON.parse(text) as Readonly<Record<string, unknown>>;
  return Object.entries(fields).every(([name, value]) => JSON.stringify(body[name] ?? null) === JSON.stringify(value));
}

/** Lets go the keys kept of writes to a URL and to those under it, or of those to it alone that gave these fields. */
function letGoOf(unanswered: Keys, url: string, fields?: Readonly<Record<string, unknown>>): void {
  for (const sent of unanswered.keys()) {
    const [method = "", at = ""] = sent.split(" ", 2);
    const isIts =
      fields === undefined
        ? at === url || at.startsWith(`${url}/`)
        : at === url && gave(sent.slice(`${method} ${at} `.length), fields);
    if (isIts) unanswered.delete(sent);
  }
}

const isSessionEnded = (response: Response) => response.status === 401;

// ---- Asking ------------------------------------------------------------------

/**
 * A path with its parts filled in, and the query after it: "/api/visits/{id}" with { id } → "/api/visits/a". A list is
 * named once for each of its values, as the routes read one: { pincode: [a, b] } → "?pincode=a&pincode=b".
 */
export function urlOf(template: string, path: object | undefined, query: object | undefined): string {
  const parts = new Map(Object.entries(path ?? {}));
  const filled = template.replace(/\{(\w+)\}/g, (_match, name: string) =>
    encodeURIComponent(String(parts.get(name) ?? "")),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    for (const each of Array.isArray(value) ? (value as unknown[]) : [value]) search.append(name, String(each));
  }
  const text = search.toString();
  return text === "" ? filled : `${filled}?${text}`;
}

/**
 * One request, or null when nothing answered in time. Its patience runs on until `finished`, once the body is read, so
 * a body that stalls is given up on too.
 */
async function reach(
  url: string,
  init: RequestInit,
  patience: number,
): Promise<{ readonly response: Response; readonly finished: () => void } | null> {
  const giveUp = new AbortController();
  const timer = setTimeout(() => {
    giveUp.abort();
  }, patience);
  try {
    const response = await fetch(url, { ...init, credentials: "same-origin", signal: giveUp.signal });
    return {
      response,
      finished: () => {
        clearTimeout(timer);
      },
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/** A success's body: null for one with nothing in it, or undefined when it is not the API's JSON. */
async function bodyOf(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  try {
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
}

/** Whether a success that could not be read is the API's, cut off, by its type: a Wi-Fi's page is not JSON. */
const isOurs = (response: Response, { file }: Asking): boolean =>
  file === true || response.headers.get("Content-Type")?.includes("json") === true;

interface Refusal {
  readonly code?: string;
  readonly fields?: string[];
  readonly moved?: Moved;
  readonly request_id?: string;
}

async function refusalOf(response: Response): Promise<Refusal> {
  const read = (await response.json().catch(() => null)) as { error?: Refusal } | null;
  return read?.error ?? {};
}

/** How the browser is to send it, where that is not its usual way. */
const wayOf = (redirect: RequestRedirect | undefined, { keepalive }: Asking) => ({
  ...(redirect === undefined ? {} : { redirect }),
  ...(keepalive === undefined ? {} : { keepalive }),
});

/** What a client does: a typed call for each method, and `request` for a URL the API gave, such as an upload's. */
export interface Client<Paths, Code extends string> {
  get<P extends PathOf<Paths, "get">>(
    path: P,
    ...options: OptionsArgument<OperationAt<Paths, P, "get">>
  ): Promise<Answer<Success<OperationAt<Paths, P, "get">>, Code>>;
  post<P extends PathOf<Paths, "post">>(
    path: P,
    ...options: OptionsArgument<OperationAt<Paths, P, "post">>
  ): Promise<Answer<Success<OperationAt<Paths, P, "post">>, Code>>;
  put<P extends PathOf<Paths, "put">>(
    path: P,
    ...options: OptionsArgument<OperationAt<Paths, P, "put">>
  ): Promise<Answer<Success<OperationAt<Paths, P, "put">>, Code>>;
  patch<P extends PathOf<Paths, "patch">>(
    path: P,
    ...options: OptionsArgument<OperationAt<Paths, P, "patch">>
  ): Promise<Answer<Success<OperationAt<Paths, P, "patch">>, Code>>;
  delete<P extends PathOf<Paths, "delete">>(
    path: P,
    ...options: OptionsArgument<OperationAt<Paths, P, "delete">>
  ): Promise<Answer<Success<OperationAt<Paths, P, "delete">>, Code>>;
  /**
   * A request to a URL the document does not name as such -- a photograph's upload link, a
   * queued write replayed from the phone's store -- read as every other answer is.
   */
  request<T>(method: string, url: string, init?: Asking): Promise<Answer<T, Code>>;
  /**
   * Hears each session that has ended, with the API's code, whichever call met it, until the answer is called. The app
   * forgets what it keeps and shows its sign-in, wherever the person was, so no page has to handle it.
   */
  onSessionEnded(listener: (code: string) => void): () => void;
  /**
   * Lets go the keys of writes to a URL, and to those under it, whose answers never came: what became of them has been
   * read since, so one asked for again word for word is a new write, not the first's answer. With `fields`, only those to
   * the URL itself whose JSON gave each of them so, null for one it left out.
   */
  letGo(url: string, fields?: Readonly<Record<string, unknown>>): void;
}

/** Listeners, told each value in turn; `join` adds one until the answer it gives is called. */
function listeners<T>() {
  const joined = new Set<(value: T) => void>();
  return {
    tell: (value: T) => {
      for (const listener of joined) listener(value);
    },
    join: (listener: (value: T) => void) => {
      joined.add(listener);
      return () => {
        joined.delete(listener);
      };
    },
  };
}

/** A refusal as the client answers it, with the code the API gave, if any. */
async function refusalAnswer(response: Response, missingCode: (status: number) => string) {
  const { code, fields, moved, request_id } = await refusalOf(response);
  return {
    given: code,
    answer: {
      ok: false,
      status: response.status,
      // The API's codes are the document's; one it did not send is the app's own reading of the status.
      code: code ?? missingCode(response.status),
      fields: fields ?? [],
      moved: moved ?? null,
      requestId: request_id ?? response.headers.get(REQUEST_ID),
    } as const,
  };
}

/** A typed call: the document's path filled in, its query added and its body sent as JSON. */
const typedCall =
  <A>(request: (method: string, url: string, init?: Asking) => Promise<A>) =>
  (method: Method) =>
  (path: string, ...[given]: [({ path?: object; query?: object; body?: unknown } & Sending)?]) =>
    request(method.toUpperCase(), urlOf(path, given?.path, given?.query), {
      ...(given?.body === undefined ? {} : { json: given.body }),
      ...(given?.headers === undefined ? {} : { headers: given.headers }),
      ...(given?.ahead === undefined ? {} : { ahead: given.ahead }),
      ...(given?.patience === undefined ? {} : { patience: given.patience }),
      ...(given?.keepalive === undefined ? {} : { keepalive: given.keepalive }),
      ...(given?.looks === undefined ? {} : { looks: given.looks }),
    });

/**
 * Whether a call only looks: a read, one that says so, or one that asks what it would do, sent with `confirm: false` as
 * mm-api's own log knows it (src/http/audit.ts).
 */
function onlyLooks(method: string, { looks, json }: Asking): boolean {
  if (method === "GET" || looks === true) return true;
  return typeof json === "object" && json !== null && "confirm" in json && json.confirm === false;
}

/**
 * What a call is known by while it is out, so the same one asked for again shares its answer; null for one always sent:
 * a file, one with headers of its own, or a write that goes with no key.
 */
function sharedAs(method: string, url: string, init: Asking, keyWrites: boolean | undefined): string | null {
  if (init.file === true || init.body !== undefined || init.headers !== undefined) return null;
  if (method !== "GET" && keyWrites !== true) return null;
  return `${method} ${url} ${init.json === undefined ? "" : JSON.stringify(init.json)}`;
}

/**
 * A client's sending, with the same call asked for while it is out sharing the first's answer: a read by a second
 * screen, or the last write by a second press. A read is never shared past a write's answer, as it may be of before it,
 * nor a write past another one: a switch pressed on, off and on again ends on. Each write is told as it goes
 * (`onSending`) and once the API took it (`onWrite`).
 */
function sharedCalls<A extends { readonly ok: boolean }>(
  send: (method: string, url: string, init?: Asking) => Promise<A>,
  { keyWrites, onSending, onWrite, turns }: ClientOptions,
) {
  const reads = new Map<string, Promise<A>>();
  const lastWrite = new Map<string, Promise<A>>();
  const write = async (method: string, url: string, init: Asking): Promise<A> => {
    const answered = onSending?.();
    const ended = begin("sending");
    try {
      const asks = () => send(method, url, init);
      const answer = await (turns === undefined || init.ahead === true ? asks() : turns.inTurn(asks));
      reads.clear();
      if (answer.ok) onWrite?.();
      return answer;
    } finally {
      ended();
      answered?.();
    }
  };
  return (method: string, url: string, init: Asking = {}): Promise<A> => {
    const looks = onlyLooks(method, init);
    const out = looks ? reads : lastWrite;
    const name = sharedAs(method, url, init, keyWrites);
    const sharing = name === null ? undefined : out.get(name);
    if (sharing !== undefined) return sharing;
    if (!looks) lastWrite.clear();
    const sent = looks ? send(method, url, init) : write(method, url, init);
    if (name === null) return sent;
    const asked = sent.finally(() => {
      if (out.get(name) === asked) out.delete(name);
    });
    out.set(name, asked);
    return asked;
  };
}

/** Hands an answer on as it came, once `hears` has had it. */
const tellingTo =
  (hears: ReturnType<NonNullable<ClientOptions["onAsk"]>> | undefined) =>
  <A extends Answer<unknown>>(answer: A): A => {
    hears?.(answer);
    return answer;
  };

export function createClient<Paths, Code extends string = string>(options: ClientOptions = {}): Client<Paths, Code> {
  const sessionEnded = options.sessionEnded ?? isSessionEnded;
  const redirect = options.redirect ?? (options.onAccessLapsed === undefined ? undefined : "manual");
  const missingCode = options.missingCode ?? (() => "unknown");
  const patience = options.patience ?? DEFAULT_PATIENCE;
  /** Each keyed write sent and never answered, by what it sent, with the key it went with. */
  const unanswered: Keys = new Map();
  const ended = listeners<string>();

  function answered(response: Response): void {
    options.onAnswer?.(response);
    if (response.headers.get(SERVED_FROM) !== "cache") options.onFreshAnswer?.(response);
  }

  function unreached(init: Asking): void {
    if (init.upload !== true) options.onUnreached?.();
  }

  async function read<T>(response: Response, init: Asking, askedIn: unknown): Promise<Answer<T, Code>> {
    if (response.ok) {
      const body = init.file === true ? await response.blob().catch(() => undefined) : await bodyOf(response);
      if (body === undefined) {
        unreached(init);
        return isOurs(response, init) ? UNCONFIRMED : OFFLINE;
      }
      answered(response);
      return {
        ok: true,
        status: response.status,
        body: body as T,
        cached: response.headers.get(SERVED_FROM) === "cache",
      };
    }
    answered(response);
    const { given, answer } = await refusalAnswer(response, missingCode);
    if (sessionEnded(response, given) && askedIn !== null && options.sessionNow?.() === askedIn) {
      options.onSessionEnded?.(given ?? "unknown");
      ended.tell(given ?? "unknown");
    }
    return { ...answer, code: answer.code as Code | LocalCode };
  }

  async function send<T>(method: string, url: string, init: Asking = {}): Promise<Answer<T, Code>> {
    if (!onlyLooks(method, init) && options.mayWrite?.(url) === false) return OFFLINE;
    const askedIn = options.sessionNow?.();
    const told = tellingTo(options.onAsk?.(url));
    const headers = headersOf(init);
    const body = init.json === undefined ? init.body : JSON.stringify(init.json);
    const sent = options.keyWrites === true && !onlyLooks(method, init) ? nameOf(method, url, body, headers) : null;
    const keys = options.turns?.keysFor(unanswered, sent) ?? unanswered;
    const heard = hearing(keys, sent, keyFor(keys, sent, headers));
    const reached = await reach(
      url,
      { method, headers, ...(body === undefined ? {} : { body }), ...wayOf(redirect, init) },
      init.patience ?? patienceFor(patience, method),
    );
    if (reached === null) {
      unreached(init);
      return heard(UNCONFIRMED);
    }
    if (reached.response.type === "opaqueredirect" && options.onAccessLapsed !== undefined) {
      reached.finished();
      options.onAccessLapsed();
      unreached(init);
      return heard(OFFLINE);
    }
    return heard(told(await read<T>(reached.response, init, askedIn).finally(reached.finished)));
  }

  const request = sharedCalls(send, options);
  const call = typedCall(request);
  return {
    get: call("get"),
    post: call("post"),
    put: call("put"),
    patch: call("patch"),
    delete: call("delete"),
    request,
    onSessionEnded: ended.join,
    letGo: letGoOf.bind(null, unanswered),
  } as Client<Paths, Code>;
}
