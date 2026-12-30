// The sign-in's place: the sign-in once it is here (../lib/parts.ts), and until then that it is on its way, or that there
// is no signal to fetch it on, which it is of no use without.

import { Failed, Loading } from "../frame/States.tsx";
import { typeLook } from "@maneman/ui/type";
import type { ComponentProps } from "react";
import { signIn as copy } from "../content/first.ts";
import frame from "../frame/frame.module.css";
import { onlinePart, useOnlinePart } from "../lib/parts.ts";

export const signInPart = onlinePart(async () => (await import("./SignIn.tsx")).SignIn);

type SignIn = NonNullable<ReturnType<typeof signInPart.here>>;

export function SignedOut(props: ComponentProps<SignIn>) {
  const { here: SignIn, hasFailed, again } = useOnlinePart(signInPart, props.noNetwork);
  if (SignIn !== null) return <SignIn {...props} />;
  if (!hasFailed) return <Loading />;
  return (
    <>
      <header className={frame.head}>
        <h1 className={typeLook("page")}>{copy.title}</h1>
      </header>
      <Failed message={copy.errors.offline} retry={copy.retry} onRetry={again} />
    </>
  );
}
