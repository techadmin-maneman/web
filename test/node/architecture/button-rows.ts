// The buttons that stand side by side on a screen, each with its size, read from the source: through the screen's own
// constants and components, what a component is given, and the parts of packages/ui (./cancel-size.test.ts).

import { posix } from "node:path";
import ts from "typescript";

/** The size of each shared button where it is given none; one that starts "always " takes no other. */
const USUAL: Readonly<Record<string, string>> = {
  Button: "control",
  ButtonLink: "control",
  OpsButtonLink: "control",
  CancelButton: "control",
  BackButton: "control",
  DrawerButton: "control",
  IconButton: "control",
  DeleteAction: "small",
  RowButton: "always small",
  /** Where it is drawn as a button (`look`); a tile or words elsewhere. */
  PhotoPick: "always control",
};

/** What opens over the page: its buttons stand in no row of the page's. */
const OVER: ReadonlySet<string> = new Set([
  ...["FormDrawer", "Drawer", "Popover", "ConfirmSheet", "Sheet", "Toast", "createPortal"],
]);

export interface Shown {
  readonly name: string;
  readonly size: string;
  readonly file: string;
}

export interface Row {
  /** The file of the element that holds them. */
  readonly file: string;
  readonly buttons: readonly Shown[];
}

/** What each prop was given, and what the props of whoever gave it were. */
type Given = ReadonlyMap<string, Meant>;

interface Meant {
  readonly node: ts.Node;
  readonly given: Given;
}

/** What an expression draws: its buttons, and whether anything else stands with them. */
interface Drawn {
  readonly buttons: readonly Shown[];
  readonly hasMore: boolean;
}

type Component = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

const NO_PROPS: Given = new Map();
const NOTHING: Drawn = { buttons: [], hasMore: false };
const SOMETHING: Drawn = { buttons: [], hasMore: true };
/** How far a name is followed, so a component that draws itself ends. */
const DEEPEST = 16;

const isComponent = (node: ts.Node): node is Component =>
  ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node);

const together = (parts: readonly Drawn[]): Drawn => ({
  buttons: parts.flatMap((part) => part.buttons),
  hasMore: parts.some((part) => part.hasMore),
});

