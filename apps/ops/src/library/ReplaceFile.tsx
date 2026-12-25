// Another file put in place of the one an item uses, in the right drawer: its text read beside the text in use, for
// every kind of call that uses the item. Where somebody replaced it first, theirs is read before this one goes in.

import { typeLook } from "@maneman/ui/type";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { library as copy } from "../content/library.ts";
import { Told } from "../lib/Told.tsx";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { saysFirst, sendOver, whoDid, type CameFirst } from "./changing.ts";
import { useChosenFile } from "./chosen-file.ts";
import { FileField, type Others } from "./FileField.tsx";
import { FileText } from "./FileText.tsx";
import { libraryApi, type Item } from "./library-api.ts";
import styles from "./library.module.css";

/** What came of the last press. */
type Came = { readonly first: CameFirst } | { readonly refusal: string } | null;

/** The file's box, which tells the drawer once there is one to lose. */
function FileBox(props: Parameters<typeof FileField>[0]) {
  useTyped("choices", String(props.file.chosen.state === "read"));
  return <FileField {...props} />;
}

/** The text to put in, over the one in use, and whose that is where somebody else came first. */
function Texts({ read, over, first }: { read: { key: string; text: string }; over: Item; first: CameFirst | null }) {
  const now = first?.what === "replaced" ? copy.replace.nowFrom(whoDid(first.by)) : copy.replace.now;
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.text}</h3>
      <div className={styles.version}>
        <span className={typeLook("secondary", styles.tag)}>{copy.replace.new}</span>
        <FileText key={read.key} text={read.text} />
      </div>
      {over.text !== null && (
        <div className={styles.version}>
          <span className={typeLook("secondary", styles.tag)}>{now}</span>
          <FileText key={over.revision} text={over.text} look="old" />
        </div>
      )}
    </section>
  );
}

export function ReplaceFile(props: {
  readonly item: Item;
  readonly others: Others;
  /** The item as somebody else left it. */
  readonly onItem: (item: Item) => void;
  readonly onDone: () => void;
  readonly onClose: () => void;
}) {
  const { onItem, onDone } = props;
  const { leave, close, within, question } = useUnsaved(props.onClose);
  /** The item this file goes over: as it was opened, then as whoever came first left it, once theirs is shown. */
  const [over, setOver] = useState(props.item);
  const [came, setCame] = useState<Came>(null);
  const [busy, once] = useOneAtATime();
  const file = useChosenFile();
  const read = file.chosen.state === "read" ? file.chosen : null;
  /** Pressed before there was a file to put in. */
  const [missing, setMissing] = useState(false);
  const first = came !== null && "first" in came ? came.first : null;

  const others = {
    ...props.others,
    over: over.id,
    onOpen: (id: string) => {
      leave(() => {
        props.others.onOpen(id);
      });
    },
  };
  const replace = () =>
    once(async () => {
      setMissing(read === null);
      if (read === null) return;
      setCame(null);
      const sent = await sendOver(over, {
        write: (revision) => file.send(read, (filed) => libraryApi.replace(over.id, { ...filed, revision })),
      });
      if (sent.ok) {
        onDone();
        return;
      }
      if (sent.now !== null) {
        setOver(sent.now);
        onItem(sent.now);
      }
      if (sent.first !== null) setCame({ first: sent.first });
      // The file's own refusal is said on its box.
      else if (sent.failure.fields?.includes("text.twice") !== true) {
        setCame({ refusal: errorText(copy.errors, sent.failure) });
      }
    });

  return (
    <FormDrawer
      title={copy.replace.title}
      sub={over.name}
      busy={busy}
      onClose={close}
      foot={
        <>
          {over.mine && over.retired === null && (
            <Button variant="primary" size="small" busy={busy} onClick={() => void replace()}>
              {copy.replace.button}
            </Button>
          )}
          <CancelButton disabled={busy} onClick={close} />
          {came !== null && "refusal" in came && <InlineMessage tone="error">{came.refusal}</InlineMessage>}
        </>
      }
    >
      {first !== null && <Told tone="bad" words={saysFirst(first, todayInIndia(apiNow()), copy.first.replaceAgain)} />}
      <div className={form.fields}>{within(<FileBox file={file} others={others} missing={missing} />)}</div>
      {file.chosen.state === "reading" && <PanelLoading />}
      {read !== null && <Texts read={read} over={over} first={first} />}
      {question}
    </FormDrawer>
  );
}
