import { track } from './track'

/**
 * Elements that have sent their event.
 */
let senders = new WeakSet<Element>()

/**
 * Sends an event at the first use of an element and ignores later uses. The
 * client router renders new elements for every page view, so a widget sends its
 * event once per view.
 *
 * @param event - Event name.
 * @param element - Element the event belongs to.
 */
export function trackOnce(event: string, element: Element): void {
  if (!senders.has(element)) {
    senders.add(element)
    track(event)
  }
}
