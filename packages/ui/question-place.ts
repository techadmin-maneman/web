// Where an app asks its questions (./ConfirmSheet.tsx): in a sheet, unless it says otherwise here. It is apart from the
// question itself so that an app may set it without loading either as it opens.

import { createContext, type ComponentType, type ReactNode, type RefObject } from "react";
import type { ButtonSize } from "./Button.tsx";

/** A question as the place it stands in draws it. */
export interface PlacedQuestion {
  /** Its place among all asked: a later one has the higher. */
  readonly nth: number;
  readonly title: string;
  /** All it says beneath its title; null where the title says it all. */
  readonly words: ReactNode;
  readonly answers: (size: ButtonSize) => ReactNode;
  readonly safe: RefObject<HTMLButtonElement | null>;
  /** On its way: it stays until that is done. */
  readonly held: boolean;
  /** A step of the drawer already open, in place of what it shows, rather than the end of it. */
  readonly step: boolean;
  readonly onNo: () => void;
  /** A phone's Back, in a sheet that is a further step; a drawer has its own (`step`). */
  readonly onBack?: (() => void) | undefined;
}

/** What draws an app's questions; null for a sheet. */
export const QuestionPlace = createContext<ComponentType<PlacedQuestion> | null>(null);
