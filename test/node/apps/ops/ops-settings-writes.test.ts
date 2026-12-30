// Every write Settings makes goes one of the ways it is meant to (docs/decisions/0212-editing-in-place.md): as the
// `save` of a value changed on its own row, which opens on the value as it stands and sends only on Enter or Save; as
// the `send` of an AddForm, sent only by its Add; from a DeleteAction, which asks once; from useTakeOff, which offers
// Undo for a minute; from an action on the rows chosen, which names them and asks once; or from a list's own buttons, each move or taking off undone by another. A
// write sent straight from a page's button would save in one press, as closing days once did.

import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SETTINGS = "apps/ops/src/settings";

/** The console's API modules: api.ts, and each feature's own (care-api.ts, settings-api.ts). */
const MODULES = [
  "apps/ops/src/api.ts",
  ...readdirSync("apps/ops/src", { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? readdirSync(`apps/ops/src/${entry.name}`)
          .filter((name) => name.endsWith("-api.ts"))
          .map((name) => `apps/ops/src/${entry.name}/${name}`)
      : [],
  ),
];

/** The calls that read, though they post: a search sends its words in the body. */
const READS_BY_POST = new Set(["findClients", "addressSuggestions"]);

/** Each module's members whose call writes, a post, put, patch or delete, by the module's exported name. */
function writesOf(): Map<string, Set<string>> {
  const writes = new Map<string, Set<string>>();
  for (const path of MODULES) {
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.ES2022, true);
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        const { initializer } = declaration;
        if (!ts.isIdentifier(declaration.name) || initializer === undefined) continue;
        if (!ts.isObjectLiteralExpression(initializer)) continue;
        const members = new Set<string>();
        for (const member of initializer.properties) {
          if (!ts.isPropertyAssignment(member) || !ts.isIdentifier(member.name)) continue;
          const writing = /client\.(post|put|patch|delete)\(/.test(member.initializer.getText(source));
          if (writing && !READS_BY_POST.has(member.name.text)) members.add(member.name.text);
        }
        if (members.size > 0) writes.set(declaration.name.text, members);
      }
    }
  }
  return writes;
}

/** The parts whose `send` waits on a press meant for it, each with the file and the words that show it does. */
const SENT_FOR_YOU: Readonly<Record<string, { readonly file: string; readonly proof: RegExp }>> = {
  DeleteAction: { file: "packages/ui/DeleteAction.tsx", proof: /const answer = await send\(\)/ },
  AddForm: {
    file: "packages/ui/AddForm.tsx",
    proof: /const answer = await props\.send\(\)[\s\S]*onSubmit=/,
  },
  ListEditor: { file: "apps/ops/src/settings/ListEditor.tsx", proof: /const answer = await props\.send\(itemsSent/ },
  ChosenAction: {
    file: "packages/ui/ChosenActions.tsx",
    // Only the button under the question sends.
    proof: /\{action\.ask\(rows\)\}[\s\S]*onClick=\{\(\) => \{\s*close\(\);\s*props\.onSend\(\);/,
  },
  Reasons: { file: "apps/ops/src/settings/JobSheet.tsx", proof: /<ListEditor \{\.\.\.list\}/ },
};

/** The functions a row's `save` hands its value to, each with the file that keeps it. */
const SAVES: Readonly<Record<string, string>> = {
  saveRule: "apps/ops/src/settings/RuleFields.tsx",
  saveQcPoint: "apps/ops/src/settings/QcPoints.tsx",
};

/** Whether a node is the `send` of an action on the rows chosen: in a function that answers a ChosenAction. */
function sendOfChosen(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) || node.name.getText() !== "send") return false;
  for (let at = node.parent as ts.Node | undefined; at !== undefined; at = at.parent as ts.Node | undefined) {
    if (ts.isFunctionLike(at)) return /\bChosenAction</.test(at.type?.getText() ?? "");
  }
  return false;
}

/** Whether a node is the `send` of a thing taken off by useTakeOff, or its `putBack`, which only Undo sends. */
const sendOfTakeOff = (node: ts.Node): boolean =>
  ts.isPropertyAssignment(node) &&
  /^(send|putBack)$/.test(node.name.getText()) &&
  ts.isCallExpression(node.parent.parent) &&
  node.parent.parent.expression.getText() === "take";

/** Whether a call sits in a row's save, or the send of a part that waits on its own press. */
function sentTheOneWay(node: ts.Node): boolean {
  for (let at = node.parent as ts.Node | undefined; at !== undefined; at = at.parent as ts.Node | undefined) {
    if (sendOfChosen(at) || sendOfTakeOff(at)) return true;
    if (
      ts.isJsxAttribute(at) &&
      at.name.getText() === "save" &&
      at.parent.parent.tagName.getText().startsWith("EditableRow")
    ) {
      return true;
    }
    if (ts.isFunctionDeclaration(at) && at.name !== undefined && at.name.text in SAVES) return true;
    if (ts.isJsxAttribute(at) && at.name.getText() === "send") {
      if (at.parent.parent.tagName.getText() in SENT_FOR_YOU) return true;
    }
  }
  return false;
}

/** Each write a settings file makes some other way, as "file: api.member" or "file: client.post". */
function strayWrites(file: string, writes: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const stray: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: object, name } = node.expression;
      const by = ts.isIdentifier(object) ? object.text : "";
      const writing =
        writes.get(by)?.has(name.text) === true || (by === "client" && /^(post|put|patch|delete)$/.test(name.text));
      if (writing && !sentTheOneWay(node)) stray.push(`${file}: ${by}.${name.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return stray;
}

describe("Settings", () => {
  it.each(Object.entries(SENT_FOR_YOU))("%s sends only on its own press", (_part, { file, proof }) => {
    expect(readFileSync(file, "utf8")).toMatch(proof);
  });

  it.each(Object.entries(SAVES))("%s is a row's save", (name, file) => {
    expect(readFileSync(file, "utf8")).toMatch(new RegExp(`save=\\{\\([^)]*\\) =>[\\s\\S]*?${name}\\(`));
  });

  it("sends every write from a row's save, an AddForm, a DeleteAction, the rows chosen or a list's own buttons", () => {
    const writes = writesOf();
    expect([...writes.values()].reduce((sum, members) => sum + members.size, 0)).toBeGreaterThan(20);
    expect(writes.get("settingsApi")?.size).toBeGreaterThan(3);
    const files = readdirSync(SETTINGS)
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `${SETTINGS}/${name}`);
    expect(files.flatMap((file) => strayWrites(file, writes))).toEqual([]);
  });
});
