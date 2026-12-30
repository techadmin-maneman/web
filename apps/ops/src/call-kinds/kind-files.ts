// Which library items a version of a kind of call uses, by name.

import { isForEveryKind, LIBRARY_ROLES } from "@rules/policy/library.ts";
import type { KindFile, Shape } from "./kinds-api.ts";

/** Whether a version has a file whatever it picks. */
export const isAlwaysUsed = (file: KindFile): boolean => isForEveryKind(file) && !file.retired;
/** What a version uses, our own item first and then as the drawer that picks them has them (./KindFiles.tsx). */
export const filesOf = ({ library }: Shape, files: readonly KindFile[]): KindFile[] => [
  ...files.filter(({ own }) => own),
  ...LIBRARY_ROLES.flatMap((role) =>
    files.filter((file) => !file.own && file.role === role && (isAlwaysUsed(file) || library.includes(file.id))),
  ),
];

/** Those a version uses that are out of the library now. */
export const retiredOf = (shape: Shape | undefined, files: readonly KindFile[]): KindFile[] =>
  shape === undefined ? [] : filesOf(shape, files).filter(({ retired }) => retired);
