/** Hands a file to the browser to save as `name`. */
export function saveBlob(name: string, file: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  // A name from a screen's words, with plain spaces where it keeps them whole.
  link.download = name.replaceAll("\u00a0", " ");
  link.click();
  // Released once the click has been handled: released at once, some browsers cancel the download.
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 0);
}
