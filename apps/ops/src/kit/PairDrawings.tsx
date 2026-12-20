// The made-up face the kit's before-and-after pair shows (./Pairs.tsx): no photograph of anyone is kept in the code.

import { cssToken } from "@maneman/ui/cssToken";

/** A made-up face, with hair or without, as a picture the page can show. */
const face = (hair: string) =>
  URL.createObjectURL(
    new Blob(
      [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100"><path fill="${cssToken("--paper-shade")}" d="M0 0h80v100H0z"/>
          <path fill="${cssToken("--navy-700")}" d="M8 100c0-18 14-24 32-24s32 6 32 24z"/><ellipse cx="40" cy="46" rx="19" ry="25" fill="${cssToken("--gilt")}"/>${hair}</svg>`,
      ],
      { type: "image/svg+xml" },
    ),
  );

export const faceWithout = (): string => face("");

export const faceWithHair = (): string =>
  face(`<path fill="${cssToken("--text")}" d="M20 44c-2-18 6-26 20-26s22 8 20 26c-4-12-8-14-20-14s-16 2-20 14z"/>`);
