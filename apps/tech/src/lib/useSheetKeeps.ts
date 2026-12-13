// A sheet whose answer is kept on the phone (../store/outbox.ts): one tap at a time, and where the phone would not keep
// it the sheet goes, since the line that says why is on the screen beneath (../frame/Banners.tsx).

import { useOneAtATime } from "@maneman/ui/useOneAtATime";

export function useSheetKeeps(onClose: () => void) {
  const [busy, once] = useOneAtATime();
  const keep = (work: () => Promise<void>) =>
    once(async () => {
      try {
        await work();
      } catch (failure) {
        onClose();
        throw failure;
      }
    });
  return [busy, keep] as const;
}
