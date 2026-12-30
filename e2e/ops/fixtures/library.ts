// The call library as the console's page of it shows it (docs/decisions/0454-the-call-library.md): our own item, files
// of each role, one due a check, one retired, and a fake that keeps what is done to them. Every person, word and date is
// made up.

import type { Page } from "@playwright/test";
import { answer, fails, json, type Answer, type Answers, type OpsReply } from "../answer.ts";

export type Item = OpsReply<"/api/library/{item}">["item"];

const NEHA = "neha.kapoor@maneman.test";
const ARJUN = "arjun.rao@maneman.test";
/** The day the page is read on, at noon in India. */
export const READ_ON = "2027-12-24T06:30:00.000Z";
const DUE_AT = "2028-03-23T06:30:00.000Z";

const KINDS = [
  { id: "demo_booking", name: "Demo booking" },
  { id: "visit_reminder", name: "Visit reminder" },
  { id: "check_after_fit", name: "Check after a fit" },
  { id: "service_due", name: "Service due" },
  { id: "calls_to_us", name: "Calls to us" },
];

const TONE: Item = {
  id: "library_tone",
  name: "Voice and tone",
  role: "tone",
  own: false,
  checked: { by: NEHA, at: "2027-12-19T06:00:00.000Z" },
  due: false,
  due_at: "2028-03-18T06:00:00.000Z",
  retired: null,
  revision: "11111111-1111-4111-8111-000000000002",
  used_by: KINDS,
  picked_by: KINDS.slice(0, 3),
  mine: true,
  hidden: false,
  text:
    "Speak like a friend who has done this for years. Say one thing, then stop and listen.\n\n" +
    "Use the English words people use at home: demo, booking, time. Never read out a list.\n\n" +
    "If they sound unsure, slow down. If they laugh, laugh with them. Never push twice.",
  versions: [
    {
      version: 2,
      in_use: true,
      role: "tone",
      set: { by: NEHA, at: "2027-12-19T06:00:00.000Z" },
      file: { name: "voice-and-tone.docx", kept: true },
    },
    {
      version: 1,
      in_use: false,
      role: "tone",
      set: { by: NEHA, at: "2027-12-09T06:00:00.000Z" },
      file: { name: "voice-first-draft.docx", kept: true },
    },
  ],
};

const only = (at: string, by: string | null, file: string | null, role: Item["role"]): Item["versions"] => [
  { version: 1, in_use: true, role, set: { by, at }, file: file === null ? null : { name: file, kept: true } },
];

const PRICES: Item = {
  ...TONE,
  id: "library_prices",
  name: "Patch prices",
  role: "prices",
  used_by: KINDS.slice(0, 1),
  picked_by: KINDS.slice(0, 1),
  checked: { by: ARJUN, at: "2027-09-14T06:00:00.000Z" },
  due: true,
  due_at: "2027-12-13T06:00:00.000Z",
  text: "Thin skin, by size: ask.\nLace, by size: ask.\nService visit: ask.",
  versions: only("2027-09-14T06:00:00.000Z", ARJUN, "patch-prices.pdf", "prices"),
};

const OWN: Item = {
  ...TONE,
  id: "mane_man",
  name: "Mane Man",
  role: "knowledge",
  used_by: KINDS,
  picked_by: [],
  own: true,
  mine: false,
  checked: { by: null, at: "2027-12-24T00:40:00.000Z" },
  due_at: null,
  text:
    "How it works\nA technician comes to the home, with patches to try.\n\n" +
    "Moving a visit\nA visit can be moved in the app, or by asking Care on WhatsApp.\n\nAreas served\nGurgaon and Delhi.",
  versions: only("2027-12-24T00:40:00.000Z", null, null, "knowledge"),
};

