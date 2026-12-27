// The row under Me that says the language and opens a sheet of the two (docs/prompts/tech-redesign.md, "Hindi and
// language switching"). The sign-in's switch is ../lang/Language.tsx.

import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { ListRow } from "@maneman/ui/ListRow";
import { Sheet } from "@maneman/ui/Sheet";
import { useState } from "react";
import { languageNames, me as copy } from "../content.ts";
import { RowEnd } from "../frame/RowEnd.tsx";
import { chooseLanguage, useLanguage, type Language } from "../lang/index.ts";
import styles from "./language.module.css";

const LANGUAGES: readonly Language[] = ["en", "hi"];

function LanguageSheet({ onClose }: { readonly onClose: () => void }) {
  const language = useLanguage();
  return (
    <Sheet title={copy.language} closeLabel={copy.closeLanguage} onClose={onClose}>
      <div className={styles.panel}>
        <ChoiceGroup legend={copy.language} legendLook="hidden" ruled>
          {LANGUAGES.map((each) => (
            <Radio
              key={each}
              name="language"
              lang={each}
              label={languageNames[each]}
              checked={language === each}
              onChange={() => {
                chooseLanguage(each);
                onClose();
              }}
            />
          ))}
        </ChoiceGroup>
      </div>
    </Sheet>
  );
}

/** Me's row: the language now, by its own name, and the sheet to choose. */
export function LanguageRow() {
  const [open, setOpen] = useState(false);
  const language = useLanguage();
  return (
    <>
      <ListRow
        title={copy.language}
        end={<RowEnd value={<span lang={language}>{languageNames[language]}</span>} />}
        onClick={() => {
          setOpen(true);
        }}
      />
      {open && (
        <LanguageSheet
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
