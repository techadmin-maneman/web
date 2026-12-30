// A campaign link's record, in the drawer beside the list (./CampaignLinksScreen.tsx): where it sends people, with
// which tags and code, and what it has come to. At its foot the link is copied and its QR code saved; it is retired,
// asked once; and deleted while it has converted no one: nobody who came through it left their details, nobody is
// tagged to it, and no cost stands on it (docs/decisions/0354-deleting-links-that-converted-no-one.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Fact } from "@maneman/ui/DescriptionList";
import { Toast } from "@maneman/ui/Toast";
import { deleting } from "@maneman/ui/words";
import form from "@maneman/ui/forms.module.css";
import { roundRupees } from "@maneman/web-kit/money";
import { quantity } from "@maneman/web-kit/figures";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { renderSVG } from "uqr";
import { campaignLinks as copy } from "../content/campaign-links.ts";
import { useAccess } from "../lib/access.ts";
import { saveFile, saveSvgAsPng } from "../lib/save-file.ts";
import styles from "./campaign-links.module.css";
import { campaignLinksApi, type CampaignLink } from "./campaign-links-api.ts";

/** A link's QR code: black on white with the quiet border the standard asks for, readable through a scuffed print. */
const qrOf = (link: CampaignLink) => renderSVG(link.short_link, { ecc: "M", border: 4 });

/** The PNG's side, large enough for a standee. */
const PNG_SIZE = 1200;

/** Its link to share, copied; how each copy went is said by the record (./LinkRecord.tsx), beneath its foot. */
function CopyLink({ link, onCopied }: { link: CampaignLink; onCopied: (done: boolean) => void }) {
  return (
    <Button
      icon={VERBS.copy}
      variant="secondary"
      size="small"
      aria-label={copy.copyLabel(link.name)}
      onClick={() => {
        navigator.clipboard.writeText(link.short_link).then(
          () => {
            onCopied(true);
          },
          () => {
            onCopied(false);
          },
        );
      }}
    >
      {copy.copy}
    </Button>
  );
}

/** A link's days, as its row writes them: made, a society's activation, and retired. */
interface LinkDays {
  readonly made: string;
  readonly held: string | null;
  readonly retired: string | null;
}

/** What the record reads, a label and its value a row. */
function rowsOf(link: CampaignLink, days: LinkDays): readonly (readonly [string, string])[] {
  const words = copy.record;
  return [
    [copy.columns.kind, copy.kinds[link.kind]],
    [copy.columns.link, link.short_link],
    [copy.columns.code, link.code],
    [
      words.landing,
      link.landing === "areas" && link.city !== null ? words.areasOf(link.city) : copy.landings[link.landing],
    ],
    [words.tags, words.tagsOf(link.utm_source, link.utm_medium, link.utm_campaign)],
    ...(link.kind === "society"
      ? [[words.pincode, link.pincode ?? ""] as const, [words.day, days.held ?? ""] as const]
      : [[words.city, link.city ?? copy.offer.national] as const]),
    [copy.columns.discount, link.discount_code ?? copy.noDiscount],
    [copy.columns.spent, roundRupees(link.spent)],
    [copy.columns.touches, quantity(link.touches)],
    [copy.columns.people, quantity(link.people)],
    [copy.columns.made, words.madeBy(days.made, link.created_by)],
    ...(days.retired === null ? [] : [[words.retiredOn, days.retired] as const]),
  ];
}

/** Its link copied and its QR code saved, as SVG for a designer or PNG for print. */
function ShareButtons({ link, onCopied }: { link: CampaignLink; onCopied: (done: boolean) => void }) {
  return (
    <>
      <CopyLink link={link} onCopied={onCopied} />
      <Button
        words
        variant="secondary"
        size="small"
        aria-label={copy.qrLabel(link.name, "SVG")}
        onClick={() => {
          saveFile(copy.qrName(link.slug, "svg"), qrOf(link), "image/svg+xml");
        }}
      >
        {copy.qrSvg}
      </Button>
      <Button
        words
        variant="secondary"
        size="small"
        aria-label={copy.qrLabel(link.name, "PNG")}
        onClick={() => {
          void saveSvgAsPng(copy.qrName(link.slug, "png"), qrOf(link), PNG_SIZE);
        }}
      >
        {copy.qrPng}
      </Button>
    </>
  );
}

type Asked = "retire" | "delete";

export function LinkRecord(props: {
  readonly link: CampaignLink;
  readonly days: LinkDays;
  readonly onDone: (said: string) => void;
}) {
  const { link } = props;
  const access = useAccess();
  // While Retire or Delete asks its question, the foot's other buttons step aside for it.
  const [asking, setAsking] = useState<Asked | null>(null);
  // Each copy says so afresh; one the browser refused says where the link is, beneath the foot.
  const [copied, setCopied] = useState<{ readonly count: number; readonly done: boolean } | null>(null);
  const askedBy = (which: Asked) => (open: boolean) => {
    setAsking(open ? which : null);
  };
  const shown = (which: Asked) => asking === null || asking === which;
  return (
    <>
      <div className={form.record}>
        {rowsOf(link, props.days).map(([label, value]) => (
          <Fact key={label} term={label} details={value} />
        ))}
      </div>
      <div className={form.recordFoot}>
        {asking === null && (
          <ShareButtons
            link={link}
            onCopied={(done) => {
              setCopied((last) => ({ count: (last?.count ?? 0) + 1, done }));
            }}
          />
        )}
        {link.retired_at === null && access.mayCall("POST /api/campaign-links/{id}/retire") && shown("retire") && (
          <DeleteAction
            act="campaign-link.retire"
            beside
            icon={VERBS.retire}
            name={link.name}
            tone="danger"
            words={copy.retiring}
            send={() => campaignLinksApi.retire(link.id)}
            refusal={(code) => errorText(copy.errors, { code })}
            onAsking={askedBy("retire")}
            onDeleted={() => {
              props.onDone(copy.retiredSaid);
            }}
          />
        )}
        {link.deletable && access.mayCall("DELETE /api/campaign-links/{id}") && shown("delete") && (
          <DeleteAction
            act="campaign-link.delete"
            beside
            name={link.name}
            {...(link.touches > 0
              ? { words: { ...deleting, warning: (name: string) => copy.deletingWithVisits(name, link.touches) } }
              : {})}
            send={() => campaignLinksApi.remove(link.id)}
            refusal={(code) => errorText(copy.errors, { code })}
            onAsking={askedBy("delete")}
            onDeleted={() => {
              props.onDone(copy.deletedSaid);
            }}
          />
        )}
      </div>
      {copied?.done === true && <Toast key={copied.count}>{copy.copied}</Toast>}
      {copied?.done === false && (
        <InlineMessage tone="error" className={styles.notCopied}>
          {copy.notCopied}
        </InlineMessage>
      )}
    </>
  );
}
