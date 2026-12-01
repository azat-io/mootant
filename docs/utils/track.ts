/**
 * Sends an event to Fathom. Its script loads with `defer`, so an event from
 * before the page has loaded waits for it. Without the script, as in
 * development or behind a content blocker, nothing is sent.
 *
 * How often events count:
 *
 * - Links, through `data-track`, and copies, through `data-event`: every time.
 * - Widgets, through `trackOnce`: once per element, so once per page view.
 * - `search: nothing found`: when the search closes on an empty result.
 * - `search: failed`: once until the page reloads, since the client router keeps
 *   the search script running between pages.
 *
 * @param event - Event name: an object and what happened to it, such as
 *   `search: opened`.
 */
export function track(event: string): void {
  if (globalThis.fathom || document.readyState === 'complete') {
    globalThis.fathom?.trackEvent(event)
    return
  }
  addEventListener('load', () => globalThis.fathom?.trackEvent(event), {
    once: true,
  })
}
