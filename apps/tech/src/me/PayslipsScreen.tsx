// Payslips, from Me (src/routes/tech/payslips.ts): each month's payslip and its net pay, the latest first, read from
// Frappe HR as the page opens. A tap opens the payslip's PDF in a tab of its own; the API streams it and keeps nothing.
// One that would not open says so beneath its own row. The rows are Guides' list rows, a list one step under Me.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { fullMonth } from "@maneman/web-kit/dates";
import { openDocument } from "@maneman/web-kit/documents";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { api, payslipUrl, type Payslip } from "../api.ts";
import { payslips as copy } from "../content.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { RowEnd } from "../frame/RowEnd.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { sayNow } from "../lang/index.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./payslips.module.css";

function Slips({ slips }: { readonly slips: readonly Payslip[] }) {
  // The payslip whose PDF did not come, said beneath its row and read out there.
  const [failed, setFailed] = useState<string | null>(null);
  const [, once] = useOneAtATime();
  const open = (slip: Payslip) =>
    void once(async () => {
      setFailed(null);
      if ((await openDocument(payslipUrl(slip.id))) !== "opened") setFailed(slip.id);
    });
  if (slips.length === 0) return <p className={typeLook("secondary", styles.quiet)}>{copy.none}</p>;
  return (
    <ListRows className={styles.rows} label={copy.title}>
      {slips.map((slip) => {
        const month = sayNow(fullMonth(slip.month));
        return (
          <ListRow
            key={slip.id}
            title={month}
            end={<RowEnd value={rupees(slip.net)} />}
            label={`${month}, ${rupees(slip.net)}, ${copy.newTab}`}
            onClick={() => {
              open(slip);
            }}
            action={
              failed === slip.id ? (
                <InlineMessage tone="error" inline>
                  {copy.notOpened}
                </InlineMessage>
              ) : undefined
            }
          />
        );
      })}
    </ListRows>
  );
}

export function PayslipsScreen() {
  const [loaded, retry] = useLoad(api.payslips);
  return (
    <CardFrame title={copy.title} back="/me" foot={null}>
      <div className={styles.page}>
        {loaded.state === "loading" && <Loading onPaper />}
        {loaded.state === "failed" && (
          <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
        )}
        {loaded.state === "loaded" && <Slips slips={loaded.value.payslips} />}
      </div>
    </CardFrame>
  );
}
