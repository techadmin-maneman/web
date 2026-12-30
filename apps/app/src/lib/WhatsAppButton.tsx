// A button that opens a WhatsApp chat: its mark before the words, and outside the app, which stays where it was.

import { BRAND_MARKS } from "@maneman/brand/icons";
import { ButtonLink } from "@maneman/ui/Button";
import type { ComponentProps } from "react";

type Link = ComponentProps<typeof ButtonLink>;

export function WhatsAppButton(props: Partial<Pick<Link, "variant" | "size">> & Omit<Link, "variant" | "size">) {
  const { variant = "secondary", size = "control", ...rest } = props;
  const chat = { icon: BRAND_MARKS.whatsapp, target: "_blank", rel: "noopener noreferrer" };
  return <ButtonLink {...rest} {...chat} variant={variant} size={size} />;
}
