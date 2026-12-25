// Round each of the site's own forms, the booking and the try-on: a throw while it draws is reported
// (packages/web-kit/client-errors.ts) and, in its place, the ways to us, WhatsApp and a call, where the form would be blank. A
// page that draws its own top bar in the header's place keeps it above that (`top`), so a phone keeps its way out.

import { Broken } from "@maneman/ui/Broken";
import { ButtonLink } from "@maneman/ui/Button";
import { ErrorBoundary } from "@maneman/ui/ErrorBoundary";
import { reportRenderError } from "@maneman/web-kit/client-errors";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import type { ReactNode } from "react";
import { call, islandFailed as words, whatsapp } from "../content/site.ts";
import { isShown } from "../lib/build.ts";
import styles from "./IslandBoundary.module.css";

export function IslandBoundary({ children, top }: { readonly children: ReactNode; readonly top?: ReactNode }) {
  const fallback = (
    <>
      {top}
      <div class={styles.failed}>
        <Broken
          title={words.message}
          main={
            <ButtonLink variant="primary" size="action" href={whatsappChat(whatsapp.number)}>
              {words.action}
            </ButtonLink>
          }
          other={
            isShown(call) && (
              <ButtonLink variant="secondary" size="action" href={call.href}>
                {call.action}
              </ButtonLink>
            )
          }
        />
      </div>
    </>
  );
  return (
    <ErrorBoundary fallback={fallback} onError={reportRenderError}>
      {children}
    </ErrorBoundary>
  );
}
