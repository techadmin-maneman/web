import { useEffect, useState } from "react";

const EVERY_MS = 30_000;

/** `clock`, read again twice a minute, for what moves by the minute while the screen stays open. */
export function useMinute<At extends Date | number>(clock: () => At): At {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(clock());
    }, EVERY_MS);
    return () => {
      clearInterval(timer);
    };
  }, [clock]);
  return now;
}
