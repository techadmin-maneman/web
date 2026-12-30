// Payslips, from Me (src/routes/tech/payslips.ts): each month's payslip and its net pay, the latest first, read from
// Frappe HR as the page opens. A tap opens the payslip's PDF in a tab of its own; the API streams it and keeps nothing.
// One that would not open says so in the message at the foot, and with no network none can be pressed. The rows are Guides' list rows, a list one step under Me.

import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { say } from "@maneman/ui/say";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { fullMonth } from "@maneman/web-kit/dates";
import { openDocument } from "@maneman/web-kit/documents";
import { rupees } from "@maneman/web-kit/money";
import { api, payslipUrl, type Payslip } from "../api.ts";
import { payslips as copy } from "../content.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { sayNow } from "../lang/index.ts";
import { useNoNetwork } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import styles from "./payslips.module.css";

function Slips({ slips }: { readonly slips: readonly Payslip[] }) {
  const noNetwork = useNoNetwork();
  const [, once] = useOneAtATime();
  const open = (slip: Payslip) =>
    void once(async () => {
      if ((await openDocument(payslipUrl(slip.id))) !== "opened") say({ words: copy.notOpened, tone: "failed" });
    });
  if (slips.length === 0) return <p className={typeLook("secondary", styles.quiet)}>{copy.none}</p>;
  return (
    <ListRows label={copy.title}>
      {slips.map((slip) => {
        const month = sayNow(fullMonth(slip.month));
        return (
          <ListRow
            key={slip.id}
            title={month}
            end={rupees(slip.net)}
            endTone="plain"
            label={`${month}, ${rupees(slip.net)}, ${copy.newTab}`}
            leaves
            onClick={() => {
              open(slip);
            }}
            disabled={noNetwork}
          />
        );
      })}
    </ListRows>
  );
}

export function PayslipsScreen() {
  const [loaded, retry] = useLoad(api.payslips);
  return (
    <CardFrame title={copy.title} back="/me" ground="page">
      <div className={frame.cards}>
        <Card>
          {loaded.state === "loading" && <Loading shape="rows" />}
          {loaded.state === "failed" && (
            <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
          )}
          {loaded.state === "loaded" && <Slips slips={loaded.value.payslips} />}
        </Card>
      </div>
    </CardFrame>
  );
}
