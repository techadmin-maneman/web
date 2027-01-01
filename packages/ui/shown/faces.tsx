// The faces the library's page shows (./LibraryPage.tsx), each drawn: no photograph of anyone is on it.

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cssToken } from "../cssToken.ts";
import styles from "./library-page.module.css";

/** A made-up face, with hair or without, as a picture the page can show. */
const faceFile = (hair: string) =>
  new Blob(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100"><path fill="${cssToken("--cool-200")}" d="M0 0h80v100H0z"/>
          <path fill="${cssToken("--navy-700")}" d="M8 100c0-18 14-24 32-24s32 6 32 24z"/><ellipse cx="40" cy="46" rx="19" ry="25" fill="${cssToken("--gilt")}"/>${hair}</svg>`,
    ],
    { type: "image/svg+xml" },
  );
const face = (hair: string) => URL.createObjectURL(faceFile(hair));

/** One as it is picked from a phone. */
export const facePicked = (): Blob => faceFile("");

export const faceWithout = (): string => face("");

export const faceWithHair = (): string =>
  face(`<path fill="${cssToken("--ink-900")}" d="M20 44c-2-18 6-26 20-26s22 8 20 26c-4-12-8-14-20-14s-16 2-20 14z"/>`);

/** Puts a drawn face in each picture a part brings of its own. */
export function FacesDrawn({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const drawn = faceWithout();
    for (const picture of box.current?.querySelectorAll("img") ?? []) picture.src = drawn;
  }, []);
  return (
    <div className={styles.within} ref={box}>
      {children}
    </div>
  );
}
