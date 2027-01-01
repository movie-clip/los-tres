/**
 * The invoker attributes of a button that opens or closes a native dialog as a modal with no script (US-17.9).
 * The installed React types do not know `command` and `commandfor`, so they are spread from an object; React writes
 * them as they are. A browser without them falls back to the button's popovertarget.
 */
export function dialogCommand(id: string, command: 'show-modal' | 'close'): Record<string, string> {
  return { commandfor: id, command };
}