const QUESTIONS: Item = {
  ...TONE,
  id: "library_questions",
  name: "Demo questions",
  role: "script",
  used_by: KINDS.slice(0, 1),
  picked_by: KINDS.slice(0, 1),
  checked: { by: NEHA, at: "2027-12-17T06:00:00.000Z" },
  text: Array.from(
    { length: 40 },
    (_, at) => `Question ${String(at + 1)}\nMost people will not notice. Ask them to look in the mirror first.`,
  ).join("\n\n"),
  versions: only("2027-12-17T06:00:00.000Z", NEHA, "demo-questions.txt", "script"),
};

const CARE: Item = {
  ...TONE,
  id: "library_care",
  name: "Care at home",
  role: "knowledge",
  used_by: [],
  picked_by: [],
  checked: { by: ARJUN, at: "2027-12-12T06:00:00.000Z" },
  text: "Comb the hair before a wash, and again once it is dry.",
  versions: only("2027-12-12T06:00:00.000Z", ARJUN, "care-at-home.pdf", "knowledge"),
};

const OLD_OFFER: Item = {
  ...TONE,
  id: "library_offer",
  name: "Winter offer",
  role: "knowledge",
  used_by: [],
  picked_by: [],
  due_at: null,
  retired: { by: ARJUN, at: "2027-12-02T06:00:00.000Z" },
  versions: only("2027-11-20T06:00:00.000Z", ARJUN, "winter-offer.txt", "knowledge"),
};

export const LIBRARY = { TONE, PRICES, OWN, QUESTIONS, CARE, OLD_OFFER } as const;
const ALL: readonly Item[] = [CARE, QUESTIONS, OWN, PRICES, TONE, OLD_OFFER];

const listedOf = ({ id, name, role, own, checked, due, retired, used_by: users }: Item) => ({
  ...{ id, name, role, own, checked, due, retired, used_by: users.map((kind) => kind.id) },
});

