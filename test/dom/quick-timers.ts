// On Windows a zero timer waits about 15 ms, nearly a drawn frame, where CI's Linux waits one: a test that waited a turn
// for what a frame does passed there and failed on CI. Here it waits one turn of the loop instead, so it fails on both.

if (process.platform === "win32") {
  const { setTimeout: later, clearTimeout: forget, setImmediate: next, clearImmediate: forgetNext } = globalThis;
  const quick = (run: (...given: unknown[]) => void, ms = 0, ...given: unknown[]) =>
    ms > 1 ? later(run, ms, ...given) : next(run, ...given);
  Reflect.set(globalThis, "setTimeout", Object.assign(quick, later));
  Reflect.set(globalThis, "clearTimeout", (timer: ReturnType<typeof later> & NodeJS.Immediate) => {
    forget(timer);
    forgetNext(timer);
  });
}
