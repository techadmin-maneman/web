// The sign-in's switch of language: the other one, by its own name, one tap away (docs/prompts/tech-redesign.md, "Hindi
// and language switching"). Me's row is ../me/LanguageRow.tsx.

import { Button } from "@maneman/ui/Button";
import { languageNames } from "../content/first.ts";
import { chooseLanguage } from "./kept.ts";
import { useLanguage, type Language } from "./language.ts";

/** The sign-in's switch: the other language, by its own name. */
export function LanguageToggle() {
  const other: Language = useLanguage() === "hi" ? "en" : "hi";
  return (
    <Button
      variant="secondary"
      size="small"
      lang={other}
      onClick={() => {
        chooseLanguage(other);
      }}
    >
      {languageNames[other]}
    </Button>
  );
}
