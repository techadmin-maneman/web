// The profile, under the client's initials: who they are, then a list of what is theirs (their hair system, payments
// and invoices, issues, address, privacy, help with their Care person by name, the account) and signing out
// (design/client-redesign, the profile screen). Each row opens its own page; help opens WhatsApp.

import { BRAND_MARKS, CLIENT_ICONS, GLYPHS } from "@maneman/brand/icons";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { TextLink } from "@maneman/ui/TextLink";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { LogOut } from "../login/index.ts";
import { LEGAL_URLS, profile, profileMenu, whatsapp } from "../content.ts";
import { Shell } from "../frame/Shell.tsx";
import { openIssues, wornOf } from "../lib/counts.ts";
import type { Profile } from "../api.ts";
import { useSession } from "../session.ts";
import { helpLine } from "./help-line.ts";
import { useProfile } from "./useProfile.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./profile-screen.module.css";

export function ProfileScreen() {
  const { me } = useSession();
  const { loaded } = useProfile();
  const now = loaded.state === "loaded" ? loaded.value : null;
  const legal = LEGAL_URLS[import.meta.env.MM_ENV];
  return (
    <Shell header={{ kind: "back", to: "/", label: profile.back }} tab={null}>
      <div className={styles.page}>
        <div className={styles.who}>
          <span className={styles.initials} aria-hidden="true">
            {me.initials}
          </span>
          <div>
            <h1 className={typeLook("page", styles.name)}>{me.name}</h1>
            {now !== null && <p className={typeLook("secondary", styles.mobile)}>{now.mobile}</p>}
          </div>
        </div>
        <div className={styles.signOut}>
          <ProfileRows now={now} />
          <LogOut />
        </div>
        <p className={typeLook("caption", styles.legal)}>
          <TextLink href={legal.terms} newTab>
            {profileMenu.terms}
          </TextLink>
          {" · "}
          <TextLink href={legal.privacy} newTab>
            {profileMenu.privacyPolicy}
          </TextLink>
        </p>
      </div>
    </Shell>
  );
}

/** What is the client's, a row each; before the first fit, only what a lead has. */
function ProfileRows({ now }: { now: Profile | null }) {
  const { me } = useSession();
  const fitted = me.state === "fitted";
  const worn = wornOf(me);
  return (
    <ListRows>
      {fitted && worn !== null && (
        <ListRow icon={CLIENT_ICONS.layers} title={profileMenu.hairSystem} meta={worn.name} to="/hair-patch" chevron />
      )}
      <ListRow icon={CLIENT_ICONS.receipt} title={profileMenu.payments} to="/profile/payments" chevron />
      <ListRow
        icon={CLIENT_ICONS.flag}
        title={profileMenu.issues}
        meta={openIssues(me) > 0 ? profileMenu.issuesMeta(openIssues(me)) : undefined}
        to="/visits/issues"
        chevron
      />
      <ListRow
        icon={GLYPHS.pin}
        title={profileMenu.address}
        meta={now?.address?.line1 ?? (now === null ? undefined : profileMenu.addressNone)}
        to="/profile/address"
        chevron
      />
      <ListRow icon={GLYPHS.shield} title={profileMenu.privacy} to="/profile/privacy" chevron />
      <ListRow
        icon={BRAND_MARKS.whatsapp}
        title={profileMenu.help}
        meta={now === null ? undefined : <span className={styles.help}>{helpLine(now)}</span>}
        href={whatsappChat(whatsapp.number)}
        chevron
      />
      <ListRow icon={CLIENT_ICONS.user} title={profileMenu.account} to="/profile/account" chevron />
    </ListRows>
  );
}
