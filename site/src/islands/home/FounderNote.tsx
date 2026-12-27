// The founder's note (ADR 0263): its first paragraph, then the rest folded behind "Read the full note", in the
// browser's own details and summary, so it opens with no script and every word is in the page as written.

import { Disclosure } from "@maneman/ui/Disclosure";
import { typeLook } from "@maneman/ui/type";
import styles from "./FounderNote.module.css";

export default function FounderNote(props: { paragraphs: readonly string[]; more: string }) {
  const [first, ...rest] = props.paragraphs;
  return (
    <div>
      {first !== undefined && <p class={typeLook("body", styles.paragraph)}>{first}</p>}
      {rest.length > 0 && (
        <Disclosure
          look="site"
          summary={props.more}
          className={styles.more}
          summaryClassName={typeLook("body", styles.summary)}
        >
          {rest.map((paragraph) => (
            <p class={typeLook("body", styles.paragraph)} key={paragraph}>
              {paragraph}
            </p>
          ))}
        </Disclosure>
      )}
    </div>
  );
}