/** The library as the API keeps it: each write is read again after it. Whoever writes is Neha. */
export function keptLibrary({ items = ALL, mayAdd = true, seesPrices = true } = {}) {
  let now = [...items];
  let changes = 0;
  const idIn = (url: string) => decodeURIComponent(new URL(url).pathname.split("/")[3] ?? "");
  const at = READ_ON;
  /** Puts an item as it now is; `by` it, a revision on. */
  const put = (item: Item): Item => {
    changes += 1;
    const next = { ...item, revision: `22222222-2222-4222-8222-${String(changes).padStart(12, "0")}` };
    now = now.some(({ id }) => id === next.id)
      ? now.map((each) => (each.id === next.id ? next : each))
      : [...now, next];
    return next;
  };
  const withFile = (item: Item, by: string, file: string, text: string): Item => ({
    ...item,
    text,
    checked: { by, at },
    due: false,
    due_at: DUE_AT,
    versions: [
      {
        ...{ version: item.versions.length + 1, in_use: true, role: item.role },
        ...{ set: { by, at }, file: { name: file, kept: true } },
      },
      ...item.versions.map((version) => ({ ...version, in_use: false })),
    ],
  });
  const uploads: string[] = [];
  const read: Answer = (route) => {
    const item = now.find(({ id }) => id === idIn(route.request().url()));
    return (item === undefined ? fails(404, "not_found") : json({ item }))(route);
  };
  /** A write over a revision, refused where that is no longer the item's. */
  const change =
    (to: (item: Item, given: Record<string, unknown>) => Item): Answer =>
    (route) => {
      const item = now.find(({ id }) => id === idIn(route.request().url()));
      const given = route.request().postDataJSON() as Record<string, unknown>;
      if (item === undefined) return fails(404, "not_found")(route);
      if (item.revision !== given.revision) return fails(409, "superseded")(route);
      return json({ item: put(to(item, given)) })(route);
    };
  const textOf = (given: Record<string, unknown>) => String(given.text);
  const answers: Answers = {
    "GET /api/library": (route) =>
      json({ items: now.map(listedOf), kinds: KINDS, may_add: mayAdd, sees_prices: seesPrices })(route),
    "GET /api/library/{item}": read,
    "POST /api/library-files": (route) => {
      uploads.push(decodeURIComponent(route.request().headers()["x-file-name"] ?? ""));
      return json({ id: `33333333-3333-4333-8333-${String(uploads.length).padStart(12, "0")}` }, 201)(route);
    },
    "POST /api/library": (route) => {
      const given = route.request().postDataJSON() as Pick<Item, "name" | "role" | "text">;
      const same = now.find(({ text }) => text === given.text);
      if (same !== undefined) return fails(400, "invalid_request", ["text.twice", `item.${same.id}`])(route);
      if (now.some(({ name }) => name === given.name)) return fails(400, "invalid_request", ["name.taken"])(route);
      const blank = { ...CARE, id: `library_new_${String(changes)}`, name: given.name, role: given.role, versions: [] };
      return json({ item: put(withFile(blank, NEHA, uploads.at(-1) ?? "", given.text ?? "")) }, 201)(route);
    },
    "PATCH /api/library/{item}": change((item, given) => {
      const next = { ...item, ...given };
      const versions = next.versions.map((each) => (each.in_use ? { ...each, role: next.role } : each));
      return { ...next, versions };
    }),
    "POST /api/library/{item}/replace": (route) => {
      const text = textOf(route.request().postDataJSON() as Record<string, unknown>);
      const same = now.find((each) => each.text === text);
      if (same !== undefined) return fails(400, "invalid_request", ["text.twice", `item.${same.id}`])(route);
      return change((item) => withFile(item, NEHA, uploads.at(-1) ?? "", text))(route);
    },
    "POST /api/library/{item}/go-back": change((item, given) => {
      const file = item.versions.find(({ version }) => version === given.version)?.file?.name ?? "";
      return withFile(item, NEHA, file, "Speak slowly, and say the name once.");
    }),
    "POST /api/library/{item}/check": change((item) => ({
      ...item,
      ...{ checked: { by: NEHA, at }, due: false, due_at: DUE_AT },
    })),
    "POST /api/library/{item}/retire": (route) => {
      const item = now.find(({ id }) => id === idIn(route.request().url()));
      if (item !== undefined && item.picked_by.length > 0) return fails(409, "in_use")(route);
      return change((kept) => ({ ...kept, ...{ retired: { by: NEHA, at }, due: false, due_at: null } }))(route);
    },
    "POST /api/library/{item}/restore": change((item) => ({ ...item, retired: null, due_at: DUE_AT })),
  };
  return {
    answers,
    uploads,
    /** Arjun replaces an item's file, while somebody has it open. */
    replacedByArjun: (id: string, text: string) => {
      const item = now.find((each) => each.id === id);
      if (item !== undefined) put(withFile(item, ARJUN, "arjuns-words.txt", text));
    },
    /** Arjun moves a price file into a role everybody reads, while somebody has it open. */
    openedByArjun: (id: string) => {
      const item = now.find((each) => each.id === id);
      if (item !== undefined) put({ ...item, role: "knowledge" });
    },
    /** A kind of call takes an item up, while somebody has it open. */
    pickedByAKind: (id: string) => {
      const item = now.find((each) => each.id === id);
      if (item !== undefined) put({ ...item, used_by: KINDS.slice(0, 1), picked_by: KINDS.slice(0, 1) });
    },
    retiredByArjun: (id: string) => {
      const item = now.find((each) => each.id === id);
      if (item !== undefined) put({ ...item, retired: { by: ARJUN, at }, due_at: null });
    },
  };
}
export type KeptLibrary = ReturnType<typeof keptLibrary>;

export async function openLibrary(page: Page, library = keptLibrary(), more: Answers = {}, at = "/settings/library") {
  await page.clock.setFixedTime(READ_ON);
  await answer(page, { ...library.answers, ...more });
  await page.goto(at);
  return library;
}
