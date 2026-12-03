{
  let storageKey = 'sidebar-scroll'
  let scroller = document.querySelector(
    '.sidebar:not(.menu-mobile-only) > .content',
  )

  if (scroller) {
    scroller.scrollTop = Number(sessionStorage.getItem(storageKey))
    addEventListener('pagehide', () => {
      sessionStorage.setItem(storageKey, String(scroller.scrollTop))
    })
  }
}
