// Round each of the site's own forms, the booking and the try-on: a throw while it draws is reported
// (packages/web-kit/client-errors.ts) and, in its place, the ways to us, WhatsApp and a call, where the form would be blank. A
// page that draws its own top bar in the header's place keeps it above that (`top`), so a phone keeps its way out.

import { ButtonLink } from "@maneman/ui/Button";
import { ErrorBoundary } from "@maneman/ui/ErrorBoundary";
import { reportRenderError } from "@maneman/web-kit/client-errors";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import type { ReactNode } from "react";
import { call, islandFailed as words, whatsapp } from "../content/site.ts";
import { isShown } from "../lib/build.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./IslandBoundary.module.css";

export function IslandBoundary({ children, top }: { readonly children: ReactNode; readonly top?: ReactNode }) {
  const fallback = (
    <>
      {top}
      <div class={styles.failed} role="alert">
        <p class={typeLook("body", styles.message)}>{words.message}</p>
        <div class={styles.ways}>
          <ButtonLink variant="primary" size="action" href={whatsappChat(whatsapp.number)}>
            {words.action}
          </ButtonLink>
          {isShown(call) && (
            <ButtonLink variant="secondary" size="action" href={call.href}>
              {call.action}
            </ButtonLink>
          )}
        </div>
      </div>
    </>
  );
  return (
    <ErrorBoundary fallback={fallback} onError={reportRenderError}>
      {children}
    </ErrorBoundary>
  );
}
