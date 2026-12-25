// Writes src/config/words.json, every line the Words page may change, from the site's copy and the after-hours reply
// (scripts/lib/words-catalogue.ts), and src/config/library.json, what the call library says of the site
// (scripts/lib/library-catalogue.ts). Run it after the copy changes; `npm run gen` runs it too. The catalogues are
// loaded through Vite, as the tests load them, so the front ends' "@rules/…" resolves and each module's lines keep the
// order they are written in.
//
//   npm run words

import { writeFileSync } from "node:fs";
import { runnerImport } from "vite";
import { RULES_ALIAS } from "./rules-alias.ts";

const load = async <T>(file: string): Promise<T> => {
  const { module } = await runnerImport<T>(file, {
    configFile: false,
    resolve: { alias: RULES_ALIAS },
    logLevel: "error",
  });
  return module;
};

const words = await load<typeof import("../lib/words-catalogue.ts")>("./scripts/lib/words-catalogue.ts");
writeFileSync("src/config/words.json", words.wordsFile());
const library = await load<typeof import("../lib/library-catalogue.ts")>("./scripts/lib/library-catalogue.ts");
writeFileSync("src/config/library.json", library.libraryFile());
console.log("src/config/words.json and src/config/library.json written");
