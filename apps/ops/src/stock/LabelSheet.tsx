// What the label printer prints (docs/decisions/0161-pieces-as-units.md): one label to a page, 50 by 25 mm, the QR code
// beside the label it holds, the item's name, and its lot and expiry. The sheet prints as soon as it is drawn, alone;
// one label is shown on screen as it will print, before it does.

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { encode } from "uqr";
import styles from "./label-sheet.module.css";

export interface PrintedLabel {
  readonly code: string;
  readonly name: string;
  /** The lot and its expiry, as the label shows them; null for a piece of no lot. */
  readonly lot: string | null;
}

/** The QR code's dark modules as one path, a module to a unit, inside a quiet border. */
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: "M", border: 2 });
  const path = data
    .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${String(x)} ${String(y)}h1v1h-1z`] : [])))
    .join("");
  return (
    <svg className={styles.qr} viewBox={`0 0 ${String(size)} ${String(size)}`} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** What a label says beside its QR code. */
function Words({ code, name, lot }: { code: string; name: string; lot: string | null }) {
  return (
    <div className={styles.words}>
      <span className={styles.code}>{code}</span>
      <span className={styles.name}>{name}</span>
      {lot !== null && <span>{lot}</span>}
    </div>
  );
}

/** A label as it will print, twice its size; a lot's, before the API has given it, with its code left blank. */
export function LabelPreview({ label }: { label: Omit<PrintedLabel, "code"> & { readonly code: string | null } }) {
  const { code, name, lot } = label;
  return (
    <div className={styles.preview} data-testid="label-preview">
      {code === null ? <span /> : <QrCode text={code} />}
      <Words code={code ?? "\u00a0"} name={name} lot={lot} />
    </div>
  );
}

export function LabelSheet({ labels, onPrinted }: { labels: readonly PrintedLabel[]; onPrinted: () => void }) {
  const done = useRef(onPrinted);
  const printed = useRef(false);
  useEffect(() => {
    if (printed.current) return;
    printed.current = true;
    // A phone's browser prints after print() returns, so the sheet stays until the printing is over.
    window.addEventListener(
      "afterprint",
      () => {
        done.current();
      },
      { once: true },
    );
    window.print();
  }, []);
  return createPortal(
    <div id="label-sheet" className={styles.sheet} data-testid="label-sheet">
      {labels.map((label, index) => (
        <div className={styles.label} key={`${label.code}-${String(index)}`}>
          <QrCode text={label.code} />
          <Words {...label} />
        </div>
      ))}
    </div>,
    document.body,
  );
}
