/**
 * A `BroadcastChannel` to the site's other browser tabs, or null where the browser has none or will not make one, as
 * Firefox will not with cookies blocked: it throws a `SecurityError`, which thrown while a module loads would leave
 * every page blank. The caller goes on without it, its tab hearing nothing of the others.
 */
export function tabChannel(name: string): BroadcastChannel | null {
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}
