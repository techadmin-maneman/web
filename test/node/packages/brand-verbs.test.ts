// One icon a verb, on every surface: a person who has learnt the bin on one screen is never surprised by it on another.
// The console takes its icons from VERBS; the apps and the site from the sets their screens draw, listed here with
// what each says on a button.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTION_ICONS, VERBS, type Verb } from "../../../packages/brand/action-icons.ts";
import { CLIENT_ICONS, GLYPHS, ICONS } from "../../../packages/brand/icons.ts";

/** What a button outside the console does that none of the console's does. */
type OwnVerb =
  "alerts" | "fewer" | "logOut" | "message" | "navigate" | "receipt" | "safety" | "sending" | "share" | "takePhoto";

/** What each icon on a button says outside the console: a verb of VERBS where it is one of its icons. */
const ELSEWHERE: Readonly<Record<string, Verb | OwnVerb>> = {
  "ICONS.back": "previous",
  "ICONS.cross": "close",
  "ICONS.plus": "add",
  "ICONS.minus": "fewer",
  "ICONS.sending": "sending",
  "ICONS.tick": "done",
  "GLYPHS.bell": "alerts",
  "GLYPHS.chevron": "next",
  "GLYPHS.bubble": "message",
  "GLYPHS.copy": "copy",
  "GLYPHS.navigate": "navigate",
  "GLYPHS.phone": "call",
  "GLYPHS.scan": "scan",
  "GLYPHS.share": "share",
  "GLYPHS.shield": "safety",
  "CLIENT_ICONS.camera": "takePhoto",
  "CLIENT_ICONS.flag": "flag",
  "CLIENT_ICONS.logout": "logOut",
  "CLIENT_ICONS.receipt": "receipt",
};

const SETS: Readonly<Record<string, Readonly<Record<string, string>>>> = { ICONS, GLYPHS, CLIENT_ICONS };

const BUTTON = /<(Button|IconButton|ButtonLink|RowButton|DrawerButton|DocumentButton)\s/g;

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "shown" ? [] : files(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

/** Two names for one icon, of the entries given. */
function shared(entries: readonly (readonly [string, string])[]): string[] {
  const first = new Map<string, string>();
  return entries.flatMap(([name, path]) => {
    const other = first.get(path);
    if (other === undefined) first.set(path, name);
    return other === undefined || other === name ? [] : [`${other} and ${name}`];
  });
}

/** The icons named on a file's buttons, comments aside, and those drawn among a button's words: "ICONS.cross". */
function iconsOnButtons(source: string): string[] {
  const code = source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
  return [...code.matchAll(BUTTON)].flatMap((match) => {
    let depth = 0;
    let end = match.index;
    for (; end < code.length; end += 1) {
      if (code[end] === "{") depth += 1;
      else if (code[end] === "}") depth -= 1;
      else if (code[end] === ">" && depth === 0) break;
    }
    const tag = code.slice(match.index, end);
    const closes = tag.endsWith("/") ? -1 : code.indexOf(`</${match[1] ?? ""}>`, end);
    // A drawer's button holds its drawer, not words.
    const words = closes === -1 || match[1] === "DrawerButton" ? "" : code.slice(end, closes);
    const drawn = [...words.matchAll(/<Icon\s[^>]*?\sd=\{([^}]*)\}|<Icon\sd=\{([^}]*)\}/g)];
    return [...tag.matchAll(/\s(?:icon|d)=\{([^}]*)\}/g), ...drawn].flatMap(
      ([, given, first]) => (given ?? first ?? "").match(/\b[A-Z_]+\.\w+/g) ?? [],
    );
  });
}

describe("one icon a verb", () => {
  it("the one chosen for it", () => {
    expect(VERBS).toMatchObject({
      add: ACTION_ICONS.plus,
      change: ACTION_ICONS.pencil,
      delete: ACTION_ICONS.trash,
      takeOut: ACTION_ICONS.userX,
      approve: ACTION_ICONS.circleCheck,
      decline: ACTION_ICONS.circleX,
      done: ACTION_ICONS.check,
      close: ACTION_ICONS.x,
      book: ACTION_ICONS.calendarPlus,
      moveVisit: ACTION_ICONS.calendarSync,
      cancelVisit: ACTION_ICONS.calendarX,
      cancelOrder: ACTION_ICONS.fileX,
      send: ACTION_ICONS.send,
      assign: ACTION_ICONS.userCheck,
      call: ACTION_ICONS.phone,
      logCall: ACTION_ICONS.phoneOutgoing,
      undo: ACTION_ICONS.undo2,
      restore: ACTION_ICONS.archiveArrowUp,
      retire: ACTION_ICONS.archive,
      retry: ACTION_ICONS.refreshCw,
      download: ACTION_ICONS.download,
      upload: ACTION_ICONS.upload,
      print: ACTION_ICONS.printer,
      copy: ACTION_ICONS.copy,
      refund: ACTION_ICONS.banknoteArrowDown,
      pay: ACTION_ICONS.handCoins,
      switchOn: ACTION_ICONS.power,
      switchOff: ACTION_ICONS.powerOff,
      show: ACTION_ICONS.eye,
      hide: ACTION_ICONS.eyeOff,
      snooze: ACTION_ICONS.alarmClock,
      issue: ACTION_ICONS.package,
      receive: ACTION_ICONS.packageCheck,
      giveBack: ACTION_ICONS.packageX,
      newTab: ACTION_ICONS.arrowUpRight,
      more: ACTION_ICONS.ellipsis,
    });
  });

  it("no icon serves two of the console's verbs", () => {
    expect(shared(Object.entries(VERBS))).toEqual([]);
  });

  // A brand's mark names whose app a button opens, and no act.
  it("nor two on the apps, the site and the shared parts", () => {
    const unnamed = ["apps/app/src", "apps/tech/src", "site/src", "packages/ui"].flatMap(files).flatMap((path) =>
      iconsOnButtons(readFileSync(path, "utf8"))
        .filter((icon) => !/^(VERBS|BRAND_MARKS)\./.test(icon) && !Object.hasOwn(ELSEWHERE, icon))
        .map((icon) => `${path}: ${icon}`),
    );
    expect(unnamed).toEqual([]);
  });

  it("and an icon the console has too says the same there", () => {
    const elsewhere = Object.entries(ELSEWHERE).map(([icon, verb]) => {
      const [set = "", name = ""] = icon.split(".");
      return [verb, SETS[set]?.[name] ?? ""] as const;
    });
    expect(elsewhere.filter(([, path]) => path === "")).toEqual([]);
    const reads = new Map<string, string>(Object.entries(VERBS).map(([verb, path]) => [path, verb]));
    expect(elsewhere.filter(([verb, path]) => (reads.get(path) ?? verb) !== verb)).toEqual([]);
    expect(shared(elsewhere)).toEqual([]);
  });

  it("would catch an icon taken twice", () => {
    expect(
      shared([
        ["delete", "M1"],
        ["add", "M2"],
        ["remove", "M1"],
      ]),
    ).toEqual(["delete and remove"]);
    expect(iconsOnButtons(`<Button icon={ICONS.tick} onClick={() => { go(); }}>`)).toEqual(["ICONS.tick"]);
    expect(iconsOnButtons(`<Button onClick={go}>{wide && <Icon d={ICONS.plus} size="sm" />} Add</Button>`)).toEqual([
      "ICONS.plus",
    ]);
  });
});
