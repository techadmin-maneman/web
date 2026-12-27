// What the language feature offers the rest of the app; every other feature imports it from here alone.

export { LanguageToggle } from "./Language.tsx";
export { chooseLanguage } from "./kept.ts";
export { useLanguage, type Language } from "./language.ts";
export { localised, sayKnown, sayNow, theirs } from "./words.ts";
