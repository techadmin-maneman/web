/** A member of staff's e-mail address, broken after its "@" where it breaks. */
export function Address({ of }: { readonly of: string }) {
  const domain = of.indexOf("@") + 1;
  return (
    <>
      {of.slice(0, domain)}
      <wbr />
      {of.slice(domain)}
    </>
  );
}