/** What a component returns, its own functions' returns left out. */
function returned({ body }: Component): readonly ts.Node[] {
  if (body === undefined) return [];
  if (!ts.isBlock(body)) return [body];
  const found: ts.Node[] = [];
  const walk = (node: ts.Node): void => {
    if (isComponent(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
    else ts.forEachChild(node, walk);
  };
  ts.forEachChild(body, walk);
  return found;
}

/** The prop a destructured name stands for, and its value where it is given none. */
const propIn = (pattern: ts.BindingName, name: string): ts.BindingElement | undefined =>
  ts.isObjectBindingPattern(pattern) ? pattern.elements.find((each) => each.name.getText() === name) : undefined;

/** What a list of statements gives a name: a component, a constant's value, or a prop taken out of `props`. */
function stated(statements: readonly ts.Statement[], name: string, given: Given): Meant | undefined {
  for (const each of statements) {
    if (ts.isFunctionDeclaration(each) && each.name?.text === name) return { node: each, given };
    if (!ts.isVariableStatement(each)) continue;
    for (const { name: said, initializer } of each.declarationList.declarations) {
      if (initializer === undefined) continue;
      if (said.getText() === name) return { node: initializer, given };
      const prop = initializer.getText() === "props" ? propIn(said, name) : undefined;
      if (prop !== undefined) return given.get((prop.propertyName ?? prop.name).getText());
    }
  }
  return undefined;
}

export class Screens {
  readonly #texts: ReadonlyMap<string, string>;
  readonly #parsed = new Map<string, ts.SourceFile>();

  /** Each file's text by its path from the project's folder. */
  constructor(texts: ReadonlyMap<string, string>) {
    this.#texts = texts;
  }

  /** Every element that holds two buttons or more, and what each panel's head holds. */
  read(): { readonly rows: readonly Row[]; readonly heads: readonly Row[] } {
    const rows: Row[] = [];
    const heads: Row[] = [];
    const walk = (node: ts.Node, given: Given, isWithin: boolean): void => {
      const file = node.getSourceFile().fileName;
      if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
        const { buttons } = this.#children(node, given, 0);
        if (buttons.length > 1) rows.push({ file, buttons });
      }
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = ts.isJsxElement(node) ? node.openingElement : node;
        const props = this.#props(tag, node, given);
        const actions = props.get("actions");
        if (tag.tagName.getText().endsWith("Panel") && actions !== undefined)
          heads.push({ file, buttons: this.#drawn(actions.node, actions.given, 0).buttons });
        // What a component is given stands beside what it draws itself.
        const part = isWithin || tag.tagName.getText() in USUAL ? undefined : this.#meant(tag.tagName, given);
        if (part !== undefined && isComponent(part.node) && part.node.body !== undefined)
          walk(part.node.body, props, true);
      }
      ts.forEachChild(node, (each) => {
        walk(each, given, isWithin);
      });
    };
    for (const path of this.#texts.keys()) {
      const source = this.#source(path);
      if (source !== undefined) walk(source, NO_PROPS, false);
    }
    return { rows, heads };
  }

  #source(path: string): ts.SourceFile | undefined {
    const known = this.#parsed.get(path);
    if (known !== undefined) return known;
    const text = this.#texts.get(path);
    if (text === undefined) return undefined;
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    this.#parsed.set(path, source);
    return source;
  }

  /** What a file gives a name: its own, or another file's it passes on, as a folder's index.ts does. */
  #given(path: string, name: string): Meant | undefined {
    const there = this.#source(path);
    if (there === undefined) return undefined;
    for (const each of there.statements) {
      if (!ts.isExportDeclaration(each) || each.exportClause === undefined || !ts.isNamedExports(each.exportClause))
        continue;
      const found = each.exportClause.elements.find((one) => one.name.text === name);
      if (found === undefined || each.moduleSpecifier === undefined || !ts.isStringLiteral(each.moduleSpecifier))
        continue;
      const from = posix.join(posix.dirname(path), each.moduleSpecifier.text);
      return this.#given(from, (found.propertyName ?? found.name).text);
    }
    return stated(there.statements, name, NO_PROPS);
  }

  #imported(source: ts.SourceFile, name: string): Meant | undefined {
    for (const each of source.statements) {
      if (!ts.isImportDeclaration(each) || !ts.isStringLiteral(each.moduleSpecifier)) continue;
      const names = each.importClause?.namedBindings;
      if (names === undefined || !ts.isNamedImports(names)) continue;
      const found = names.elements.find((one) => one.name.text === name);
      if (found === undefined) continue;
      const from = each.moduleSpecifier.text;
      const path = from.startsWith("@maneman/ui/")
        ? `packages/ui/${from.slice("@maneman/ui/".length)}.tsx`
        : posix.join(posix.dirname(source.fileName), from);
      return this.#given(path, (found.propertyName ?? found.name).text);
    }
    return undefined;
  }

  /** What a name stands for where it is read. */
  #meant(name: ts.Node, given: Given): Meant | undefined {
    const said = name.getText();
    if (ts.isPropertyAccessExpression(name))
      return name.expression.getText() === "props" ? given.get(name.name.text) : undefined;
    for (let up = name.parent; !ts.isSourceFile(up); up = up.parent) {
      if (ts.isBlock(up)) {
        const found = stated(up.statements, said, given);
        if (found !== undefined) return found;
      }
      if (!isComponent(up)) continue;
      const prop = up.parameters.map((each) => propIn(each.name, said)).find((each) => each !== undefined);
      if (prop === undefined) continue;
      const usual = prop.initializer === undefined ? undefined : { node: prop.initializer, given };
      const own = given.get((prop.propertyName ?? prop.name).getText());
      return own === undefined || own.node.getText() === "undefined" ? usual : own;
    }
    const source = name.getSourceFile();
    return stated(source.statements, said, NO_PROPS) ?? this.#imported(source, said);
  }

  #props(tag: ts.JsxOpeningLikeElement, element: ts.Node, given: Given): Given {
    const props = new Map<string, Meant>();
    for (const each of tag.attributes.properties) {
      if (ts.isJsxSpreadAttribute(each)) for (const [name, meant] of given) props.set(name, meant);
      else if (each.initializer !== undefined) {
        const value = ts.isJsxExpression(each.initializer) ? each.initializer.expression : each.initializer;
        if (value !== undefined) props.set(each.name.getText(), { node: value, given });
      }
    }
    if (ts.isJsxElement(element)) props.set("children", { node: element, given });
    return props;
  }

  /** The size a button is given, or undefined where none is. */
  #size(node: ts.Node, given: Given, depth: number): string | undefined {
    if (ts.isStringLiteral(node)) return node.text;
    if (ts.isConditionalExpression(node)) {
      const either = [node.whenTrue, node.whenFalse].map((each) => this.#size(each, given, depth + 1) ?? "control");
      return [...new Set(either)].join(" or ");
    }
    if (depth > DEEPEST || node.getText() === "undefined") return undefined;
    const meant = this.#meant(node, given);
    return meant && this.#size(meant.node, meant.given, depth + 1);
  }

  /** The size of a link drawn as a button by its class, `buttonLook({ size })`; undefined for any other element. */
  #drawnAsButton(props: Given): string | undefined {
    const look = props.get("className");
    if (look === undefined || !ts.isCallExpression(look.node) || look.node.expression.getText() !== "buttonLook")
      return undefined;
    const [asked] = look.node.arguments;
    if (asked === undefined || !ts.isObjectLiteralExpression(asked)) return undefined;
    const size = asked.properties.find((each) => each.name?.getText() === "size");
    if (size === undefined) return "control";
    return this.#size(ts.isPropertyAssignment(size) ? size.initializer : size, look.given, 0) ?? "control";
  }

  #children(element: ts.JsxElement | ts.JsxFragment, given: Given, depth: number): Drawn {
    return together(element.children.map((each) => this.#drawn(each, given, depth + 1)));
  }

  #element(node: ts.JsxElement | ts.JsxSelfClosingElement, given: Given, depth: number): Drawn {
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    const name = tag.tagName.getText();
    if (OVER.has(name)) return NOTHING;
    const props = this.#props(tag, node, given);
    const look = props.get("look");
    const usual = name === "PhotoPick" && look?.node.getText() !== '"button"' ? undefined : USUAL[name];
    if (usual !== undefined) {
      const own = props.get("size");
      const asked = own && !usual.startsWith("always ") ? this.#size(own.node, own.given, 0) : undefined;
      const size = (asked ?? usual).replace("always ", "").replace("md", "control");
      return { buttons: [{ name, size, file: node.getSourceFile().fileName }], hasMore: false };
    }
    const drawnAs = this.#drawnAsButton(props);
    if (drawnAs !== undefined)
      return { buttons: [{ name, size: drawnAs, file: node.getSourceFile().fileName }], hasMore: false };
    const inside = ts.isJsxElement(node) ? this.#children(node, given, depth) : SOMETHING;
    // An element that holds buttons and nothing else only places them; with anything else in it, it is a row of its own.
    if (/^[a-z]/.test(name)) return inside.hasMore || inside.buttons.length === 0 ? SOMETHING : inside;
    const part = this.#meant(tag.tagName, given);
    if (part !== undefined && isComponent(part.node)) return this.#drawn(part.node, props, depth);
    return { buttons: inside.buttons, hasMore: true };
  }

  #drawn(node: ts.Node, given: Given, depth: number): Drawn {
    if (depth > DEEPEST) return SOMETHING;
    const both = (...parts: readonly ts.Node[]) => together(parts.map((each) => this.#drawn(each, given, depth + 1)));
    if (ts.isJsxText(node)) return node.text.trim() === "" ? NOTHING : SOMETHING;
    if (ts.isJsxExpression(node)) return node.expression === undefined ? NOTHING : both(node.expression);
    if (ts.isParenthesizedExpression(node)) return both(node.expression);
    if (ts.isConditionalExpression(node)) return both(node.whenTrue, node.whenFalse);
    if (ts.isBinaryExpression(node))
      return node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? both(node.right)
        : both(node.left, node.right);
    if (ts.isArrayLiteralExpression(node)) return both(...node.elements);
    if (isComponent(node)) return both(...returned(node));
    if (ts.isJsxFragment(node)) return this.#children(node, given, depth);
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return this.#element(node, given, depth + 1);
    if (ts.isCallExpression(node)) {
      const { expression, arguments: passed } = node;
      if (OVER.has(expression.getText())) return NOTHING;
      const helper = ts.isIdentifier(expression) ? this.#meant(expression, given) : undefined;
      if (helper !== undefined && isComponent(helper.node)) return this.#drawn(helper.node, NO_PROPS, depth + 1);
      const each = passed[0];
      return ts.isPropertyAccessExpression(expression) && expression.name.text === "map" && each !== undefined
        ? both(each)
        : SOMETHING;
    }
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      if (node.getText() === "undefined") return NOTHING;
      const meant = this.#meant(node, given);
      if (meant === undefined || isComponent(meant.node)) return SOMETHING;
      const isChildren = ts.isJsxElement(meant.node) && node.getText().endsWith("children");
      return isChildren
        ? this.#children(meant.node, meant.given, depth + 1)
        : this.#drawn(meant.node, meant.given, depth + 1);
    }
    const isNothing = node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.FalseKeyword;
    return isNothing ? NOTHING : SOMETHING;
  }
}
