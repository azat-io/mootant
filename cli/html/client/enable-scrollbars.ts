/**
 * Shows navigation scrollbars while scrolling, as in the docs. Capturing the
 * event on the document also serves panels added by a later route, since scroll
 * events do not bubble. Each scroller hides its thumb after its own quiet
 * time.
 *
 * @param document - Document whose marked scrollers should auto-hide.
 */
export function enableScrollbars(document: Document): void {
  let hideTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>()
  document.addEventListener(
    'scroll',
    event => {
      let scroller = event.target
      if (
        !(scroller instanceof document.defaultView!.HTMLElement) ||
        !scroller.hasAttribute('data-scrollbar')
      ) {
        return
      }
      scroller.dataset['scrolling'] = ''
      clearTimeout(hideTimers.get(scroller))
      hideTimers.set(
        scroller,
        setTimeout(() => {
          delete scroller.dataset['scrolling']
          hideTimers.delete(scroller)
        }, 700),
      )
    },
    { passive: true, capture: true },
  )
}
