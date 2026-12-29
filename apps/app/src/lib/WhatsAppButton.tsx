// A button that opens a WhatsApp chat: its mark before the words, and outside the app, which stays where it was.

import { BRAND_MARKS } from "@maneman/brand/icons";
import { ButtonLink, type ButtonSize, type ButtonVariant } from "@maneman/ui/Button";
import type { ReactNode } from "react";

export function WhatsAppButton(props: {
  readonly href: string;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Beside other words, as high as a finger. */
  readonly inRow?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const { variant = "secondary", size = "control", ...rest } = props;
  return (
    <ButtonLink
      {...rest}
      variant={variant}
      size={size}
      icon={BRAND_MARKS.whatsapp}
      target="_blank"
      rel="noopener noreferrer"
    />
  );
}
