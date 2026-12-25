import { useSyncExternalStore } from "react";
import { onTopmost, topmost } from "./useModal.ts";

const noneOpen = (): boolean => topmost() === undefined;

/** Whether no dialog is open, for one that opens by itself and waits for the others to close. */
export const useNoneOpen = (): boolean => useSyncExternalStore(onTopmost, noneOpen);
